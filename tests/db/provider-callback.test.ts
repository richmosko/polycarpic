// POLY-88 gate 2 (ruling @ f353842c R2, R4, R6, R7 and addendum A2; seceng S1-S8, O1, O2, O4, O5, O9, T1, T2, T5, T7, T8). What every
// provider callback answers, and what it writes. Real Postgres, the real handler, the stand-ins in helpers/idp.ts. Every refusal asserts its
// exact Location and that nothing was written; each has a positive twin in the same harness. Titles end with [red if: <mutation>].
import { createHash } from 'node:crypto';
import { APIError } from 'better-auth/api';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BASE, PW, boot, get, jar, post, teardown, type Env } from './helpers/auth';
import { hasSessionCookie } from './helpers/auth-service';
import { claimedBy, inviteRow, newToken, seedInvitation, seedOwnerEntity, type Role } from './helpers/invitation';
import { must } from './helpers/sql';
import {
  LOGIN_TARGET, NEW_USER_TARGET, PROVIDERS, accountsOf, authCounts, callback, codeFor, flow, hashHex, installIdp, loc, providerAuth, setCookies,
  start, stateCookieName, stateRow, tokensOf, userIds, type Identity, type Provider,
} from './helpers/providers';

const idp = installIdp(); // before boot(): the R8 harness rule
let e: Env;
let auth: any;
beforeAll(async () => {
  e = await boot();
  auth = await providerAuth(e);
});
afterAll(() => teardown(e));

