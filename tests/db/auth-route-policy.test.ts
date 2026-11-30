// POLY-86 criteria 3, 5, 7 (ARCH §3.1c, §8 route-policy row; SECURITY A-34, A-38; seceng S7, S8, S12, S13, S16c, S17).
// BetterAuth is built from the exported app configuration (authOptions), the same object the app uses, in BOTH TLS modes.
// Housing: this suite needs Postgres, so it lives in the `db` job battery (ruling R10), not under packages/auth.
// Titles end with [red if: <mutation>].
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createAuthEndpoint } from 'better-auth/api';
import { BASE, boot, get, jar, post, teardown, url, PW, type Env, type Mode } from './helpers/auth';
import { must } from './helpers/sql';
import { sessionWithHandle, withHandle } from './helpers/handle';
import { softAuthenticator } from './helpers/webauthn';
import { tx } from './helpers/auth-tx';
import { pgmod } from './helpers/second-step';

vi.mock('../../packages/tenancy/src/index.ts', async (o) => (await import('./helpers/auth')).claimFactory(o as any));

let e: Env;
const modes: Mode[] = ['real-domain', 'private-ca'];
beforeAll(async () => { e = await boot(); });
afterAll(() => teardown(e));

const body = async (r: Response) => { try { return await r.clone().json(); } catch { return await r.clone().text(); } };

async function instances() {
  return Promise.all(modes.map(async (m) => [m, await e.mk(m)] as const));
}

// POLY-101 B3. The router's own rule (better-call's router skips only a missing `path` or `options`, and SERVER_ONLY): `isAction`
// does not take a route off HTTP. One copy, used by the live-route test, the METHOD path pin and the synthetic-plugin control.
const httpEndpoints = (api: object): any[] => Object.values(api as Record<string, any>).filter((x) => x?.path && x.options && !x.options.metadata?.SERVER_ONLY);

function routeDiff(api: object, routes: object) {
  const live = new Set<string>(httpEndpoints(api).map((x) => x.path));
  const listed = new Set(Object.keys(routes));
  return { unclassified: [...live].filter((p) => !listed.has(p)).sort(), dead: [...listed].filter((p) => !live.has(p)).sort() };
}

// `method` is absent (any method), one string, or an array: normalised, so a widening cannot hide in the form.
const methodPaths = (api: object): string[] =>
  httpEndpoints(api).flatMap((x) => (x.options.method === undefined ? ['*'] : [x.options.method].flat()).map((m: string) => `${m} ${x.path}`)).sort();

const METHOD_PATHS = [
  'GET /account-info',
  'GET /callback/:id',
  'GET /delete-user/callback',
  'GET /error',
  'GET /get-session',
  'GET /list-accounts',
  'GET /list-sessions',
  'GET /magic-link/verify',
  'GET /ok',
  'GET /passkey/generate-authenticate-options',
  'GET /passkey/generate-register-options',
  'GET /passkey/list-user-passkeys',
  'GET /reset-password/:token',
  'GET /verify-email',
  'POST /callback/:id',
  'POST /change-email',
  'POST /change-password',
  'POST /delete-user',
  'POST /get-access-token',
  'POST /get-session',
  'POST /link-social',
  'POST /passkey/delete-passkey',
  'POST /passkey/update-passkey',
  'POST /passkey/verify-authentication',
  'POST /passkey/verify-registration',
  'POST /refresh-token',
  'POST /request-password-reset',
  'POST /reset-password',
  'POST /revoke-other-sessions',
  'POST /revoke-session',
  'POST /revoke-sessions',
  'POST /second-step/cancel-hold',
  'POST /second-step/confirm-code',
  'POST /second-step/confirm-reset-code',
  'POST /second-step/reauth',
  'POST /second-step/reauth/begin',
  'POST /second-step/reauth/passkey',
  'POST /second-step/send-code',
  'POST /send-verification-email',
  'POST /sign-in/email',
  'POST /sign-in/magic-link',
  'POST /sign-in/social',
  'POST /sign-out',
  'POST /sign-up/email',
  'POST /two-factor/disable',
  'POST /two-factor/enable',
  'POST /two-factor/generate-backup-codes',
  'POST /two-factor/get-totp-uri',
  'POST /two-factor/send-otp',
  'POST /two-factor/verify-backup-code',
  'POST /two-factor/verify-otp',
  'POST /two-factor/verify-totp',
  'POST /unlink-account',
  'POST /update-session',
  'POST /update-user',
  'POST /verify-password',
];

