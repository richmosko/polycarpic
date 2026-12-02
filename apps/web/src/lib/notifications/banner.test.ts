// POLY-174 R4: which dashboard banner shows, one at a time (wording.md §2; dashboard.html).
import { describe, expect, it } from 'vitest';
import { bannerFor, joinedCopy } from './banner';
import type { MyOffer } from './offer';

const offer = (over: Partial<MyOffer> = {}): MyOffer => ({ id: 'o1', entityId: 'trust', entityName: 'Family Trust', inviterName: 'Rich Mosko', role: 'viewer', currentRole: null, expiresAt: '2026-12-07T12:00:00.000Z', waiting: false, ...over });
const me = { id: 'me', name: 'Mosko', role: 'owner' as const, ownPerson: true };
const trust = { id: 'trust', name: 'Family Trust', role: 'viewer' as const, ownPerson: false };

describe('bannerFor', () => {
  it('shows an unanswered invitation on your own dashboard only', () => {
    expect(bannerFor([offer()], [me], null, false)).toMatchObject({ kind: 'invitation-open', offer: { id: 'o1' } });
    expect(bannerFor([offer()], [me], 'me', false)).toMatchObject({ kind: 'invitation-open' });
    expect(bannerFor([offer()], [me, trust], 'trust', false)).toBeNull();
  });
  it('shows a role offer on its own entity’s dashboard only', () => {
    const o = offer({ role: 'manager', currentRole: 'viewer' });
    expect(bannerFor([o], [me, trust], 'trust', false)).toMatchObject({ kind: 'offer-open' });
    expect(bannerFor([o], [me, trust], null, false)).toBeNull();
  });
  it('shows what waits on set-up before what is unanswered', () => {
    const rows = [offer({ id: 'a' }), offer({ id: 'b', waiting: true })];
    expect(bannerFor(rows, [me], null, false)).toMatchObject({ kind: 'invitation-waiting', offer: { id: 'b' } });
    // POLY-177 R2 (was: kind 'offer-waiting'): no such kind. A role offer cannot wait on set-up (the seat already holds a second step); a fixture that makes one reads as an open offer.
    const got = bannerFor([offer({ waiting: true, currentRole: 'viewer', role: 'manager' })], [me, trust], 'trust', false);
    expect(got).toMatchObject({ kind: 'offer-open' });
    expect(got?.kind).not.toBe('offer-waiting');
  });
  it('takes the joined hint only for an entity the viewer really holds: the address grants nothing [red if: the hint alone draws the banner]', () => {
    expect(bannerFor([], [me, trust], 'trust', true)).toEqual({ kind: 'joined', entity: trust });
    expect(bannerFor([], [me], 'trust', true)).toBeNull();
    expect(bannerFor([], [me], 'me', true)).toBeNull();
    expect(bannerFor([], [me, trust], null, true)).toBeNull();
  });
  it('words joining and a raise from the role the viewer holds now', () => {
    expect(joinedCopy(trust, false)).toEqual({ title: 'You’ve joined Family Trust as a viewer.', line: 'Viewers see balances, activity and reports.' });
    expect(joinedCopy({ ...trust, role: 'manager' }, true)).toEqual({ title: 'You’re now a manager of Family Trust.', line: 'You can record and edit transactions and accounts.' });
    expect(joinedCopy({ ...trust, role: 'owner' }, true)).toEqual({ title: 'You’re now an owner of Family Trust.', line: 'You can invite and remove members and close the entity.' });
  });
});
