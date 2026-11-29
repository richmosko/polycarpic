// POLY-88 (ruling @ f353842c R3, R7; seceng O3, O13, O17, B3, T3, T9). The closed body of /sign-in/social, redirect targets, the rate
// limits, and the password length on all three paths that set a password. Every refusal asserts its status and code, and has a positive twin.
// Titles end with [red if: <mutation>].
import { inspect } from 'node:util';
import { hashPassword, verifyPassword } from 'better-auth/crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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

// POLY-168 (ruling @ b0ae19c7 R1, R2, A1; seceng P5-P10, P15-P19): the bundled common-password list and the code-point minimum.
const TOO_COMMON = [400, { code: 'PASSWORD_TOO_COMMON', message: 'PASSWORD_TOO_COMMON' }] as const;
const SHORT = [400, { code: 'PASSWORD_TOO_SHORT', message: 'Password too short' }] as const;
const LONG = [400, { code: 'PASSWORD_TOO_LONG', message: 'Password too long' }] as const;
const UNLISTED = 'Zq7#vK2mXp'; // 10 characters, not on the list
const hashOf = (uid: string) => must(`SELECT password FROM public.account WHERE user_id = '${uid}' AND provider_id = 'credential'`, e.db).rows[0]![0]!;
const sessionsOf = (uid: string) => e.count(`SELECT 1 FROM public.session WHERE user_id = '${uid}'`);

/**
 * One account on one of the three set paths (P7). `send` posts `password` there; `unchanged` asserts that nothing was written (P9);
 * `applied` asserts that an accepted password took effect. A refusal spends nothing, so one target takes many refusals, then one accept.
 */
type Target = { send(password: string, a?: any): Promise<Response>; unchanged(): Promise<void>; applied(): Promise<void> };
const TARGETS: Record<string, () => Promise<Target>> = {
  '/sign-up/email': async () => {
    const email = mail('pwset');
    const o = seedOwnerEntity(e.db);
    const t = seedInvitation({ db: e.db, email, role: 'viewer', entityId: o.entityId, as: o.ownerId });
    return {
      send: (password, a = auth) => e.handle(post('/sign-up/email', { email, password, name: 'P', invitationToken: t }), a),
      unchanged: async () => {
        expect(userIds(e.db, email), 'no user').toEqual([]);
        expect(e.count(`SELECT 1 FROM public.account a JOIN public."user" u ON u.id = a.user_id WHERE u.email = '${email}'`), 'no account').toBe(0);
        expect(inviteRow(e.db, t), 'invitation unclaimed').toEqual(['', '', '']);
      },
      applied: async () => expect(claimedBy(e.db, t)).toBe(userIds(e.db, email)[0]),
    };
  },
  '/reset-password': async () => {
    const u = e.seedUser();
    const n = mm.sent.length;
    const r = await e.handle(post('/request-password-reset', { email: u.email }), auth);
    expect(r.status, await r.clone().text()).toBe(200);
    expect(await sentCount(mm, n + 1)).toBe(true);
    const token = fragmentTokenIn(lastTo(mm, u.email)!);
    const before = hashOf(u.id);
    const live = verifications();
    return {
      send: (password, a = auth) => e.handle(post('/reset-password', { token, newPassword: password }), a),
      unchanged: async () => {
        expect(hashOf(u.id), 'the hash').toBe(before);
        expect(verifications(), 'the reset token is not spent').toBe(live);
        expect((await e.signIn(u.email, auth)).res.status, 'the old password signs in').toBe(200);
      },
      applied: async () => expect(hashOf(u.id)).not.toBe(before),
    };
  },
  '/change-password': async () => {
    const u = e.seedUser();
    const { cookie } = await e.signIn(u.email, auth);
    await e.signIn(u.email, auth); // a second session, which a change would revoke
    const before = hashOf(u.id);
    let sessions = sessionsOf(u.id);
    return {
      send: (password, a = auth) => e.handle(post('/change-password', { currentPassword: PW, newPassword: password, revokeOtherSessions: true }, cookie), a),
      unchanged: async () => {
        expect(hashOf(u.id), 'the hash').toBe(before);
        expect(sessionsOf(u.id), 'no session revoked').toBe(sessions);
        expect((await e.signIn(u.email, auth)).res.status, 'the old password signs in').toBe(200);
        sessions += 1; // the sign-in just made
      },
      applied: async () => {
        expect(hashOf(u.id)).not.toBe(before);
        expect(sessionsOf(u.id), 'the other sessions are revoked').toBe(1);
      },
    };
  },
};
const PATHS = Object.keys(TARGETS);
const accepts = async (t: Target, password: string) => {
  const r = await t.send(password);
  expect(r.status, `${JSON.stringify(password)}: ${await r.clone().text()}`).toBe(200);
  await t.applied();
};

