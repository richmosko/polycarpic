// POLY-169 I1 to I5 on the database side (ruling R1.4; seceng conditions §5). The idle clock is session.expires_at: the database clamps it
// to 24 hours ahead and 30 days after created_at, and app.enter_session slides it when 23 hours or less remain. The N1 rules of POLY-149c
// (write only when the expiry moves forward; never wait on the row lock) are kept. Titles end [red if: <mutation>].
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated, freshDb, migrateCli, REAL_MIGRATIONS } from './helpers/api';
import { tx } from './helpers/auth-tx';
import { ENTER_SESSION, sessionWithHandle, withHandle } from './helpers/handle';
import { codeOf, fails, fixture, msgOf, pgmod } from './helpers/second-step';
import { url } from './helpers/pg';
import { must } from './helpers/sql';

let db: string; let f: ReturnType<typeof fixture>;
beforeAll(() => { db = cloneMigrated(); f = fixture(db, 1495); });
const enter = (handle: string) => tx(db, 'poly_app', async (q) => { await q(ENTER_SESSION, [handle]); }, true);
const state = (id: string) => must(`SELECT xmin::text, updated_at::text, expires_at::text FROM public.session WHERE id = '${id}'`, db).rows[0]!;
/** Seconds from now() to expires_at. */
const left = (id: string, on = db) => Number(must(`SELECT extract(epoch FROM (expires_at - now())) FROM public.session WHERE id = '${id}'`, on).rows[0]![0]);
const atCap = (id: string, on = db) => must(`SELECT expires_at = created_at + interval '30 days' FROM public.session WHERE id = '${id}'`, on).rows[0]![0];
const HOUR = 3600;
const near = (seconds: number, want: number) => { expect(seconds).toBeGreaterThan(want - 60); expect(seconds).toBeLessThanOrEqual(want + 1); };

/** A session whose row sits exactly where the test puts it: created `created` ago, `remaining` from now. */
async function sessionAt(created: string, remaining: string) {
  const u = await f.user();
  const s = sessionWithHandle(db, u.id);
  must(`UPDATE public.session SET created_at = now() - interval '${created}', expires_at = now() + interval '${remaining}', updated_at = now() - interval '${created}' WHERE id = '${s.id}'`, db);
  return { ...s, userId: u.id };
}
/** Time passes with no request: every time on the row moves back. */
const pass = (id: string, interval: string) => must(`UPDATE public.session SET created_at = created_at - interval '${interval}', expires_at = expires_at - interval '${interval}', updated_at = updated_at - interval '${interval}' WHERE id = '${id}'`, db);
const refusedNoLive = async (p: Promise<unknown>) => { const x = await fails(p); expect(x, 'must be refused').not.toBeNull(); expect([codeOf(x), msgOf(x)]).toEqual(['42501', 'no live session']); };

describe('I2: the slide moves expires_at when 23 hours or less remain', () => {
  it('I2 [red]: 22 h 59 m left: one request moves it to now + 24 h, and returns the new time [red if: enter_session keeps the 6-day window or the 7-day target]', async () => {
    const s = await sessionAt('1 day', '22 hours 59 minutes');
    const returned = await tx(db, 'poly_app', async (q) => (await q(ENTER_SESSION, [s.handle])).rows[0].expires_at, true);
    near(left(s.id), 24 * HOUR);
    expect(Math.abs((new Date(returned).getTime() - Date.now()) / 1000 - left(s.id))).toBeLessThan(5);
  });
  it('I5(d) [red]: more than 23 h left: the request writes nothing (xmin, updated_at and expires_at unchanged) [red if: every entry rewrites the row]', async () => {
    const s = await sessionAt('1 day', '23 hours 5 minutes');
    const before = state(s.id);
    await enter(s.handle); await enter(s.handle);
    expect(state(s.id)).toEqual(before);
  });
  it('I5(b) pin: created 29 d 23 h ago: a request slides it to exactly created_at + 30 days and no further, then writes nothing [red if: the slide passes the cap or never settles]', async () => {
    const s = await sessionAt('29 days 23 hours', '30 minutes');
    await enter(s.handle);
    expect(atCap(s.id)).toBe('t');
    const settled = state(s.id);
    await enter(s.handle);
    expect(state(s.id)).toEqual(settled);
  });
});

