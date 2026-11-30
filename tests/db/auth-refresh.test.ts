// POLY-152 R7, seceng F2 / F3: a session cookie lives to the 30-day cap, the row is the 7-day idle bound, and the cap's clearing cookie
// carries the path the cookie was set on. Ages are row facts set through SQL (a fake clock would not move Postgres' now()).
// POLY-153 R8: with the real authOptions, BetterAuth's cookies are __Secure- at Path=/api/auth, and so is the cap's clearing cookie.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PW, boot, get, jar, post, teardown, type Env } from './helpers/auth';
import { age, expiresInDays, sessionRows } from './helpers/auth-service';
import { handleOf } from './helpers/handle';
import { must } from './helpers/sql';

vi.mock('../../packages/tenancy/src/index.ts', async (o) => (await import('./helpers/auth')).claimFactory(o as any));

let e: Env;
beforeAll(async () => { e = await boot(); });
afterAll(() => teardown(e));

const THIRTY = 30 * 86400;
const sessionCookie = (r: Response) => r.headers.getSetCookie().find((c) => /session_token=/.test(c) && !/session_token=;/.test(c));
const maxAge = (c: string | undefined) => { const m = c?.match(/max-age=(\d+)/i); return m ? Number(m[1]) : null; };

describe('C8 the cookie lives to the cap', () => {
  it('sign in at day 0: Max-Age is within 60 s of 30 days [red if: the cookie keeps BetterAuth\'s 7 days]', async () => {
    const u = e.seedUser();
    const { res } = await e.signIn(u.email);
    const ma = maxAge(sessionCookie(res));
    expect(ma).not.toBeNull();
    expect(Math.abs(ma! - THIRTY)).toBeLessThan(60);
  });
  it('rememberMe: false sets no Max-Age (the dont_remember case stays a session cookie) [red if: the plugin adds a Max-Age to it]', async () => {
    const u = e.seedUser();
    const res = await e.handle(post('/sign-in/email', { email: u.email, password: PW, rememberMe: false }));
    const c = sessionCookie(res);
    expect(c).toBeDefined();
    expect(maxAge(c)).toBeNull();
  });
  it('no Set-Cookie is added on /get-session or /sign-in/magic-link (no newSession) [red if: the plugin handler does not no-op]', async () => {
    const u = e.seedUser();
    const { cookie } = await e.signIn(u.email);
    const gs = await e.auth.handler(get('/get-session', cookie));
    expect(gs.headers.getSetCookie().filter((c) => /Max-Age=2592/.test(c))).toEqual([]);
    const ml = await e.handle(post('/sign-in/magic-link', { email: u.email }));
    expect(ml.headers.getSetCookie().filter((c) => /session_token/.test(c))).toEqual([]);
  });
});

describe('C8 the day tests (the row is the control)', () => {
  // POLY-169 I2: the idle bound is one day; a request with 23 h or less left moves it to now + 24 h.
  it('a web request on day 6 (enter_session) with 12 h left slides expires_at to a day ahead, and a page on day 8 enters with no new cookie [red if: the web path does not slide to one day, or re-issues a cookie]', async () => {
    const u = e.seedUser();
    const { res } = await e.signIn(u.email);
    const h = handleOf(res)!;
    age(e, u.id, { createdDaysAgo: 6, expiresInDays: 0.5, updatedDaysAgo: 1 });
    await e.dbm.withSession(h, async () => 1);
    expect(expiresInDays(e, u.id)).toBeGreaterThan(0.99);
    expect(expiresInDays(e, u.id)).toBeLessThanOrEqual(1);
    age(e, u.id, { createdDaysAgo: 8, updatedDaysAgo: 1 });
    await e.dbm.withSession(h, async () => 1); // a page on day 8: still live, and web has no cookie to set
  });
  it('with no request after day 0, the day-8 page is refused by handle, and the next /api/auth request deletes the row [red if: the idle bound is not enforced through both doors]', async () => {
    const u = e.seedUser();
    const { cookie, res } = await e.signIn(u.email);
    age(e, u.id, { createdDaysAgo: 8, expiresInDays: -1 });
    await expect(e.dbm.withSession(handleOf(res)!, async () => 1)).rejects.toBeInstanceOf(e.dbm.NoLiveSession);
    expect((await e.handle(get('/list-accounts', cookie))).status).toBe(401);
    expect(sessionRows(e, u.id)).toBe(0);
  });
  it('a fresh row\'s Max-Age counts from its own created_at (the true first-verify rotation value is UNMEASURED; the ruling asks the build to record it) [red if: Max-Age is not cap-relative]', async () => {
    const u = e.seedUser();
    const { cookie } = await e.signIn(u.email);
    age(e, u.id, { createdDaysAgo: 10, expiresInDays: 1 });
    const r = await e.handle(post('/sign-out', {}, cookie));
    expect(r.status).toBeLessThan(500);
    const fresh = await e.signIn(u.email);
    const created = Number(must(`SELECT extract(epoch FROM (created_at + interval '30 days' - now())) FROM public.session WHERE user_id = '${u.id}' ORDER BY created_at DESC LIMIT 1`, e.db).rows[0]![0]);
    expect(Math.abs(maxAge(sessionCookie(fresh.res))! - created)).toBeLessThan(60);
  });
});

