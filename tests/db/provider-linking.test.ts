// POLY-88 (ruling @ f353842c R1, R4, R5, R7 and addendum A2; seceng S9, S10, O5-O8, O10, O11, T6, T8). Linking and unlinking from Settings,
// the database's notices, and the held second step on a provider sign-in. Every refusal asserts its status and code or its exact Location, with
// nothing written; each has a positive twin. Titles end with [red if: <mutation>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BASE, boot, get, jar, post, teardown, type Env } from './helpers/auth';
import { enrolTotp, hasSessionCookie } from './helpers/auth-service';
import { handleOf, sessionWithHandle } from './helpers/handle';
import { inviteRow, seedInvitation, seedOwnerEntity } from './helpers/invitation';
import { freshCookie, memMailer, outbox } from './helpers/mail';
import { softAuthenticator } from './helpers/webauthn';
import { must } from './helpers/sql';
import {
  LINK_OK, LINK_REFUSED, LOGIN_TARGET, NAMES, PROVIDERS, accountsOf, authCounts, callback, accountIdFor, flow, installIdp, providerAuth, setCookies,
  start, stateRow, userIds, type Identity, type Provider,
} from './helpers/providers';

installIdp(); // before boot(): the R8 harness rule
let e: Env;
let auth: any;
const codes: { email: string; code: string }[] = [];
beforeAll(async () => {
  e = await boot();
  auth = await providerAuth(e, (o) => o, { sendSecondStepCode: (m: { email: string; code: string }) => { codes.push(m); } });
});
afterAll(() => teardown(e));

