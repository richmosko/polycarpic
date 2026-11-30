// POLY-86 criteria 2, 15 (ARCH §2.2 pinned options; ruling R1, R7; seceng S3, S6, S12, S16b). Pure: builds the exported
// configuration and asserts each pinned option on it. Titles end with [red if: <mutation>].
import { describe, expect, it } from 'vitest';
import { authOptions } from './options.ts';
import { stripImage, userUpdateBefore } from './user-hooks.ts';

const input = { secret: 'x'.repeat(48), baseURL: 'https://app.qa.test/some/path', tlsMode: 'real-domain' as const, requireClientIp: true, sendMagicLink: async () => {} };
const o: any = authOptions(input);
const plugin = (id: string) => (o.plugins ?? []).find((p: any) => p.id === id);
const hook = async (model: 'user' | 'account', when: 'create' | 'update', data: Record<string, unknown>) => {
  const r = await o.databaseHooks[model][when].before(data, null);
  return (r && typeof r === 'object' && 'data' in r ? r.data : data) as Record<string, unknown>;
};

describe('pinned options (criterion 2)', () => {
  it('account.encryptOAuthTokens is true  [red if: IdP tokens stored in the clear]', () => expect(o.account.encryptOAuthTokens).toBe(true));

  it('account create and update before-hooks set accessToken, refreshToken and idToken to null and keep the rest (POLY-88 O10)  [red if: either hook is missing or passes a provider token through]', async () => {
    for (const when of ['create', 'update'] as const) {
      const out = await hook('account', when, { idToken: 'JWT', accessToken: 'at', refreshToken: 'rt', providerId: 'google' });
      expect([out.idToken, out.accessToken, out.refreshToken], when).toEqual([null, null, null]);
      expect(out.providerId, when).toBe('google');
    }
  });

  it('twoFactor: allowPasswordless, no otpOptions, skipVerificationOnEnable unset, trusted device <= 30 days  [red if: any of these drifts]', () => {
    const t = plugin('two-factor');
    expect(t, 'twoFactor installed').toBeDefined();
    expect(t.options?.allowPasswordless).toBe(true);
    expect(t.options?.otpOptions).toBeUndefined();
    expect(t.options?.skipVerificationOnEnable).toBeUndefined();
    expect(t.options?.trustDeviceMaxAge).toBeLessThanOrEqual(30 * 86400);
    expect(t.options?.trustDeviceMaxAge).toBeGreaterThan(0);
  });

  it('plugins are exactly twoFactor, magicLink, passkey, the second-step anchor and (R7, last) cookie-lifetime: no bearer, no extras  [red if: bearer or any unreviewed plugin is installed]', () => {
    const ids = (o.plugins ?? []).map((p: any) => p.id);
    expect([...ids].sort()).toEqual(['common-password', 'cookie-lifetime', 'magic-link','passkey', 'second-step-anchor', 'two-factor']);
    expect(ids.at(-1)).toBe('cookie-lifetime'); // R7: last in plugins[]
  });

  it('R8: authOptions fixes the cookie prefix and attributes itself: __Secure-better-auth, secure, lax, Path=/api/auth, httpOnly; useSecureCookies stays false; cookieCache off  [red if: the defaults leak, or an input can change them]', () => {
    expect(o.advanced?.cookiePrefix).toBe('__Secure-better-auth');
    expect(o.advanced?.defaultCookieAttributes).toMatchObject({ secure: true, sameSite: 'lax', path: '/api/auth', httpOnly: true });
    expect(o.advanced?.useSecureCookies ?? false).toBe(false);
    expect(o.session.cookieCache?.enabled ?? false).toBe(false);
  });

  it('deleteUser is off; sign-in with password on; a password reset revokes sessions; autoSignInAfterVerification unset  [red if: deleteUser enabled, revokeSessionsOnPasswordReset false, or auto sign-in on verify (H2)]', () => {
    expect(o.user?.deleteUser?.enabled ?? false).toBe(false);
    expect(o.emailAndPassword.enabled).toBe(true);
    expect(o.emailAndPassword.revokeSessionsOnPasswordReset).toBe(true);
    expect(o.emailVerification?.autoSignInAfterVerification).toBeUndefined();
  });

  // POLY-169 K1 (seceng conditions §1): what lets the button work with no address, and what makes one passkey two factors.
  it('passkey: residentKey and userVerification are required, and the attestation type is left at none  [red if: either is preferred, or an attestation is asked for]', () => {
    const p = o.plugins.find((x: any) => x.id === 'passkey');
    expect(p.options.authenticatorSelection).toStrictEqual({ residentKey: 'required', userVerification: 'required' });
    expect(p.options.attestationType).toBeUndefined();
  });

  // POLY-169 I1, I2 (seceng conditions §5): a session lives a day from its last use; BetterAuth refreshes it at most hourly.
  it('session: freshAge 30 days, expiresIn 1 day, updateAge 1 hour, cookieCache off  [red if: a window drifts or a revoked session survives in a cookie cache]', () => {
    expect(o.session.freshAge).toBe(30 * 86400);
    expect(o.session.expiresIn).toBe(86400);
    expect(o.session.updateAge).toBe(3600);
    expect(o.session.cookieCache?.enabled ?? false).toBe(false);
  });

  it('recentAuthAt and secondStepAt are additionalFields with input: false  [red if: a request body can set either]', () => {
    expect(o.session.additionalFields.recentAuthAt.input).toBe(false);
    expect(o.user.additionalFields.secondStepAt.input).toBe(false);
  });

  it('S6: rate limiter on, storage memory  [red if: storage is database, so S1 rollbacks erase failed-attempt counters]', () => {
    expect(o.rateLimit?.enabled).toBe(true);
    expect(o.rateLimit?.storage).toBe('memory');
  });

  it("S3/S12: backgroundTasks, disableCSRFCheck and disableOriginCheck unset; trustedOrigins is exactly baseURL's origin  [red if: late work escapes the transaction, or the origin check is relaxed]", () => {
    expect(o.advanced?.backgroundTasks).toBeUndefined();
    expect(o.advanced?.disableCSRFCheck).toBeFalsy();
    expect(o.advanced?.disableOriginCheck).toBeFalsy();
    expect(o.advanced?.crossSubDomainCookies?.enabled ?? false).toBe(false);
    expect(o.trustedOrigins).toEqual(['https://app.qa.test']);
  });

  it('the database is the routing pool, not a pool or dialect we construct  [red if: options.database is a PostgresDialect or a drizzle adapter]', () => {
    expect(typeof o.database?.connect).toBe('function');
    expect(typeof o.database?.query).toBe('function');
  });

  it('there is no test or relaxation switch: the options are identical for a given input regardless of the environment  [red if: authOptions reads process.env (S18)]', () => {
    const snap = () => JSON.stringify(authOptions(input), (_k, v) => (typeof v === 'function' ? 'fn' : v));
    const before = snap();
    process.env.E2E = '1';
    process.env.POLY_TEST = '1';
    try { expect(snap()).toBe(before); } finally { delete process.env.E2E; delete process.env.POLY_TEST; }
  });
});

