// POLY-86 criterion 3, 10 (ARCH §3.1c table; ruling R3). Pure shape of AUTH_ROUTES; the live-instance coverage and the per-class
// behaviour run in tests/db/auth-route-policy.test.ts (needs Postgres). Titles end with [red if: <mutation>].
import { beforeAll, describe, expect, it } from 'vitest';
import { AUTH_ROUTES, SIGN_IN_PATHS, USER_INSERTING, matchAuthPath, refusedByHandle } from './route-policy.ts';

const R = AUTH_ROUTES as Record<string, { class: string; insertsUser?: true; realDomainOnly?: true; whenSession?: string; setsPassword?: true }>;
const of = (c: string) => Object.entries(R).filter(([, r]) => r.class === c).map(([p]) => p).sort();

describe('AUTH_ROUTES', () => {
  it('holds the 54 paths of ARCH §3.1c (47, the two anchor routes and the three reauth routes of POLY-150, the POLY-137 cancel-hold and POLY-169\'s confirm-reset-code), each with one of the six classes  [red if: a path is dropped or given a seventh class]', () => {
    expect(Object.keys(R)).toHaveLength(54);
    expect(of('reauth')).toEqual(['/second-step/reauth', '/second-step/reauth/begin', '/second-step/reauth/passkey']);
    expect(of('anchor')).toEqual(['/second-step/confirm-code', '/second-step/confirm-reset-code', '/second-step/send-code']);
    for (const [p, r] of Object.entries(R)) {
      expect(['open', 'enrolment', 'step-up', 'anchor', 'reauth', 'blocked'], p).toContain(r.class);
      expect(p.startsWith('/'), p).toBe(true);
    }
  });

  it('blocked is exactly the 14 token- and secret-bearing routes (POLY-137 R2.1 blocks GET /reset-password/:token)  [red if: /get-session, /list-sessions, an IdP-token route or deleteUser is not blocked]', () => {
    expect(of('blocked')).toEqual([
      '/account-info', '/delete-user', '/delete-user/callback', '/get-access-token', '/get-session', '/list-sessions', '/refresh-token',
      '/reset-password/:token', '/revoke-session', '/two-factor/get-totp-uri', '/two-factor/send-otp', '/two-factor/verify-otp', '/update-session', '/verify-password',
    ].sort());
  });

  it('step-up is exactly the 7 routes of the table, /revoke-other-sessions included (A-38)  [red if: /revoke-other-sessions is open]', () => {
    expect(of('step-up')).toEqual(['/change-email', '/link-social', '/passkey/delete-passkey', '/revoke-other-sessions', '/two-factor/disable', '/two-factor/generate-backup-codes', '/unlink-account'].sort());
  });

  it('enrolment holds passkey registration and /two-factor/enable; verify-totp is open without a session and enrolment with one; verify-backup-code is open without a session and carries a whenSession rule  [red if: the split paths lose whenSession]', () => {
    expect(of('enrolment')).toEqual(expect.arrayContaining(['/passkey/generate-register-options', '/passkey/verify-registration', '/two-factor/enable']));
    expect(R['/two-factor/verify-totp']).toMatchObject({ class: 'open', whenSession: 'enrolment' });
    expect(R['/two-factor/verify-backup-code']).toMatchObject({ class: 'open' });
    expect(R['/two-factor/verify-backup-code'].whenSession).toBeDefined();
  });

  it('USER_INSERTING is derived from insertsUser: sign-up/email, callback/:id, magic-link/verify; /sign-in/social carries no flag  [red if: a user-inserting route is unflagged (the handler would not wrap it), or /sign-in/social is flagged]', () => {
    expect(Object.entries(R).filter(([, r]) => r.insertsUser).map(([p]) => p).sort()).toEqual(['/callback/:id', '/magic-link/verify', '/sign-up/email']);
    expect([...USER_INSERTING].sort()).toEqual(['/callback/:id', '/magic-link/verify', '/sign-up/email']);
    expect(R['/sign-in/social'].insertsUser).toBeUndefined();
  });

  it('POLY-168 R1.2: setsPassword marks /sign-up/email, /reset-password and /change-password, and nothing else  [red if: a set path is unflagged (unchecked), or a sign-in path is flagged]', () => {
    expect(Object.entries(R).filter(([, r]) => r.setsPassword).map(([p]) => p).sort()).toEqual(['/change-password', '/reset-password', '/sign-up/email']);
  });

  it('POLY-170 R2: hashes marks exactly the nine routes that run scrypt, each of them reachable  [red if: a route that hashes is unmarked, so it takes no ticket before its transaction; or a route that does not hash is marked]', () => {
    const marked = Object.entries(R as Record<string, { class: string; hashes?: true }>).filter(([, r]) => r.hashes);
    expect(marked.map(([p]) => p).sort()).toEqual(['/change-password', '/reset-password', '/second-step/reauth', '/second-step/send-code', '/sign-in/email', '/sign-up/email', '/two-factor/disable', '/two-factor/enable', '/two-factor/generate-backup-codes']);
    expect(marked.filter(([, r]) => r.class === 'blocked')).toEqual([]);
  });

  // POLY-169 H1, B1-B5, R4 (seceng conditions §2, §6, §7). The exact hashes set above is unchanged: none of these three runs scrypt.
  it('POLY-169 H1: the passkey sign-in\'s two routes and the read-out check carry no hashes mark and no user insert  [red if: a button sign-in takes a hash ticket and can be answered busy]', () => {
    for (const p of ['/passkey/generate-authenticate-options', '/passkey/verify-authentication', '/second-step/confirm-reset-code']) {
      expect((R as Record<string, { hashes?: true }>)[p], p).toBeDefined();
      expect((R as Record<string, { hashes?: true }>)[p]!.hashes, p).toBeUndefined();
      expect(R[p]!.insertsUser, p).toBeUndefined();
    }
  });
  it('POLY-169: /second-step/confirm-reset-code is the anchor class, and the passkey sign-in is open and outside the second-step hold  [red if: the check is open, or the hold covers the button]', () => {
    expect(R['/second-step/confirm-reset-code']).toStrictEqual({ class: 'anchor' });
    expect(R['/passkey/verify-authentication']).toStrictEqual({ class: 'open' });
    expect(SIGN_IN_PATHS.has('/passkey/verify-authentication')).toBe(false);
  });
  it('POLY-169 B5, R4: the rate limit covers both passkey sign-in routes and the read-out check, five a minute  [red if: an anonymous caller writes challenge rows without a limit, or the read-out check is unlimited]', async () => {
    const { authOptions } = await import('./options.ts');
    const rules = authOptions({ secret: 'x'.repeat(48), baseURL: 'https://app.qa.test', tlsMode: 'real-domain', requireClientIp: true }).rateLimit.customRules as Record<string, unknown>;
    for (const p of ['/passkey/generate-authenticate-options', '/passkey/verify-authentication', '/second-step/confirm-reset-code']) expect(rules[p], p).toStrictEqual({ window: 60, max: 5 });
  });

  // The behaviour (where a provider sign-in lands) is tests/db/provider-callback.test.ts through LOGIN_TARGET; FLOW_STARTS is not exported.
  it("POLY-169 R1.3: a provider sign-in's pinned callbackURL is /passkey-offer, and a new account's stays the set-up page  [red if: the target is / and a provider sign-in never meets the offer]", async () => {
    const { readFileSync } = await import('node:fs');
    const line = readFileSync(new URL('./route-policy.ts', import.meta.url), 'utf8').split('\n').find((l) => l.trimStart().startsWith("'/sign-in/social': { keys:"));
    expect(line).toContain("targets: { callbackURL: '/passkey-offer', newUserCallbackURL: '/settings/second-step?setup=1' }");
  });

  it('POLY-169 A3: the magic link\'s body is closed to the address, and the service sets both of its targets  [red if: a client chooses where the link lands]', async () => {
    const { readFileSync } = await import('node:fs');
    const line = readFileSync(new URL('./route-policy.ts', import.meta.url), 'utf8').split('\n').find((l) => l.trimStart().startsWith("'/sign-in/magic-link': { keys:"));
    expect(line).toContain("{ keys: ['email'], targets: { callbackURL: '/passkey-offer', errorCallbackURL: '/sign-in' } }");
  });

  it('POLY-170 H15 (seceng B1): the client address is read from x-forwarded-for alone, IPv6 by /64, with no trusted proxies; the hash limit\'s key in handler.ts assumes exactly this  [red if: the rate limiter\'s address options change and addressKey does not follow, so the two limits count different addresses (C-04)]', async () => {
    const { authOptions } = await import('./options.ts');
    for (const requireClientIp of [true, false]) {
      const o = authOptions({ secret: 'x'.repeat(48), baseURL: 'https://app.qa.test', tlsMode: 'real-domain', requireClientIp });
      expect(o.advanced.ipAddress).toStrictEqual({ ipAddressHeaders: ['x-forwarded-for'], ipv6Subnet: 64 });
    }
  });

  it('realDomainOnly marks /sign-in/social, /callback/:id and /link-social, and nothing else  [red if: OAuth stays reachable in private-CA mode (C-76)]', () => {
    expect(Object.entries(R).filter(([, r]) => r.realDomainOnly).map(([p]) => p).sort()).toEqual(['/callback/:id', '/link-social', '/sign-in/social']);
  });

  it('SIGN_IN_PATHS is the three credential paths  [red if: the hold set drifts from the sign-in set]', () => {
    expect([...SIGN_IN_PATHS].sort()).toEqual(['/callback/:id', '/magic-link/verify', '/sign-in/email']);
  });

  it('POLY-88 O2: a :param template matches one segment only: /callback/github matches, /callback/github/x matches nothing, so the handle refuses it too  [red if: the template matcher takes a sub-path, which GitHub accepts as a redirect under the registered callback]', () => {
    expect(matchAuthPath('/api/auth/callback/github')?.template).toBe('/callback/:id');
    expect(matchAuthPath('/api/auth/callback/github/x')).toBeNull();
    expect(refusedByHandle('/api/auth/callback/github/x', 'real-domain')).toBe(true);
    expect(refusedByHandle('/api/auth/callback/github', 'real-domain')).toBe(false);
  });
});

