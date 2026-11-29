// POLY-170 (ruling R2, R3, R4.2; seceng H3, H7-H12, H15). The cap on concurrent scrypt runs, through handleAuthRequest with
// AuthInput.hashLimiter injected. The limiter's own rules are in packages/auth/src/hash-limit.test.ts. The inner hash and verify are
// a slow stand-in: no scrypt runs under the instances built here. Titles end with [red if: <mutation>].
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PW, boot, post, teardown, type Env } from './helpers/auth';

vi.mock('../../packages/tenancy/src/index.ts', async (o) => (await import('./helpers/auth')).claimFactory(o as any));

let e: Env;
beforeAll(async () => { e = await boot(); });
afterAll(() => teardown(e));

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export const BUSY_BODY = '{"code":"AUTH_BUSY","message":"AUTH_BUSY"}';
export const BUSY_HEADERS: [string, string][] = [['cache-control', 'no-store'], ['content-type', 'application/json'], ['retry-after', '2']];

/** The slow stand-in. `peak` is the most runs open at once; PW is the one password that verifies. */
function standIn(ms = 150) {
  const s = { active: 0, peak: 0, runs: 0, ms };
  const slow = async <T>(value: T): Promise<T> => {
    s.runs++;
    s.peak = Math.max(s.peak, ++s.active);
    try {
      await sleep(s.ms);
      return value;
    } finally {
      s.active--;
    }
  };
  return Object.assign(s, {
    hash: (pw: string) => slow(`qa-stand-in:${pw}`),
    verify: (a: { hash: string; password: string }) => slow(a.password === PW),
  });
}

/** An instance with its own limiter. The rate limiter is off, so only the hash limit refuses. */
async function limited(o: Record<string, unknown> = {}, ms = 150) {
  const s = standIn(ms);
  const lines: { event: string; fields: Record<string, unknown> }[] = [];
  const limiter = e.A.createHashLimiter({ hash: s.hash, verify: s.verify, log: (event: string, fields: Record<string, unknown>) => void lines.push({ event, fields }), ...o });
  const auth = await e.A.createAuth({ ...e.optionsOf('real-domain', { hashLimiter: limiter }), rateLimit: { enabled: false } });
  await auth.$context;
  return { s, limiter, auth, lines };
}

const from = (ip: string) => ({ 'x-forwarded-for': ip });
const signInFrom = (ip: string, email: string, password = PW) => post('/sign-in/email', { email, password }, '', from(ip));
const read = async (r: Response) => ({ status: r.status, headers: [...r.headers].sort(), cookies: r.headers.getSetCookie(), body: await r.text() });
type Read = Awaited<ReturnType<typeof read>>;
/** H8, H9: the whole answer, byte for byte. */
const expectBusyAnswer = (r: Read, label = '') => expect(r, label).toEqual({ status: 503, headers: BUSY_HEADERS, cookies: [], body: BUSY_BODY });

describe('POLY-170 a burst on /sign-in/email is capped', () => {
  it('12 at once from 12 addresses: some get the AUTH_BUSY 503, at most 2 runs at once, the rest answer 401, and no ticket stays held; a sign-in then answers 200  [red if: no cap, no 503, or a ticket leaks]', async () => {
    const { s, limiter, auth } = await limited();
    const users = Array.from({ length: 6 }, () => e.seedUser());
    const answers = await Promise.all(
      Array.from({ length: 12 }, async (_, i) => read(await e.handle(signInFrom(`192.0.2.${i + 1}`, i % 2 ? users[i >> 1]!.email : `nobody-${i}@qa.test`, 'a wrong password entirely'), auth))),
    );
    const busy = answers.filter((a) => a.status === 503);
    const rest = answers.filter((a) => a.status !== 503);
    expect(busy.length, `statuses ${answers.map((a) => a.status).join()}`).toBeGreaterThanOrEqual(1);
    for (const b of busy) expectBusyAnswer(b);
    expect(rest.map((a) => a.status)).toEqual(rest.map(() => 401));
    expect(rest.length, 'admitted requests: cap + queue').toBeGreaterThanOrEqual(6);
    expect(s.peak).toBe(2);
    expect(s.runs, 'a refused request ran no hash').toBe(rest.length);
    expect(limiter.stats()).toEqual({ tickets: 0, running: 0, waiting: 0 });
    // the positive case: with the burst over, a correct sign-in answers 200
    const u = e.seedUser();
    const ok = await e.handle(signInFrom('192.0.2.200', u.email), auth);
    expect(ok.status).toBe(200);
    expect(ok.headers.getSetCookie().join()).toMatch(/session_token/);
    expect(limiter.stats()).toEqual({ tickets: 0, running: 0, waiting: 0 });
  });
});
