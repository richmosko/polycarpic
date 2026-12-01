// POLY-174 R4: what the Entities screen draws for open offers and invitations (wording.md §1; entities-access.html #pending).
import { describe, expect, it } from 'vitest';
import type { EntityMember, EntitySummary, Role } from './copy';
import { INVITES_BLOCKED, OFFERS_BLOCKED, day, dialogRefusal, emailParts, invitationLine, invitationRows, memberLine, memberOffer, offerAction, offerDialogCopy, rolesAbove, sentAgainLine, withdrawCopy, withdrawnLine, type PendingInvitation, type PendingStatus } from './offers';

const entity = (over: Partial<EntitySummary> = {}): EntitySummary => ({ id: 'e1', name: 'Family Trust', type: 'trust', taxClassification: 'trust_non_grantor', role: 'owner', founder: true, ownPerson: false, ownerCount: 1, ...over });
const member = (role: Role, over: Partial<EntityMember> = {}): EntityMember => ({ entityId: 'e1', userId: 'u2', name: 'Alex Rivera', role, founder: false, me: false, ...over });
const row = (status: PendingStatus, over: Partial<PendingInvitation> = {}): PendingInvitation => ({
  id: 'i1', entityId: 'e1', email: 'ana@example.com', role: 'manager', offerUserId: null, sentAt: '2026-11-30T12:00:00.000Z', expiresAt: '2026-12-07T12:00:00.000Z', status, statusAt: '2026-11-29T12:00:00.000Z', ...over,
});

describe('an invitation row', () => {
  it('reads each status as drawn, with its buttons [red if: a status gets another’s words or a button that fails]', () => {
    const all = (['sent', 'waiting_mfa', 'declined', 'expired', 'cancelled', 'cap_reached'] as const).map((s) => [invitationLine(row(s)).text, invitationLine(row(s)).buttons.map((b) => b.label)]);
    expect(all).toEqual([
      ['Sent Nov 30 · expires Dec 7', ['Resend', 'Withdraw']],
      ['Accepted, waiting for multi-factor authentication', ['Withdraw']],
      ['Declined Nov 29', ['Re-invite']],
      ['Expired Nov 29', ['Re-invite']],
      ['Cancelled: the entity now has two owners', []],
      ['Couldn’t join: the new-account limit is reached', ['Re-invite']],
    ]);
  });
  it('dates in UTC, the same on the server and in the browser', () => {
    expect(day('2026-12-07T23:59:00.000Z')).toBe('Dec 7');
  });
});

describe('a member’s second line', () => {
  const offer = (s: PendingStatus) => memberLine(row(s, { offerUserId: 'u2' }));
  it('reads each status as drawn [red if: an offer reads as an invitation]', () => {
    expect((['sent', 'waiting_mfa', 'declined', 'expired', 'cancelled'] as const).map((s) => [offer(s).text, offer(s).buttons.map((b) => b.label)])).toEqual([
      ['Offered manager · expires Dec 7', ['Withdraw offer']],
      ['Accepted manager, waiting for multi-factor authentication', ['Withdraw offer']],
      ['Declined manager · Nov 29', ['Offer again']],
      ['Expired manager · Nov 29', ['Offer again']],
      ['Cancelled: the entity now has two owners', []],
    ]);
  });
  it('takes the live offer over a closed one, and shows no closed one the member has already reached', () => {
    const rows = [row('declined', { id: 'a', offerUserId: 'u2' }), row('sent', { id: 'b', offerUserId: 'u2' })];
    expect(memberOffer(rows, member('viewer'))?.id).toBe('b');
    expect(memberOffer([row('declined', { offerUserId: 'u2' })], member('manager'))).toBeNull();
    expect(memberOffer([row('sent', { offerUserId: 'u9' })], member('viewer'))).toBeNull();
  });
});

describe('offering a role', () => {
  it('lists only roles above, and never on your own row or to a non-owner [red if: a same or lower role is offered]', () => {
    expect(rolesAbove('viewer')).toEqual(['manager', 'owner']);
    expect(rolesAbove('manager')).toEqual(['owner']);
    expect(rolesAbove('owner')).toEqual([]);
    expect(offerAction(entity(), member('viewer'))).toEqual({ label: 'Offer a role', unavailable: false });
    expect(offerAction(entity(), member('manager'))).toEqual({ label: 'Offer owner role', unavailable: false });
    expect(offerAction(entity(), member('owner'))).toBeNull();
    expect(offerAction(entity(), member('viewer', { me: true }))).toBeNull();
    expect(offerAction(entity({ role: 'manager' }), member('viewer'))).toBeNull();
  });
  it('is unavailable with two owners [red if: a control that fails on press]', () => {
    expect(offerAction(entity({ ownerCount: 2 }), member('viewer'))).toEqual({ label: 'Offer a role', unavailable: true });
    expect(OFFERS_BLOCKED).toBe('With two owners, offers need co-owner approval, which isn’t available yet.');
    expect(INVITES_BLOCKED).toBe('With two owners, invitations need co-owner approval, which isn’t available yet.');
  });
  it('words the dialog for two roles and for one', () => {
    expect(offerDialogCopy(entity(), member('viewer'))).toEqual({ title: 'Offer Alex Rivera a role on Family Trust', subtitle: 'Alex Rivera is a viewer now. Only roles above that are listed.' });
    expect(offerDialogCopy(entity(), member('manager', { name: 'Jo Lee' }))).toEqual({ title: 'Offer Jo Lee the owner role on Family Trust', subtitle: 'Jo Lee is a manager now.' });
  });
});

