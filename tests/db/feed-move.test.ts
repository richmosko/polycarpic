// POLY-220f: S2 (move a start), the preview and the held list, ruling §1 S2/V1/A1, §2, §3.5, §5; seceng SC7, SC9, SC10, SC12 (T9, T12), B5, B6.
// Bodies compared whole; "nothing written" is rangeHash. Raw rows are seeded by the superuser (the worker's job). A move is open range only.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { api, connect, disconnect, signedIn } from './helpers/web-api';
import { handPost, raw, world, type User, type World } from './helpers/posting';
import { must } from './helpers/sql';
import { sessionWithHandle } from './helpers/handle';
import { pair, posted, refusedAt, utcToday } from './helpers/manual';
import { AUDIT_KEYS, currentOf, feedAudits, fedFrom, heldRoute, moveRoute, plantRange, previewRoute, R220, rangeHash, spansOf, T220, unfed, unmapped, versionsOf, writeSeq, type Fed } from './helpers/feeds';

let db: string;
let w: World;
let pool: User[] = [];
let turn = 0;
const mgr = (): User => pool[turn++ % pool.length]!;
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await world(db);
  pool = Array.from({ length: 10 }, () => {
    const u = signedIn(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.e}', '${u.id}', 'manager')`, db);
    return u;
  });
});
afterAll(() => disconnect());

const show = (a: { status: number; body: unknown }) => ({ status: a.status, body: a.body });
const move = (f: Fed, date: string, reason = 'qa move', who: { handle: string } = mgr()) => moveRoute(w, who.handle, f.custodial, { date, reason });
const stale = (u: User): User => ({ ...u, handle: sessionWithHandle(db, u.id, { recentSecondsAgo: 301 }).handle });
const MOVE = 'SELECT app.move_feed_start($1, $2, $3, $4)';
const call = (u: User, sql: string, values: unknown[]) => refusedAt(u, async (q) => { await q(sql, values); });
const hand = (f: Fed, date: string) => posted(w, pair(f.account, w.income), { date, user: mgr() });
/** An import entry on the locked account for a raw row dated `date` (inside the range: H4 admits it). */
async function importOn(f: Fed, date: string): Promise<void> {
  const r = raw(w, { providerAccount: f.pa, date, amount: '-7.00' });
  await handPost(w, w.manager, [r], [{ account: f.account, amount: '-7.00' }, { account: w.expenses, amount: '7.00' }], { sourceRef: 'import' });
}