// POLY-168 R1.4b, P7: every listed route whose library body carries a password is reviewed here. One that sets a password must carry
// setsPassword; one that only reads the current password is named in READS_ONLY. A new route in neither is red.
const READS_ONLY = ['/delete-user', '/sign-in/email', '/two-factor/disable', '/two-factor/enable', '/two-factor/generate-backup-codes', '/two-factor/get-totp-uri', '/verify-password'];
function bodyKeys(s: any): string[] {
  if (!s) return [];
  if (s.shape) return Object.keys(s.shape);
  const d = s.def ?? s._def ?? {};
  return [d.innerType, d.left, d.right, d.in, d.out, ...(d.options ?? [])].flatMap(bodyKeys);
}
/** The faults of {path -> body keys} against the flags. */
const passwordRouteFaults = (routes: [string, string[]][], flags: Record<string, { class: string; setsPassword?: true }>): string[] =>
  routes.filter(([p, k]) => p in flags && (k.includes('password') || k.includes('newPassword')) && !flags[p]!.setsPassword && !READS_ONLY.includes(p)).map(([p]) => p);

describe('POLY-168: no route sets a password without the check', () => {
  let routes: [string, string[]][];
  beforeAll(async () => {
    const { authOptions } = await import('./options.ts');
    const { createAuth } = await import('./index.ts');
    const auth: any = await createAuth(authOptions({ secret: 'x'.repeat(48), baseURL: 'https://app.qa.test', tlsMode: 'real-domain', requireClientIp: true, mailer: { send: async () => {} } }));
    routes = Object.values(auth.api).map((e: any) => [e.path as string, bodyKeys(e.options?.body)]);
  }, 120_000);
  it('the scan sees the bodies: the three set routes carry password or newPassword  [red if: the schema walk reads nothing, so the next test is vacuous]', () => {
    const keys = Object.fromEntries(routes);
    expect(keys['/sign-up/email']).toContain('password');
    expect(keys['/reset-password']).toContain('newPassword');
    expect(keys['/change-password']).toContain('newPassword');
  });
  it('every listed route with a password in its body is flagged setsPassword or reviewed as read-only  [red if: a route that sets a password is unchecked]', () => {
    expect(passwordRouteFaults(routes, R)).toEqual([]);
  });
  it('a set route added unchecked, and a set route that loses its flag, are each a fault  [red if: the rule passes anything]', () => {
    const added = { ...R, '/new-password-route': { class: 'open' } };
    expect(passwordRouteFaults([...routes, ['/new-password-route', ['newPassword']]], added)).toEqual(['/new-password-route']);
    expect(passwordRouteFaults(routes, { ...R, '/reset-password': { class: 'open' } })).toEqual(['/reset-password']);
  });
});