describe('I5 (a), (c): the two database readers refuse a session past its idle time or past 30 days', () => {
  const both = async (s: { handle: string; token: string }) => {
    await refusedNoLive(enter(s.handle));
    await refusedNoLive(tx(db, 'poly_auth', (q) => q('SELECT app.enter_auth_session($1)', [s.token])));
  };
  it('I5(a) pin: expires_at in the past: enter_session and enter_auth_session answer 42501 no live session [red if: a reader ignores expires_at]', async () => {
    const s = await sessionAt('2 days', '-1 second');
    await both(s);
  });
  it('I5(c) pin: created_at + 30 days + 1 s with expires_at still ahead: both refuse, and the row is not slid [red if: a reader ignores the 30-day cap]', async () => {
    const s = await sessionAt('29 days', '1 hour');
    must(`UPDATE public.session SET created_at = now() - interval '30 days 1 second' WHERE id = '${s.id}'`, db);
    expect(left(s.id), 'the fixture: expires_at is ahead').toBeGreaterThan(0);
    const before = state(s.id);
    await both(s);
    expect(state(s.id)).toEqual(before);
  });
});

describe('AC 7: one day without use ends a session; daily use lasts to the 30-day limit and no further', () => {
  it('AC7 [red]: after one request, 24 h 1 m with none: the next one is refused [red if: the idle bound is longer than a day]', async () => {
    const s = await sessionAt('1 hour', '22 hours');
    await enter(s.handle);
    pass(s.id, '24 hours 1 minute');
    await refusedNoLive(enter(s.handle));
  });
  it('AC7 pin: a request every 23 h keeps the session until created_at + 30 days: 31 requests succeed, the one past the cap is refused [red if: daily use ends early, or lasts past 30 days]', async () => {
    const u = await f.user();
    const s = sessionWithHandle(db, u.id);
    let ok = 0;
    for (let i = 0; i < 40; i++) {
      pass(s.id, '23 hours');
      const x = await fails(enter(s.handle));
      if (x) { expect([codeOf(x), msgOf(x)]).toEqual(['42501', 'no live session']); break; }
      ok++;
    }
    // 31 * 23 h = 29 d 17 h is inside the cap; 32 * 23 h = 30 d 16 h is past it
    expect(ok).toBe(31);
    expect(Number(must(`SELECT extract(epoch FROM (now() - created_at)) / 86400 FROM public.session WHERE id = '${s.id}'`, db).rows[0]![0])).toBeGreaterThan(30);
  });
});