const stamp = () => `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const mail = (tag: string) => `${tag}-${stamp()}@qa.test`;
const other = (p: Provider): Provider => (p === 'google' ? 'github' : 'google');
const invite = (email: string, role: Role = 'viewer', state?: 'live' | 'expired' | 'revoked' | 'claimed') => {
  const o = seedOwnerEntity(e.db);
  return { ...o, token: seedInvitation({ db: e.db, email, role, entityId: o.entityId, as: o.ownerId, state }) };
};
const uidOf = (email: string) => userIds(e.db, email)[0]!;
const verifications = () => Number(must('SELECT count(*) FROM public.verification', e.db).rows[0]![0]);
/** The provider says this address is not confirmed, in that provider's own terms. */
const unconfirmed = (p: Provider, email: string): Identity => (p === 'google' ? { email, verified: false } : { email, emails: [{ email, primary: true, verified: false }] });

/** R4: every refusal is a 302 with an empty body, no-store, never JSON, and no Set-Cookie except the clearing of the state cookie. */
async function expectRedirect(res: Response, location: string, label: string) {
  const text = await res.clone().text();
  expect([res.status, res.headers.get('location')], `${label}: ${res.status} ${text}`).toEqual([302, location]);
  expect(text, `${label}: body`).toBe('');
  expect(res.headers.get('cache-control'), label).toBe('no-store');
  expect(res.headers.get('content-type') ?? '', `${label}: never JSON`).not.toMatch(/json/);
  expect(setCookies(res), `${label}: no cookie is set`).toEqual([]);
  for (const c of res.headers.getSetCookie()) {
    expect(c.split('=')[0], `${label}: only the state cookie is cleared`).toMatch(/^__Secure-better-auth\..*state$/);
    // R15: the clearing line carries the attributes the cookie was set with, or the browser keeps it
    for (const attr of [/;\s*max-age=0/i, /;\s*Path=\/api\/auth(;|$)/i, /;\s*Secure/i, /;\s*HttpOnly/i, /;\s*SameSite=Lax/i]) expect(c, label).toMatch(attr);
  }
}
/** A whole refused flow: the exact redirect, the state cookie cleared, the state row gone, and not one row written. */
async function refused(p: Provider, identity: Identity, location: string, o: { token?: string; auth?: any; label?: string } = {}): Promise<Response> {
  const a = o.auth ?? auth;
  const s = await start(e, a, p, { token: o.token });
  expect(s.res.status, `start: ${await s.res.clone().text()}`).toBe(200);
  const cookieName = stateCookieName(s.res)!;
  expect(stateRow(e.db, s.state), 'precondition: the flow has a state row').not.toBeNull();
  const before = authCounts(e.db);
  const res = await callback(e, a, p, s.state, s.cookie, identity);
  const label = o.label ?? `${p} -> ${location}`;
  await expectRedirect(res, location, label);
  expect(res.headers.getSetCookie().some((c) => c.startsWith(`${cookieName}=;`) && /max-age=0/i.test(c)), `${label}: the state cookie is cleared: ${res.headers.getSetCookie()}`).toBe(true);
  expect(authCounts(e.db), `${label}: nothing is written`).toEqual(before);
  expect(stateRow(e.db, s.state), `${label}: the state row is deleted`).toBeNull();
  return res;
}
/** A whole accepted sign-up: session, the new-user target, the invitation claimed by exactly one user, the state row gone. */
async function accepted(p: Provider, identity: Identity, token: string, a: any = auth): Promise<string> {
  const r = await flow(e, a, p, identity, { token });
  expect([r.res.status, r.res.headers.get('location')], await r.res.clone().text()).toEqual([302, NEW_USER_TARGET]);
  expect(hasSessionCookie(r.res)).toBe(true);
  expect(userIds(e.db, identity.email)).toHaveLength(1);
  const uid = uidOf(identity.email);
  expect(claimedBy(e.db, token)).toBe(uid);
  expect(stateRow(e.db, r.state), 'the state row is deleted on success').toBeNull();
  return uid;
}

// ---------------------------------------------------------------- S7: FIRST in the file on purpose: no user may exist yet
describe('S7 bootstrap by a provider', () => {
  const email = 'first-operator@qa.test';
  it('on an empty instance the bootstrap address with no token is invite-only for each provider and writes no user; with the token it is seated  [red if: the callback claims the bootstrap row by email alone]', async () => {
    expect(Number(must('SELECT count(*) FROM public."user"', e.db).rows[0]![0]), 'precondition: the instance is empty').toBe(0);
    const token = newToken();
    must(`INSERT INTO public.invitation (email, role, token_hash, expires_at, issued_via) VALUES ('${email}', 'viewer', decode('${hashHex(token)}', 'hex'), now() + interval '1 day', 'bootstrap')`, e.db);
    for (const p of PROVIDERS) await refused(p, { email }, loc.inviteOnly(p));
    expect(Number(must('SELECT count(*) FROM public."user"', e.db).rows[0]![0])).toBe(0);
    await accepted('github', { email }, token);
  });
});

for (const p of PROVIDERS) {
  describe(`${p}: the token is required, and it names one invitation (S2, S3)`, () => {
    it('with two live invitations for the address only the named one is claimed; the same identity with no token creates nothing  [red if: the callback claims by email, every row or any row]', async () => {
      const email = mail(`one-${p}`);
      const a = invite(email);
      const b = invite(email);
      await refused(p, { email }, loc.inviteOnly(p));
      const uid = await accepted(p, { email }, a.token);
      expect(inviteRow(e.db, b.token)).toEqual(['', '', '']);
      expect(accountsOf(e.db, uid)).toEqual([[p, 'NULL', 'NULL', 'NULL']]);
      expect(must(`SELECT coalesce(image, 'NULL') FROM public."user" WHERE id = '${uid}'`, e.db).rows[0]![0], 'no provider picture is kept').toBe('NULL');
    });
    it('a live token with another address answers `address`, claims nothing and is never downgraded; the same token then works with the invited address  [red if: the mismatch is claimed by email, or answers invite-only]', async () => {
      const email = mail(`mis-${p}`);
      const { token } = invite(email);
      const elsewhere = mail(`mis-else-${p}`);
      const otherInvite = invite(elsewhere); // an invitation for the provider's address exists and must stay live: no downgrade to it
      await refused(p, { email: elsewhere }, loc.address(p), { token });
      expect(inviteRow(e.db, token)).toEqual(['', '', '']);
      expect(inviteRow(e.db, otherInvite.token)).toEqual(['', '', '']);
      await accepted(p, { email }, token); // nothing waits half-made: the code starts a new flow
    });
    it('a live token with the address the provider does not confirm answers `address`; with no token the same identity answers invite-only; confirmed, it signs up  [red if: an unconfirmed address claims, or `address` shows with no live token]', async () => {
      const email = mail(`unv-${p}`);
      const { token } = invite(email);
      await refused(p, unconfirmed(p, email), loc.address(p), { token });
      await refused(p, unconfirmed(p, email), loc.inviteOnly(p));
      await accepted(p, { email }, token);
    });
    it('a dead token (claimed, revoked, expired, unknown) answers invite-only, for the invited address and for another one  [red if: `address` is shown for any token, which tells a dead token from none]', async () => {
      const email = mail(`dead-${p}`);
      const o = seedOwnerEntity(e.db);
      const dead = (state: 'expired' | 'revoked' | 'claimed') => seedInvitation({ db: e.db, email, role: 'viewer', entityId: o.entityId, as: o.ownerId, state });
      const cases = { claimed: dead('claimed'), revoked: dead('revoked'), expired: dead('expired'), unknown: newToken() };
      for (const [k, token] of Object.entries(cases))
        for (const who of [email, mail(`dead-else-${p}`)]) await refused(p, { email: who }, loc.inviteOnly(p), { token, label: `${k} token, ${who}` });
    });
  });

  describe(`${p}: one answer, whatever the address has (S5, O5, T5)`, () => {
    it('no token: an invited address, an unknown one, a password account, a verified account and an account linked only to the other provider get byte-identical answers  [red if: any case differs in status, Location, headers, cookies or body]', async () => {
      const invited = mail(`s5-inv-${p}`);
      invite(invited);
      const password = mail(`s5-pw-${p}`);
      const pw = invite(password);
      const made = await e.handle(post('/sign-up/email', { email: password, password: PW, name: 'Pw', invitationToken: pw.token }), auth);
      expect(made.status, await made.clone().text()).toBe(200);
      const verified = e.seedUser({ password: false }).email;
      const linkedElsewhere = mail(`s5-other-${p}`);
      await accepted(other(p), { email: linkedElsewhere }, invite(linkedElsewhere).token);
      const shapes: Record<string, string> = {};
      for (const [k, email] of Object.entries({ invited, unknown: mail(`s5-none-${p}`), password, verified, linkedElsewhere })) {
        const res = await refused(p, { email }, loc.inviteOnly(p), { label: k });
        shapes[k] = JSON.stringify([res.status, [...res.headers].filter(([h]) => h !== 'date').sort(), res.headers.getSetCookie().map((c) => c.replace(/^([^=]*=)[^;]*/, '$1')).sort(), await res.text()]);
      }
      expect(new Set(Object.values(shapes)).size, JSON.stringify(shapes, null, 1)).toBe(1);
    });
    it('T5: a VERIFIED existing user with no account for this provider is never signed in by an email match, with no token (invite-only) or with a live one (`address`): no account row, no session  [red if: disableImplicitLinking is removed]', async () => {
      const email = mail(`t5-${p}`);
      const uid = await accepted(other(p), { email }, invite(email).token);
      expect(must(`SELECT email_verified FROM public."user" WHERE id = '${uid}'`, e.db).rows[0]![0], 'precondition: the local user is verified (an unverified one proves nothing here)').toBe('t');
      const before = accountsOf(e.db, uid);
      await refused(p, { email }, loc.inviteOnly(p));
      const live = invite(email);
      await refused(p, { email }, loc.address(p), { token: live.token }); // seceng V2: with a live code every address-dependent refusal answers `address`
      expect(accountsOf(e.db, uid)).toEqual(before);
      expect(inviteRow(e.db, live.token), 'S10: nothing attaches to an existing account').toEqual(['', '', '']);
    });
    it('V2 (seceng, limit A with a live code): a provider address that holds an unlinked account here and one that holds none get byte-identical `address` answers; with no code both are invite-only  [red if: account_not_linked is not in the address class, so a code holder learns which addresses have accounts]', async () => {
      const invited = mail(`v2-inv-${p}`);
      const { token } = invite(invited);
      const holder = e.seedUser({ password: false }).email; // an account, with nothing linked to this provider
      const nobody = mail(`v2-none-${p}`);
      const shape = async (res: Response) => JSON.stringify([res.status, [...res.headers].filter(([h]) => h !== 'date').sort(), res.headers.getSetCookie().map((c) => c.replace(/^([^=]*=)[^;]*/, '$1')).sort(), await res.text()]);
      const withAccount = await shape(await refused(p, { email: holder }, loc.address(p), { token, label: 'an address with an account' }));
      const without = await shape(await refused(p, { email: nobody }, loc.address(p), { token, label: 'an address with none' }));
      expect(withAccount).toBe(without);
      for (const email of [holder, nobody]) await refused(p, { email }, loc.inviteOnly(p), { label: `no code, ${email}` });
      expect(inviteRow(e.db, token)).toEqual(['', '', '']);
    });
    it('a returning user with a linked account signs in with no token and lands on /; a second sign-in stores no provider token  [red if: a sign-in needs a token, or the re-sign-in writes the tokens back]', async () => {
      const email = mail(`ret-${p}`);
      const uid = await accepted(p, { email }, invite(email).token);
      for (const turn of [1, 2]) {
        const r = await flow(e, auth, p, { email });
        expect([r.res.status, r.res.headers.get('location')], `sign-in ${turn}`).toEqual([302, LOGIN_TARGET]);
        expect(hasSessionCookie(r.res)).toBe(true);
        expect(accountsOf(e.db, uid)).toEqual([[p, 'NULL', 'NULL', 'NULL']]);
        expect(stateRow(e.db, r.state)).toBeNull();
      }
    });
  });

  describe(`${p}: failures that do not depend on the address (R4 provider row, O1, T1, O4)`, () => {
    const both = async (identity: (email: string) => Identity) => {
      const email = mail(`perr-${p}`);
      await refused(p, identity(email), loc.loginError(p));
      const { token } = invite(email);
      await refused(p, identity(email), loc.signUpError(p), { token });
      expect(inviteRow(e.db, token)).toEqual(['', '', '']);
    };
    it('a failed token exchange: the Login answer when no code started it, the Sign up one when it did  [red if: it answers JSON, invite-only, or the same page for both]', async () => {
      await both((email) => ({ email, tokenError: true }));
    });
    it('a call that fails at once with a TimeoutError is a provider error, not a timeout: only the deadline\'s own signal makes a timeout  [red if: `timeout` is decided from the error\'s name or message]', async () => {
      await both((email) => ({ email, tokenThrows: 'The operation was aborted due to timeout' }));
    });
    it('the provider\'s own error=access_denied is the provider answer, and its text is never echoed  [red if: the error code or description reaches the Location]', async () => {
      for (const token of [undefined, invite(mail(`den-${p}`)).token]) {
        const s = await start(e, auth, p, { token });
        const before = authCounts(e.db);
        const res = await callback(e, auth, p, s.state, s.cookie, { query: { state: s.state, error: 'access_denied', error_description: 'qa-echo-me' } });
        await expectRedirect(res, token ? loc.signUpError(p) : loc.loginError(p), 'access_denied');
        expect(authCounts(e.db)).toEqual(before);
        expect(stateRow(e.db, s.state)).toBeNull();
      }
    });
    it('M3 (seceng): a valid flow with a code that would sign the invited address up, plus an appended error=access_denied, answers `provider` and never calls the token endpoint  [red if: the code is exchanged before error= is read]', async () => {
      const email = mail(`m3-${p}`);
      const { token } = invite(email);
      const s = await start(e, auth, p, { token });
      const before = authCounts(e.db);
      idp.reset();
      const res = await callback(e, auth, p, s.state, s.cookie, { query: { state: s.state, code: codeFor({ email }), error: 'access_denied' } });
      await expectRedirect(res, loc.signUpError(p), 'appended error');
      expect(idp.calls).toEqual([]);
      expect(authCounts(e.db)).toEqual(before);
      await accepted(p, { email }, token);
    });
    it('a valid state with no code (M4, no_code) answers `provider`, calls no provider, and clears the flow  [red if: it reads as invite-only]', async () => {
      const s = await start(e, auth, p);
      const before = authCounts(e.db);
      idp.reset();
      await expectRedirect(await callback(e, auth, p, s.state, s.cookie, { query: { state: s.state } }), loc.loginError(p), 'no code');
      expect(idp.calls).toEqual([]);
      expect(authCounts(e.db)).toEqual(before);
      expect(stateRow(e.db, s.state)).toBeNull();
    });
    it('no state, and a state we never made, answer the Login page  [red if: it is JSON, a 4xx, or BetterAuth\'s own error page]', async () => {
      const code = codeFor({ email: mail('nostate') });
      for (const query of [{ code }, { code, state: 'qa-never-issued-state-000000000000' }, {}]) {
        const before = authCounts(e.db);
        await expectRedirect(await callback(e, auth, p, '', '', { query }), loc.loginError(p), JSON.stringify(Object.keys(query)));
        expect(authCounts(e.db)).toEqual(before);
      }
    });
    it('a returning user\'s callback in another browser (no state cookie), or with another flow\'s cookie, signs nobody in; in its own browser it does  [red if: skipStateCookieCheck, or the state cookie is not read]', async () => {
      const email = mail(`csrf-${p}`);
      await accepted(p, { email }, invite(email).token);
      const mine = await start(e, auth, p);
      const theirs = await start(e, auth, p);
      for (const [label, cookie] of [['no cookie', ''], ['another flow\'s cookie', theirs.cookie]] as const) {
        const before = authCounts(e.db);
        const s = await start(e, auth, p);
        const res = await callback(e, auth, p, s.state, cookie, { email });
        await expectRedirect(res, loc.loginError(p), label);
        expect(authCounts(e.db), label).toEqual(before);
      }
      const ok = await callback(e, auth, p, mine.state, mine.cookie, { email });
      expect([ok.status, ok.headers.get('location'), hasSessionCookie(ok)]).toEqual([302, LOGIN_TARGET, true]);
    });
    it('a replayed callback signs nobody in a second time, and an expired state is refused  [red if: the state survives its use or its ten minutes]', async () => {
      const email = mail(`rep-${p}`);
      await accepted(p, { email }, invite(email).token);
      const s = await start(e, auth, p);
      const first = await callback(e, auth, p, s.state, s.cookie, { email });
      expect(first.headers.get('location')).toBe(LOGIN_TARGET);
      const before = authCounts(e.db);
      await expectRedirect(await callback(e, auth, p, s.state, s.cookie, { email }), loc.loginError(p), 'replay');
      expect(authCounts(e.db)).toEqual(before);
      const old = await start(e, auth, p);
      const row = stateRow(e.db, old.state)!;
      const stale = JSON.stringify({ ...row, expiresAt: Date.now() - 1000 }).replace(/'/g, "''");
      must(`UPDATE public.verification SET value = '${stale}', expires_at = now() - interval '1 minute' WHERE position('${old.state}' in value) > 0`, e.db);
      const res = await callback(e, auth, p, old.state, old.cookie, { email });
      await expectRedirect(res, loc.loginError(p), 'expired');
      expect(authCounts(e.db)).toEqual(before);
    });
    it('PKCE S256: the authorize URL carries a challenge and a state, and the token request sends the verifier that hashes to it  [red if: PKCE is off for this provider]', async () => {
      const email = mail(`pkce-${p}`);
      const { token } = invite(email);
      const s = await start(e, auth, p, { token });
      expect(s.url!.searchParams.get('code_challenge_method')).toBe('S256');
      expect(s.state).not.toBe('');
      idp.reset();
      await callback(e, auth, p, s.state, s.cookie, { email });
      const exchange = idp.calls.find((c) => c.method === 'POST')!;
      const verifier = new URLSearchParams(exchange.body).get('code_verifier')!;
      expect(verifier).toBeTruthy();
      expect(createHash('sha256').update(verifier).digest('base64url')).toBe(s.url!.searchParams.get('code_challenge'));
      expect(new URLSearchParams(exchange.body).get('redirect_uri')).toBe(`${BASE}/api/auth/callback/${p}`);
    });
    it('O4: a state started for the other provider is refused here, with a code this provider would accept; at its own callback the same flow works  [red if: the provider is not in the state, or the callback does not compare it]', async () => {
      const email = mail(`mix-${p}`);
      const { token } = invite(email);
      for (const t of [token, undefined]) {
        const s = await start(e, auth, other(p), { token: t });
        expect(stateRow(e.db, s.state)?.serverContext?.provider).toBe(other(p));
        const before = authCounts(e.db);
        const res = await callback(e, auth, p, s.state, s.cookie, { email });
        await expectRedirect(res, t ? loc.signUpError(p) : loc.loginError(p), 'mix-up');
        expect(authCounts(e.db)).toEqual(before);
        expect(stateRow(e.db, s.state)).toBeNull();
      }
      await accepted(other(p), { email }, token);
    });
  });

  describe(`${p}: what the authorize URL asks for and where it returns (R3, R7, O2, O9, T2)`, () => {
    it(`scopes are exactly ${p === 'google' ? 'openid email profile, with no access_type' : 'read:user user:email'}  [red if: a scope is added or dropped]`, async () => {
      const s = await start(e, auth, p);
      const scopes = (s.url!.searchParams.get('scope') ?? '').split(/[ ,]+/).filter(Boolean).sort();
      expect(scopes).toEqual((p === 'google' ? ['email', 'openid', 'profile'] : ['read:user', 'user:email']).sort());
      expect(s.url!.searchParams.has('access_type')).toBe(false);
    });
    it('redirect_uri is built from the public origin, whatever Host and X-Forwarded-Host say  [red if: it is built from a request header]', async () => {
      const s = await start(e, auth, p, { headers: { host: 'evil.example', 'x-forwarded-host': 'evil.example', 'x-forwarded-proto': 'http' } });
      expect(s.res.status, await s.res.clone().text()).toBe(200);
      expect(s.url!.searchParams.get('redirect_uri')).toBe(`${BASE}/api/auth/callback/${p}`);
      expect(s.url!.href).not.toContain('evil.example');
    });
    it('the state row holds the provider and, only when a code was sent, its hash: the code itself is in neither the URL nor the row  [red if: the token is stored or sent, or an invitation key appears with no code]', async () => {
      const { token } = invite(mail(`row-${p}`));
      const withCode = await start(e, auth, p, { token });
      expect(stateRow(e.db, withCode.state)?.serverContext).toEqual({ provider: p, invitation: hashHex(token) });
      for (const secret of [token, hashHex(token)]) expect(withCode.url!.href).not.toContain(secret);
      expect(JSON.stringify(stateRow(e.db, withCode.state))).not.toContain(token);
      const without = await start(e, auth, p);
      expect(stateRow(e.db, without.state)?.serverContext).toEqual({ provider: p });
    });
  });

  describe(`${p}: owners and managers are claimed, not seated (O11, T8, R5)`, () => {
    for (const role of ['manager', 'owner'] as const)
      it(`${role}: the new account lands on set-up, holds no membership on the entity, and the database says a second step is required  [red if: a provider seats the role before the second step]`, async () => {
        const email = mail(`role-${role}-${p}`);
        const i = invite(email, role);
        const uid = await accepted(p, { email }, i.token);
        expect(inviteRow(e.db, i.token)[2], 'not accepted').toBe('');
        expect(must(`SELECT count(*) FROM public.membership WHERE user_id = '${uid}' AND entity_id = '${i.entityId}'`, e.db).rows[0]![0]).toBe('0');
        expect(must(`SELECT second_step_at IS NULL FROM public."user" WHERE id = '${uid}'`, e.db).rows[0]![0]).toBe('t');
      });
  });
}

describe('C-05 as our code applies it (O9, T7)', () => {
  for (const [label, verified] of [['false', false], ['absent', 'absent'], ['the string "false"', 'false'], ['the string "true"', 'true']] as const)
    it(`google: email_verified ${label}, same address, is refused  [red if: the claim is read for truthiness, or the library default getUserInfo is used]`, async () => {
      const email = mail('gv');
      const { token } = invite(email);
      await refused('google', { email, verified }, loc.address('google'), { token });
      await accepted('google', { email, verified: true }, token);
    });
  const gh: [string, (email: string, other: string) => Identity][] = [
    ['the invited address verified but not primary', (email, o) => ({ email, emails: [{ email, primary: false, verified: true }, { email: o, primary: true, verified: false }] })],
    ['no entry at all', (email) => ({ email, emails: [] })],
    ['/user/emails answering 404', (email) => ({ email, emailsStatus: 404 })],
    ['/user/emails answering 500', (email) => ({ email, emailsStatus: 500 })],
  ];
  for (const [label, who] of gh)
    it(`github: ${label} is refused  [red if: any entry, or the profile email, is accepted as proof]`, async () => {
      const email = mail('ghv');
      const { token } = invite(email);
      await refused('github', { ...who(email, mail('ghv-o')), profileEmail: email }, loc.address('github'), { token });
      await accepted('github', { email, profileEmail: mail('ghv-profile') }, token);
    });
  it('S2, the second line: even if a provider\'s getUserInfo hands back an unverified address with a live code, the sign-up hook refuses it; verified, the same instance signs up  [red if: the hook\'s emailVerified requirement is removed and the override is the only check]', async () => {
    let verified: unknown = false;
    const email = mail('s2-hook');
    const a = await providerAuth(e, (o) => ({ ...o, socialProviders: { ...o.socialProviders, google: { ...o.socialProviders.google, getUserInfo: async () => ({ user: { id: 's2-hook-subject', name: 'S', email, emailVerified: verified }, data: { sub: 's2-hook-subject', email } }) } } }));
    const { token } = invite(email);
    for (const v of [false, undefined]) {
      verified = v;
      await refused('google', { email }, loc.address('google'), { token, auth: a, label: `emailVerified ${String(v)}` });
    }
    verified = true;
    await accepted('google', { email }, token, a);
  });
  it('github: the profile email is never read: invited on the profile, another address primary and verified, claims nothing  [red if: the profile email is the proof]', async () => {
    const email = mail('ghp');
    const { token } = invite(email);
    await refused('github', { email: mail('ghp-primary'), profileEmail: email }, loc.address('github'), { token });
    expect(inviteRow(e.db, token)).toEqual(['', '', '']);
  });
});

describe('R4: nothing on the callback is ever JSON, and an unknown cause fails closed', () => {
  const withHooks = (user: (create: any) => any) => providerAuth(e, (o) => ({ ...o, databaseHooks: { ...o.databaseHooks, user: { ...o.databaseHooks.user, create: user(o.databaseHooks.user.create) } } }));
  it('a refusal the database raises at COMMIT (accept skipped, so the sign-up stamp stays) is a redirect to invite-only, not the JSON 403  [red if: the 42501 at commit still answers JSON]', async () => {
    const a = await withHooks((c) => ({ ...c, after: async (user: { id: string }) => {
      const tx: any = e.dba.currentTx();
      await tx.enterNewUser(user.id);
      const T: any = await import('../../packages/tenancy/src/index.ts');
      await T.provisionOwnPerson(tx);
    } }));
    const email = mail('commit');
    const { token } = invite(email);
    await refused('google', { email }, loc.inviteOnly('google'), { token, auth: a });
    await accepted('google', { email }, token);
  });
  it('an error code nobody listed answers invite-only, even with a live token  [red if: an unlisted code passes through, or reads as `address` or `provider`]', async () => {
    const a = await withHooks((c) => ({ ...c, before: async () => { throw new APIError('BAD_REQUEST', { code: 'qa_never_listed', message: 'qa_never_listed' }); } }));
    const email = mail('unlisted');
    await refused('google', { email }, loc.inviteOnly('google'), { token: invite(email).token, auth: a });
  });
  it('an unexpected throw inside the sign-up is still a redirect with nothing written  [red if: it surfaces as a 500 or JSON]', async () => {
    const a = await withHooks((c) => ({ ...c, before: async () => { throw new Error('qa: unexpected'); } }));
    const email = mail('boom');
    const s = await start(e, a, 'google', { token: invite(email).token });
    const before = authCounts(e.db);
    const res = await callback(e, a, 'google', s.state, s.cookie, { email });
    expect(res.status).toBe(302);
    expect([loc.inviteOnly('google'), loc.signUpError('google')]).toContain(res.headers.get('location'));
    expect(await res.clone().text()).toBe('');
    expect(setCookies(res)).toEqual([]);
    expect(authCounts(e.db)).toEqual(before);
  });
  it('the :id is never echoed: an unknown provider\'s callback puts its name in no header or body  [red if: <p> is copied from the path]', async () => {
    const res = await e.handle(get('/callback/qa-evil-provider?code=x&state=y'), auth);
    expect(JSON.stringify([...res.headers]) + (await res.text())).not.toContain('qa-evil-provider');
    expect(res.status).toBeLessThan(500);
  });
  it('/callback/github/x is 404 Not found, with the same answer as any unlisted path  [red if: the template matches a sub-path]', async () => {
    const res = await e.handle(get('/callback/github/x?code=x&state=y'), auth);
    expect([res.status, await res.json()]).toEqual([404, { message: 'Not found' }]);
  });
});

describe('S6, R3: only the canonical code starts a provider flow', () => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const nonCanonical = (t: string) => t.slice(0, 42) + alphabet[(alphabet.indexOf(t[42]!) & ~3) | ((alphabet.indexOf(t[42]!) + 1) & 3)]!;
  const REFUSAL = { code: 'invitation_required', message: 'invitation_required' };
  for (const p of PROVIDERS)
    it(`${p}: an empty, short, long, padded, non-canonical or whole-link value, and a non-string, are each 403 invitation_required with no state row and no cookie; the canonical code starts the flow  [red if: the value is hashed without the canonical check, or the start accepts it silently]`, async () => {
      const t = newToken();
      const bad: unknown[] = ['', 'x', t.slice(0, 42), `${t}A`, `${t}=`, ` ${t}`, nonCanonical(t), `${BASE}/sign-up?invitation=${t}`, 123, null, [t]];
      for (const value of bad) {
        const before = verifications();
        const s = await start(e, auth, p, { body: { provider: p, invitationToken: value } });
        expect([s.res.status, await s.res.clone().json().catch(() => null)], `value ${JSON.stringify(value)}`).toEqual([403, REFUSAL]);
        expect(setCookies(s.res)).toEqual([]);
        expect(verifications()).toBe(before);
      }
      const ok = await start(e, auth, p, { token: t });
      expect([ok.res.status, ok.url?.protocol]).toEqual([200, 'https:']);
    });
  it('an unconfigured provider is 404 Not found before the code is looked at  [red if: it answers 403 or BetterAuth\'s own 404 body]', async () => {
    const googleOnly = await e.mk();
    for (const token of [undefined, 'bad', newToken()]) {
      const s = await start(e, googleOnly, 'github', { token });
      expect([s.res.status, await s.res.clone().json().catch(() => null)], String(token)).toEqual([404, { message: 'Not found' }]);
    }
    expect((await start(e, googleOnly, 'google')).res.status, 'the configured one starts').toBe(200);
  });
  it('O15: the callback of a provider that is off is the same 404 Not found, and the configured one\'s callback is not  [red if: an off provider keeps a callback]', async () => {
    const googleOnly = await e.mk();
    const off = await e.handle(get('/callback/github?code=x&state=y'), googleOnly);
    expect([off.status, await off.json()]).toEqual([404, { message: 'Not found' }]);
    expect((await e.handle(get('/callback/google?code=x&state=y'), googleOnly)).status).toBe(302);
  });
});

describe('S8: magic-link verify claims nothing, whatever the instance allows', () => {
  it('with magic-link sign-up forced on, the verify for an invited address creates no user and leaves the invitation live  [red if: /magic-link/verify keeps a token-less claim]', async () => {
    const a = await e.mk(); // the harness leaves magic-link sign-up ON, so the request reaches the user hook
    const email = mail('ml');
    const { token } = invite(email);
    e.mails.length = 0;
    await e.handle(post('/sign-in/magic-link', { email, callbackURL: '/' }), a);
    const m = e.mails.find((x) => x.email === email)!;
    expect(m, 'precondition: a link was sent').toBeDefined();
    const before = authCounts(e.db);
    const res = await e.handle(get(`/magic-link/verify?token=${m.token}&callbackURL=/`), a);
    expect(res.status).toBeGreaterThanOrEqual(300);
    expect(hasSessionCookie(res)).toBe(false);
    expect({ ...authCounts(e.db), audit: 0 }).toEqual({ ...before, audit: 0 });
    expect(inviteRow(e.db, token)).toEqual(['', '', '']);
  });
});

describe('S4, O16: no secret of any flow reaches a log line, on the error paths included', () => {
  it('client secrets, codes, states, provider tokens and invitation codes are in no captured console, stdout or stderr line  [red if: BetterAuth\'s logger keeps an error\'s data argument, or a token is logged]', async () => {
    const out: string[] = [];
    const render = (x: unknown) => (x instanceof Error ? `${x.message}\n${x.stack}\n${JSON.stringify(x)}` : typeof x === 'string' ? x : JSON.stringify(x));
    const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
    const real = methods.map((m) => [m, console[m]] as const);
    const writes = [process.stdout.write, process.stderr.write] as const;
    for (const m of methods) console[m] = (...a: unknown[]) => { out.push(a.map(render).join(' ')); };
    process.stdout.write = ((c: unknown) => { out.push(String(c)); return true; }) as typeof process.stdout.write;
    process.stderr.write = ((c: unknown) => { out.push(String(c)); return true; }) as typeof process.stderr.write;
    const secrets: [string, string][] = [];
    try {
      const a = await providerAuth(e); // built under the capture, so its logger writes here
      const { SECRETS } = await import('./helpers/providers');
      for (const p of PROVIDERS) {
        secrets.push([`${p} client secret`, SECRETS[p]]);
        const email = mail(`log-${p}`);
        const { token } = invite(email);
        secrets.push([`${p} invitation code`, token]);
        const cases: Identity[] = [{ email, tokenError: true }, { email, emailsStatus: 500 }, unconfirmed(p, email), { email: mail('log-else') }, { email }];
        for (const id of cases) {
          const r = await flow(e, a, p, id, { token });
          secrets.push([`${p} code`, codeFor(id)], [`${p} state`, r.state]);
          for (const [k, v] of Object.entries(tokensOf(id))) secrets.push([`${p} ${k} token`, v]);
        }
        const s = await start(e, a, p);
        secrets.push([`${p} state`, s.state]);
        await callback(e, a, p, s.state, '', { email });
        const x = await start(e, a, p, { token });
        await callback(e, a, p === 'google' ? 'github' : 'google', x.state, x.cookie, { email });
      }
    } finally {
      for (const [m, f] of real) console[m] = f;
      [process.stdout.write, process.stderr.write] = writes;
    }
    const all = out.join('\n');
    expect(out.length, 'the capture saw the error paths log something; an empty log would prove nothing').toBeGreaterThan(0);
    for (const [name, v] of secrets) expect(all.includes(v), `a log line holds the ${name}`).toBe(false);
  });
});