describe.each(modes)('route policy, %s mode', (mode) => {
  let auth: any;
  beforeAll(async () => { auth = await e.mk(mode); });

  it('every HTTP route of the instance is in AUTH_ROUTES and every entry is live, naming the path  [red if: a plugin or version adds a route unclassified, or the map keeps a dead entry]', () => {
    const { unclassified, dead } = routeDiff(auth.api, e.A.AUTH_ROUTES);
    expect(unclassified, 'live but unclassified').toEqual([]);
    expect(dead, 'classified but not live').toEqual([]);
  });

  it('the METHOD path list of the instance is the pinned one  [red if: a plugin or version adds or removes a method on a route, listed paths included]', () => {
    expect(methodPaths(auth.api)).toEqual(METHOD_PATHS);
  });

  it('an unlisted path answers 404 with and without a session, the same answer as a blocked path  [red if: an unknown path falls through to BetterAuth\'s router]', async () => {
    const u = e.seedUser();
    const { cookie } = await e.signIn(u.email, auth);
    for (const c of ['', cookie]) {
      const inv = await e.handle(get('/no-such-route', c), auth);
      const blocked = await e.handle(get('/list-sessions', c), auth);
      expect(inv.status).toBe(404);
      expect(blocked.status).toBe(404);
      expect(await body(inv)).toEqual(await body(blocked));
    }
  });

  it('every blocked path answers 404 over HTTP, with a session  [red if: a blocked path is missing from the class or the hook lets it through]', async () => {
    const u = e.seedUser();
    const { cookie } = await e.signIn(u.email, auth);
    const blocked = Object.entries(e.A.AUTH_ROUTES as Record<string, any>).filter(([, r]) => r.class === 'blocked').map(([p]) => p.replace(':id', 'google'));
    expect(blocked.length).toBe(14); // POLY-137 R2.1: GET /reset-password/:token is blocked (the reset token travels in a fragment)
    for (const p of blocked) for (const method of ['GET', 'POST']) {
      const r = await e.handle(method === 'GET' ? get(p, cookie) : post(p, {}, cookie), auth);
      expect(r.status, `${method} ${p}`).toBe(404);
    }
  });

  it('S7: blocked endpoints are not reached by trailing slash, //, case, %2F/%2f, query string, HEAD or OPTIONS  [red if: classification runs on the raw path while the router normalises it]', async () => {
    const u = e.seedUser();
    const { cookie, res } = await e.signIn(u.email, auth);
    expect(res.status).toBe(200);
    const token = must(`SELECT token FROM public.session WHERE user_id = '${u.id}'`, e.db).rows[0][0];
    for (const base of ['/get-session', '/list-sessions']) {
      const variants = [`${base}/`, `/${base}`, base.toUpperCase(), `/%2F${base.slice(1)}`, `/%2f${base.slice(1)}`, `${base}?disableCookieCache=true`, `${base}/?x=1`];
      for (const v of variants) {
        const r = await e.handle(get(v, cookie), auth);
        expect(r.status, v).toBe(404);
        expect(await r.clone().text()).not.toContain(token);
      }
      for (const m of ['HEAD', 'OPTIONS']) {
        const r = await e.handle(get(base, cookie, m), auth);
        expect([404, 204, 405], `${m} ${base}`).toContain(r.status);
        expect(await r.clone().text()).not.toContain(token);
      }
    }
  });

  it('the in-process auth.api.getSession still answers while HTTP /get-session is 404  [red if: the blocked class also applies in process, breaking the SvelteKit loader]', async () => {
    const u = e.seedUser();
    const { cookie } = await e.signIn(u.email, auth);
    const s = await auth.api.getSession({ headers: new Headers({ cookie }) });
    expect(s?.user?.email).toBe(u.email);
    expect((await e.handle(get('/get-session', cookie), auth)).status).toBe(404);
  });

  it('the app\'s session list and /list-accounts carry no token field  [red if: either returns session.token or an IdP token]', async () => {
    const u = e.seedUser();
    must(`INSERT INTO public.account (account_id, provider_id, user_id, access_token, refresh_token, id_token) VALUES ('g-1', 'google', '${u.id}', 'AT-SECRET-VALUE', 'RT-SECRET-VALUE', 'IDT-SECRET-VALUE')`, e.db);
    const { cookie } = await e.signIn(u.email, auth);
    const r = await e.handle(get('/list-accounts', cookie), auth);
    expect(r.status).toBe(200);
    const text = await r.text();
    for (const s of ['AT-SECRET-VALUE', 'RT-SECRET-VALUE', 'IDT-SECRET-VALUE']) expect(text).not.toContain(s);
    expect(text).not.toMatch(/accessToken|refreshToken|idToken|"password"/);
  });

  it('/sign-up/email with no invitationToken is refused 403 invitation_required and writes no user  [red if: sign-up is open]', async () => {
    const email = `nobody-${Date.now()}@qa.test`;
    const r = await e.handle(post('/sign-up/email', { email, password: PW, name: 'N' }), auth);
    expect(r.status).toBe(403);
    expect(JSON.stringify(await body(r))).toMatch(/invitation_required/);
    expect(e.count(`SELECT 1 FROM public."user" WHERE email = '${email}'`)).toBe(0);
  });

  it('/update-user accepts name and a null image only; role, emailVerified, secondStepAt and any non-null image are refused  [red if: the body is not narrowed, or an external/same-origin image is stored (S16b)]', async () => {
    const u = e.seedUser();
    const { cookie } = await e.signIn(u.email, auth);
    for (const bad of [{ role: 'admin' }, { emailVerified: false }, { secondStepAt: new Date().toISOString() }, { twoFactorEnabled: false },
      { image: 'https://evil.example/a.png' }, { image: '/a.png' }, { image: '/\\evil.example' }, { image: '//evil.example/a.png' }, { name: 'ok', image: 'data:image/png;base64,AA' }]) {
      const r = await e.handle(post('/update-user', bad, cookie), auth);
      expect(r.status, JSON.stringify(bad)).toBeGreaterThanOrEqual(400);
    }
    expect(must(`SELECT name, image IS NULL FROM public."user" WHERE id = '${u.id}'`, e.db).rows[0]).toEqual(['QA User', 't']);
    expect((await e.handle(post('/update-user', { name: 'Renamed' }, cookie), auth)).status).toBe(200);
    expect((await e.handle(post('/update-user', { image: null }, cookie), auth)).status).toBe(200);
    expect(must(`SELECT name FROM public."user" WHERE id = '${u.id}'`, e.db).rows[0][0]).toBe('Renamed');
  });

  it('S8: /sign-in/social with an idToken body is 400 and creates no session and no user  [red if: the idToken branch signs in without state and PKCE]', async () => {
    const email = `idt-${Date.now()}@qa.test`;
    const fake = Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url') + '.' + Buffer.from(JSON.stringify({ sub: 'x1', email, email_verified: true, name: 'I' })).toString('base64url') + '.';
    const before = e.count('SELECT 1 FROM public.session');
    const r = await e.handle(post('/sign-in/social', { provider: 'google', idToken: { token: fake } }), auth);
    expect(r.status).toBe(400);
    expect(e.count('SELECT 1 FROM public.session')).toBe(before);
    expect(e.count(`SELECT 1 FROM public."user" WHERE email = '${email}'`)).toBe(0);
  });

  it('S12: an external callbackURL is refused on /sign-in/magic-link and /sign-in/social; a cross-origin POST is refused  [red if: trustedOrigins widened or the origin check disabled]', async () => {
    const u = e.seedUser();
    for (const [p, b] of [['/sign-in/magic-link', { email: u.email, callbackURL: 'https://evil.example/' }], ['/sign-in/social', { provider: 'google', callbackURL: 'https://evil.example/' }]] as const) {
      const r = await e.handle(post(p, b), auth);
      expect(r.status, p).toBeGreaterThanOrEqual(400);
    }
    const x = await e.handle(new Request(url('/sign-in/email'), { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, body: JSON.stringify({ email: u.email, password: PW }) }), auth);
    expect(x.status).toBe(403);
    expect(x.headers.getSetCookie()).toEqual([]);
  });

  it('class checks: enrolment paths refuse a user with no second_step_at and no live grant (403 email_confirmation_required, ruling R5)  [red if: the enrolment class is open, missing, or still answers the flat second_step_required (S16c)]', async () => {
    const u = e.seedUser();
    const { cookie } = await e.signIn(u.email, auth);
    for (const [m, p, b] of [['POST', '/two-factor/enable', { password: PW }], ['GET', '/passkey/generate-register-options', null], ['POST', '/passkey/verify-registration', { response: {} }], ['POST', '/two-factor/verify-totp', { code: '000000' }]] as const) {
      const r = await e.handle(m === 'GET' ? get(p, cookie) : post(p, b, cookie), auth);
      expect(r.status, p).toBe(403);
      expect(JSON.stringify(await body(r)), p).toMatch(/email_confirmation_required/);
    }
  });

  it('class checks: an enrolled user\'s passkey registration on a fresh session without step-up is 403 step_up_required; /verify-backup-code with a session is refused  [red if: the enrolled path skips the step-up check]', async () => {
    const u = e.seedUser({ twoFactor: true });
    // an enrolled user cannot finish /sign-in/email (held), so give them a session directly via the row and sign in unheld test path
    const t = `qa-tok-${Date.now()}`;
    must(withHandle(`INSERT INTO public.session (user_id, token, expires_at, created_at, updated_at) VALUES ('${u.id}', '${t}', now() + interval '1 day', now(), now())`), e.db);
    const cookie = await e.cookieForToken(t, auth);
    const r = await e.handle(get('/passkey/generate-register-options', cookie), auth);
    expect(r.status).toBe(403);
    expect(JSON.stringify(await body(r))).toMatch(/step_up_required/);
    const b = await e.handle(post('/two-factor/verify-backup-code', { code: 'x' }, cookie), auth);
    expect(b.status).toBeGreaterThanOrEqual(400);
  });

  it('class checks: an OAuth-only user\'s generate-backup-codes and disable, and every step-up path, answer 403 without step-up  [red if: a step-up path is classed open]', async () => {
    const u = e.seedUser({ password: false, secondStepAt: true });
    must(`INSERT INTO public.account (account_id, provider_id, user_id) VALUES ('g-${u.id}', 'google', '${u.id}')`, e.db);
    const t = `qa-tok2-${Date.now()}`;
    must(withHandle(`INSERT INTO public.session (user_id, token, expires_at, created_at, updated_at) VALUES ('${u.id}', '${t}', now() + interval '1 day', now(), now())`), e.db);
    const cookie = await e.cookieForToken(t, auth);
    const stepUp = Object.entries(e.A.AUTH_ROUTES as Record<string, any>).filter(([, r]) => r.class === 'step-up').map(([p]) => p);
    expect(stepUp.sort()).toEqual(['/change-email', '/link-social', '/passkey/delete-passkey', '/revoke-other-sessions', '/two-factor/disable', '/two-factor/generate-backup-codes', '/unlink-account'].sort());
    for (const p of stepUp) {
      // POLY-88 R3: /link-social takes exactly {provider} (any other key is 400 body_refused before the class check), so it is sent bare here
      const r = await e.handle(post(p, p === '/link-social' ? { provider: 'google' } : { password: PW, providerId: 'google', newEmail: 'n@qa.test', id: 'x', provider: 'google', callbackURL: '/' }, cookie), auth);
      // realDomainOnly /link-social is 404 in private-CA mode; every other step-up path is 403 with the code
      if (p === '/link-social' && mode === 'private-ca') expect(r.status, p).toBe(404);
      else { expect(r.status, p).toBe(403); expect(JSON.stringify(await body(r)), p).toMatch(/step_up_required/); }
    }
    expect(e.count(`SELECT 1 FROM public.session WHERE user_id = '${u.id}'`)).toBe(1);
  });

  it('A-38: request-password-reset answers identically for a known and an unknown email  [red if: the answer discloses which accounts exist (C-04)]', async () => {
    const a2 = await e.mk(mode, (o) => ({ ...o, emailAndPassword: { ...o.emailAndPassword, sendResetPassword: async () => {} } }));
    const u = e.seedUser();
    const k = await e.handle(post('/request-password-reset', { email: u.email, redirectTo: '/reset' }), a2);
    const n = await e.handle(post('/request-password-reset', { email: 'nobody-here@qa.test', redirectTo: '/reset' }), a2);
    expect(k.status).toBe(n.status);
    expect(await body(k)).toEqual(await body(n));
  });

  it('A-38: a completed reset ends every session of the user  [red if: revokeSessionsOnPasswordReset is false]', async () => {
    let token = '';
    const a2 = await e.mk(mode, (o) => ({ ...o, emailAndPassword: { ...o.emailAndPassword, sendResetPassword: async (d: any) => { token = d.token; } } }));
    const u = e.seedUser();
    await e.signIn(u.email, a2);
    await e.signIn(u.email, a2);
    expect(e.count(`SELECT 1 FROM public.session WHERE user_id = '${u.id}'`)).toBe(2);
    await e.handle(post('/request-password-reset', { email: u.email, redirectTo: '/reset' }), a2);
    expect(token).not.toBe('');
    const r = await e.handle(post('/reset-password', { newPassword: 'a brand new passphrase 99', token }), a2);
    expect(r.status).toBe(200);
    expect(e.count(`SELECT 1 FROM public.session WHERE user_id = '${u.id}'`)).toBe(0);
  });

  it('S17/R8: the session cookie is __Secure- prefixed, HttpOnly, Secure, SameSite=Lax, Path=/api/auth, no Domain  [red if: any attribute differs]', async () => {
    const u = e.seedUser();
    const { res } = await e.signIn(u.email, auth);
    const sc = res.headers.getSetCookie().find((c) => /session_token/.test(c));
    expect(sc, 'no session cookie').toBeDefined();
    expect(sc!).toMatch(/^__Secure-better-auth\./);
    expect(sc!).toMatch(/;\s*HttpOnly/i);
    expect(sc!).toMatch(/;\s*Secure/i);
    expect(sc!).toMatch(/;\s*SameSite=Lax/i);
    expect(sc!).toMatch(/;\s*Path=\/api\/auth(;|$)/i);
    expect(sc!).not.toMatch(/;\s*Domain=/i);
  });
});