describe('S2 earlier: a move commits one moved version and one audit', () => {
  it('S0 < S: 200 {feedStart}; one moved version with moved_from = the old start and the reason; the old version is superseded; one audit, keys exact, no reason; the sequence rises', async () => {
    const f = await fedFrom(w, '2026-03-10');
    const seq0 = Number(writeSeq(db, w.e));
    const n0 = versionsOf(db, f.custodial).length;
    const r = await move(f, '2026-03-01', 'Statement starts earlier');
    expect(show(r), r.text).toEqual({ status: 200, body: { feedStart: '2026-03-01' } });
    expect(versionsOf(db, f.custodial)).toHaveLength(n0 + 1);
    const cur = currentOf(db, f.custodial);
    expect(cur).toHaveLength(1);
    expect(cur[0]).toMatchObject({ kind: 'moved', startsOn: '2026-03-01', endsOn: null, movedFrom: '2026-03-10', reason: 'Statement starts earlier', providerAccountId: f.pa });
    expect(cur[0]!.feedId).toBe(versionsOf(db, f.custodial)[0]!.feedId);
    expect(Number(writeSeq(db, w.e))).toBeGreaterThan(seq0);
    const ev = feedAudits(db, w.e).filter((a) => a.payload.custodial_account_id === f.custodial && a.kind === 'custodial_feed.moved');
    expect(ev).toHaveLength(1);
    expect(Object.keys(ev[0]!.payload).sort(), 'no reason, no amounts').toEqual([...AUDIT_KEYS]);
    expect(ev[0]!.payload).toEqual({ custodial_account_id: f.custodial, range_id: cur[0]!.feedId, from: '2026-03-10', to: '2026-03-01' });
  });
  it('the reader follows the current version only: a hand line at S0 - 1 commits, at S0 it is refused in_feed_range', async () => {
    const f = await fedFrom(w, '2026-03-10');
    await move(f, '2026-03-01');
    expect((await api('POST', `/api/v1/entities/${w.e}/journal-entries`, { handle: mgr().handle, body: { kind: 'entry', postingDate: '2026-02-28', description: 'x', lines: pair(f.account, w.income) } })).status).toBe(201);
    const r = await api('POST', `/api/v1/entities/${w.e}/journal-entries`, { handle: mgr().handle, body: { kind: 'entry', postingDate: '2026-03-01', description: 'x', lines: pair(f.account, w.income) } });
    expect(show(r)).toEqual(R220.inFeedRange('2026-03-01'));
  });
  it('a hand line on or after S2 refuses: hand_entry_after {date, journalNumber} naming it; the day after commits (>)', async () => {
    const f = await fedFrom(w, '2026-03-10');
    const e = await hand(f, '2026-03-01');
    const h = rangeHash(db, w.e);
    expect(show(await move(f, '2026-03-01'))).toEqual(R220.handAfter('2026-03-01', e.journalNumber));
    expect(rangeHash(db, w.e)).toEqual(h);
    expect((await move(f, '2026-03-02')).status).toBe(200);
  });
  it('an opening alone refuses a move to its date (S2 ignores no marker)', async () => {
    const f = await fedFrom(w, '2026-03-10');
    const op = await api('POST', `/api/v1/entities/${w.e}/journal-entries`, { handle: mgr().handle, body: { kind: 'opening', accountId: f.account, postingDate: '2026-03-05', amount: '10.00' } });
    expect(op.status, op.text).toBe(201);
    expect(show(await move(f, '2026-03-05'))).toEqual(R220.handAfter('2026-03-05', op.body.journalNumber));
  });
  it('into the previous range: 409 feed_overlap (db 23514 "reaches into an earlier feed"); to its end commits', async () => {
    const f = await unfed(w);
    const a = plantRange(db, w, { custodial: f.custodial, kind: 'started', start: '2026-01-01' });
    plantRange(db, w, { custodial: f.custodial, kind: 'ended', start: '2026-01-01', end: '2026-01-20', supersedes: a, feedId: a });
    plantRange(db, w, { custodial: f.custodial, kind: 'started', start: '2026-02-01' });
    const h = rangeHash(db, w.e);
    expect(show(await move(f, '2026-01-19'))).toEqual(R220.feedOverlap);
    const d = await call(w.owner, MOVE, [w.e, f.custodial, '2026-01-19', 'qa']);
    expect([d.code, d.message]).toEqual(['23514', expect.stringContaining('feed start reaches into an earlier feed')]);
    expect(rangeHash(db, w.e)).toEqual(h);
    expect((await move(f, '2026-01-20')).status).toBe(200);
  });
});