describe('POLY-168: a password on the common list is refused on every path that sets one', () => {
  for (const path of PATHS) {
    it(`${path}: a listed password in any case, with surrounding spaces or full-width, is 400 PASSWORD_TOO_COMMON with nothing written; then an unlisted 10-character password is accepted  [red if: this path is not checked, the candidate is not normalised, or the refusal writes first]`, async () => {
      const t = await TARGETS[path]!();
      for (const pw of ['1234567890', 'password1234', 'PASSWORD1234', '  qwertyuiop  ', 'ｑｗｅｒｔｙｕｉｏｐ', 'polycarpic'])
        expect(await body(await t.send(pw)), JSON.stringify(pw)).toEqual(TOO_COMMON);
      await t.unchanged();
      await accepts(t, UNLISTED);
    });
    it(`${path}: a listed entry inside a longer password is accepted: the whole value only  [red if: substring or prefix matching]`, async () => {
      await accepts(await TARGETS[path]!(), 'qwertyuiop under a quiet harbour');
    });
    it(`${path}: the minimum counts code points after trimming: '123456789 ' and 5 emoji (10 UTF-16 units) are 400 PASSWORD_TOO_SHORT with nothing written; 10 emoji are accepted  [red if: the code-point check is removed, counts UTF-16 units, or counts before trimming]`, async () => {
      const t = await TARGETS[path]!();
      const five = '🦊🐙🦉🐝🦔';
      expect(five.length).toBe(10);
      for (const pw of [five, '123456789 ', '   abcdefgh   ']) expect(await body(await t.send(pw)), JSON.stringify(pw)).toEqual(SHORT);
      await t.unchanged();
      await accepts(t, `${five}🦒🦓🦘🦙🦚`);
    });
  }
});