describe('private-CA mode gates the OAuth routes (C-76)', () => {
  it('/sign-in/social, /callback/:id and /link-social are 404 in private-CA mode and not in real-domain mode  [red if: realDomainOnly is not applied or is applied in both modes]', async () => {
    const [[, real], [, priv]] = await instances();
    const u = e.seedUser();
    const { cookie } = await e.signIn(u.email, priv);
    const reqs = () => [post('/sign-in/social', { provider: 'google' }), get('/callback/google?code=x&state=y'), post('/link-social', { provider: 'google' }, cookie)];
    for (const r of reqs()) expect((await e.handle(r, priv)).status, 'private-ca').toBe(404);
    const real0 = await e.handle(post('/sign-in/social', { provider: 'google' }), real);
    expect(real0.status).toBe(200);
    expect(real0.headers.get('location') ?? JSON.stringify(await body(real0))).toMatch(/accounts\.google\.com/);
    void jar; void BASE;
  });
});

// POLY-146 AC1 (ruling R4, seceng #1): reset and magic-link tokens are stored hashed. Real Postgres, the real routes, as poly_app.
// One top-level describe, outside describe.each (the behaviour does not depend on the TLS mode).
describe('POLY-146: reset and magic-link tokens are stored hashed', () => {
  const stored = () => must('SELECT identifier FROM public.verification ORDER BY created_at DESC', e.db).rows.map((r) => r[0]!);
  const verRows = () => e.count('SELECT 1 FROM public.verification');
  const parts = (id: string) => [...new Set([id, id.slice(id.indexOf(':') + 1)])];
  const sessionCookie = (r: Response) => r.headers.getSetCookie().some((c) => /session_token=[^;]+/.test(c) && !/Max-Age=0/i.test(c));
  let auth: any;
  let resetToken = '';
  beforeAll(async () => {
    auth = await e.mk('real-domain', (o) => ({ ...o, emailAndPassword: { ...o.emailAndPassword, sendResetPassword: async (d: any) => { resetToken = d.token; } } }));
  });

  it('reset: the stored identifier is not reset-password:<token> and holds no part of the token  [red if: verification.storeIdentifier is plain]', async () => {
    must('DELETE FROM public.verification', e.db);
    const u = e.seedUser();
    await e.handle(post('/request-password-reset', { email: u.email, redirectTo: '/reset' }), auth);
    expect(resetToken).not.toBe('');
    const ids = stored();
    expect(ids).toHaveLength(1);
    expect(ids[0]).not.toBe(`reset-password:${resetToken}`);
    expect(ids[0]).not.toContain(resetToken);
  });

  it('reset: a value read from verification, whole or without its prefix, is refused at POST /reset-password and GET /reset-password/:token  [red if: the stored identifier is accepted as the token]', async () => {
    must('DELETE FROM public.verification', e.db);
    const u = e.seedUser();
    await e.handle(post('/request-password-reset', { email: u.email, redirectTo: '/reset' }), auth);
    const [id] = stored();
    const before = verRows();
    for (const v of parts(id!)) {
      const p = await e.handle(post('/reset-password', { newPassword: 'attacker chosen passphrase 77', token: v }), auth);
      expect(p.status, `POST ${v}`).toBeGreaterThanOrEqual(400);
      const g = await e.handle(get(`/reset-password/${encodeURIComponent(v)}?callbackURL=/reset`), auth);
      // POLY-137 R2.1: the GET route is blocked, so it answers 404 for every value and never redirects with a token
      expect(g.status, `GET ${v}`).toBe(404);
      expect(g.headers.get('location') ?? '', `GET ${v}`).not.toMatch(/[?&]token=/);
    }
    expect(verRows(), 'a refused value consumed nothing').toBe(before);
    expect((await e.signIn(u.email, auth)).res.status, 'the password is unchanged').toBe(200);
  });

  it('reset: the emailed token resets the password once; a second use is refused  [red if: the token no longer verifies, or is reusable]', async () => {
    must('DELETE FROM public.verification', e.db);
    const u = e.seedUser();
    await e.handle(post('/request-password-reset', { email: u.email, redirectTo: '/reset' }), auth);
    const token = resetToken;
    const r1 = await e.handle(post('/reset-password', { newPassword: 'a brand new passphrase 99', token }), auth);
    expect(r1.status).toBe(200);
    const r2 = await e.handle(post('/reset-password', { newPassword: 'yet another passphrase 98', token }), auth);
    expect(r2.status).toBeGreaterThanOrEqual(400);
  });

  it('magic link: the stored identifier is not the emailed token or its prefixed form  [red if: magicLink storeToken is plain]', async () => {
    must('DELETE FROM public.verification', e.db);
    const u = e.seedUser();
    await e.handle(post('/sign-in/magic-link', { email: u.email }), auth);
    const token = e.mails.at(-1)!.token;
    const ids = stored();
    expect(ids).toHaveLength(1);
    expect(ids[0]).not.toBe(token);
    expect(ids[0]).not.toBe(`magic-link:${token}`);
    expect(ids[0]).not.toContain(token);
  });

  it('magic link: a value read from verification, whole or without its prefix, is refused at GET /magic-link/verify and starts no session  [red if: the stored value is accepted as the token]', async () => {
    must('DELETE FROM public.verification', e.db);
    const u = e.seedUser();
    await e.handle(post('/sign-in/magic-link', { email: u.email }), auth);
    const [id] = stored();
    const before = verRows();
    for (const v of parts(id!)) {
      const r = await e.handle(get(`/magic-link/verify?token=${encodeURIComponent(v)}&callbackURL=/`), auth);
      expect(sessionCookie(r), `session for ${v}`).toBe(false);
    }
    expect(verRows(), 'a refused value consumed nothing').toBe(before);
    expect(e.count(`SELECT 1 FROM public.session WHERE user_id = '${u.id}'`)).toBe(0);
  });

  it('magic link: the emailed token signs in once; a second use starts no session  [red if: the token no longer verifies, or is reusable]', async () => {
    must('DELETE FROM public.verification', e.db);
    const u = e.seedUser();
    await e.handle(post('/sign-in/magic-link', { email: u.email }), auth);
    const token = e.mails.at(-1)!.token;
    const r1 = await e.handle(get(`/magic-link/verify?token=${token}&callbackURL=/`), auth);
    expect(sessionCookie(r1)).toBe(true);
    const r2 = await e.handle(get(`/magic-link/verify?token=${token}&callbackURL=/`), auth);
    expect(sessionCookie(r2)).toBe(false);
  });
});

