// POLY-88 (ruling @ f353842c R8 and addendum A2 item 2; seceng O12, F3; SECURITY R-24). One 10 s deadline per provider callback, over every
// provider call, the library's token exchange included. The stand-ins hang and honour the signal they are given. HARNESS RULE: installIdp()
// runs before boot(), so the wrapper createAuth installs wraps the stand-in. The hanging flows run concurrently, so the file costs one deadline.
// Titles end with [red if: <mutation>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { boot, teardown, type Env } from './helpers/auth';
import { hasSessionCookie } from './helpers/auth-service';
import { seedInvitation, seedOwnerEntity } from './helpers/invitation';
import { NEW_USER_TARGET, authCounts, callback, codeFor, installIdp, loc, providerAuth, setCookies, start, stateRow, tokensOf, userIds, type Identity, type Provider } from './helpers/providers';

const idp = installIdp();
let e: Env;
let auth: any;
beforeAll(async () => {
  e = await boot();
  auth = await providerAuth(e);
});
afterAll(() => teardown(e));

const stamp = () => `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const mail = (tag: string) => `${tag}-${stamp()}@qa.test`;
const invite = (email: string) => { const o = seedOwnerEntity(e.db); return seedInvitation({ db: e.db, email, role: 'viewer', entityId: o.entityId, as: o.ownerId }); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const poolSnap = () => { const p: any = e.dba.authPool(); return { total: p.totalCount as number, idle: p.idleCount as number, waiting: p.waitingCount as number }; };

/** One flow whose provider call hangs: how long the callback took and what it answered. */
async function hung(p: Provider, hang: NonNullable<Identity['hang']>, withCode: boolean, a: any = auth) {
  const email = mail(`hang-${p}-${hang}`);
  const token = withCode ? invite(email) : undefined;
  const s = await start(e, a, p, { token });
  const t0 = Date.now();
  const res = await callback(e, a, p, s.state, s.cookie, { email, hang });
  return { ms: Date.now() - t0, res, email, token, state: s.state, p, withCode, label: `${p} ${hang}` };
}

describe('O12: a provider that never answers ends in `timeout` within the deadline', () => {
  it('the token exchange, /user and /user/emails, headers never sent or a body never ended: each answers timeout after 9 to 11 s, writes nothing, and gives the pool connection back; a call outside any callback is untouched meanwhile  [red if: the deadline misses the token exchange, covers only the response headers, or the wrapper signals every fetch]', async () => {
    const before = authCounts(e.db);
    const matrix: [Provider, NonNullable<Identity['hang']>][] = [
      ['google', 'token'], ['google', 'token-body'], ['github', 'token'], ['github', 'token-body'], ['github', 'user'], ['github', 'user-body'], ['github', 'emails'], ['github', 'emails-body'],
    ];
    const outside = (async () => {
      await sleep(3000); // the callbacks above are now inside their deadline scopes
      idp.calls.length = 0;
      const i = { email: 'outside@qa.test' };
      const r = await fetch('https://api.github.com/user', { headers: { authorization: `Bearer ${tokensOf(i).access}` } });
      return { status: r.status, call: idp.calls.find((c) => c.url === 'https://api.github.com/user') };
    })();
    const runs = await Promise.all(matrix.map(([p, h], n) => hung(p, h, n % 2 === 1)));
    const o = await outside;
    expect(o.status).toBe(200);
    expect(o.call?.signal, 'a fetch outside a callback gets no signal').toBe(false);
    for (const r of runs) {
      expect(r.ms, `${r.label}: took ${r.ms} ms`).toBeGreaterThanOrEqual(9000);
      expect(r.ms, `${r.label}: took ${r.ms} ms`).toBeLessThanOrEqual(11_000);
      expect([r.res.status, r.res.headers.get('location')], r.label).toEqual([302, r.withCode ? loc.signUpError(r.p, 'timeout') : loc.loginError(r.p, 'timeout')]);
      expect(await r.res.clone().text()).toBe('');
      expect(setCookies(r.res)).toEqual([]);
      expect(userIds(e.db, r.email), r.label).toEqual([]);
      expect(stateRow(e.db, r.state), `${r.label}: the state row is deleted`).toBeNull();
    }
    const after = authCounts(e.db);
    // users, entities, memberships and sessions grow here only by the invitations' own fixtures; the hung addresses have no user (above), so no session of theirs
    expect([after.accounts, after.claimed, after.outbox], 'no account, claim or mail').toEqual([before.accounts, before.claimed, before.outbox]);
    const pool = poolSnap();
    expect([pool.idle, pool.waiting], 'every auth pool connection is back').toEqual([pool.total, 0]);
  });
  it('control: the same stand-in with nothing hanging signs up at once  [red if: the deadline fires on a healthy flow]', async () => {
    const email = mail('quick');
    const token = invite(email);
    const s = await start(e, auth, 'github', { token });
    const t0 = Date.now();
    const res = await callback(e, auth, 'github', s.state, s.cookie, { email });
    expect(Date.now() - t0).toBeLessThan(5000);
    expect([res.status, res.headers.get('location'), hasSessionCookie(res)]).toEqual([302, NEW_USER_TARGET, true]);
  });
});

describe('A2 item 2: the wrapper', () => {
  /** An instance whose sign-up hook first makes one provider call of its own, inside the callback's scope. */
  const withInnerCall = (inner: () => Promise<void>) => providerAuth(e, (o) => ({
    ...o,
    databaseHooks: { ...o.databaseHooks, user: { ...o.databaseHooks.user, create: { ...o.databaseHooks.user.create, before: async (data: any, ctx: any) => { await inner(); return o.databaseHooks.user.create.before(data, ctx); } } } },
  }));
  const hangingExchange = () => new URLSearchParams({ code: codeFor({ email: 'inner@qa.test', hang: 'token' }) });
  const timed = async (call: () => Promise<unknown>) => { const t0 = Date.now(); const err = await call().then(() => null, (x) => x as Error); return { ms: Date.now() - t0, err }; };
  for (const shape of ['init.signal', 'a Request\'s own signal'] as const)
    it(`inside a callback, a call that carries ${shape} which never aborts is still ended by the deadline  [red if: the wrapper does not compose its signal into ${shape}]`, async () => {
      let got: Awaited<ReturnType<typeof timed>> | undefined;
      const a = await withInnerCall(async () => {
        const url = 'https://oauth2.googleapis.com/token';
        const signal = new AbortController().signal;
        got = await timed(() => (shape === 'init.signal'
          ? fetch(url, { method: 'POST', body: hangingExchange(), signal })
          : fetch(new Request(url, { method: 'POST', body: hangingExchange(), signal }))));
        if (got.err) throw got.err;
      });
      const email = mail('inner');
      const s = await start(e, a, 'google', { token: invite(email) });
      const res = await callback(e, a, 'google', s.state, s.cookie, { email });
      expect(got?.err, 'the inner call was rejected').toBeTruthy();
      expect(got!.ms).toBeLessThanOrEqual(11_000);
      expect(res.headers.get('location')).toBe(loc.signUpError('google', 'timeout'));
    });
  it('inside a callback, a call\'s own signal still aborts it early  [red if: the wrapper replaces the caller\'s signal with its own]', async () => {
    let got: Awaited<ReturnType<typeof timed>> | undefined;
    const a = await withInnerCall(async () => {
      got = await timed(() => fetch(new Request('https://oauth2.googleapis.com/token', { method: 'POST', body: hangingExchange(), signal: AbortSignal.timeout(300) })));
    });
    const email = mail('early');
    const s = await start(e, a, 'google', { token: invite(email) });
    await callback(e, a, 'google', s.state, s.cookie, { email });
    expect(got?.err).toBeTruthy();
    expect(got!.ms, 'the 300 ms signal ended it, not the 10 s deadline (POLY-187 row 14: 303 ms measured, 16x)').toBeLessThan(5000);
  });
  it('it is installed once: a second install throws  [red if: installProviderDeadline wraps the wrapper]', async () => {
    const m: any = await import('../../packages/auth/src/provider-deadline.ts');
    expect(() => m.installProviderDeadline()).toThrow(/once|already|installed/i);
  });
});