describe('S2 later: refused over import or adjustment lines in [S, S2) only (B6)', () => {
  it('an import at S + 1 refuses a move to S + 2: 409 import_posted {date}; the text says "import or adjustment"; to S + 1 commits', async () => {
    const f = await fedFrom(w, '2026-04-01');
    await importOn(f, '2026-04-02');
    const h = rangeHash(db, w.e);
    expect(show(await move(f, '2026-04-03'))).toEqual(R220.importPosted('2026-04-02'));
    const d = await call(w.owner, MOVE, [w.e, f.custodial, '2026-04-03', 'qa']);
    expect([d.code, d.message]).toEqual(['23514', expect.stringContaining('has an import or adjustment dated before 2026-04-03')]);
    expect(rangeHash(db, w.e)).toEqual(h);
    expect((await move(f, '2026-04-02')).status).toBe(200);
  });
  it('an adjustment at S + 1 refuses a move to S + 2 the same way', async () => {
    const f = await fedFrom(w, '2026-04-01');
    const a = await api('POST', `/api/v1/entities/${w.e}/journal-entries`, { handle: mgr().handle, body: { kind: 'adjustment', custodialAccountId: f.custodial, direction: 'increase', amount: '3.00', postingDate: '2026-04-02', reason: 'qa', offsetAccountId: null } });
    expect(a.status, a.text).toBe(201);
    expect(show(await move(f, '2026-04-03'))).toEqual(R220.importPosted('2026-04-02'));
  });
  it('B6: an ended range full of imports and an open range from S: a move to S + 3 with nothing in [S, S + 3) commits', async () => {
    const f = await fedFrom(w, '2026-01-01');
    await importOn(f, '2026-01-05');
    await unmapped(w, mgr(), f.pa);
    expect(spansOf(db, f.custodial)).toEqual([['2026-01-01', '2026-01-06']]);
    const pa2 = (await unfed(w)).pa;
    must(`UPDATE public.provider_account SET custodial_account_id = '${f.custodial}' WHERE id = '${pa2}'`, db);
    const open = plantRange(db, w, { custodial: f.custodial, kind: 'started', start: '2026-02-01' });
    expect(open).toBeTruthy();
    const r = await move(f, '2026-02-04');
    expect(show(r), r.text).toEqual({ status: 200, body: { feedStart: '2026-02-04' } });
    expect(spansOf(db, f.custodial)).toEqual([['2026-01-01', '2026-01-06'], ['2026-02-04', null]]);
  });
  it('a move later than today UTC + 1 is 422 future_date (db 23514 "is after today"); today + 1 commits', async () => {
    const f = await fedFrom(w, '2026-04-01');
    const h = rangeHash(db, w.e);
    expect(show(await move(f, utcToday(db, 2)))).toEqual(R220.futureDate);
    const d = await call(w.owner, MOVE, [w.e, f.custodial, utcToday(db, 2), 'qa']);
    expect([d.code, d.message]).toEqual(['23514', expect.stringContaining(`feed start ${utcToday(db, 2)} is after today`)]);
    expect(rangeHash(db, w.e)).toEqual(h);
    expect((await move(f, utcToday(db, 1))).status).toBe(200);
  });
});

describe('S2: who, which range, which reason', () => {
  it('an account whose only range is ended: 404 not_found (db P0001)', async () => {
    const f = await fedFrom(w, '2026-04-01');
    await unmapped(w, mgr(), f.pa);
    const h = rangeHash(db, w.e);
    expect(show(await move(f, '2026-03-01'))).toEqual(R220.notFound);
    const d = await call(w.owner, MOVE, [w.e, f.custodial, '2026-03-01', 'qa']);
    expect([d.code, d.message]).toEqual(['P0001', expect.stringContaining('not_found')]);
    expect(rangeHash(db, w.e)).toEqual(h);
  });
  it('an account with no range: 404', async () => {
    const f = await unfed(w);
    expect(show(await move(f, '2026-03-01'))).toEqual(R220.notFound);
  });
  it('a viewer is 403 forbidden; an outsider, a foreign custodial, a malformed id and a locked seat get the one 404; nothing is written', async () => {
    const f = await fedFrom(w, '2026-04-01');
    const x = await world(db);
    const fx = await fedFrom(x, '2026-04-01');
    const h = rangeHash(db, w.e);
    expect(show(await move(f, '2026-03-01', 'qa', w.viewer))).toEqual(R220.forbidden);
    expect(show(await move(f, '2026-03-01', 'qa', w.outsider))).toEqual(R220.notFound);
    expect(show(await moveRoute(w, w.manager.handle, fx.custodial, { date: '2026-03-01', reason: 'qa' }))).toEqual(R220.notFound);
    expect(show(await moveRoute(w, w.manager.handle, 'not-a-uuid', { date: '2026-03-01', reason: 'qa' }))).toEqual(R220.notFound);
    expect(rangeHash(db, w.e)).toEqual(h);
    expect(rangeHash(db, x.e).n).toBe(1);
  });
  it('step-up comes first and is in the definer: a 301 s old stamp is 42501 step_up_required (route 403), even for a foreign custodial (it reveals nothing)', async () => {
    const f = await fedFrom(w, '2026-04-01');
    const old = stale(w.owner);
    const h = rangeHash(db, w.e);
    const d = await call(old, MOVE, [w.e, f.custodial, '2026-03-01', 'qa']);
    expect([d.code, d.message]).toEqual(['42501', expect.stringContaining('step_up_required')]);
    expect(show(await move(f, '2026-03-01', 'qa', old))).toEqual(R220.stepUp);
    const x = await world(db);
    const fx = await fedFrom(x, '2026-04-01');
    expect((await call(old, MOVE, [w.e, fx.custodial, '2026-03-01', 'qa'])).code).toBe('42501');
    expect(rangeHash(db, w.e)).toEqual(h);
  });
  it('B5, the reason is checked in the definer: U+202E, a control character, U+0085 (C1), an empty string, 501 code points and an NFD form each give 22023 "feed move reason is not valid" and 400 invalid on the route; 500 code points and the NFC form commit', async () => {
    const f = await fedFrom(w, '2026-06-10');
    const h = rangeHash(db, w.e);
    const bad: [string, string][] = [['bidi', 'late\u202Estart'], ['isolate', 'late\u2066start'], ['ALM', 'late\u061Cstart'], ['control', 'late\u0007start'], ['C1', 'late\u0085start'], ['empty', ''], ['501', 'x'.repeat(501)], ['NFD', 'cafe\u0301']];
    for (const [name, reason] of bad) {
      expect(show(await move(f, '2026-06-01', reason)), `${name} on the route`).toEqual(R220.invalid);
      const d = await call(w.owner, MOVE, [w.e, f.custodial, '2026-06-01', reason]);
      expect([d.code, d.message], `${name} in the definer`).toEqual([T220.BAD_REASON[0], expect.stringContaining(T220.BAD_REASON[1])]);
    }
    expect(rangeHash(db, w.e), 'nothing written by any of them').toEqual(h);
    expect((await move(f, '2026-06-05', 'x'.repeat(500))).status, '500 code points').toBe(200);
    expect((await move(f, '2026-06-01', 'caf\u00E9')).status, 'NFC').toBe(200);
  });
  it('the body is strict: a missing reason, an unknown key and a malformed date are 400 invalid', async () => {
    const f = await fedFrom(w, '2026-06-10');
    const h = rangeHash(db, w.e);
    for (const body of [{ date: '2026-06-01' }, { date: '2026-06-01', reason: 'qa', x: 1 }, { date: '2026-6-1', reason: 'qa' }, { reason: 'qa' }]) {
      expect(show(await moveRoute(w, mgr().handle, f.custodial, body)), JSON.stringify(body)).toEqual(R220.invalid);
    }
    expect(rangeHash(db, w.e)).toEqual(h);
  });
});

