// POLY-174 R4, A1: what the Notifications popover says (wording.md §1 "Owner notices", §2).
import type { Notice } from '@poly/auth/web';
import { describe, expect, it, vi } from 'vitest';
import { loadNotifications, markRead, noticeCopy, noticeIcon, offerNotice } from './notices';
import { notice as noticeSchema } from '../api/schemas';
import type { MyOffer } from './offer';

const notice = (over: Partial<Notice> = {}): Notice => ({ id: 'n1', kind: 'joined', entityId: 'e1', entityName: 'Family Trust', subject: 'Ana Silva', role: 'viewer', createdAt: '2026-12-01T12:00:00.000Z', read: false, ...over });
const offer: MyOffer = { id: 'o1', entityId: 'e1', entityName: 'Family Trust', inviterName: 'Rich Mosko', role: 'manager', currentRole: 'viewer', expiresAt: '2026-12-07T12:00:00.000Z', waiting: false };

describe('an owner’s notice', () => {
  it('reads each kind: a notice only ever opens Entities [red if: a notice sends again]', () => {
    expect(noticeCopy(notice())).toEqual({ text: 'Ana Silva joined Family Trust as a viewer.', meta: 'Joined · Dec 1', button: null });
    expect(noticeCopy(notice({ kind: 'declined', subject: 'kim@example.com' }))).toEqual({ text: 'kim@example.com declined your invitation to Family Trust.', meta: 'Declined · Dec 1', button: 'Open Entities' });
    expect(noticeCopy(notice({ kind: 'cap_reached', subject: 'ron@example.com' }))).toEqual({ text: 'ron@example.com couldn’t join Family Trust: the new-account limit is reached. Ask the person who runs Polycarpic to raise it, then re-invite.', meta: 'Couldn’t join · Dec 1', button: 'Open Entities' });
    expect(noticeCopy(notice({ kind: 'cancelled', subject: 'ana@example.com' }))).toEqual({ text: 'Your invitation to ana@example.com for Family Trust was cancelled: Family Trust now has two owners.', meta: 'Cancelled · Dec 1', button: null });
  });
  // POLY-177 (ruling R1, Addenda 1 and 2; strings: DESIGN design-system-spec.md § Notices, the owner's three offer rows). Each offer kind beside its invitation twin.
  it('reads an offer\u2019s accepted, declined and cancelled notices by the member\u2019s name, each apart from its invitation twin [red if: an offer reads as an invitation, or the name is an address]', () => {
    expect(noticeCopy(notice({ kind: 'offer_accepted', subject: 'Ana Silva', role: 'manager' }))).toEqual({ text: 'Ana Silva accepted your offer of the manager role on Family Trust.', meta: 'Accepted \u00b7 Dec\u00a01', button: null });
    expect(noticeCopy(notice({ kind: 'offer_declined', subject: 'Ana Silva', role: 'manager' }))).toEqual({ text: 'Ana Silva declined your offer of the manager role on Family Trust.', meta: 'Declined \u00b7 Dec\u00a01', button: 'Open Entities' });
    expect(noticeCopy(notice({ kind: 'offer_cancelled', subject: 'Ana Silva', role: 'owner' }))).toEqual({ text: 'Your offer of the owner role to Ana Silva on Family Trust was cancelled: Family Trust now has two owners.', meta: 'Cancelled \u00b7 Dec\u00a01', button: null });
    for (const kind of ['offer_accepted', 'offer_declined', 'offer_cancelled'] as const) expect(noticeCopy(notice({ kind, subject: 'x' }))?.text, kind).not.toMatch(/invitation/);
    for (const kind of ['joined', 'declined', 'cancelled'] as const) expect(noticeCopy(notice({ kind, subject: 'x' }))?.text, kind).not.toMatch(/offer/);
  });
  // seceng S4: a member's or an entity's name is data. It comes back inside the sentence as literal text, never as markup.
  it('a name holding a tag is returned as literal text in each offer line  [red if: a name is turned into markup or escaped away]', () => {
    for (const kind of ['offer_accepted', 'offer_declined', 'offer_cancelled'] as const) {
      const c = noticeCopy(notice({ kind, subject: '<b>Ana</b>', entityName: '<i>Trust</i>' }))!;
      expect(c.text, kind).toContain('<b>Ana</b>');
      expect(c.text, kind).toContain('<i>Trust</i>');
    }
  });
  it('the notices route\u2019s strict body accepts the three offer kinds and refuses an unknown one [red if: the enum lacks a kind, so the reader\u2019s new value fails the response]', () => {
    const row = { id: '0b7c1d52-6a0e-4c4b-9d55-1f2a3b4c5d6e', entityId: '0b7c1d52-6a0e-4c4b-9d55-1f2a3b4c5d6f', entityName: 'T', subject: 'S', role: 'viewer', createdAt: '2026-12-01T12:00:00.000Z', read: false };
    for (const kind of ['joined', 'declined', 'cap_reached', 'cancelled', 'offer_accepted', 'offer_declined', 'offer_cancelled']) expect(noticeSchema.safeParse({ ...row, kind }).success, kind).toBe(true);
    expect(noticeSchema.safeParse({ ...row, kind: 'offer_withdrawn' }).success).toBe(false);
  });
  it('POLY-303: a seat change reads by the member\u2019s name and role, and opens nothing; the removed member\u2019s own line names no one [red if: a seat notice offers an action, or the access-ended line needs a name]', () => {
    expect(noticeCopy(notice({ kind: 'member_joined' }))).toEqual({ text: 'Ana Silva joined Family Trust as a viewer.', meta: 'Joined · Dec\u00a01', button: null });
    expect(noticeCopy(notice({ kind: 'member_role_changed', subject: 'Jo Lee', role: 'owner' }))).toEqual({ text: 'Jo Lee is now an owner of Family Trust.', meta: 'Role changed · Dec\u00a01', button: null });
    expect(noticeCopy(notice({ kind: 'member_role_changed', subject: 'Jo Lee', role: 'viewer' }))?.text).toBe('Jo Lee is now a viewer of Family Trust.');
    expect(noticeCopy(notice({ kind: 'member_removed', subject: 'Kai Mosko' }))).toEqual({ text: 'Kai Mosko was removed from Family Trust.', meta: 'Removed · Dec\u00a01', button: null });
    expect(noticeCopy(notice({ kind: 'access_ended', subject: null }))).toEqual({ text: 'Your access to Family Trust ended.', meta: 'Access ended · Dec\u00a01', button: null });
    for (const kind of ['member_joined', 'member_role_changed', 'member_removed'] as const) expect(noticeCopy(notice({ kind, subject: null })), kind).toBeNull();
    const row = { id: '0b7c1d52-6a0e-4c4b-9d55-1f2a3b4c5d6e', entityId: '0b7c1d52-6a0e-4c4b-9d55-1f2a3b4c5d6f', entityName: 'T', subject: null, role: 'viewer', createdAt: '2026-12-01T12:00:00.000Z', read: false };
    for (const kind of ['member_joined', 'member_role_changed', 'member_removed', 'access_ended']) expect(noticeSchema.safeParse({ ...row, kind }).success, kind).toBe(true);
  });
  it('says nothing where it has no name to give', () => {
    expect(noticeCopy(notice({ subject: null }))).toBeNull();
  });
});