const stamp = () => `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const mail = (tag: string) => `${tag}-${stamp()}@qa.test`;
const body = async (r: Response) => [r.status, await r.clone().json().catch(() => null)] as const;
const notices = (uid: string) => outbox(e, uid).map((r) => r[1]).sort();
const audits = (uid: string) => Number(must(`SELECT count(*) FROM public.audit_event WHERE subject_user_id = '${uid}'`, e.db).rows[0]![0]);
const providersOf = (uid: string) => accountsOf(e.db, uid).map((r) => r[0]);
const sessions = (uid: string) => Number(must(`SELECT count(*) FROM public.session WHERE user_id = '${uid}'`, e.db).rows[0]![0]);

/** A signed-in password user with a fresh step-up. */
async function signedIn(tag: string) {
  const u = e.seedUser({ email: mail(tag) });
  const s = await freshCookie(e, auth, u.id);
  return { ...u, cookie: s.cookie, sessionId: s.id };
}
const startLink = (p: Provider, cookie: string, extra: Record<string, unknown> = {}) => start(e, auth, p, { path: '/link-social', cookie, body: { provider: p, ...extra } });
/** The whole link flow; returns the callback answer. */
async function link(p: Provider, cookie: string, identity: Identity) {
  const s = await startLink(p, cookie);
  if (!s.url) throw new Error(`link-social: ${s.res.status} ${await s.res.clone().text()}`);
  return { ...s, res: await callback(e, auth, p, s.state, s.cookie, identity) };
}
async function expectLinkAnswer(res: Response, location: string, label: string) {
  expect([res.status, res.headers.get('location')], `${label}: ${await res.clone().text()}`).toEqual([302, location]);
  expect(await res.clone().text(), label).toBe('');
  expect(setCookies(res), `${label}: no cookie is set`).toEqual([]);
}

describe('O6, T6: /link-social needs a signed-in session with a fresh step-up, from our own origin', () => {
  it('no session is 401; a session with no fresh step-up is 403 step_up_required; a cross-origin POST is 403 invalid_origin; each writes no state row; with all three right it answers the provider URL  [red if: a link starts without one of them]', async () => {
    const u = await signedIn('gate');
    const stale = e.seedUser();
    const { cookie: staleCookie } = await e.signIn(stale.email, auth);
    must(`BEGIN; SET LOCAL session_replication_role = replica; UPDATE public.session SET recent_auth_at = now() - interval '1 hour', created_at = now() - interval '1 hour' WHERE user_id = '${stale.id}'; COMMIT;`, e.db);
    const rows = () => Number(must('SELECT count(*) FROM public.verification', e.db).rows[0]![0]);
    const n = rows();
    expect((await startLink('google', '')).res.status).toBe(401);
    expect(await body((await startLink('google', staleCookie)).res)).toEqual([403, { code: 'step_up_required', message: 'step_up_required' }]);
    const x = await start(e, auth, 'google', { path: '/link-social', cookie: u.cookie, body: { provider: 'google' }, headers: { origin: 'https://evil.example' } });
    expect(await body(x.res)).toEqual([403, { code: 'invalid_origin', message: 'invalid_origin' }]);
    expect(rows(), 'no state row from a refused start').toBe(n);
    const ok = await startLink('google', u.cookie);
    expect([ok.res.status, ok.url?.origin]).toEqual([200, 'https://accounts.google.com']);
  });
  it('the body is exactly {provider}: callbackURL, scopes, an invitation token or any other key is 400 body_refused  [red if: a client chooses a link\'s target, scopes or token]', async () => {
    const u = await signedIn('closed');
    for (const extra of [{ callbackURL: '/' }, { errorCallbackURL: '/' }, { scopes: ['repo'] }, { requestSignUp: true }, { additionalData: { x: 1 } }, { loginHint: 'a@b.c' }, { disableRedirect: true }, { invitationToken: 'A'.repeat(43) }, { foo: 1 }]) {
      const s = await startLink('github', u.cookie, extra);
      expect(await body(s.res), JSON.stringify(extra)).toEqual([400, { code: 'body_refused', message: 'body_refused' }]);
    }
    expect((await startLink('github', u.cookie)).res.status).toBe(200);
  });
});

describe('seceng @ 4f304ad6: a sign-in under five minutes old is step-up for link and unlink, for a user with no second step only', () => {
  const STEP_UP = [403, { code: 'step_up_required', message: 'step_up_required' }];
  /** A real password sign-in: the session has no step-up stamp. `age` rewrites its created_at (superuser fixture). */
  async function plain(tag: string, age?: string) {
    const u = e.seedUser({ email: mail(tag) });
    const { cookie } = await e.signIn(u.email, auth);
    if (age) must(`BEGIN; SET LOCAL session_replication_role = replica; UPDATE public.session SET created_at = now() ${age} WHERE user_id = '${u.id}'; COMMIT;`, e.db);
    expect(must(`SELECT count(*) FROM public.session WHERE user_id = '${u.id}' AND recent_auth_at IS NULL`, e.db).rows[0]![0], 'precondition: no step-up stamp').toBe('1');
    return { ...u, cookie };
  }
  const seedGithub = (uid: string) => must(`INSERT INTO public.account (account_id, provider_id, user_id, updated_at) VALUES ('seed-${stamp()}', 'github', '${uid}', now())`, e.db);
  const unlinkGithub = (u: { id: string; cookie: string }) => {
    const id = must(`SELECT id FROM public.account WHERE user_id = '${u.id}' AND provider_id = 'github'`, e.db).rows[0]![0]!;
    return e.handle(post('/unlink-account', { providerId: 'github', accountId: id }, u.cookie), auth);
  };
  it('1: a one-minute-old sign-in links, and unlinks an account that is not the last, each with its notice  [red if: only a step-up stamp passes, so a provider-only user can never link]', async () => {
    const u = await plain('fs-ok', "- interval '1 minute'");
    await expectLinkAnswer((await link('google', u.cookie, { email: u.email })).res, LINK_OK, 'link');
    seedGithub(u.id);
    const r = await unlinkGithub(u);
    expect(r.status, await r.clone().text()).toBe(200);
    expect(notices(u.id)).toEqual(['provider_linked', 'provider_unlinked']);
  });
  for (const [label, age] of [['2: six minutes old', "- interval '6 minutes'"], ['3: created in the future', "+ interval '1 minute'"]] as const)
    it(`${label}: link and unlink are both 403 step_up_required and no account row is added or removed  [red if: the window is dropped, widened or one-sided]`, async () => {
      const u = await plain('fs-no', age);
      seedGithub(u.id);
      const before = accountsOf(e.db, u.id);
      expect(await body((await startLink('google', u.cookie)).res)).toEqual(STEP_UP);
      expect(await body(await unlinkGithub(u))).toEqual(STEP_UP);
      expect(accountsOf(e.db, u.id)).toEqual(before);
    });
  it('4: a user with a second step, a new session and no step-up stamp is refused the link; with the stamp it starts  [red if: the fresh sign-in is accepted for a user who can re-check]', async () => {
    const u = e.seedUser({ email: mail('fs-2fa'), secondStepAt: true });
    const s = sessionWithHandle(e.db, u.id);
    expect(await body((await startLink('google', await e.cookieForToken(s.token, auth))).res)).toEqual(STEP_UP);
    expect((await startLink('google', (await freshCookie(e, auth, u.id)).cookie)).res.status).toBe(200);
  });
  it('5: the same new session is still refused every other step-up route; the link on it starts  [red if: requireRecentAuth itself was widened]', async () => {
    const u = await plain('fs-other');
    for (const [path, payload] of [['/change-email', { newEmail: mail('fs-new') }], ['/revoke-other-sessions', {}], ['/two-factor/generate-backup-codes', { password: 'correct horse battery staple 1' }]] as const)
      expect(await body(await e.handle(post(path, payload, u.cookie), auth)), path).toEqual(STEP_UP);
    expect((await startLink('google', u.cookie)).res.status, 'control').toBe(200);
  });
  it('6: BetterAuth\'s refresh (POLY-169 I2: due with 23 hours or less left) moves expires_at and leaves created_at, so it cannot make an old session fresh  [red if: a refresh rewrites created_at]', async () => {
    const u = await plain('fs-ref', "- interval '2 days'");
    const row = () => must(`SELECT created_at, expires_at FROM public.session WHERE user_id = '${u.id}'`, e.db).rows[0]!;
    must(`BEGIN; SET LOCAL session_replication_role = replica; UPDATE public.session SET expires_at = now() + interval '12 hours', updated_at = now() - interval '2 days' WHERE user_id = '${u.id}'; COMMIT;`, e.db);
    const [created, expires] = row();
    expect((await e.handle(get('/list-accounts', u.cookie), auth)).status).toBe(200);
    expect(row()[1], 'precondition: the refresh happened').not.toBe(expires);
    expect(row()[0]).toBe(created);
    expect(await body((await startLink('google', u.cookie)).res)).toEqual(STEP_UP);
  });
});

for (const p of PROVIDERS) {
  const q: Provider = p === 'google' ? 'github' : 'google';
  describe(`${p}: a link from Settings (O5, O6, O7, S9)`, () => {
    it('adds the account with no provider token, answers /settings?link=ok, writes one notice and one audit row, and claims no invitation; a later sign-in by the provider works and sends no second notice  [red if: tokens are stored, the link claims the invitation, or a re-sign-in is noticed]', async () => {
      const u = await signedIn(`link-${p}`);
      const o = seedOwnerEntity(e.db);
      const t = seedInvitation({ db: e.db, email: u.email, role: 'viewer', entityId: o.entityId, as: o.ownerId });
      const audit = audits(u.id);
      const r = await link(p, u.cookie, { email: u.email });
      await expectLinkAnswer(r.res, LINK_OK, 'link');
      expect(accountsOf(e.db, u.id).find((a) => a[0] === p)).toEqual([p, 'NULL', 'NULL', 'NULL']);
      expect(stateRow(e.db, r.state), 'the state row is deleted').toBeNull();
      expect(inviteRow(e.db, t), 'S9: linking claims nothing').toEqual(['', '', '']);
      expect(notices(u.id)).toEqual(['provider_linked']);
      expect(outbox(e, u.id, 'provider_linked')[0]![2], 'to the account\'s address').toBe(u.email);
      expect(audits(u.id)).toBe(audit + 1);
      const again = await flow(e, auth, p, { email: u.email });
      expect([again.res.status, again.res.headers.get('location'), hasSessionCookie(again.res)]).toEqual([302, LOGIN_TARGET, true]);
      expect(notices(u.id), 'a sign-in is not a link').toEqual(['provider_linked']);
      expect(accountsOf(e.db, u.id).find((a) => a[0] === p)).toEqual([p, 'NULL', 'NULL', 'NULL']);
    });
    it('a different address, an unconfirmed address and an identity linked to another user are each refused with one answer, no account, no notice; the right identity then links  [red if: allowDifferentEmails, an unverified link, or a stolen identity]', async () => {
      const u = await signedIn(`ref-${p}`);
      const holder = await signedIn(`holder-${p}`);
      const held: Identity = { email: holder.email, sub: `held-${p}-${stamp()}` };
      await expectLinkAnswer((await link(p, holder.cookie, held)).res, LINK_OK, 'precondition: the identity is linked to its holder');
      const unconfirmed: Identity = p === 'google' ? { email: u.email, verified: false } : { email: u.email, emails: [{ email: u.email, primary: true, verified: false }] };
      const cases: [string, Identity][] = [
        ['a different address', { email: mail('diff') }],
        ['an unconfirmed address', unconfirmed],
        // the same provider subject, now asserting this user's address: only "linked to another user" refuses it
        ['an identity linked to another user', { ...held, email: u.email }],
      ];
      for (const [label, identity] of cases) {
        const before = authCounts(e.db);
        const r = await link(p, u.cookie, identity);
        await expectLinkAnswer(r.res, LINK_REFUSED, label);
        expect(authCounts(e.db), label).toEqual(before);
        expect(providersOf(u.id), label).toEqual(['credential']);
        expect(stateRow(e.db, r.state), `${label}: the state row is deleted`).toBeNull();
      }
      await expectLinkAnswer((await link(p, u.cookie, { email: u.email })).res, LINK_OK, 'control');
      expect(providersOf(u.id).sort()).toEqual(['credential', p].sort());
    });
    it('a link whose starting session was revoked before the callback is refused as a link, with no account  [red if: the callback does not check the starting session, or answers it as a sign-in]', async () => {
      const u = await signedIn(`rev-${p}`);
      const s = await startLink(p, u.cookie);
      must(`DELETE FROM public.session WHERE id = '${u.sessionId}'`, e.db);
      const before = authCounts(e.db);
      const res = await callback(e, auth, p, s.state, s.cookie, { email: u.email });
      await expectLinkAnswer(res, LINK_REFUSED, 'revoked');
      expect(authCounts(e.db)).toEqual(before);
      expect(providersOf(u.id)).toEqual(['credential']);
    });
    it('a provider error on a link answers ?link=provider, with nothing written  [red if: it lands on the sign-in page or answers JSON]', async () => {
      const u = await signedIn(`lerr-${p}`);
      for (const identity of [{ email: u.email, tokenError: true }, null]) {
        const s = await startLink(p, u.cookie);
        const before = authCounts(e.db);
        const res = await callback(e, auth, p, s.state, s.cookie, identity ?? { query: { state: s.state, error: 'access_denied' } });
        await expectLinkAnswer(res, '/settings?link=provider', identity ? 'token' : 'access_denied');
        expect(authCounts(e.db)).toEqual(before);
      }
    });
    it('T8: a signed-in browser finishing a SIGN-IN flow is sent to /settings?link=refused and no user is written, even for an invited address with its code  [red if: a sign-in state creates a user under a session]', async () => {
      const u = await signedIn(`t8-${p}`);
      const email = mail(`t8-new-${p}`);
      const o = seedOwnerEntity(e.db);
      const t = seedInvitation({ db: e.db, email, role: 'viewer', entityId: o.entityId, as: o.ownerId });
      for (const token of [t, undefined]) {
        const s = await start(e, auth, p, { token });
        const before = authCounts(e.db);
        const res = await callback(e, auth, p, s.state, `${u.cookie}; ${s.cookie}`, { email });
        await expectLinkAnswer(res, LINK_REFUSED, 'session + sign-in state');
        expect(authCounts(e.db)).toEqual(before);
        expect(userIds(e.db, email)).toEqual([]);
        expect(inviteRow(e.db, t)).toEqual(['', '', '']);
      }
    });
  });

  describe(`${p}: a sign-in finished in a signed-in browser (T8)`, () => {
    it('another user\'s linked identity signs nobody in on top of a live session: /settings?link=refused, no new session for either user; with no session the same identity signs in  [red if: the session plus sign-in state refusal is dropped, so one browser holds a second account\'s session]', async () => {
      const here = await signedIn(`t8-here-${p}`);
      const them = await signedIn(`t8-them-${p}`);
      await expectLinkAnswer((await link(p, them.cookie, { email: them.email })).res, LINK_OK, 'precondition: the other user\'s identity is linked');
      const counts = [sessions(here.id), sessions(them.id)];
      const s = await start(e, auth, p);
      const before = authCounts(e.db);
      const res = await callback(e, auth, p, s.state, `${here.cookie}; ${s.cookie}`, { email: them.email });
      await expectLinkAnswer(res, LINK_REFUSED, 'session + sign-in state, existing user');
      expect(authCounts(e.db)).toEqual(before);
      expect([sessions(here.id), sessions(them.id)]).toEqual(counts);
      expect(stateRow(e.db, s.state)).toBeNull();
      const alone = await flow(e, auth, p, { email: them.email });
      expect([alone.res.status, alone.res.headers.get('location'), hasSessionCookie(alone.res)], 'control').toEqual([302, LOGIN_TARGET, true]);
      expect(sessions(them.id)).toBe(counts[1]! + 1);
    });
  });

  describe(`${p}: unlink (O8, R7, O7)`, () => {
    const unlink = async (cookie: string, uid: string) => {
      const id = must(`SELECT id FROM public.account WHERE user_id = '${uid}' AND provider_id = '${p}'`, e.db).rows[0]![0]!;
      return e.handle(post('/unlink-account', { providerId: p, accountId: id }, cookie), auth);
    };
    it('needs a fresh step-up; with one, a user who also has a password unlinks, and one provider_unlinked notice and audit row are written  [red if: unlink needs no step-up, or is silent]', async () => {
      const u = await signedIn(`un-${p}`);
      await expectLinkAnswer((await link(p, u.cookie, { email: u.email })).res, LINK_OK, 'precondition');
      const old = await e.signIn(u.email, auth);
      must(`BEGIN; SET LOCAL session_replication_role = replica; UPDATE public.session SET recent_auth_at = now() - interval '1 hour', created_at = now() - interval '1 hour' WHERE user_id = '${u.id}'; COMMIT;`, e.db);
      expect(await body(await unlink(old.cookie, u.id))).toEqual([403, { code: 'step_up_required', message: 'step_up_required' }]);
      expect(providersOf(u.id)).toContain(p);
      const fresh = await freshCookie(e, auth, u.id);
      const audit = audits(u.id);
      const ok = await unlink(fresh.cookie, u.id);
      expect(ok.status, await ok.clone().text()).toBe(200);
      expect(providersOf(u.id)).toEqual(['credential']);
      expect(notices(u.id)).toEqual(['provider_linked', 'provider_unlinked']);
      expect(audits(u.id)).toBe(audit + 1);
    });
    it('a user with no password cannot unlink the only way in (400 FAILED_TO_UNLINK_LAST_ACCOUNT, no notice); with a second provider linked the same call succeeds  [red if: allowUnlinkingAll]', async () => {
      const u = e.seedUser({ email: mail(`last-${p}`), password: false });
      must(`INSERT INTO public.account (account_id, provider_id, user_id, updated_at) VALUES ('seed-${stamp()}', '${p}', '${u.id}', now())`, e.db);
      const s = await freshCookie(e, auth, u.id);
      const before = notices(u.id);
      const r = await unlink(s.cookie, u.id);
      expect([r.status, (await r.clone().json()).code]).toEqual([400, 'FAILED_TO_UNLINK_LAST_ACCOUNT']);
      expect(providersOf(u.id)).toEqual([p]);
      expect(notices(u.id)).toEqual(before);
      must(`INSERT INTO public.account (account_id, provider_id, user_id, updated_at) VALUES ('seed2-${stamp()}', '${q}', '${u.id}', now())`, e.db);
      const ok = await unlink(s.cookie, u.id);
      expect(ok.status, await ok.clone().text()).toBe(200);
      expect(providersOf(u.id)).toEqual([q]);
    });
    it('/list-accounts names the linked providers and no token  [red if: Settings cannot see a link, or a token is returned]', async () => {
      const u = await signedIn(`list-${p}`);
      await expectLinkAnswer((await link(p, u.cookie, { email: u.email })).res, LINK_OK, 'precondition');
      const r = await e.handle(get('/list-accounts', u.cookie), auth);
      expect(r.status).toBe(200);
      const text = await r.text();
      expect((JSON.parse(text) as { providerId: string }[]).map((a) => a.providerId).sort()).toEqual(['credential', p].sort());
      expect(text).not.toMatch(/qaat\.|qart\.|accessToken|refreshToken|idToken/);
    });
  });
}

describe('a link that times out', () => {
  it('answers ?link=timeout  [red if: the link flow has no deadline, or reads as a refusal]', async () => {
    const u = await signedIn('lto');
    const s = await startLink('google', u.cookie);
    const t0 = Date.now();
    const res = await callback(e, auth, 'google', s.state, s.cookie, { email: u.email, hang: 'token' });
    expect(Date.now() - t0).toBeLessThanOrEqual(11_000);
    await expectLinkAnswer(res, '/settings?link=timeout', 'timeout');
    expect(providersOf(u.id)).toEqual(['credential']);
  });
});

describe('O7: the worker mails what the database wrote', () => {
  it('a link and an unlink are each mailed to the account\'s address, naming Google or GitHub and neither the provider\'s address nor its subject  [red if: the drain cannot write these kinds, or the text copies the provider identity]', async () => {
    must('DELETE FROM app.mail_outbox', e.db);
    const u = e.seedUser({ email: mail('mailed') });
    const { tx } = await import('./helpers/auth-tx');
    for (const p of PROVIDERS) {
      await tx(e.db, 'poly_auth', (run) => run(`INSERT INTO public.account (account_id, provider_id, user_id, updated_at) VALUES ($1, $2, $3, now())`, [`subject-${p}-9981`, p, u.id]), true);
      await tx(e.db, 'poly_auth', (run) => run(`DELETE FROM public.account WHERE user_id = $1 AND provider_id = $2`, [u.id, p]), true);
    }
    expect(outbox(e, u.id).map((r) => r[1])).toEqual(['provider_linked', 'provider_unlinked', 'provider_linked', 'provider_unlinked']);
    const { drainMail } = (await import('../../apps/worker/src/jobs/mail.ts')) as any;
    const mm = memMailer();
    await drainMail({ mailer: mm, origin: BASE });
    expect(mm.sent).toHaveLength(4);
    expect(mm.sent.map((m) => m.to)).toEqual(Array(4).fill(u.email));
    mm.sent.forEach((m, i) => {
      const p = PROVIDERS[Math.floor(i / 2)]!;
      const all = `${m.subject}\n${m.text}`;
      expect(all, `mail ${i}`).toContain(NAMES[p]);
      expect(all, `mail ${i}`).not.toContain(NAMES[p === 'google' ? 'github' : 'google']);
      expect(m.subject + m.text, `mail ${i}`).toMatch(i % 2 === 0 ? /was (added|linked)/i : /was (removed|unlinked)/i);
      expect(all, `mail ${i}`).not.toContain('9981');
    });
  });
});

describe('O11, R5: a provider is no way round the second step', () => {
  const twoFactorCookie = (r: Response) => r.headers.getSetCookie().some((c) => /two_factor=[^;]/.test(c) && !/max-age=0/i.test(c));
  async function expectHeld(res: Response, location: string, uid: string, sessionsBefore: number) {
    expect([res.status, res.headers.get('location')], await res.clone().text()).toEqual([302, location]);
    // R5: a navigation is never shown JSON: the answer is the redirect with no body (the library leaves a content-type header on the passkey hold)
    expect(await res.clone().text()).toBe('');
    expect(hasSessionCookie(res), 'no session cookie').toBe(false);
    expect(handleOf(res), 'no web handle').toBeNull();
    expect(sessions(uid), 'no session row').toBe(sessionsBefore);
  }
  for (const p of PROVIDERS) {
    const linked = (uid: string, email: string) =>
      must(`INSERT INTO public.account (account_id, provider_id, user_id, updated_at) VALUES ('${accountIdFor(p, { email })}', '${p}', '${uid}', now())`, e.db);
    it(`${p}: a TOTP user gets a 302 to ?with=code with the two-factor cookie only  [red if: the callback answers JSON to the navigation, or leaves a session]`, async () => {
      const u = e.seedUser({ email: mail(`totp-${p}`) });
      await enrolTotp(e, auth, u, codes);
      linked(u.id, u.email);
      const n = sessions(u.id);
      const r = await flow(e, auth, p, { email: u.email });
      await expectHeld(r.res, '/sign-in/second-step?with=code', u.id, n);
      expect(twoFactorCookie(r.res), 'the hold cookie is there: the user really had a second step').toBe(true);
    });
    it(`${p}: a passkey-only user gets a 302 to ?with=passkey  [red if: the held answer is the bare page, JSON, or a session]`, async () => {
      const u = e.seedUser({ email: mail(`pk-${p}`), secondStepAt: true });
      const k = softAuthenticator();
      must(`INSERT INTO public.passkey (public_key, user_id, credential_id, counter, device_type, backed_up, transports) VALUES ('${k.publicKey}', '${u.id}', '${k.credentialId}', 0, 'singleDevice', false, 'internal')`, e.db);
      linked(u.id, u.email);
      const n = sessions(u.id);
      const r = await flow(e, auth, p, { email: u.email });
      await expectHeld(r.res, '/sign-in/second-step?with=passkey', u.id, n);
    });
  }
  it('the magic-link path answers a passkey-only user with ?with=passkey too  [red if: only the provider path was changed]', async () => {
    const a = await e.mk();
    const u = e.seedUser({ email: mail('pk-ml'), secondStepAt: true });
    e.mails.length = 0;
    await e.handle(post('/sign-in/magic-link', { email: u.email, callbackURL: '/' }), a);
    const token = e.mails.find((x) => x.email === u.email)!.token;
    const n = sessions(u.id);
    const res = await e.handle(get(`/magic-link/verify?token=${token}&callbackURL=/`), a);
    await expectHeld(res, '/sign-in/second-step?with=passkey', u.id, n);
  });
});