describe('I3: the database clamps expires_at, whoever writes it', () => {
  it('I3 [red]: a new session asking for 7 days is stored at most 24 h ahead [red if: no BEFORE INSERT clamp]', async () => {
    const u = await f.user();
    const s = sessionWithHandle(db, u.id, { expiresInDays: 7 });
    near(left(s.id), 24 * HOUR);
  });
  it('I5(e) [red]: a poly_auth UPDATE to now + 7 days is stored as at most now + 24 h [red if: the service can lengthen a session]', async () => {
    const s = await sessionAt('1 day', '1 hour');
    await tx(db, 'poly_auth', async (q) => { await q(`UPDATE public.session SET expires_at = now() + interval '7 days', updated_at = now() WHERE id = $1`, [s.id]); }, true);
    near(left(s.id), 24 * HOUR);
  });
  it('I3 [red]: near the cap the clamp is created_at + 30 days, on UPDATE and on INSERT [red if: the clamp has the 24-hour term only]', async () => {
    const s = await sessionAt('29 days 12 hours', '1 hour');
    must(`UPDATE public.session SET expires_at = now() + interval '24 hours' WHERE id = '${s.id}'`, db);
    expect(atCap(s.id), 'update').toBe('t');
    const u = await f.user();
    const old = sessionWithHandle(db, u.id, { createdDaysAgo: 29.5,expiresInDays: 1 });
    expect(atCap(old.id), 'insert').toBe('t');
  });
  it('I3: an earlier time is stored as written, and a write that does not name expires_at leaves it [red if: the clamp lengthens or rewrites]', async () => {
    const s = await sessionAt('1 day', '10 hours');
    must(`UPDATE public.session SET expires_at = now() + interval '1 hour' WHERE id = '${s.id}'`, db);
    near(left(s.id), HOUR);
    const before = state(s.id)[2];
    must(`UPDATE public.session SET user_agent = 'x' WHERE id = '${s.id}'`, db);
    expect(state(s.id)[2]).toBe(before);
  });
  it('I3 [red]: the migration clamps every existing row the same way [red if: only new writes are clamped]', () => {
    const dir = mkdtempSync(join(tmpdir(), 'poly169-0026-'));
    cpSync(REAL_MIGRATIONS, dir, { recursive: true });
    const jp = join(dir, 'meta', '_journal.json');
    const j = JSON.parse(readFileSync(jp, 'utf8'));
    j.entries = j.entries.filter((e: { tag: string }) => Number(e.tag.slice(0, 4)) < 27); // stop before 0027: a later one cannot be left in without it
    writeFileSync(jp, JSON.stringify(j));
    const old = freshDb();
    const first = migrateCli(old, dir);
    expect(first.code, first.err + first.out).toBe(0);
    const user = must(`INSERT INTO public."user" (name, email, email_verified) VALUES ('Old', 'old169@qa.test', true) RETURNING id`, old).rows[0]![0]!;
    const row = (token: string, created: string, expires: string) => must(withHandle(`INSERT INTO public.session (user_id, token, created_at, expires_at) VALUES ('${user}', '${token}', now() - interval '${created}', now() + interval '${expires}')`), old).rows[0]![0]!;
    const week = row('o-week', '1 hour', '7 days');
    const nearCap = row('o-cap', '29 days 12 hours', '7 days');
    const short = row('o-short', '1 hour', '1 hour');
    const shortBefore = must(`SELECT expires_at::text FROM public.session WHERE id = '${short}'`, old).rows[0]![0];
    const second = migrateCli(old, REAL_MIGRATIONS);
    expect(second.code, second.err + second.out).toBe(0);
    near(left(week, old), 24 * HOUR);
    expect(atCap(nearCap, old)).toBe('t');
    expect(must(`SELECT expires_at::text FROM public.session WHERE id = '${short}'`, old).rows[0]![0], 'an earlier expiry is left alone').toBe(shortBefore);
  });
});

describe('Addendum 2 (POLY-149c): the slide is non-blocking and writes once (FOR UPDATE SKIP LOCKED)', () => {
  it('a second entry on a slide-due session, while the first transaction is still open, returns within 2 s; after both commit expires_at moved once [red if: the slide waits on the row lock, or both entries write]', async () => {
    const s = await sessionAt('1 day', '2 hours');
    const open = async () => { const c = new pgmod.Client({ connectionString: url('poly_app', db) }); await c.connect(); await c.query('BEGIN'); return c; };
    const run = (c: any) => c.query({ text: ENTER_SESSION, values: [s.handle], queryMode: 'extended' });
    const c1 = await open(); const c2 = await open();
    let waited = 0;
    try {
      await run(c1); // slides, holds the row lock until commit
      await c2.query("SET LOCAL statement_timeout = '2s'");
      const t0 = Date.now();
      const r2 = await run(c2).catch((x: any) => { waited = Date.now() - t0; return x; });
      expect(waited, 'the second entry waited on the row lock: ' + String((r2 as any)?.message)).toBe(0);
      expect(Date.now() - t0, 'the second entry returned without waiting').toBeLessThan(2000);
      expect(r2.rows.length).toBe(1);
      await c1.query('COMMIT'); await c2.query('COMMIT');
    } finally { await c1.end().catch(() => {}); await c2.end().catch(() => {}); }
    near(left(s.id), 24 * HOUR);
  });
});
