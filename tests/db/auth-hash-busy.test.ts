// POLY-170 (ruling R2, R3, R4.2; seceng H3, H7-H12, H15). The cap on concurrent scrypt runs, through handleAuthRequest with
// AuthInput.hashLimiter injected, on the real database. The limiter's own rules are in packages/auth/src/hash-limit.test.ts. The inner
// hash and verify are a slow stand-in (PW is the one password that verifies): no scrypt runs under the instances built here.
// Titles end with [red if: <mutation>].
import { randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { closeServer, listen, listener } from '../../apps/auth/src/http.ts';
import { dbEnv } from './helpers/api';
import { BASE, PW, boot, post, get, teardown, type Env } from './helpers/auth';
import { capture } from './helpers/auth-service';
import { sessionWithHandle } from './helpers/handle';
import { claimedBy, inviteRow, seedInvitation, seedOwnerEntity } from './helpers/invitation';
import { factor, recordRows, wrongTotp } from './helpers/lock';
import { fragmentTokenIn, freshCookie, lastTo, memMailer, sentCount, type Mem } from './helpers/mail';
import { totp } from './helpers/second-step';
import { must } from './helpers/sql';

vi.mock('../../packages/tenancy/src/index.ts', async (o) => (await import('./helpers/auth')).claimFactory(o as any));

let e: Env;
let mm: Mem;
beforeAll(async () => { e = await boot(); mm = memMailer(); });
afterAll(() => teardown(e));

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const until = async (cond: () => boolean, what: string, ms = 3000) => {
  for (let t = 0; t < ms; t += 10) { if (cond()) return; await sleep(10); }
  throw new Error(`qa: timed out waiting for ${what}`);
};
const BUSY_BODY = '{"code":"AUTH_BUSY","message":"AUTH_BUSY"}';
const BUSY_HEADERS: [string, string][] = [['cache-control', 'no-store'], ['content-type', 'application/json'], ['retry-after', '2']];
const WRONG = 'a wrong password entirely';
const NEXT = 'a brand new long password 7';

/** The slow stand-in. `peak` is the most runs open at once. A password starting 'qa-occupy' stays open until `free()`. */
function standIn(ms: number) {
  let free!: () => void;
  const s = { active: 0, peak: 0, runs: 0, ms, gate: new Promise<void>((r) => (free = r)), free: () => { free(); s.gate = new Promise<void>((r) => (free = r)); } };
  const slow = async <T>(password: string, value: T): Promise<T> => {
    s.runs++;
    s.peak = Math.max(s.peak, ++s.active);
    try {
      await (password.startsWith('qa-occupy') ? s.gate : sleep(s.ms));
      return value;
    } finally {
      s.active--;
    }
  };
  return Object.assign(s, {
    hash: (pw: string) => slow(pw, `qa-stand-in:${pw}`),
    verify: (a: { hash: string; password: string }) => slow(a.password, a.password === PW),
  });
}

/** An instance with its own limiter and a recording mailer. The rate limiter is off, so only the hash limit refuses. */
async function limited(o: Record<string, unknown> = {}, ms = 50) {
  const s = standIn(ms);
  const lines: { event: string; fields: Record<string, unknown> }[] = [];
  const limiter = e.A.createHashLimiter({ hash: s.hash, verify: s.verify, log: (event: string, fields: Record<string, unknown>) => void lines.push({ event, fields }), ...o });
  const auth = await e.A.createAuth({ ...e.optionsOf('real-domain', { mailer: mm, hashLimiter: limiter }), rateLimit: { enabled: false } });
  await auth.$context;
  const unadmitted = () => lines.filter((l) => l.event === 'auth.hash_unadmitted');
  return { s, limiter, auth, lines, unadmitted };
}
type Limited = Awaited<ReturnType<typeof limited>>;
const IDLE = { tickets: 0, running: 0, waiting: 0 };

/** Holds both run slots (2 of the 6 tickets) until the returned function is called. */
function occupy({ limiter, s }: Limited): () => Promise<void> {
  const tickets = [limiter.admit('qa-occupy-1'), limiter.admit('qa-occupy-2')];
  const runs = tickets.map((t: any, i: number) => limiter.withTicket(t, () => limiter.hash(`qa-occupy-${i}`)));
  return async () => {
    s.free();
    await Promise.all(runs);
    for (const t of tickets) t.release();
  };
}
/** Takes all six tickets, so step 1 refuses. */
function fill({ limiter }: Limited): () => void {
  const tickets = Array.from({ length: 6 }, (_, i) => limiter.admit(`qa-full-${i}`));
  expect(tickets.filter((t: unknown) => !t), 'six tickets').toEqual([]);
  return () => tickets.forEach((t: any) => t.release());
}

let ipN = 0;
const nextIp = () => `198.51.${Math.floor(++ipN / 250)}.${(ipN % 250) + 1}`;
const from = (ip: string) => ({ 'x-forwarded-for': ip });
const send = (l: Limited, path: string, body: unknown, cookie = '', ip = nextIp()) => e.handle(post(path, body, cookie, from(ip)), l.auth);
const signInReq = (email: string, ip: string, password = WRONG) => post('/sign-in/email', { email, password }, '', from(ip));
const read = async (r: Response) => ({ status: r.status, headers: [...r.headers].sort(), cookies: r.headers.getSetCookie(), body: await r.text() });
type Read = Awaited<ReturnType<typeof read>>;
/** H8, H9: the whole answer, byte for byte. Nothing else, so no cookie and no internal header. */
const expectBusyAnswer = (r: Read, label = '') => expect(r, label).toEqual({ status: 503, headers: BUSY_HEADERS, cookies: [], body: BUSY_BODY });
const isBusy = (r: Read) => r.status === 503;

const hashOf = (uid: string) => must(`SELECT password FROM public.account WHERE user_id = '${uid}' AND provider_id = 'credential'`, e.db).rows[0]![0]!;
const sessionsOf = (uid: string) => e.count(`SELECT 1 FROM public.session WHERE user_id = '${uid}'`);
const cookieOf = async (email: string) => {
  const { cookie, res } = await e.signIn(email); // the default instance: the real hash, one at a time
  expect(res.status, 'fixture sign-in').toBe(200);
  return cookie;
};
const invited = () => {
  const email = `busy-${randomUUID().slice(0, 12)}@qa.test`;
  const o = seedOwnerEntity(e.db);
  return { email, token: seedInvitation({ db: e.db, email, role: 'viewer', entityId: o.entityId, as: o.ownerId }) };
};
async function resetToken(l: Limited) {
  const u = e.seedUser();
  const n = mm.sent.length;
  expect((await send(l, '/request-password-reset', { email: u.email })).status).toBe(200);
  expect(await sentCount(mm, n + 1)).toBe(true);
  await until(() => !!lastTo(mm, u.email), 'the reset mail');
  return { u, token: fragmentTokenIn(lastTo(mm, u.email)!) };
}
/** A user with a second step on record, and a session with a fresh step-up stamp. The factor row is a fixture: no TOTP is checked here. */
async function stepUpUser(l: Limited) {
  const u = e.seedUser();
  must(`BEGIN; INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s', 'b', '${u.id}', true); UPDATE public."user" SET two_factor_enabled = true WHERE id = '${u.id}'; COMMIT;`, e.db);
  return { u, cookie: (await freshCookie(e, l.auth, u.id)).cookie };
}

/**
 * One row per marked route (seceng table A). `prepare` makes one independent request; `status` is the answer of a request that reached
 * the hash. A wrong password is sent where the right one would change the account, so the answer is the route's own refusal.
 */
type Row = { name: string; status: number; prepare(l: Limited): Promise<(ip: string) => Request> };
const at = (path: string, body: unknown, cookie = '') => (ip: string) => post(path, body, cookie, from(ip));
const ROWS: Row[] = [
  { name: '/sign-in/email, known email', status: 401, prepare: async () => at('/sign-in/email', { email: e.seedUser().email, password: WRONG }) },
  { name: '/sign-in/email, unknown email', status: 401, prepare: async () => at('/sign-in/email', { email: `nobody-${randomUUID().slice(0, 8)}@qa.test`, password: WRONG }) },
  { name: '/sign-in/email, an account with no password', status: 401, prepare: async () => at('/sign-in/email', { email: e.seedUser({ password: false }).email, password: WRONG }) },
  { name: '/sign-up/email, with a live invitation', status: 200, prepare: async () => { const i = invited(); return at('/sign-up/email', { email: i.email, password: PW, name: 'Busy', invitationToken: i.token }); } },
  { name: '/reset-password, with a live token', status: 200, prepare: async (l) => at('/reset-password', { token: (await resetToken(l)).token, newPassword: NEXT }) },
  { name: '/change-password (two runs a request)', status: 200, prepare: async () => { const cookie = await cookieOf(e.seedUser().email); return at('/change-password', { currentPassword: PW, newPassword: NEXT, revokeOtherSessions: true }, cookie); } },
  { name: '/two-factor/disable', status: 400, prepare: async (l) => at('/two-factor/disable', { password: WRONG }, (await stepUpUser(l)).cookie) },
  { name: '/two-factor/enable', status: 400, prepare: async (l) => at('/two-factor/enable', { password: WRONG }, (await stepUpUser(l)).cookie) },
  { name: '/two-factor/generate-backup-codes', status: 400, prepare: async (l) => at('/two-factor/generate-backup-codes', { password: WRONG }, (await stepUpUser(l)).cookie) },
  { name: '/second-step/reauth', status: 403, prepare: async (l) => at('/second-step/reauth', { challengeId: randomUUID(), password: WRONG, code: '000000' }, (await stepUpUser(l)).cookie) },
  { name: '/second-step/send-code (the email anchor)', status: 403, prepare: async () => at('/second-step/send-code', { password: WRONG }, await cookieOf(e.seedUser().email)) },
];

describe('H3: 12 requests at once on each path that hashes', () => {
  for (const row of ROWS)
    it(`${row.name}: never more than 2 runs at once; 6 are answered by the route and 6 by the AUTH_BUSY 503; no ticket stays held  [red if: this path's hash or verify does not go through the cap, the cap is raised, or a ticket leaks]`, async () => {
      const l = await limited();
      const made: ((ip: string) => Request)[] = [];
      for (let i = 0; i < 12; i++) made.push(await row.prepare(l));
      l.s.peak = l.s.runs = 0;
      const answers = await Promise.all(made.map(async (m) => read(await e.handle(m(nextIp()), l.auth))));
      const rest = answers.filter((a) => !isBusy(a));
      for (const b of answers.filter(isBusy)) expectBusyAnswer(b);
      expect(rest.map((a) => a.status), rest.map((a) => a.body).join(' | ')).toEqual(Array(6).fill(row.status));
      expect(l.s.peak).toBe(2);
      expect(l.s.runs, 'each admitted request reached the hash').toBeGreaterThanOrEqual(6);
      expect(l.unadmitted(), 'every run had a ticket').toEqual([]);
      expect(l.limiter.stats()).toEqual(IDLE);
    });
});

describe('R2 step 1: with no ticket free, the answer comes before any session lookup or transaction', () => {
  it('the rows above are exactly the routes marked hashes: true  [red if: a route is marked with no row here, or a row loses its mark]', () => {
    const marked = Object.entries(e.A.AUTH_ROUTES as Record<string, { hashes?: true }>).filter(([, r]) => r.hashes).map(([p]) => p);
    expect(marked.sort()).toEqual([...new Set(ROWS.map((r) => r.name.split(/[ ,]/)[0]!))].sort());
  });
  for (const row of ROWS)
    it(`${row.name}: all tickets held: the AUTH_BUSY 503, no pool client taken and no run; freed, the same request reaches the hash with a ticket of its own  [red if: the ticket is taken after getSession or inside the transaction, the route is unmarked, or the refusal spends what the request carries]`, async () => {
      const l = await limited();
      const make = await row.prepare(l);
      const pool = e.dba.authPool();
      let taken = 0;
      const count = () => void taken++;
      pool.on('acquire', count);
      try {
        const release = fill(l);
        l.s.runs = 0;
        const ip = nextIp();
        expectBusyAnswer(await read(await e.handle(make(ip), l.auth)));
        expect(taken, 'pool clients taken by a refused request').toBe(0);
        expect(l.s.runs).toBe(0);
        release();
        const after = await read(await e.handle(make(ip), l.auth));
        expect(after.status, after.body).toBe(row.status);
        expect(taken, 'the positive case takes a client, so the count above can see one').toBeGreaterThan(0);
        expect(l.s.runs).toBeGreaterThanOrEqual(1);
        expect(l.unadmitted()).toEqual([]);
        expect(l.limiter.stats()).toEqual(IDLE);
      } finally {
        pool.off('acquire', count);
      }
    });
  it('a route that does not hash is answered with every ticket held  [red if: the limit is put in front of every route]', async () => {
    const l = await limited();
    const cookie = await cookieOf(e.seedUser().email);
    const release = fill(l);
    expect((await e.handle(get('/ok'), l.auth)).status).toBe(200);
    expect((await e.handle(get('/list-accounts', cookie), l.auth)).status).toBe(200);
    release();
  });
});

describe('H15: one client address holds at most 2 of the 6 tickets', () => {
  const burst = async (headers: (i: number) => Record<string, string>, other: string) => {
    const l = await limited({}, 200);
    const u = e.seedUser();
    const mine = [0, 1, 2].map((i) => e.handle(post('/sign-in/email', { email: u.email, password: WRONG }, '', headers(i)), l.auth).then(read));
    const theirs = e.handle(signInReq(u.email, other), l.auth).then(read);
    const [a, b] = [await Promise.all(mine), await theirs];
    expect(l.limiter.stats()).toEqual(IDLE);
    return { l, mine: a, theirs: b };
  };
  const expectShare = ({ mine, theirs }: { mine: Read[]; theirs: Read }) => {
    expect(mine.map((r) => r.status).sort()).toEqual([401, 401, 503]);
    expectBusyAnswer(mine.find(isBusy)!);
    expect(theirs.status, 'another address is admitted in the same moment').toBe(401);
  };
  it('IPv4: a third request from one address is refused while another address is admitted; afterwards that address is admitted again  [red if: no per-address share, or one shared bucket]', async () => {
    const r = await burst(() => from('203.0.113.7'), '203.0.113.8');
    expectShare(r);
    const again = await e.handle(signInReq(e.seedUser().email, '203.0.113.7'), r.l.auth);
    expect(again.status).toBe(401);
  });
  it('IPv6: three addresses of one /64 share the 2 places; an address in another /64 does not  [red if: IPv6 is keyed by the full address, so one /64 fills the queue]', async () => {
    expectShare(await burst((i) => from(`2001:db8:1:2::${i + 1}`), '2001:db8:1:3::1'));
  });
  it('with no address (requireClientIp off), the requests share one bucket of 2  [red if: each unresolved request gets its own bucket]', async () => {
    expectShare(await burst(() => ({}), '203.0.113.9'));
  });
});

describe('H7: the wait in front of the pool is bounded', () => {
  it('cap + queue + AUTH_POOL_MAX (16) parallel sign-ins with 1.5 s runs: 4 are served, 12 get AUTH_BUSY, no refusal comes later than the 2 s wait, and /ok and a session read answer throughout  [red if: a request waits for a pool client with no ticket, the deadline is gone, or the admitted requests take every client]', async () => {
    const l = await limited({}, 1500);
    const cookie = await cookieOf(e.seedUser().email);
    const users = Array.from({ length: 16 }, () => e.seedUser());
    const t0 = Date.now();
    const timed = async (p: Promise<Response>) => { const r = await read(await p); return { ...r, ms: Date.now() - t0 }; };
    const burst = users.map((u) => timed(e.handle(signInReq(u.email, nextIp()), l.auth)));
    const probes: { path: string; status: number; took: number }[] = [];
    for (const wait of [300, 1000, 800]) {
      await sleep(wait);
      for (const [path, c] of [['/ok', ''], ['/list-accounts', cookie]] as const) {
        const started = Date.now();
        const r = await e.handle(get(path, c), l.auth);
        probes.push({ path, status: r.status, took: Date.now() - started });
      }
    }
    const answers = await Promise.all(burst);
    expect(probes.filter((p) => p.status !== 200 || p.took > 700), JSON.stringify(probes)).toEqual([]);
    const busy = answers.filter(isBusy);
    expect([answers.filter((a) => a.status === 401).length, busy.length], answers.map((a) => `${a.status}@${a.ms}`).join()).toEqual([4, 12]);
    for (const { ms, ...b } of busy) {
      expectBusyAnswer(b);
      expect(ms, 'a refused request is answered by the 2 s wait').toBeLessThan(2800);
    }
    expect(busy.filter((b) => b.ms < 1000), '10 found no ticket and did not wait').toHaveLength(10);
    expect(busy.filter((b) => b.ms >= 1900), '2 waited the 2 s for a slot').toHaveLength(2);
    expect(l.s.peak).toBe(2);
    expect(l.s.runs).toBe(4);
    expect(l.limiter.stats()).toEqual(IDLE);
  });
  it('AUTH_POOL_MAX is 10, the sign-in service\'s pool is built with it, and cap + queue leaves 4 clients  [red if: the pool has no max, or the queue grows into the clients kept for session reads]', async () => {
    const startup: any = await import('../../packages/db/src/startup.ts');
    const limits: any = await import('../../packages/auth/src/hash-limit.ts');
    expect(startup.AUTH_POOL_MAX).toBe(10);
    expect(limits.HASH_CAP + limits.HASH_QUEUE).toBeLessThanOrEqual(startup.AUTH_POOL_MAX - 4);
    await e.dba.close();
    try {
      startup.configureAuthPool(dbEnv('poly_auth', e.db));
      expect(e.dba.authPool().options.max).toBe(startup.AUTH_POOL_MAX);
    } finally {
      await e.dba.close();
      e.dbm.configure({ app: dbEnv('poly_app', e.db), auth: dbEnv('poly_auth', e.db), worker: dbEnv('poly_worker', e.db), operator: dbEnv('poly_operator', e.db) });
    }
  });
});

describe('H8, H9: one busy answer, whichever step refuses and whoever asks', () => {
  it('step 1 and step 2, for a known and an unknown email, give the same status, headers and body bytes, and no cookie  [red if: step 2 lets the library render the error, the internal header leaves the process, or the answer depends on the account]', async () => {
    const l = await limited({ waitMs: 100 });
    const known = e.seedUser().email;
    const unknown = `nobody-${randomUUID().slice(0, 8)}@qa.test`;
    const release = fill(l);
    const step1 = await read(await e.handle(signInReq(known, nextIp(), PW), l.auth));
    release();
    const done = occupy(l);
    l.s.runs = 0;
    const step2: Read[] = [];
    for (const email of [known, unknown]) step2.push(await read(await e.handle(signInReq(email, nextIp(), PW), l.auth)));
    await done();
    expect(l.s.runs, 'a refused request ran nothing').toBe(0);
    for (const r of [step1, ...step2]) expectBusyAnswer(r);
    expect(step2[0]).toEqual(step1);
    expect(step2[1]).toEqual(step2[0]);
    expect(l.limiter.stats()).toEqual(IDLE);
  });
});

describe('H10: a busy answer writes and spends nothing', () => {
  /**
   * Refused at both steps: first with no ticket, then admitted and waiting past the deadline behind two held slots. On a route that
   * runs in a transaction, step 2's is rolled back, never committed: the rows alone cannot show it, because on today's paths the library
   * hashes before it writes, so a committed refusal would leave the same rows.
   */
  async function refusedAtBothSteps(l: Limited, attempt: () => Promise<Response>, untouched: () => void, inTransaction = true) {
    const release = fill(l);
    expectBusyAnswer(await read(await attempt()), 'step 1');
    untouched();
    release();
    const done = occupy(l);
    const { result, sql } = await capture(attempt);
    expectBusyAnswer(await read(result), 'step 2');
    if (inTransaction) {
      const ends = sql.filter((q) => /^\s*(commit|rollback)\s*;?\s*$/i.test(q)).map((q) => q.trim().replace(/;$/, '').toUpperCase());
      expect(ends, 'how the refused request\'s transaction ended').toEqual(['ROLLBACK']);
    }
    await done();
    untouched();
    expect(l.limiter.stats()).toEqual(IDLE);
  }
  it('sign-up: no user, the invitation stays unclaimed, and the same invitation then signs up  [red if: the claim commits before the refusal]', async () => {
    const l = await limited({ waitMs: 100 });
    const i = invited();
    const attempt = () => send(l, '/sign-up/email', { email: i.email, password: PW, name: 'Busy', invitationToken: i.token });
    await refusedAtBothSteps(l, attempt, () => {
      expect(e.count(`SELECT 1 FROM public."user" WHERE email = '${i.email}'`), 'no user').toBe(0);
      expect(inviteRow(e.db, i.token), 'invitation unclaimed').toEqual(['', '', '']);
    });
    expect((await attempt()).status).toBe(200);
    expect(claimedBy(e.db, i.token), 'the positive case: the invitation is claimed now').not.toBe('');
  });
  it('password reset: the token and the old password are left as they were, and the same token then resets  [red if: the token is consumed before the hash is refused]', async () => {
    const l = await limited({ waitMs: 100 });
    const { u, token } = await resetToken(l);
    const before = hashOf(u.id);
    const live = () => e.count('SELECT 1 FROM public.verification');
    const rows = live();
    const attempt = () => send(l, '/reset-password', { token, newPassword: NEXT });
    await refusedAtBothSteps(l, attempt, () => {
      expect(hashOf(u.id)).toBe(before);
      expect(live(), 'the reset token is not spent').toBe(rows);
    }, false); // /reset-password runs in no transaction of ours: the library's order alone keeps the token
    const ok = await attempt();
    expect(ok.status, await ok.clone().text()).toBe(200);
    expect(hashOf(u.id)).not.toBe(before);
    expect(live()).toBe(rows - 1);
  });
  it('change password: the hash and the other sessions stay, and the same request then succeeds  [red if: a session is revoked or a hash written before the refusal]', async () => {
    const l = await limited({ waitMs: 100 });
    const u = e.seedUser();
    const cookie = await cookieOf(u.email);
    await cookieOf(u.email);
    const before = hashOf(u.id);
    const attempt = () => send(l, '/change-password', { currentPassword: PW, newPassword: NEXT, revokeOtherSessions: true }, cookie);
    await refusedAtBothSteps(l, attempt, () => {
      expect(hashOf(u.id)).toBe(before);
      expect(sessionsOf(u.id)).toBe(2);
    });
    expect((await attempt()).status).toBe(200);
    expect(hashOf(u.id)).not.toBe(before);
    expect(sessionsOf(u.id)).toBe(1);
  });
  it('confirm it\'s you: a wrong code sent while busy counts no wrong attempt, the challenge stays and is then accepted; the same wrong code when free does count  [red if: the factor is checked or counted before the hash, or the challenge is spent]', async () => {
    const l = await limited({ waitMs: 100 });
    const f = await factor(e, []);
    const s = sessionWithHandle(e.db, f.u.id);
    const cookie = await e.cookieForToken(s.token, l.auth);
    const begun = await send(l, '/second-step/reauth/begin', { method: 'totp' }, cookie);
    expect(begun.status).toBe(200);
    const { challengeId } = (await begun.json()) as { challengeId: string };
    const count = () => must(`SELECT failed_verification_count FROM public.two_factor WHERE user_id = '${f.u.id}'`, e.db).rows[0]![0];
    const challenge = () => must(`SELECT * FROM app.step_up_challenge WHERE user_id = '${f.u.id}'`, e.db).rows;
    const stamp = () => must(`SELECT coalesce(recent_auth_at::text, 'NULL') FROM public.session WHERE id = '${s.id}'`, e.db).rows[0]![0];
    const wrong = wrongTotp(f.secret);
    const was = challenge();
    expect(was).toHaveLength(1);
    const attempt = () => send(l, '/second-step/reauth', { challengeId, password: PW, code: wrong }, cookie);
    await refusedAtBothSteps(l, attempt, () => {
      expect(count()).toBe('0');
      expect(challenge()).toEqual(was);
      expect(stamp()).toBe('NULL');
    });
    expect((await attempt()).status, 'free: the wrong code is refused as wrong').toBe(403);
    expect(count(), 'and counted: the zero above could have been one').toBe('1');
    const right = await send(l, '/second-step/reauth', { challengeId, password: PW, code: totp(f.secret, Date.now() + 30_000) }, cookie);
    expect(right.status, await right.clone().text()).toBe(200);
    expect(stamp()).not.toBe('NULL');
  });
  it('sign-in with the right password: no session, no cookie, no app.sign_in_record row; the same request then answers 200 and writes one of each  [red if: a busy sign-in commits anything, or is counted as a sign-in]', async () => {
    const l = await limited({ waitMs: 100 });
    const u = e.seedUser();
    const ip = nextIp();
    const attempt = () => e.handle(signInReq(u.email, ip, PW), l.auth);
    await refusedAtBothSteps(l, attempt, () => {
      expect(sessionsOf(u.id)).toBe(0);
      expect(recordRows(e.db, u.id)).toEqual([]);
    });
    expect((await attempt()).status).toBe(200);
    expect(sessionsOf(u.id)).toBe(1);
    expect(recordRows(e.db, u.id).length, 'the positive case: a sign-in does write a record').toBeGreaterThan(0);
  });
});

describe('H12: a short or listed password is refused without a run slot', () => {
  const CASES: [string, string][] = [['password1234', 'PASSWORD_TOO_COMMON'], ['123456789 ', 'PASSWORD_TOO_SHORT']];
  const SET: Record<string, (l: Limited, pw: string) => Promise<() => Promise<Response>>> = {
    '/change-password': async (l, pw) => { const cookie = await cookieOf(e.seedUser().email); return () => send(l, '/change-password', { currentPassword: PW, newPassword: pw, revokeOtherSessions: true }, cookie); },
    '/sign-up/email': async (l, pw) => { const i = invited(); return () => send(l, '/sign-up/email', { email: i.email, password: pw, name: 'P', invitationToken: i.token }); },
    '/reset-password': async (l, pw) => { const { token } = await resetToken(l); return () => send(l, '/reset-password', { token, newPassword: pw }); },
  };
  for (const [path, prepare] of Object.entries(SET))
    it(`${path}: with both slots held, a listed and a short password get their own 400 at once and start no run  [red if: the slot is taken before the length or list check]`, async () => {
      const l = await limited();
      for (const [pw, code] of CASES) {
        const attempt = await prepare(l, pw);
        const done = occupy(l);
        l.s.runs = 0;
        const t0 = Date.now();
        const r = await attempt();
        const took = Date.now() - t0;
        expect([r.status, ((await r.json()) as { code?: string }).code], pw).toEqual([400, code]);
        expect(took, 'no wait for a slot').toBeLessThan(1000);
        expect(l.s.runs).toBe(0);
        expect(l.limiter.stats(), 'its ticket is given back').toEqual({ tickets: 2, running: 2, waiting: 0 });
        await done();
      }
    });
});

describe('H11: through the service\'s own listener (apps/auth/src/http.ts)', () => {
  it('a client that disconnects while waiting gives up its place and ticket with no run; a client that stays is served when a slot frees  [red if: the Request carries no abort signal, so a gone client\'s hash still runs]', async () => {
    const l = await limited({ waitMs: 30_000 });
    const server = listener(BASE, (req: Request) => e.A.handleAuthRequest(req, l.auth), () => {});
    await listen(server, { host: '127.0.0.1', port: 0 });
    const { port } = server.address() as AddressInfo;
    const open = (email: string, ip: string) => {
      const body = JSON.stringify({ email, password: WRONG });
      const req = httpRequest({ host: '127.0.0.1', port, method: 'POST', path: '/api/auth/sign-in/email', headers: { origin: BASE, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'x-forwarded-for': ip } });
      const status = new Promise<number | 'gone'>((resolve) => {
        req.on('response', (res) => { res.resume(); resolve(res.statusCode!); });
        req.on('error', () => resolve('gone'));
        req.on('close', () => resolve('gone'));
      });
      req.end(body);
      return { req, status };
    };
    try {
      const done = occupy(l);
      l.s.runs = 0;
      const stays = open(e.seedUser().email, '192.0.2.10');
      await until(() => l.limiter.stats().waiting === 1, 'the first waiter');
      const leaves = open(e.seedUser().email, '192.0.2.11');
      await until(() => l.limiter.stats().waiting === 2, 'the second waiter');
      leaves.req.destroy();
      await until(() => l.limiter.stats().waiting === 1 && l.limiter.stats().tickets === 3, `the gone client's place and ticket (${JSON.stringify(l.limiter.stats())})`);
      await done();
      expect(await stays.status, 'the client that stayed').toBe(401);
      await sleep(200);
      expect(l.s.runs, 'one run: the client that stayed').toBe(1);
      expect(l.limiter.stats()).toEqual(IDLE);
    } finally {
      await closeServer(server);
    }
  });
});
