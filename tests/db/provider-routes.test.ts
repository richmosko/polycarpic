// POLY-88 (ruling @ f353842c R3, R7; seceng O3, O13, O17, B3, T3, T9). The closed body of /sign-in/social, redirect targets, the rate
// limits, and the password length on all three paths that set a password. Every refusal asserts its status and code, and has a positive twin.
// Titles end with [red if: <mutation>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PW, boot, post, teardown, type Env } from './helpers/auth';
import { claimedBy, inviteRow, seedInvitation, seedOwnerEntity } from './helpers/invitation';
import { memMailer, fragmentTokenIn, lastTo, sentCount, type Mem } from './helpers/mail';
import { must } from './helpers/sql';
import { PROVIDERS, installIdp, providerAuth, providerOptions, setCookies, start, stateRow, userIds } from './helpers/providers';

installIdp(); // before boot(): the R8 harness rule
let e: Env;
let auth: any;
let mm: Mem;
beforeAll(async () => {
  e = await boot();
  mm = memMailer();
  auth = await providerAuth(e, (o) => o, { mailer: mm });
});
afterAll(() => teardown(e));

const stamp = () => `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const mail = (tag: string) => `${tag}-${stamp()}@qa.test`;
const body = async (r: Response) => [r.status, await r.clone().json().catch(() => null)] as const;
const verifications = () => Number(must('SELECT count(*) FROM public.verification', e.db).rows[0]![0]);

describe('R3: /sign-in/social takes exactly {provider, invitationToken?}', () => {
  const refusedKeys: [string, unknown][] = [
    ['callbackURL', '/'], ['callbackURL', '/dashboard'], ['newUserCallbackURL', '/settings/second-step?setup=1'], ['errorCallbackURL', '/sign-in'],
    ['additionalData', { invitation: 'x' }], ['additionalData', {}], ['additionalParams', { login_hint: 'a@b.c' }], ['loginHint', 'a@b.c'], ['scopes', ['repo']],
    ['requestSignUp', true], ['disableRedirect', true], ['serverContext', { provider: 'google', invitation: 'a'.repeat(64) }], ['anythingElse', 1],
  ];
  for (const p of PROVIDERS)
    it(`${p}: every other key is 400 body_refused with no state row and no cookie; the bare body starts the flow  [red if: a client key reaches the state, the scopes or the redirect]`, async () => {
      for (const [k, v] of refusedKeys) {
        const n = verifications();
        const s = await start(e, auth, p, { body: { provider: p, [k]: v } });
        expect(await body(s.res), `${k}=${JSON.stringify(v)}`).toEqual([400, { code: 'body_refused', message: 'body_refused' }]);
        expect(setCookies(s.res)).toEqual([]);
        expect(verifications()).toBe(n);
      }
      const ok = await start(e, auth, p);
      expect(ok.res.status, await ok.res.clone().text()).toBe(200);
      expect(verifications()).toBeGreaterThan(0);
    });
  it('an idToken body keeps its own 400  [red if: the idToken branch signs in without state and PKCE]', async () => {
    const s = await start(e, auth, 'google', { body: { provider: 'google', idToken: { token: 'x' } } });
    expect(await body(s.res)).toEqual([400, { message: 'idToken sign-in is not available' }]);
  });
});

describe('O3: a redirect target is resolved against our origin, not read by its first characters', () => {
  // Architect @ 8ecadcf9: the value AND the value decoded once must both resolve to our origin, so /%09/ and /%2F/ are refused, and an undecodable value too.
  const offOrigin = ['//evil.example', '/\\evil.example', '/\t/evil.example', '/%09/evil.example', '/%2F/evil.example', 'https:evil.example', 'javascript:alert(1)', 'https://app.qa.test:8443/x', 'http://app.qa.test/x', '/\n/evil.example', '/%E0%A4%A'];
  it('each off-origin target, the tab and newline forms included, is 403 invalid_redirect on /sign-in/email (callbackURL) and /request-password-reset (redirectTo); a path and a URL on our origin pass  [red if: ourOrigin checks only the first two characters]', async () => {
    const u = e.seedUser();
    const send = (path: string, key: string, value: string) => e.handle(post(path, path === '/sign-in/email' ? { email: u.email, password: PW, [key]: value } : { email: u.email, [key]: value }), auth);
    for (const [path, key] of [['/sign-in/email', 'callbackURL'], ['/request-password-reset', 'redirectTo']] as const) {
      for (const value of offOrigin) expect(await body(await send(path, key, value)), `${path} ${JSON.stringify(value)}`).toEqual([403, { code: 'invalid_redirect', message: 'invalid_redirect' }]);
      for (const value of ['/dashboard?x=1', 'https://app.qa.test/dashboard', '/a%20b']) expect((await send(path, key, value)).status, `${path} control ${value}`).toBe(200);
    }
  });
  it('seceng: a double-encoded target is accepted, and is passed on as the same string, never decoded again  [red if: any layer decodes the target a second time]', async () => {
    const u = e.seedUser();
    const r = await e.handle(post('/sign-in/email', { email: u.email, password: PW, callbackURL: '/%252F/evil.example' }), auth);
    expect(r.status, await r.clone().text()).toBe(200);
    expect(((await r.clone().json()) as { url?: string }).url).toBe('/%252F/evil.example');
    const location = r.headers.get('location');
    if (location !== null) expect(location).toBe('/%252F/evil.example');
  });
});

describe('O13, T9: five a minute per IP and path', () => {
  const limited = async () => e.A.createAuth({ ...providerOptions(e), rateLimit: { ...providerOptions(e).rateLimit, enabled: true, customRules: (await e.A.authOptions(e.input('real-domain'))).rateLimit.customRules } });
  const six = async (make: () => Request, a: any) => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await e.handle(make(), a)).status);
    return statuses;
  };
  const from = (ip: string) => ({ 'x-forwarded-for': ip });
  it('/sign-in/social: the sixth call from one address is 429, and another address still starts a flow  [red if: /sign-in/social is not in LIMITED]', async () => {
    const a = await limited();
    const got = await six(() => post('/sign-in/social', { provider: 'google' }, '', from('203.0.113.11')), a);
    expect(got).toEqual([200, 200, 200, 200, 200, 429]);
    expect((await e.handle(post('/sign-in/social', { provider: 'google' }, '', from('203.0.113.12')), a)).status).toBe(200);
  });
  it('/link-social: the sixth call from one address is 429  [red if: /link-social is not in LIMITED]', async () => {
    const a = await limited();
    const got = await six(() => post('/link-social', { provider: 'google' }, '', from('203.0.113.13')), a);
    expect(got.slice(0, 5)).toEqual(Array(5).fill(401));
    expect(got[5]).toBe(429);
  });
  it('/unlink-account: the sixth call from one address is 429 and removes no account  [red if: /unlink-account is not in LIMITED]', async () => {
    const a = await limited();
    const u = e.seedUser({ email: mail('ulim') });
    must(`INSERT INTO public.account (account_id, provider_id, user_id, updated_at) VALUES ('ulim-${stamp()}', 'github', '${u.id}', now())`, e.db);
    const id = must(`SELECT id FROM public.account WHERE user_id = '${u.id}' AND provider_id = 'github'`, e.db).rows[0]![0]!;
    const call = (cookie: string) => post('/unlink-account', { providerId: 'github', accountId: id }, cookie, from('203.0.113.15'));
    expect(await six(() => call(''), a)).toEqual([401, 401, 401, 401, 401, 429]);
    const { cookie } = await e.signIn(u.email, auth);
    expect((await e.handle(call(cookie), a)).status, 'a request that would unlink').toBe(429);
    expect(e.count(`SELECT 1 FROM public.account WHERE id = '${id}'`)).toBe(1);
  });
  it('C1: a limited callback stays a 429 and leaves the flow\'s state row  [red if: the 429 is rewritten to a redirect, or the state is deleted]', async () => {
    const a = await limited();
    const s = await start(e, a, 'google', { headers: from('203.0.113.16') });
    const junk = () => new Request('https://app.qa.test/api/auth/callback/google?code=x&state=nobody', { headers: from('203.0.113.17') });
    expect((await six(junk, a)).at(-1)).toBe(429);
    const res = await e.handle(new Request(`https://app.qa.test/api/auth/callback/google?code=x&state=${s.state}`, { headers: { ...from('203.0.113.17'), cookie: s.cookie } }), a);
    expect(res.status).toBe(429);
    expect(stateRow(e.db, s.state)).not.toBeNull();
  });
  it('/callback/<provider>: the sixth call is 429, and each provider has its own bucket  [red if: /callback/* leaves LIMITED, or one bucket serves both]', async () => {
    const a = await limited();
    const cb = (p: string) => () => new Request(`https://app.qa.test/api/auth/callback/${p}?code=x&state=y`, { headers: from('203.0.113.14') });
    const got = await six(cb('google'), a);
    expect(got.slice(0, 5)).toEqual(Array(5).fill(302));
    expect(got[5]).toBe(429);
    expect((await e.handle(cb('github')(), a)).status, 'github is its own bucket').toBe(302);
  });
});