describe('POLY-146 AC1: tokens are stored hashed  [red if: either option is plain or unset]', () => {
  it('verification.storeIdentifier is hashed', () => expect(o.verification.storeIdentifier).toBe('hashed'));
  it('the magic-link plugin stores its token hashed', () => {
    const m = plugin('magic-link');
    expect(m, 'magicLink installed').toBeDefined();
    expect(m.options?.storeToken, 'if a version stops exposing plugin options, the tests/db magic-link case is the proof').toBe('hashed');
  });
});

describe('image rule (criterion 15, S16b)', () => {
  const bad = ['https://evil.example/a.png', '/avatar.png', '/\\evil.example', '//evil.example/a.png', 'data:image/png;base64,AA', 'javascript:alert(1)'];
  for (const when of ['create', 'update'] as const)
    it(`user.${when}.before nulls every image value until upload exists  [red if: a provider picture URL or a path is stored (CSP img-src 'self' blocks it)]`, async () => {
      // create.before also needs a transaction (tests/db), so its image rule is the pure stripImage it calls; update.before is pure.
      const run = async (d: Record<string, unknown>) => (when === 'create' ? stripImage(d) : (await userUpdateBefore(d)).data);
      for (const image of bad) expect((await run({ name: 'n', image })).image, image).toBeNull();
      expect((await run({ name: 'keep', image: 'x' })).name).toBe('keep');
    });
});