describe('an offer in the list', () => {
  it('reads a role offer and an invitation apart', () => {
    expect(offerNotice(offer)).toEqual({ text: 'Rich Mosko offered you the manager role on Family Trust. Managers record and edit transactions and accounts.', meta: 'Offer · expires Dec 7', view: 'View offer' });
    expect(offerNotice({ ...offer, role: 'viewer', currentRole: null, inviterName: 'Jordan Park', entityName: 'Park Household', expiresAt: '2026-12-06T12:00:00.000Z' })).toEqual({ text: 'Jordan Park invited you to Park Household as a viewer.', meta: 'Invitation · expires Dec 6', view: 'View' });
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

// POLY-305 (the Principal's ruling, 2026-12-29): a member is told of their own role change, with the old role and the new.
describe('a member\u2019s own role change', () => {
  it('reads the entity, the old role and the new, and names no one [red if: the member is not told, or the line names who changed it]', () => {
    expect(noticeCopy(notice({ kind: 'own_role_changed', subject: null, role: 'viewer', fromRole: 'manager' }))).toEqual({ text: 'Your role in Family Trust changed from manager to viewer.', meta: 'Role changed \u00b7 Dec\u00a01', button: null });
  });
  it('with no old role there is no line [red if: a line reads "from undefined"]', () => {
    expect(noticeCopy(notice({ kind: 'own_role_changed', subject: null, role: 'viewer' }))).toBeNull();
  });
  it('the schema takes the kind and the old role [red if: the API drops the line]', () => {
    expect(noticeSchema.safeParse({ id: '00000000-0000-4000-8000-000000000001', kind: 'own_role_changed', entityId: '00000000-0000-4000-8000-000000000002', entityName: 'Family Trust', subject: null, role: 'viewer', fromRole: 'manager', createdAt: '2026-12-01T12:00:00.000Z', read: false }).success).toBe(true);
  });
});

// POLY-305: the drawing (docs/DESIGN/styled-screens/entities-access.html, the Notifications panel) has a tick on every seat line.
describe('a notice\u2019s icon', () => {
  it('is a tick for a join, an accepted offer and every seat line, and the info mark for the rest [red if: a seat line shows the info mark]', () => {
    for (const kind of ['joined', 'offer_accepted', 'member_joined', 'member_role_changed', 'member_removed', 'access_ended', 'own_role_changed'] as const) expect(noticeIcon(kind), kind).toBe('check');
    for (const kind of ['declined', 'cap_reached', 'cancelled', 'offer_declined', 'offer_cancelled'] as const) expect(noticeIcon(kind), kind).toBe('info');
  });
});

// POLY-193 (drawing: docs/DESIGN/styled-screens/entities-access.html#notices-links, approved 2027-01-02): a link that stopped
// importing and an import that failed, told to owners and managers. The subject is the provider's name; no member is named.
describe('a link or import notice', () => {
  const link = (kind: Notice['kind'], over: Partial<Notice> = {}) => noticeCopy(notice({ kind, subject: 'Chase', role: null, ...over }));
  it('reads each kind with a bold first sentence, the next step, and Open Connections [red if: a line names the member, or has no way to the page]', () => {
    expect(link('link_principal_invalid')).toEqual({ lead: 'Chase stopped importing into Family Trust.', text: 'The member who linked it is no longer a manager or owner of Family Trust. Unlink it and connect again; what is already imported stays.', meta: 'Connection \u00b7 Dec\u00a01', button: 'Open Connections' });
    expect(link('link_token_expired')).toEqual({ lead: 'Chase sign-in expired.', text: 'Nothing new is imported into Family Trust until it is connected again. Unlink it and connect again; what is already imported stays.', meta: 'Connection \u00b7 Dec\u00a01', button: 'Open Connections' });
    expect(link('import_failed')).toEqual({ lead: 'An import from Chase into Family Trust failed.', text: 'Nothing was imported from that sync.', meta: 'Import failed \u00b7 Dec\u00a01', button: 'Open Connections' });
  });
  it('the stale line carries the last import when there is one, and asks for nothing [red if: the line reads "since undefined", or tells the user to unlink]', () => {
    expect(link('link_stale', { since: '2026-11-20T08:00:00.000Z' })).toEqual({ lead: 'No new data from Chase for Family Trust since Nov\u00a020.', text: 'It may be a delay at the provider; imports keep trying on their own.', meta: 'Connection \u00b7 Dec\u00a01', button: 'Open Connections' });
    expect(link('link_stale', { since: null })?.lead).toBe('No new data from Chase for Family Trust.');
    expect(link('link_stale')?.text).not.toMatch(/nlink/);
  });
  it('with no provider there is no line [red if: a line reads "null stopped importing"]', () => {
    for (const kind of ['link_principal_invalid', 'link_token_expired', 'link_stale', 'import_failed'] as const) expect(link(kind, { subject: null }), kind).toBeNull();
  });
  it('carries the warning mark [red if: a broken link shows a tick]', () => {
    for (const kind of ['link_principal_invalid', 'link_token_expired', 'link_stale', 'import_failed'] as const) expect(noticeIcon(kind), kind).toBe('alert');
  });
  it('the schema takes the four kinds with no role, and the date [red if: the API drops the line]', () => {
    for (const kind of ['link_principal_invalid', 'link_token_expired', 'link_stale', 'import_failed'])
      expect(noticeSchema.safeParse({ id: '00000000-0000-4000-8000-000000000001', kind, entityId: '00000000-0000-4000-8000-000000000002', entityName: 'Family Trust', subject: 'Chase', role: null, since: '2026-11-20T08:00:00.000Z', createdAt: '2026-12-01T12:00:00.000Z', read: false }).success, kind).toBe(true);
  });
});

describe('the unread count', () => {
  it('shows nothing at zero, the number up to nine, and 9+ above [red if: a zero shows a badge, or a long number widens the avatar]', async () => {
    const { unreadLabel } = await import('./notices');
    expect([0, 1, 9, 10, 20].map(unreadLabel)).toEqual([null, '1', '9', '9+', '9+']);
  });
});