describe('after and before', () => {
  it('says a send again went, per kind', () => {
    expect(sentAgainLine(row('sent'), null)).toBe('Invitation sent again to ana@example.com. The earlier link no longer works.');
    expect(sentAgainLine(row('sent', { offerUserId: 'u2' }), 'Alex Rivera')).toBe('Offer of manager sent again to Alex Rivera. The earlier link no longer works.');
  });
  it('confirms a withdrawal per kind', () => {
    expect(withdrawCopy(row('sent'), null)).toEqual({ title: 'Withdraw the invitation to ana@example.com?', body: 'The link we emailed stops working, and the invitation disappears from their account at once. Nobody is emailed.' });
    expect(withdrawCopy(row('sent', { offerUserId: 'u2' }), member('viewer'))).toEqual({ title: 'Withdraw the offer of manager to Alex Rivera?', body: 'The link we emailed stops working, and the offer disappears from Alex Rivera’s account at once. Nobody is emailed. Alex Rivera stays a viewer.' });
    expect(withdrawnLine(row('sent'), null)).toBe('Invitation to ana@example.com withdrawn.');
    expect(withdrawnLine(row('sent', { offerUserId: 'u2' }), 'Alex Rivera')).toBe('Offer of manager to Alex Rivera withdrawn.');
  });
  it('picks the words by status and code, never from the server [red if: a server message is shown]', () => {
    expect(dialogRefusal({ status: 409, code: 'already_member' })).toEqual({ at: 'email', text: 'Already a member. To offer another role, use Offer a role on their row.' });
    expect(dialogRefusal({ status: 409, code: 'send_limit' })).toEqual({ at: 'limit', text: 'You’ve sent as many invitations as you can for now. Try again tomorrow.' });
    expect(dialogRefusal({ status: 409, code: 'multi_owner' }, 'offer')).toEqual({ at: 'form', text: OFFERS_BLOCKED });
    expect(dialogRefusal({ status: 409, code: 'multi_owner' })).toEqual({ at: 'form', text: INVITES_BLOCKED });
    expect(dialogRefusal({ status: 429, code: 'too_many' })).toEqual({ at: 'form', text: 'Too many attempts. Wait a minute and try again.' });
    for (const r of [{ status: 500, code: null }, { status: 404, code: 'not_found' }, { status: 409, code: 'constructor' }, { status: 0, code: null }])
      expect(dialogRefusal(r)).toEqual({ at: 'form', text: 'That didn’t work, and nothing was changed. Try again in a minute.' });
  });
});

describe('the invitations list order', () => {
  it('leads with the live rows, then the closed ones newest first [red if: closed rows come first]', () => {
    const at = (d: number) => `2026-11-${String(d).padStart(2, '0')}T12:00:00.000Z`;
    const rows = [row('cancelled', { id: 'c', statusAt: at(25) }), row('declined', { id: 'd', statusAt: at(29) }), row('sent', { id: 's', sentAt: at(30) }), row('expired', { id: 'e', statusAt: at(27) }), row('waiting_mfa', { id: 'w', sentAt: at(28) }), row('cap_reached', { id: 'r', statusAt: at(26) })];
    expect(invitationRows(rows).map((r) => r.id)).toEqual(['s', 'w', 'd', 'e', 'r', 'c']);
  });
  it('leaves an offer to a member out', () => {
    expect(invitationRows([row('sent', { id: 'a', offerUserId: 'u2' }), row('sent', { id: 'b' })]).map((r) => r.id)).toEqual(['b']);
  });
});

describe('an address in a narrow column', () => {
  it('may break only after @ or a dot [red if: a break falls mid-word]', () => {
    expect(emailParts('ana@example.com')).toEqual(['ana@', 'example.', 'com']);
    expect(emailParts('lee.with@example-company.com')).toEqual(['lee.', 'with@', 'example-company.', 'com']);
    expect(emailParts('plain').join('')).toBe('plain');
  });
});