// POLY-169 I2, I5(a) (seceng conditions §5): BetterAuth's side of the idle clock, through the real handler's session read.
describe("POLY-169 I2: an /api/auth request slides the session once 23 hours or less remain", () => {
  const row = (uid: string) => must(`SELECT xmin::text, expires_at::text, extract(epoch FROM (expires_at - now()))::float8::text FROM public.session WHERE user_id = '${uid}'`, e.db).rows[0]!;
  /** A real sign-in, then the row as it would be with `left` of its day remaining. */
  async function aged(left: string) {
    const u = e.seedUser();
    const { cookie } = await e.signIn(u.email);
    must(`UPDATE public.session SET created_at = now() - interval '2 days', updated_at = now() - (interval '24 hours' - interval '${left}') WHERE user_id = '${u.id}'`, e.db);
    must(`UPDATE public.session SET expires_at = now() + interval '${left}' WHERE user_id = '${u.id}'`, e.db);
    return { ...u, cookie };
  }
  it('I2 [red]: with 23 h 30 m left (used 30 minutes ago) a request writes nothing [red if: updateAge is not one hour, or every request writes]', async () => {
    const u = await aged('23 hours 30 minutes');
    const before = row(u.id).slice(0, 2);
    expect((await e.handle(get('/list-accounts', u.cookie))).status).toBe(200);
    expect(row(u.id).slice(0, 2)).toEqual(before);
  });
  it('I2 [red]: with 22 h 59 m left a request moves expires_at to now + 24 h [red if: BetterAuth does not refresh after an hour, or writes another length]', async () => {
    const u = await aged('22 hours 59 minutes');
    expect((await e.handle(get('/list-accounts', u.cookie))).status).toBe(200);
    const seconds = Number(row(u.id)[2]);
    expect(seconds).toBeGreaterThan(86400 - 60);
    expect(seconds).toBeLessThanOrEqual(86400 + 1);
  });
  it('I5(a) pin: a session whose expires_at has passed is 401 on /api/auth [red if: BetterAuth serves an expired row]', async () => {
    const u = await aged('1 hour');
    must(`UPDATE public.session SET expires_at = now() - interval '1 second' WHERE user_id = '${u.id}'`, e.db);
    expect((await e.handle(get('/list-accounts', u.cookie))).status).toBe(401);
  });
});

describe('C7 the cap\'s clearing cookie', () => {
  it('carries the Path, Secure, SameSite and HttpOnly BetterAuth set it with, never a literal Path=/; the real authOptions set it at /api/auth [red if: handler.ts hardcodes Path=/ or authOptions leaves the default path]', async () => {
    const auth = await e.mk(); // R8: authOptions itself fixes the prefix and Path=/api/auth, nothing is patched in here
    const u = e.seedUser();
    const { cookie, res } = await e.signIn(u.email, auth);
    const set = sessionCookie(res)!;
    expect(set).toMatch(/Path=\/api\/auth/i);
    age(e, u.id, { createdDaysAgo: 31, expiresInDays: 3 });
    const out = await e.handle(get('/list-accounts', cookie), auth);
    const clear = out.headers.getSetCookie().find((c) => /session_token=;|session_token=($|;)/.test(c) || /max-age=0/i.test(c));
    expect(clear, 'the capped request must clear the cookie').toBeDefined();
    expect(clear).toMatch(/Path=\/api\/auth/i);
    expect(clear).not.toMatch(/Path=\/(;|$)/i);
    for (const attr of ['Secure', 'HttpOnly', 'SameSite']) if (new RegExp(attr, 'i').test(set)) expect(clear, attr).toMatch(new RegExp(attr, 'i'));
    expect(sessionRows(e, u.id)).toBe(0);
  });
});
void jar;