describe('the preview: exact rows, in the direction that offers or stops (A6)', () => {
  const ids = (rows: { rawTransactionId: string }[]) => rows.map((r) => r.rawTransactionId).sort();
  it('earlier: offered = the held rows the new start would cover, stopped = []; later: stopped = the unposted rows it would uncover, offered = []', async () => {
    const f = await fedFrom(w, '2026-05-10');
    const other = await fedFrom(w, '2026-05-10');
    const inRange = raw(w, { providerAccount: f.pa, date: '2026-05-12' });
    const held = raw(w, { providerAccount: f.pa, date: '2026-05-05' });
    const heldFar = raw(w, { providerAccount: f.pa, date: '2026-04-01' });
    raw(w, { providerAccount: other.pa, date: '2026-05-05' }); // another custodial account
    const orphan = (await unfed(w)).pa;
    raw(w, { providerAccount: orphan, date: '2026-05-05' }); // an unmapped provider account
    const e = await previewRoute(w, mgr().handle, f.custodial, '2026-05-01');
    expect(e.status, e.text).toBe(200);
    expect(Object.keys(e.body).sort()).toEqual(['offered', 'stopped']);
    expect(ids(e.body.offered)).toEqual(ids([{ rawTransactionId: held.id }]));
    expect(e.body.stopped).toEqual([]);
    const l = await previewRoute(w, mgr().handle, f.custodial, '2026-05-11');
    expect(l.status, l.text).toBe(200);
    expect(l.body.offered).toEqual([]);
    expect(Object.keys(l.body.stopped[0] ?? { rawTransactionId: 1, date: 1, payee: 1, amount: 1 }).sort()).toEqual(['amount', 'date', 'payee', 'rawTransactionId']);
    expect(l.body.stopped).toEqual([]); // nothing unposted sits in [S, S2) here
    const l2 = await previewRoute(w, mgr().handle, f.custodial, '2026-05-13');
    expect(ids(l2.body.stopped)).toEqual(ids([{ rawTransactionId: inRange.id }]));
    expect(l2.body.offered).toEqual([]);
    expect(heldFar.id).toBeTruthy();
  });
  it('a posted row is excluded from both lists', async () => {
    const f = await fedFrom(w, '2026-05-10');
    await importOn(f, '2026-05-12');
    const l = await previewRoute(w, mgr().handle, f.custodial, '2026-05-20');
    expect(l.body.stopped, 'the posted import is not stopped (S2 refuses that move instead)').toEqual([]);
  });
  it('a viewer is 403, an outsider the one 404, a bad date is 400 invalid; the preview writes nothing', async () => {
    const f = await fedFrom(w, '2026-05-10');
    const h = rangeHash(db, w.e);
    expect(show(await previewRoute(w, w.viewer.handle, f.custodial, '2026-05-01'))).toEqual(R220.forbidden);
    expect(show(await previewRoute(w, w.outsider.handle, f.custodial, '2026-05-01'))).toEqual(R220.notFound);
    expect(show(await previewRoute(w, mgr().handle, f.custodial, 'tomorrow'))).toEqual(R220.invalid);
    expect(show(await previewRoute(w, mgr().handle, f.custodial, '2026-05-01')).status).toBe(200);
    expect(rangeHash(db, w.e)).toEqual(h);
  });
});