// POLY-169 (ruling R1.2, R1.6; seceng conditions §1, §2, §6): passkey registration options, the passkey sign-in's answers, and the
// read-out code's route.
describe('POLY-169: passkeys that can be the whole sign-in', () => {
  let auth: any;
  beforeAll(async () => { auth = await e.mk('real-domain'); });
  const count = (sql: string) => e.count(sql);
  const setNames = (r: Response) => r.headers.getSetCookie().map((c) => c.split('=')[0]!).sort();
  const live = (r: Response, name: RegExp) => r.headers.getSetCookie().some((c) => name.test(c.split('=')[0]!) && !/max-age=0/i.test(c));
  const text = (code: string) => JSON.stringify({ code, message: code });
  const answer = async (r: Response) => ({ status: r.status, body: await r.clone().text() });
  const refusal = (status: number, code: string) => ({ status, body: text(code) });

  /** A signed-in, unenrolled user holding a live enrolment grant for the session (superuser fixture: the proofs are second-step-flow's). */
  async function enrolling(name = 'QA User') {
    const u = e.seedUser({ name });
    const { cookie } = await e.signIn(u.email, auth);
    must(`INSERT INTO app.enrolment_grant (user_id, session_id, expires_at) SELECT '${u.id}', id, now() + interval '10 minutes' FROM public.session WHERE user_id = '${u.id}'`, e.db);
    return { ...u, name, cookie };
  }
  const options = async (cookie: string, query = '') => {
    const g = await e.handle(get(`/passkey/generate-register-options${query}`, cookie), auth);
    return { g, j: (await g.clone().json().catch(() => ({}))) as any };
  };
  async function register(u: { cookie: string }, k: ReturnType<typeof softAuthenticator>, o: Parameters<ReturnType<typeof softAuthenticator>['register']>[1] = {}) {
    const { g, j } = await options(u.cookie);
    expect(g.status, JSON.stringify(j)).toBe(200);
    return e.handle(post('/passkey/verify-registration', { response: k.register(j, o), name: 'qa' }, jar(u.cookie, g)), auth);
  }
  /** What a registration may write: the row, an audit event, a notice, and the grant it consumes. */
  const written = (uid: string) => [
    count(`SELECT 1 FROM public.passkey WHERE user_id = '${uid}'`), count(`SELECT 1 FROM public.audit_event WHERE subject_user_id = '${uid}'`),
    count(`SELECT 1 FROM app.mail_outbox WHERE user_id = '${uid}'`), count(`SELECT 1 FROM app.enrolment_grant WHERE user_id = '${uid}' AND consumed_at IS NOT NULL`),
  ];

  it('K1 [red]: the registration options ask exactly for a discoverable credential with user verification, and no attestation [red if: either stays preferred]', async () => {
    const u = await enrolling();
    const { j } = await options(u.cookie);
    expect(j.authenticatorSelection).toEqual({ residentKey: 'required', requireResidentKey: true, userVerification: 'required' });
    expect(j.attestation).toBe('none');
  });
  it('K3 pin: the options request the credProps extension (1.7.18 already asks) [red if: the browser is never asked whether the credential is discoverable]', async () => {
    const u = await enrolling();
    expect((await options(u.cookie)).j.extensions?.credProps).toBe(true);
  });
  it("K4 [red]: the credential's user name is the account's email and its display name the user's name; a name query is 400 body_refused, authenticatorAttachment passes [red if: the caller chooses the label, or the name is the user name]", async () => {
    const u = await enrolling('Ada Lovelace');
    const { j } = await options(u.cookie);
    expect([j.user.name, j.user.displayName]).toEqual([u.email, 'Ada Lovelace']);
    const named = await options(u.cookie, '?name=someone-else%40qa.test');
    expect(await answer(named.g)).toEqual(refusal(400, 'body_refused'));
    expect(named.g.headers.getSetCookie(), 'no ceremony began').toEqual([]);
    const attach = await options(u.cookie, '?authenticatorAttachment=cross-platform');
    expect(attach.g.status).toBe(200);
    expect(attach.j.authenticatorSelection.authenticatorAttachment).toBe('cross-platform');
  });
  it('K2 [red]: a registration whose authenticator did not verify the user is 400 passkey_not_accepted and writes nothing; the grant is not consumed, and a verified one then registers [red if: UV=0 is stored]', async () => {
    const u = await enrolling();
    const before = written(u.id);
    expect(await answer(await register(u, softAuthenticator(), { uv: false }))).toEqual(refusal(400, 'passkey_not_accepted'));
    expect(written(u.id)).toEqual(before);
    expect((await register(u, softAuthenticator())).status, 'control: the same grant registers a verified one').toBe(200);
    expect(count(`SELECT 1 FROM public.passkey WHERE user_id = '${u.id}'`)).toBe(1);
  });
  it('K2 (ruling A4): a bad attestation signature gets the same 400 passkey_not_accepted, writes nothing and leaves the grant live [red if: another verification failure answers with its own code]', async () => {
    const u = await enrolling();
    const before = written(u.id);
    expect(await answer(await register(u, softAuthenticator(), { badAttestationSignature: true }))).toEqual(refusal(400, 'passkey_not_accepted'));
    expect(written(u.id)).toEqual(before);
    expect((await register(u, softAuthenticator())).status, 'the grant is still live').toBe(200);
  });
  it('K3: a response reporting credProps.rk false is 400 passkey_not_discoverable and writes nothing [red if: a non-discoverable key is stored]', async () => {
    const u = await enrolling();
    const before = written(u.id);
    expect(await answer(await register(u, softAuthenticator(), { clientExtensionResults: { credProps: { rk: false } } }))).toEqual(refusal(400, 'passkey_not_discoverable'));
    expect(written(u.id)).toEqual(before);
  });
  it.each([['rk true', { credProps: { rk: true } }], ['no credProps', {}], ['credProps without rk', { credProps: {} }]])('K3 control: a response with %s registers [red if: anything but rk false is refused]', async (_label, clientExtensionResults) => {
    const u = await enrolling();
    const r = await register(u, softAuthenticator(), { clientExtensionResults });
    expect(r.status, await r.clone().text()).toBe(200);
  });

  /** A user with one passkey, seeded as superuser; `k` signs for it. */
  function keyed(o: { twoFactor?: boolean } = {}) {
    const u = e.seedUser(o.twoFactor ? { twoFactor: true } : { secondStepAt: true });
    const k = softAuthenticator();
    const id = must(`INSERT INTO public.passkey (public_key, user_id, credential_id, counter, device_type, backed_up, transports) VALUES ('${k.publicKey}', '${u.id}', '${k.credentialId}', 0, 'singleDevice', false, 'internal') RETURNING id`, e.db).rows[0]![0]!;
    return { ...u, k, passkeyId: id };
  }
  /** The button's two calls (B1): options with no body and no identifier, then the assertion. */
  async function begin() {
    const g = await e.handle(get('/passkey/generate-authenticate-options'), auth);
    expect(g.status).toBe(200);
    return { opt: (await g.clone().json()) as any, cookie: jar('', g) };
  }
  const verify = (response: unknown, cookie: string) => e.handle(post('/passkey/verify-authentication', { response }, cookie), auth);
  async function signInWith(k: ReturnType<typeof softAuthenticator>, o: Parameters<ReturnType<typeof softAuthenticator>['assert']>[2] = {}) {
    const b = await begin();
    return verify(k.assert(b.opt, 1, o), b.cookie);
  }
  const sessionsOf = (uid: string) => count(`SELECT 1 FROM public.session WHERE user_id = '${uid}'`);
  const counterOf = (id: string) => must(`SELECT counter FROM public.passkey WHERE id = '${id}'`, e.db).rows[0]![0];
  const SESSION = /session_token$/;
  const HANDLE = /^__Host-poly_handle$/;
  const CHALLENGE = /better-auth-passkey$/;

  it('B1, K6 [red]: the sign-in options need no body and no address, name no credential and require user verification [red if: userVerification stays preferred, or an allow list is sent]', async () => {
    keyed();
    const { opt } = await begin();
    expect(opt.allowCredentials ?? []).toEqual([]);
    expect(opt.userVerification).toBe('required');
  });
  it('AC 3: a verified assertion signs its owner in, with no password and no further step, an authenticator-app user included: 200, one session, the session and handle cookies [red if: the button needs a second step or an identifier]', async () => {
    for (const u of [keyed(), keyed({ twoFactor: true })]) {
      const r = await signInWith(u.k);
      expect(r.status, await r.clone().text()).toBe(200);
      expect([live(r, SESSION), live(r, HANDLE)]).toEqual([true, true]);
      expect(sessionsOf(u.id)).toBe(1);
    }
  });
  it("B6 [red]: the 200 body carries no session token anywhere [red if: page script can read what the HttpOnly cookie hides (A-38)]", async () => {
    const u = keyed();
    const r = await signInWith(u.k);
    expect(r.status).toBe(200);
    const body = await r.text();
    const token = must(`SELECT token FROM public.session WHERE user_id = '${u.id}'`, e.db).rows[0]![0]!;
    expect(body).not.toContain(token);
    expect(body).not.toMatch(/"token"/);
  });

  /** Every cause B3 names. Each returns the refused response and the user whose rows must not move. */
  const CAUSES: [string, () => Promise<{ res: Response; user: string }>][] = [
    ['an unknown credential', async () => { const u = keyed(); return { res: await signInWith(softAuthenticator()), user: u.id }; }],
    ['a removed passkey', async () => { const u = keyed(); must(`DELETE FROM public.passkey WHERE id = '${u.passkeyId}'`, e.db); return { res: await signInWith(u.k), user: u.id }; }],
    ['a passkey the operator reset removed', async () => { const u = keyed(); await tx(e.db, 'poly_operator', async (q) => { await q('SELECT app.reset_second_step($1)', [u.email]); }, true); return { res: await signInWith(u.k), user: u.id }; }],
    ['a deleted user', async () => { const u = keyed(); must(`BEGIN; SET LOCAL session_replication_role = replica; DELETE FROM public.passkey WHERE user_id = '${u.id}'; DELETE FROM public.account WHERE user_id = '${u.id}'; DELETE FROM public."user" WHERE id = '${u.id}'; COMMIT;`, e.db); return { res: await signInWith(u.k), user: u.id }; }],
    ['a bad signature', async () => { const u = keyed(); return { res: await signInWith(u.k, { badSignature: true }), user: u.id }; }],
    ['the wrong origin', async () => { const u = keyed(); return { res: await signInWith(u.k, { origin: 'https://evil.example' }), user: u.id }; }],
    ['the wrong RP ID', async () => { const u = keyed(); return { res: await signInWith(u.k, { rpId: 'evil.example' }), user: u.id }; }],
    ['user verification absent (K6)', async () => { const u = keyed(); return { res: await signInWith(u.k, { uv: false }), user: u.id }; }],
    ['no challenge cookie', async () => { const u = keyed(); const b = await begin(); return { res: await verify(u.k.assert(b.opt), ''), user: u.id }; }],
    ['an expired challenge', async () => { const u = keyed(); must('DELETE FROM public.verification', e.db); const b = await begin(); must(`UPDATE public.verification SET expires_at = now() - interval '1 minute'`, e.db); return { res: await verify(u.k.assert(b.opt), b.cookie), user: u.id }; }],
    // Used by a sign-in. (A REFUSED attempt rolls its transaction back, the challenge's consumption with it: not asserted either way.)
    ['a challenge a sign-in already used', async () => { const first = keyed(); const u = keyed(); const b = await begin(); expect((await verify(first.k.assert(b.opt), b.cookie)).status).toBe(200); return { res: await verify(u.k.assert(b.opt), b.cookie), user: u.id }; }],
  ];
  it.each(CAUSES)("B3 [red]: %s gets the one answer: 401 passkey_not_accepted, no session or handle cookie, the challenge cookie cleared, no session row [red if: the causes can be told apart]", async (_cause, drive) => {
    const { res, user } = await drive();
    expect(await answer(res)).toEqual(refusal(401, 'passkey_not_accepted'));
    expect([live(res, SESSION), live(res, HANDLE)]).toEqual([false, false]);
    expect(setNames(res), 'the cookie names of every refusal').toEqual([expect.stringMatching(CHALLENGE)]);
    expect(live(res, CHALLENGE), 'cleared').toBe(false);
    expect(sessionsOf(user)).toBe(0);
  });

  const hold = (u: { id: string; passkeyId: string }) => must(`INSERT INTO app.method_hold (user_id, method, passkey_id, usable_at, mail_id) VALUES ('${u.id}', 'passkey', '${u.passkeyId}', now() + interval '24 hours', gen_random_uuid())`, e.db);
  it('B4 [red]: a held passkey with a verified assertion is 403 method_on_hold and nothing else: no session, no handle, no counter change, no time, method, address or id in the body; without the hold the same key signs in [red if: it reads as AUTHENTICATION_FAILED, or the counter moves]', async () => {
    const u = keyed();
    hold(u);
    const r = await signInWith(u.k);
    expect(await answer(r)).toEqual(refusal(403, 'method_on_hold'));
    expect([live(r, SESSION), live(r, HANDLE)]).toEqual([false, false]);
    expect(setNames(r), 'ruling A4: the cleared challenge cookie, and no other').toEqual([expect.stringMatching(CHALLENGE)]);
    expect(live(r, CHALLENGE), 'cleared').toBe(false);
    expect(sessionsOf(u.id)).toBe(0);
    expect(counterOf(u.passkeyId)).toBe('0');
    must(`DELETE FROM app.method_hold WHERE user_id = '${u.id}'`, e.db);
    expect((await signInWith(u.k)).status, 'control').toBe(200);
  });
  it.each([['a bad signature', { badSignature: true }], ['no user verification', { uv: false }], ['the wrong origin', { origin: 'https://evil.example' }]])('B4 [red]: a held credential with %s gets the B3 answer, so "held" is told only to the holder of the key [red if: the hold is answered before the assertion verifies]', async (_label, o) => {
    const u = keyed();
    hold(u);
    expect(await answer(await signInWith(u.k, o))).toEqual(refusal(401, 'passkey_not_accepted'));
  });

  // seceng's ruling on the reusable challenge: a refused attempt rolls its consumption back and that is accepted, because a passing
  // assertion needs the private key and the user's check, the challenge lives 300 s, and it needs its signed cookie. These two bounds are pinned.
  it('pin (seceng): the challenge row expires within 300 s, and a refusal clears the challenge cookie [red if: the challenge outlives 300 s, or a refused browser keeps it]', async () => {
    must('DELETE FROM public.verification', e.db);
    const u = keyed();
    const b = await begin();
    const life = Number(must('SELECT extract(epoch FROM (expires_at - now())) FROM public.verification', e.db).rows[0]![0]);
    expect(life).toBeGreaterThan(0);
    expect(life).toBeLessThanOrEqual(301);
    const r = await verify(u.k.assert(b.opt, 1, { badSignature: true }), b.cookie);
    expect([setNames(r), live(r, CHALLENGE)]).toEqual([[expect.stringMatching(CHALLENGE)], false]);
  });

  // seceng's sign-in fault list: a failed statement during the sign-in is answered by SQLSTATE and exact text, and anything else is a 500.
  describe('the sign-in\'s fault list (seceng): only the listed database refusals are refusals', () => {
    const lines: [string, unknown][] = [];
    let logged: any;
    beforeAll(async () => { logged = await e.A.createAuth({ ...e.optionsOf('real-domain', { log: (event: string, fields: unknown) => void lines.push([event, fields]) }), rateLimit: { enabled: false } }); });
    /** A button sign-in on `logged`; `before` runs as superuser at the moment the service sends the passkey's counter UPDATE: after the assertion verified and the hold was read. */
    async function signInRacing(k: ReturnType<typeof softAuthenticator>, before?: () => void, session = '') {
      const g = await e.handle(get('/passkey/generate-authenticate-options', session), logged);
      const opt = (await g.clone().json()) as any;
      const original = pgmod.Client.prototype.query;
      let fired = false;
      if (before) pgmod.Client.prototype.query = function (this: unknown, ...a: any[]) {
        const sql = typeof a[0] === 'string' ? a[0] : String(a[0]?.text);
        if (!fired && /^\s*update "passkey"/i.test(sql)) { fired = true; before(); }
        return original.apply(this, a);
      };
      lines.length = 0;
      try {
        const r = await e.handle(post('/passkey/verify-authentication', { response: k.assert(opt, 1) }, jar(session, g)), logged);
        if (before) expect(fired, 'the fixture reached the counter UPDATE').toBe(true);
        return r;
      } finally { pgmod.Client.prototype.query = original; }
    }
    const nothingLeft = (r: Response, uid: string) => {
      expect([live(r, SESSION), live(r, HANDLE)]).toEqual([false, false]);
      expect(sessionsOf(uid)).toBe(0);
    };
    const regressions = () => lines.filter(([event]) => event === 'passkey.counter_regressed');
    const FAILED = { status: 500, body: text('sign_in_failed') };
    /** A fault planted on the passkey table for one sign-in, and removed. */
    async function planted(create: string, drop: string, run: () => Promise<void>) {
      must(create, e.db);
      try { await run(); } finally { must(drop, e.db); }
    }

    it('[red] "method_on_hold" from the database, a hold that appeared after the check read it: B4\'s 403 [red if: the race reads as a fault or as B3]', async () => {
      const u = keyed();
      const r = await signInRacing(u.k, () => hold(u));
      expect(await answer(r)).toEqual(refusal(403, 'method_on_hold'));
      nothingLeft(r, u.id);
    });
    it('[red] "a passkey belongs to its own user", a signed-in user pressing the button with another user\'s passkey: B3\'s 401 [red if: it answers 500, or signs the other user in]', async () => {
      const other = keyed();
      const mine = e.seedUser();
      const { cookie } = await e.signIn(mine.email, logged);
      const r = await signInRacing(other.k, undefined, cookie);
      expect(await answer(r)).toEqual(refusal(401, 'passkey_not_accepted'));
      expect(sessionsOf(other.id)).toBe(0);
      expect(regressions()).toEqual([]);
    });
    it('[red] "a passkey\'s counter never goes down", the counter moved past ours before the write: B3\'s 401, and one passkey.counter_regressed line with the row id and the outcome alone [red if: it answers 500, tells the caller, or logs more]', async () => {
      const u = keyed();
      const r = await signInRacing(u.k, () => must(`UPDATE public.passkey SET counter = 100 WHERE id = '${u.passkeyId}'`, e.db));
      expect(await answer(r)).toEqual(refusal(401, 'passkey_not_accepted'));
      nothingLeft(r, u.id);
      expect(regressions()).toEqual([['passkey.counter_regressed', { passkey_id: u.passkeyId, outcome: 'refused' }]]);
    });
    it('control: with nothing moved the same sign-in is 200 and logs no regression', async () => {
      const u = keyed();
      expect((await signInRacing(u.k)).status).toBe(200);
      expect(regressions()).toEqual([]);
    });
    it('[red] a planted failing write is 500 sign_in_failed with no session or handle cookie and no session row [red if: a server fault reads as a refused passkey]', async () => {
      const u = keyed();
      await planted(`CREATE FUNCTION public.qa169_fault() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RAISE EXCEPTION 'qa169 planted fault' USING ERRCODE = 'QA169'; END $f$;
        CREATE TRIGGER passkey_00_qa169 BEFORE UPDATE ON public.passkey FOR EACH ROW EXECUTE FUNCTION public.qa169_fault()`, 'DROP TRIGGER passkey_00_qa169 ON public.passkey; DROP FUNCTION public.qa169_fault()', async () => {
        const r = await signInRacing(u.k);
        expect(await answer(r)).toEqual(FAILED);
        nothingLeft(r, u.id);
      });
    });
    it('[red] a revoked grant, 42501 like the listed refusals, is 500 and not 401 [red if: the SQLSTATE alone decides]', async () => {
      const u = keyed();
      await planted('REVOKE UPDATE ON public.passkey FROM poly_auth', 'GRANT UPDATE ON public.passkey TO poly_auth', async () => {
        const r = await signInRacing(u.k);
        expect(await answer(r)).toEqual(FAILED);
        nothingLeft(r, u.id);
      });
      expect((await signInRacing(u.k)).status, 'control: the grant is back').toBe(200);
    });
    it('[red] a planted name change on the sign-in\'s write ("a passkey is written under a user", unlisted) is 500 [red if: every guard text is treated as a refusal]', async () => {
      const u = keyed();
      await planted(`CREATE FUNCTION public.qa169_rename() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN NEW.name := 'qa169 renamed'; RETURN NEW; END $f$;
        CREATE TRIGGER passkey_00_qa169n BEFORE UPDATE ON public.passkey FOR EACH ROW EXECUTE FUNCTION public.qa169_rename()`, 'DROP TRIGGER passkey_00_qa169n ON public.passkey; DROP FUNCTION public.qa169_rename()', async () => {
        const r = await signInRacing(u.k);
        expect(await answer(r)).toEqual(FAILED);
        nothingLeft(r, u.id);
      });
    });
  });

  it('K2 [red]: a failed passkey write on /passkey/verify-registration stays a 5xx, not passkey_not_accepted: no row, the grant still live [red if: every FAILED_TO_VERIFY_REGISTRATION is renamed, so a database fault reads as a refused key]', async () => {
    const u = await enrolling();
    const k = softAuthenticator();
    const before = written(u.id);
    must(`CREATE FUNCTION public.qa169_insert() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RAISE EXCEPTION 'qa169 planted fault' USING ERRCODE = 'QA169'; END $f$;
      CREATE TRIGGER passkey_00_qa169i BEFORE INSERT ON public.passkey FOR EACH ROW EXECUTE FUNCTION public.qa169_insert()`, e.db);
    try {
      const r = await register(u, k);
      expect(r.status, await r.clone().text()).toBeGreaterThanOrEqual(500);
      expect(await r.text()).not.toContain('passkey_not_accepted');
    } finally { must('DROP TRIGGER passkey_00_qa169i ON public.passkey; DROP FUNCTION public.qa169_insert()', e.db); }
    expect(written(u.id)).toEqual(before);
    expect((await register(u, k)).status, 'control: without the fault the same grant registers').toBe(200);
  });

  it("B5 [red]: with the limiter on, the sixth /passkey/generate-authenticate-options in a minute from one address is the sign-in limit's 429, and writes no challenge [red if: the route is not limited]", async () => {
    const limited = await e.A.createAuth(e.optionsOf('real-domain'));
    const from = (ip: string, p: Request) => { p.headers.set('x-forwarded-for', ip); return e.handle(p, limited); };
    const ask = (ip: string) => from(ip, get('/passkey/generate-authenticate-options'));
    const seen: number[] = [];
    for (let i = 0; i < 5; i++) seen.push((await ask('198.51.100.169')).status);
    expect(seen).toEqual([200, 200, 200, 200, 200]);
    const rows = count('SELECT 1 FROM public.verification');
    const sixth = await ask('198.51.100.169');
    expect(sixth.status).toBe(429);
    expect(count('SELECT 1 FROM public.verification')).toBe(rows);
    expect((await ask('198.51.100.170')).status, 'control: another address').toBe(200);
    let signIn!: Response;
    for (let i = 0; i < 6; i++) signIn = await from('198.51.100.171', post('/sign-in/email', { email: 'nobody@qa.test', password: PW }));
    expect(await answer(sixth), "the existing sign-in limit's answer").toEqual(await answer(signIn));
  });

  describe('R4: POST /second-step/confirm-reset-code', () => {
    const reset = (email: string) => tx(e.db, 'poly_operator', async (q) => String((await q('SELECT app.reset_second_step($1)', [email])).rows[0].reset_second_step), true);
    async function afterReset() {
      const u = e.seedUser();
      const code = await reset(u.email);
      const { cookie } = await e.signIn(u.email, auth);
      return { ...u, code, cookie };
    }
    const send = (code: unknown, cookie: string) => e.handle(post('/second-step/confirm-reset-code', { code }, cookie), auth);
    const row = (uid: string) => must(`SELECT attempts, (confirmed_session_id IS NOT NULL)::text, (voided_at IS NOT NULL)::text FROM app.reset_code WHERE user_id = '${uid}'`, e.db).rows[0];

    it('R4 [red]: the right code, typed with spaces, is 200 {"status":true} and records the session [red if: the route is absent or keeps the spaces]', async () => {
      const u = await afterReset();
      const r = await send(` ${u.code.slice(0, 4)} ${u.code.slice(4)} `, u.cookie);
      expect(await answer(r)).toEqual({ status: 200, body: JSON.stringify({ status: true }) });
      expect(row(u.id)).toEqual(['0', 'true', 'false']);
    });
    it('R4 [red]: a malformed entry is 403 invalid_code and not counted (seceng A1.3) [red if: a typo burns a try, or answers differently]', async () => {
      const u = await afterReset();
      for (const code of ['12ab', '123', '123456789', '', '1234-5678', 'abcdefgh']) {
        expect(await answer(await send(code, u.cookie)), code).toEqual(refusal(403, 'invalid_code'));
        expect(row(u.id), code).toEqual(['0', 'false', 'false']);
      }
      expect((await send(u.code, u.cookie)).status).toBe(200);
    });
    it('R4 [red]: a wrong entry is 403 invalid_code and counted (the refusal commits); the fifth voids, and the right code is then refused the same way [red if: the refusal rolls back its count]', async () => {
      const u = await afterReset();
      const wrong = u.code === '00000000' ? '00000001' : '00000000';
      for (const [i, code] of [wrong, wrong, wrong, wrong, wrong].entries()) {
        const r = await send(code, u.cookie);
        expect(await answer(r), code).toEqual(refusal(403, 'invalid_code'));
        expect(r.headers.get('x-poly-commit'), 'the internal header never leaves').toBeNull();
        expect(row(u.id)![0], code).toBe(String(i + 1));
      }
      expect(await answer(await send(u.code, u.cookie))).toEqual(refusal(403, 'invalid_code'));
      expect(row(u.id)).toEqual(['5', 'false', 'true']);
    });
    it('R4 [red]: with no pending reset it is the same 403 invalid_code; with no session 401; for a user with a second step 403 second_step_already_set [red if: the route is open, or is not the anchor class]', async () => {
      const plain = e.seedUser();
      const { cookie } = await e.signIn(plain.email, auth);
      expect(await answer(await send('12345678', cookie))).toEqual(refusal(403, 'invalid_code'));
      expect((await send('12345678', '')).status).toBe(401);
      const t = sessionWithHandle(e.db, e.seedUser({ secondStepAt: true }).id);
      const enrolled = await send('12345678', await e.cookieForToken(t.token, auth));
      expect([enrolled.status, ((await enrolled.json()) as any).code]).toEqual([403, 'second_step_already_set']);
    });
  });
});

