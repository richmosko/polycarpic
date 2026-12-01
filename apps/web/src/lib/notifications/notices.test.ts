// POLY-174 R4, A1: what the Notifications popover says (wording.md §1 "Owner notices", §2).
import type { Notice } from '@poly/auth/web';
import { describe, expect, it, vi } from 'vitest';
import { loadNotifications, markRead, noticeCopy, offerNotice } from './notices';
import type { MyOffer } from './offer';

const notice = (over: Partial<Notice> = {}): Notice => ({ id: 'n1', kind: 'joined', entityId: 'e1', entityName: 'Family Trust', subject: 'Ana Silva', role: 'viewer', createdAt: '2026-12-01T12:00:00.000Z', read: false, ...over });
const offer: MyOffer = { id: 'o1', entityId: 'e1', entityName: 'Family Trust', inviterName: 'Rich Mosko', role: 'manager', currentRole: 'viewer', expiresAt: '2026-12-07T12:00:00.000Z', waiting: false };

describe('an owner’s notice', () => {
  it('reads each kind as drawn: a decline only opens Entities [red if: a decline sends again from the notice]', () => {
    expect(noticeCopy(notice())).toEqual({ text: 'Ana Silva joined Family Trust as a viewer.', meta: 'Joined · Dec 1', button: null });
    expect(noticeCopy(notice({ kind: 'declined', subject: 'kim@example.com' }))).toEqual({ text: 'kim@example.com declined your invitation to Family Trust.', meta: 'Declined · Dec 1', button: 'Open Entities' });
    expect(noticeCopy(notice({ kind: 'cap_reached', subject: 'ron@example.com' }))).toEqual({ text: 'ron@example.com couldn’t join Family Trust: the new-account limit is reached. Ask the person who runs Polycarpic to raise it, then re-invite.', meta: 'Couldn’t join · Dec 1', button: 'Re-invite' });
    expect(noticeCopy(notice({ kind: 'cancelled', subject: 'ana@example.com' }))).toEqual({ text: 'Your invitation to ana@example.com for Family Trust was cancelled: Family Trust now has two owners.', meta: 'Cancelled · Dec 1', button: null });
  });
  it('says nothing where it has no name to give', () => {
    expect(noticeCopy(notice({ subject: null }))).toBeNull();
  });
});

describe('an offer in the list', () => {
  it('reads a role offer and an invitation apart', () => {
    expect(offerNotice(offer)).toEqual({ text: 'Rich Mosko offered you the manager role on Family Trust. Managers record and edit transactions and accounts.', meta: 'Offer · expires Dec 7', view: 'View offer' });
    expect(offerNotice({ ...offer, role: 'viewer', currentRole: null, inviterName: 'Jordan Park', entityName: 'Park Household', expiresAt: '2026-12-06T12:00:00.000Z' })).toEqual({ text: 'Jordan Park invited you to Park Household as a viewer.', meta: 'Invitation · expires Dec 6', view: 'View' });
  });
});

describe('the readers', () => {
  const answer = (bodies: Record<string, unknown>, status = 200) => vi.fn<typeof fetch>(async (u) => new Response(JSON.stringify(bodies[String(u)] ?? null), { status }));
  it('reads both lists, offers that wait on set-up included, so each can be declined', async () => {
    const f = answer({ '/api/v1/me/offers': [offer, { ...offer, id: 'o2', waiting: true }], '/api/v1/me/notices': [notice()] });
    expect(await loadNotifications(f)).toEqual({ offers: [offer, { ...offer, id: 'o2', waiting: true }], notices: [notice()] });
  });
  it('fails whole on a refusal', async () => {
    expect(await loadNotifications(answer({}, 500))).toBeNull();
  });
  it('marks the unread ones read, at most twenty, and sends nothing when there are none', async () => {
    const f = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
    await markRead([notice({ id: 'a' }), notice({ id: 'b', read: true })], f);
    expect(f).toHaveBeenCalledWith('/api/v1/me/notices/read', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"ids":["a"]}' });
    f.mockClear();
    await markRead([notice({ read: true })], f);
    expect(f).not.toHaveBeenCalled();
    await markRead(Array.from({ length: 25 }, (_, i) => notice({ id: `n${i}` })), f);
    expect(JSON.parse(String(f.mock.calls[0]![1]!.body)).ids).toHaveLength(20);
  });
});