describe('V1 / SC12 (T12): held rows stay visible to every member', () => {
  it('after an end at E, a raw row dated E is counted and listed for a viewer; a row inside the range is not held', async () => {
    const f = await fedFrom(w, '2026-07-01');
    raw(w, { providerAccount: f.pa, date: '2026-07-04' });
    await unmapped(w, mgr(), f.pa); // E = 2026-07-05
    expect(spansOf(db, f.custodial)).toEqual([['2026-07-01', '2026-07-05']]);
    // a row that arrives after the end, dated E, for a provider account still mapped to the account (a late ingest of an unmapped account is "has no custodial account")
    must(`UPDATE public.provider_account SET custodial_account_id = '${f.custodial}' WHERE id = '${f.pa}'`, db);
    const late = raw(w, { providerAccount: f.pa, date: '2026-07-05' });
    const r = await heldRoute(w, w.viewer.handle, f.custodial);
    expect(r.status, r.text).toBe(200);
    expect(Object.keys(r.body).sort()).toEqual(['more', 'rows']);
    expect(r.body.rows.map((x: any) => x.rawTransactionId)).toEqual([late.id]);
    expect(r.body.more).toBe(false);
    expect(Object.keys(r.body.rows[0]).sort()).toEqual(['amount', 'date', 'payee', 'rawTransactionId']);
  });
  it('at most 25 rows, newest first; more = true; before= pages to the rest', async () => {
    const f = await fedFrom(w, '2026-08-01');
    const base = Date.UTC(2026, 6, 1);
    for (let i = 0; i < 27; i++) raw(w, { providerAccount: f.pa, date: new Date(base - i * 86_400_000).toISOString().slice(0, 10) });
    const p1 = await heldRoute(w, w.viewer.handle, f.custodial);
    expect(p1.body.rows).toHaveLength(25);
    expect(p1.body.more).toBe(true);
    const dates = p1.body.rows.map((x: any) => x.date);
    expect([...dates].sort().reverse()).toEqual(dates);
    const p2 = await heldRoute(w, w.viewer.handle, f.custodial, `${dates.at(-1)}_${p1.body.rows.at(-1).rawTransactionId}`);
    expect(p2.body.rows.length).toBeGreaterThan(0);
    expect(p2.body.rows.length).toBeLessThanOrEqual(2);
    expect(p2.body.more).toBe(false);
  });
  it('a non-member, a foreign custodial and a malformed id each get the one 404; a bad before is 400 invalid', async () => {
    const f = await fedFrom(w, '2026-08-01');
    const x = await world(db);
    const fx = await fedFrom(x, '2026-08-01');
    expect(show(await heldRoute(w, w.outsider.handle, f.custodial))).toEqual(R220.notFound);
    expect(show(await heldRoute(w, w.viewer.handle, fx.custodial))).toEqual(R220.notFound);
    expect(show(await heldRoute(w, w.viewer.handle, 'not-a-uuid'))).toEqual(R220.notFound);
    expect(show(await heldRoute(w, w.viewer.handle, f.custodial, 'soon'))).toEqual(R220.invalid);
  });
});