// POLY-169 ruling addendum A3: a magic-link sign-in lands on the offer, and the caller chooses no target.
describe('POLY-169 A3: /sign-in/magic-link takes an address and sets its own targets', () => {
  let auth: any;
  beforeAll(async () => { auth = await e.mk('real-domain'); });
  it("A3: the mailed link's callbackURL is /passkey-offer and its errorCallbackURL /sign-in [red if: the link lands on / and the offer is never met]", async () => {
    const u = e.seedUser();
    e.mails.length = 0;
    expect((await e.handle(post('/sign-in/magic-link', { email: u.email }), auth)).status).toBe(200);
    const link = new URL(e.mails.find((m) => m.email === u.email)!.url);
    expect([link.searchParams.get('callbackURL'), link.searchParams.get('errorCallbackURL')]).toEqual(['/passkey-offer', '/sign-in']);
  });
  it.each([['callbackURL', '/'], ['errorCallbackURL', '/sign-in'], ['newUserCallbackURL', '/'], ['name', 'x']])('A3: a body with %s is 400 body_refused, and nothing is mailed [red if: the caller chooses a target]', async (key, value) => {
    const u = e.seedUser();
    e.mails.length = 0;
    const r = await e.handle(post('/sign-in/magic-link', { email: u.email, [key]: value }), auth);
    expect([r.status, ((await r.json()) as any).code]).toEqual([400, 'body_refused']);
    await new Promise((done) => setTimeout(done, 200));
    expect(e.mails).toEqual([]);
  });
});