describe('POLY-168: the refusal says nothing about accounts, costs no hash and logs nothing of the password', () => {
  it('P10 (A1.4): an address that already has an account gets the same answer with a listed and an unlisted password, and the invitation stays unclaimed  [red if: the list changes what a caller learns about an account]', async () => {
    const u = e.seedUser({ email: mail('pwtaken') });
    const o = seedOwnerEntity(e.db);
    const t = seedInvitation({ db: e.db, email: u.email, role: 'viewer', entityId: o.entityId, as: o.ownerId });
    const send = async (password: string) => body(await e.handle(post('/sign-up/email', { email: u.email, password, name: 'P', invitationToken: t }), auth));
    const unlisted = await send(UNLISTED);
    expect([unlisted[0], (unlisted[1] as { code?: string }).code]).toEqual([422, 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL']);
    expect(await send('1234567890')).toEqual(unlisted);
    expect(inviteRow(e.db, t)).toEqual(['', '', '']);
  });
  it('P8: sign-in with a listed or a short password answers the same 401 for a known address, an unknown one and an account with no password  [red if: the check runs on the timing hashes of sign-in, which would name the unknown address]', async () => {
    const known = e.seedUser();
    const noPassword = e.seedUser({ password: false });
    for (const password of ['1234567890', 'abc']) {
      const answers = [];
      for (const email of [known.email, mail('nobody'), noPassword.email]) answers.push(await body(await e.handle(post('/sign-in/email', { email, password }), auth)));
      expect(answers, password).toEqual(Array(3).fill([401, { code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid email or password' }]));
    }
  });
  it('P19: an account whose stored password is on the list still signs in  [red if: sign-in checks the list, or an existing password is forced to change]', async () => {
    const u = e.seedUser({ password: false });
    const hash = await (await auth.$context).password.hash('1234567890'); // outside any endpoint: passes (A1.1)
    must(`INSERT INTO public.account (account_id, provider_id, user_id, password, updated_at) VALUES ('${u.id}', 'credential', '${u.id}', '${hash}', now())`, e.db);
    const r = await e.handle(post('/sign-in/email', { email: u.email, password: '1234567890' }), auth);
    expect(r.status, await r.clone().text()).toBe(200);
  });
  for (const path of PATHS)
    it(`${path}: P16, P5: a refused password is never hashed, and an accepted one is hashed exactly as typed  [red if: scrypt runs before the refusal, or the normalised form is what gets stored]`, async () => {
      const hashed: string[] = [];
      const counting = await providerAuth(e, (o) => ({ ...o, emailAndPassword: { ...o.emailAndPassword, password: { hash: async (pw: string) => { hashed.push(pw); return hashPassword(pw); }, verify: verifyPassword } } }), { mailer: mm });
      const t = await TARGETS[path]!();
      hashed.length = 0;
      expect(await body(await t.send('  QWERTYUIOP ', counting))).toEqual(TOO_COMMON);
      expect(await body(await t.send('123456789 ', counting))).toEqual(SHORT);
      expect(hashed).toEqual([]);
      const typed = '  Ｑｕｉｅｔ Harbour At Dawn  ';
      const r = await t.send(typed, counting);
      expect(r.status, await r.clone().text()).toBe(200);
      expect(hashed).toEqual([typed]);
    });
  for (const path of PATHS)
    it(`${path}: P17: a list refusal logs one auth.password_refused_common with the path, and no log or console argument ever holds the password or its normalised form  [red if: the password, a request body or an error carrying either is logged]`, async () => {
      const events: [string, unknown][] = [];
      const printed: unknown[] = [];
      const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((k) => vi.spyOn(console, k).mockImplementation((...a: unknown[]) => { printed.push(...a); }));
      try {
        const logged = await providerAuth(e, (o) => o, { mailer: mm, log: (event: string, fields: unknown) => { events.push([event, fields]); } });
        const t = await TARGETS[path]!();
        events.length = 0;
        expect(await body(await t.send('  QwErTyUiOp  ', logged))).toEqual(TOO_COMMON);
        // the field is `route`: the log schema (packages/config/src/log.ts) drops a field named `path`
        expect(events.filter(([n]) => n === 'auth.password_refused_common')).toEqual([['auth.password_refused_common', { route: path }]]);
        const ok = await t.send('A Quiet Harbour At Dawn 9', logged);
        expect(ok.status).toBe(200);
        const all = [...events, ...printed].map((x) => inspect(x, { depth: 8, showHidden: true, breakLength: Infinity })).join('\n').toLowerCase();
        for (const s of ['qwertyuiop', 'quiet harbour']) expect(all, s).not.toContain(s);
      } finally {
        for (const s of spies) s.mockRestore();
      }
    });
});

describe('O17, POLY-168 P18: a password is 10 to 128 characters on every path that sets one', () => {
  const pw = (n: number) => 'q7#zv-Lm2!'.repeat(20).slice(0, n); // not on the list, and no surrounding space at any length
  it('/sign-up/email: 9 and 129 are refused with no user and the invitation unclaimed; 10 and 128 sign up  [red if: minPasswordLength or maxPasswordLength is removed]', async () => {
    for (const [len, accept] of [[9, 'no'], [129, 'no'], [10, 'yes'], [128, 'yes']] as const) {
      const email = mail(`pw${len}`);
      const o = seedOwnerEntity(e.db);
      const t = seedInvitation({ db: e.db, email, role: 'viewer', entityId: o.entityId, as: o.ownerId });
      const r = await e.handle(post('/sign-up/email', { email, password: pw(len), name: 'P', invitationToken: t }), auth);
      if (accept === 'yes') {
        expect(r.status, `${len}: ${await r.clone().text()}`).toBe(200);
        expect(claimedBy(e.db, t)).toBe(userIds(e.db, email)[0]);
      } else {
        expect(await body(r), String(len)).toEqual(len < 10 ? SHORT : LONG);
        expect(userIds(e.db, email)).toEqual([]);
        expect(inviteRow(e.db, t)).toEqual(['', '', '']);
      }
    }
  });
  for (const path of ['/reset-password', '/change-password'])
    it(`${path}: 9 and 129 are refused with nothing written; then 10 is accepted  [red if: this path keeps the library default of 8, or a refusal spends the token or revokes a session]`, async () => {
      const t = await TARGETS[path]!();
      expect(await body(await t.send(pw(9)))).toEqual(SHORT);
      expect(await body(await t.send(pw(129)))).toEqual(LONG);
      await t.unchanged();
      await accepts(t, pw(10));
    });
  for (const path of ['/reset-password', '/change-password'])
    it(`${path}: 128 is accepted  [red if: the maximum drops below 128]`, async () => {
      await accepts(await TARGETS[path]!(), pw(128));
    });
  it('an existing password shorter than 10 still signs in  [red if: sign-in applies the minimum]', async () => {
    const u = e.seedUser({ password: false });
    const ctx = await auth.$context;
    const hash = await ctx.password.hash('short1234');
    must(`INSERT INTO public.account (account_id, provider_id, user_id, password, updated_at) VALUES ('${u.id}', 'credential', '${u.id}', '${hash}', now())`, e.db);
    expect((await e.handle(post('/sign-in/email', { email: u.email, password: 'short1234' }), auth)).status).toBe(200);
  });
});
