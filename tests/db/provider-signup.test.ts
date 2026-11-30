// POLY-88 gate 2 (ruling @ process/cairn/reviews/POLY-88/ruling.md @ f353842c, R1-R7 and addendum A2; seceng S1-S10, O1-O17, T1-T9).
// A Google or GitHub sign-up needs the invitation's token. Real Postgres, the real handler; the providers are the stand-ins in
// helpers/idp.ts. Titles end with [red if: <mutation>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BASE, boot, teardown, type Env } from './helpers/auth';
import { claimedBy, inviteRow, seedInvitation, seedOwnerEntity } from './helpers/invitation';
import { hasSessionCookie } from './helpers/auth-service';
import { NEW_USER_TARGET, accountsOf, callback, hashHex, installIdp, providerAuth, start, stateRow, userIds } from './helpers/providers';

const idp = installIdp(); // before boot(): the R8 harness rule
let e: Env;
let auth: any;
beforeAll(async () => {
  e = await boot();
  auth = await providerAuth(e);
});
afterAll(() => teardown(e));

const stamp = () => `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

describe('thin slice: a Google sign-up with the invitation token', () => {
  it('claims exactly the named invitation: the state holds the hash and the provider, no token leaves, no provider token is stored, the new user lands on set-up  [red if: the callback claims by email alone, the token is put in the authorize URL or the state row, or an access, refresh or ID token is stored]', async () => {
    idp.reset();
    const a = seedOwnerEntity(e.db);
    const b = seedOwnerEntity(e.db);
    const email = `thin-${stamp()}@qa.test`;
    const named = seedInvitation({ db: e.db, email, role: 'viewer', entityId: a.entityId, as: a.ownerId });
    const other = seedInvitation({ db: e.db, email, role: 'viewer', entityId: b.entityId, as: b.ownerId });

    const s = await start(e, auth, 'google', { token: named });
    expect(s.res.status, await s.res.clone().text()).toBe(200);
    expect(s.url?.origin).toBe('https://accounts.google.com');
    expect(s.url!.searchParams.get('redirect_uri')).toBe(`${BASE}/api/auth/callback/google`);
    for (const secret of [named, hashHex(named)]) expect(s.url!.href).not.toContain(secret);
    const row = stateRow(e.db, s.state);
    expect(row?.serverContext).toEqual({ provider: 'google', invitation: hashHex(named) });
    expect(JSON.stringify(row)).not.toContain(named);

    const res = await callback(e, auth, 'google', s.state, s.cookie, { email });
    expect(res.status, await res.clone().text()).toBe(302);
    expect(res.headers.get('location')).toBe(NEW_USER_TARGET);
    expect(hasSessionCookie(res)).toBe(true);
    const [uid, ...rest] = userIds(e.db, email);
    expect(uid).toBeDefined();
    expect(rest).toEqual([]);
    expect(claimedBy(e.db, named)).toBe(uid);
    expect(inviteRow(e.db, other)).toEqual(['', '', '']);
    expect(accountsOf(e.db, uid!)).toEqual([['google', 'NULL', 'NULL', 'NULL']]);
    expect(idp.unexpected).toEqual([]);
    expect(idp.calls.map((c) => new URL(c.url).hostname)).toEqual(['oauth2.googleapis.com']);
  });
});

// POLY-169 ruling addendum A2, seceng P1: after a provider sign-up too, a viewer invitation is claimed and left pending.
describe('POLY-169 A2: a viewer who signs up with a provider is not seated yet', () => {
  for (const p of ['google', 'github'] as const)
    it(`[red] ${p}: the invitation is claimed and unaccepted, the entity has no membership row for the new user, and they are sent to set-up  [red if: a provider sign-up seats a viewer with no second step]`, async () => {
      idp.reset();
      const o = seedOwnerEntity(e.db);
      const email = `a2-${p}-${stamp()}@qa.test`;
      const t = seedInvitation({ db: e.db, email, role: 'viewer', entityId: o.entityId, as: o.ownerId });
      const s = await start(e, auth, p, { token: t });
      const res = await callback(e, auth, p, s.state, s.cookie, { email });
      expect([res.status, res.headers.get('location')], await res.clone().text()).toEqual([302, NEW_USER_TARGET]);
      const [uid] = userIds(e.db, email);
      const [claimed, , accepted] = inviteRow(e.db, t);
      expect([claimed, accepted]).toEqual([uid, '']);
      expect(e.count(`SELECT 1 FROM public.membership WHERE user_id = '${uid}' AND entity_id = '${o.entityId}'`)).toBe(0);
      expect(e.count(`SELECT 1 FROM public.membership WHERE user_id = '${uid}'`), 'their own Person only').toBe(1);
    });
});