// POLY-101 criterion 1, standing form: what a version bump that adds a route looks like to this suite. Two synthetic routes:
// one whose literal path fits the listed template /callback/:id (only the hook can refuse it), one marked isAction: false.
describe('route policy control: a synthetic plugin (POLY-101)', () => {
  const FITS = '/callback/qa-bump';
  const NO_ACTION = '/qa-noaction';
  const reached = async (c: any) => c.json({ reached: true });
  const plugin = {
    id: 'qa-bump',
    endpoints: {
      qaBump: createAuthEndpoint(FITS, { method: 'GET' }, reached),
      qaNoAction: createAuthEndpoint(NO_ACTION, { method: 'GET', metadata: { isAction: false } }, reached),
    },
  };
  const bumped = (extra: (o: any) => any = (o) => o) => e.mk('real-domain', (o) => extra({ ...o, plugins: [...o.plugins, plugin] }));
  const answer = async (r: Response) => ({ status: r.status, body: await body(r) });
  const HOOK_404 = { status: 404, body: expect.objectContaining({ message: 'Not found' }) };
  const REACHED = { status: 200, body: { reached: true } };

  it('the predicate names both synthetic routes against AUTH_ROUTES, and nothing once both are listed  [red if: the predicate filters on isAction, or names nothing]', async () => {
    const auth = await bumped();
    expect(routeDiff(auth.api, e.A.AUTH_ROUTES)).toEqual({ unclassified: [FITS, NO_ACTION], dead: [] });
    const classified = { ...e.A.AUTH_ROUTES, [FITS]: { class: 'open' }, [NO_ACTION]: { class: 'open' } };
    expect(routeDiff(auth.api, classified)).toEqual({ unclassified: [], dead: [] });
  });

  it('both synthetic routes answer 404 while unlisted, and each of the two refusals holds on its own  [red if: the hook lets an unlisted path through, or the handler passes a path no template matches]', async () => {
    const auth = await bumped();
    for (const p of [FITS, NO_ACTION]) {
      expect(await answer(await auth.handler(get(p))), `auth.handler ${p}`).toEqual(HOOK_404);
      expect(await answer(await e.handle(get(p), auth)), `handleAuthRequest ${p}`).toEqual(HOOK_404);
    }
    // Without the hook both are real routes (so the 404s above were refusals, not a route that never existed).
    const hookless = await bumped((o) => ({ ...o, hooks: { ...o.hooks, before: undefined } }));
    for (const p of [FITS, NO_ACTION]) expect(await answer(await hookless.handler(get(p))), `hookless auth.handler ${p}`).toEqual(REACHED);
    // The handler's own refusal covers the path no template matches. POLY-88: it also refuses a /callback/<id> whose provider is not configured,
    // a second line before BetterAuth (seceng, "Three standing pins" item 3). That the hook alone refuses is the pair above: hookless
    // auth.handler reaches the route, and with the hook it answers 404.
    expect(await answer(await e.handle(get(NO_ACTION), hookless)), 'handler refusal without the hook').toEqual(HOOK_404);
    expect(await answer(await e.handle(get(FITS), hookless)), 'the handler refuses an unconfigured provider id').toEqual(HOOK_404);
    expect((await e.handle(get('/callback/google'), hookless)).status, 'control: a configured provider id passes, so the 404 is the provider check and not a blanket refusal').not.toBe(404);
  });
});