// POLY-88 (ruling @ f353842c R7; seceng O5, O8, O9, O17). The provider rules, on the exported configuration with both providers on.
describe('POLY-88 provider options', () => {
  const secret = ['qa', 'provider', 'x'.repeat(20)].join('-');
  const on: any = authOptions({ ...input, google: { clientId: 'qa-google', clientSecret: secret }, github: { clientId: 'qa-github', clientSecret: secret } });
  it('accountLinking is exactly the ruled object and storeAccountCookie is unset  [red if: implicit linking is on, a provider is trusted, a different or unverified email links, or the last account can be unlinked]', () => {
    expect(on.account.accountLinking).toEqual({ enabled: true, disableImplicitLinking: true, trustedProviders: [], allowDifferentEmails: false, requireLocalEmailVerified: true, updateUserInfoOnLink: false, allowUnlinkingAll: false });
    expect(on.account.storeAccountCookie).toBeUndefined();
  });
  it('the password is 10 to 128 characters, set explicitly (POLY-168)  [red if: either option is left to the library default of 8 and 128]', () => {
    expect([on.emailAndPassword.minPasswordLength, on.emailAndPassword.maxPasswordLength]).toEqual([10, 128]);
  });
  it('POLY-168 R1.4d: the common-password plugin is installed, cookieLifetime is still last, and no other plugin touches password in its init  [red if: the list check is not installed, or another plugin replaces password.hash]', () => {
    const ids = (on.plugins ?? []).map((p: any) => p.id);
    expect(ids).toContain('common-password');
    expect(ids.at(-1)).toBe('cookie-lifetime');
    for (const p of on.plugins.filter((x: any) => x.id !== 'common-password')) expect(String(p.init ?? ''), p.id).not.toMatch(/password\s*[:.=]/);
  });
  it('POLY-168 R3.4: no AuthInput field turns the list off or names another one  [red if: a caller can build auth without the check]', () => {
    const off: any = authOptions({ ...input, commonPasswordsPath: '/dev/null', commonPasswords: new Set(), skipCommonPasswordCheck: true } as never);
    expect((off.plugins ?? []).map((p: any) => p.id)).toContain('common-password');
  });
  it('/sign-in/social and /link-social are limited to 5 a minute, and /callback/* stays  [red if: either leaves LIMITED]', () => {
    for (const p of ['/sign-in/social', '/link-social', '/unlink-account', '/callback/*']) expect(on.rateLimit.customRules[p], p).toEqual({ window: 60, max: 5 });
  });
  it('neither provider adds or drops a scope, asks for offline access, trusts disableSignUp, or maps the profile  [red if: a scope, accessType or mapProfileToUser is configured]', () => {
    for (const p of ['google', 'github']) for (const k of ['scope', 'accessType', 'disableDefaultScope', 'mapProfileToUser']) expect(on.socialProviders[p][k], `${p}.${k}`).toBeUndefined();
  });
  describe('Google: only a literal true email_verified is proof (C-05)', () => {
    const idToken = (claims: Record<string, unknown>) => ['{"alg":"none"}', JSON.stringify({ sub: 's1', email: 'a@qa.test', name: 'N', picture: 'https://example.invalid/p.png', ...claims })].map((x) => Buffer.from(x).toString('base64url')).join('.') + '.';
    const info = (claims: Record<string, unknown>) => on.socialProviders.google.getUserInfo({ idToken: idToken(claims) });
    it('email_verified true gives the user, verified, with no picture  [red if: the override refuses everyone, or keeps the image]', async () => {
      const r = await info({ email_verified: true });
      expect([r?.user?.email, r?.user?.emailVerified, r?.user?.image]).toEqual(['a@qa.test', true, undefined]);
    });
    for (const [label, claims] of [['false', { email_verified: false }], ['absent', {}], ['the string "false"', { email_verified: 'false' }], ['the string "true"', { email_verified: 'true' }], ['1', { email_verified: 1 }], ['a non-string email', { email_verified: true, email: ['a@qa.test'] }]] as const)
      it(`${label} gives null  [red if: the claim is read for truthiness, or the library default is used]`, async () => {
        expect(await info(claims as Record<string, unknown>)).toBeNull();
      });
    it('no ID token gives null  [red if: the override reads userinfo with the access token]', async () => {
      expect(await on.socialProviders.google.getUserInfo({ accessToken: 'at' })).toBeNull();
    });
  });
});