// POLY-168 (ruling @ ecc85d89 R2; seceng P9, P15): the bundled common-password list.
describe('POLY-168: a password on the common list is refused', () => {
  const TOO_COMMON = [400, { code: 'PASSWORD_TOO_COMMON', message: 'PASSWORD_TOO_COMMON' }];
  it('/sign-up/email: a listed password is 400 PASSWORD_TOO_COMMON with no user and the invitation unclaimed; the same invitation then signs up with an unlisted 10-character password  [red if: sign-up is not checked, or the refusal writes first]', async () => {
    const email = mail('pwcommon');
    const o = seedOwnerEntity(e.db);
    const t = seedInvitation({ db: e.db, email, role: 'viewer', entityId: o.entityId, as: o.ownerId });
    const send = (password: string) => e.handle(post('/sign-up/email', { email, password, name: 'P', invitationToken: t }), auth);
    expect(await body(await send('1234567890'))).toEqual(TOO_COMMON);
    expect(userIds(e.db, email)).toEqual([]);
    expect(inviteRow(e.db, t)).toEqual(['', '', '']);
    const ok = await send('Zq7#vK2mXp');
    expect(ok.status, await ok.clone().text()).toBe(200);
    expect(claimedBy(e.db, t)).toBe(userIds(e.db, email)[0]);
  });
});

describe('O17: a password is 12 to 128 characters on every path that sets one', () => {
  const pw = (n: number) => 'p4ss word '.repeat(20).slice(0, n);
  const TOO_SHORT = 'PASSWORD_TOO_SHORT';
  const TOO_LONG = 'PASSWORD_TOO_LONG';
  const code = async (r: Response) => [r.status, ((await r.clone().json().catch(() => null)) as { code?: string } | null)?.code];
  const hashOfUser = (uid: string) => must(`SELECT password FROM public.account WHERE user_id = '${uid}' AND provider_id = 'credential'`, e.db).rows[0]![0]!;
  it('/sign-up/email: 11 and 129 are refused with no user and the invitation unclaimed; 12 and 128 sign up  [red if: minPasswordLength or maxPasswordLength is removed]', async () => {
    for (const [len, accept] of [[11, 'no'], [129, 'no'], [12, 'yes'], [128, 'yes']] as const) {
      const email = mail(`pw${len}`);
      const o = seedOwnerEntity(e.db);
      const t = seedInvitation({ db: e.db, email, role: 'viewer', entityId: o.entityId, as: o.ownerId });
      const r = await e.handle(post('/sign-up/email', { email, password: pw(len), name: 'P', invitationToken: t }), auth);
      if (accept === 'yes') {
        expect(r.status, `${len}: ${await r.clone().text()}`).toBe(200);
        expect(claimedBy(e.db, t)).toBe(userIds(e.db, email)[0]);
      } else {
        expect(await code(r), String(len)).toEqual([400, len < 12 ? TOO_SHORT : TOO_LONG]);
        expect(userIds(e.db, email)).toEqual([]);
        expect(inviteRow(e.db, t)).toEqual(['', '', '']);
      }
    }
  });
  it('/reset-password: 11 and 129 are refused, the password unchanged and the reset token unspent; the same token then sets 12  [red if: the reset path keeps the library default of 8, or a refusal spends the token]', async () => {
    const u = e.seedUser();
    const r = await e.handle(post('/request-password-reset', { email: u.email }), auth);
    expect(r.status, await r.clone().text()).toBe(200);
    expect(await sentCount(mm, 1)).toBe(true);
    const token = fragmentTokenIn(lastTo(mm, u.email)!);
    const before = hashOfUser(u.id);
    for (const len of [11, 129]) {
      expect(await code(await e.handle(post('/reset-password', { token, newPassword: pw(len) }), auth)), String(len)).toEqual([400, len < 12 ? TOO_SHORT : TOO_LONG]);
      expect(hashOfUser(u.id)).toBe(before);
    }
    const ok = await e.handle(post('/reset-password', { token, newPassword: pw(12) }), auth);
    expect(ok.status, `the token was not spent: ${await ok.clone().text()}`).toBe(200);
    expect(hashOfUser(u.id)).not.toBe(before);
  });
  it('/change-password: 11 and 129 are refused and the old password still signs in; 12 changes it  [red if: the change path keeps the library default]', async () => {
    const u = e.seedUser();
    const { cookie } = await e.signIn(u.email, auth);
    const before = hashOfUser(u.id);
    for (const len of [11, 129]) {
      const r = await e.handle(post('/change-password', { currentPassword: PW, newPassword: pw(len), revokeOtherSessions: true }, cookie), auth);
      expect(await code(r), String(len)).toEqual([400, len < 12 ? TOO_SHORT : TOO_LONG]);
      expect(hashOfUser(u.id)).toBe(before);
    }
    expect((await e.signIn(u.email, auth)).res.status, 'the old password is still valid').toBe(200);
    const ok = await e.handle(post('/change-password', { currentPassword: PW, newPassword: pw(12), revokeOtherSessions: true }, cookie), auth);
    expect(ok.status, await ok.clone().text()).toBe(200);
  });
  it('an existing password shorter than 12 still signs in  [red if: sign-in applies the minimum]', async () => {
    const u = e.seedUser({ password: false });
    const ctx = await auth.$context;
    const hash = await ctx.password.hash('short1234');
    must(`INSERT INTO public.account (account_id, provider_id, user_id, password, updated_at) VALUES ('${u.id}', 'credential', '${u.id}', '${hash}', now())`, e.db);
    expect((await e.handle(post('/sign-in/email', { email: u.email, password: 'short1234' }), auth)).status).toBe(200);
  });
});
