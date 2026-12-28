// POLY-174: the Entities screen's words and rules for invitations and role offers (wording.md §1; ruling R3, R4). Pure, so it is unit-tested
// alone; the server decides every one of them again.
import type { OfferStatus, PendingInvitation } from '@poly/auth/web';
import { TOO_MANY } from '../auth/messages';
import { FAILED, type EntityMember, type EntitySummary, type Role } from './copy';

/** One row of an owner's list (ruling R3, R1.3): only an owner is given any. */
export type { PendingInvitation };
export type PendingStatus = OfferStatus;

const RANK: Record<Role, number> = { viewer: 1, manager: 2, owner: 3 };
export const ROLES: readonly Role[] = ['viewer', 'manager', 'owner'];
export const rolesAbove = (role: Role): Role[] => ROLES.filter((r) => RANK[r] > RANK[role]);

/** The role cards (wording.md §1): the dialogs here, and the invitation page. */
export const ROLE_LINE: Record<Role, string> = {
  viewer: 'Sees balances, activity and reports. Cannot change anything.',
  manager: 'Records and edits transactions and accounts. Cannot change who has access.',
  owner: 'Everything a manager does, plus inviting and removing members and closing the entity.',
};

export const INVITES_BLOCKED = 'With two owners, invitations need co-owner approval, which isn’t available yet.';
export const OFFERS_BLOCKED = 'With two owners, offers need co-owner approval, which isn’t available yet.';
export const ALREADY_MEMBER = 'Already a member. To offer another role, use Offer a role on their row.';
export const SEND_LIMIT = 'You’ve sent as many invitations as you can for now. Try again tomorrow.';

/** "Dec 7", in UTC so the server and the browser say the same day. A no-break space keeps the month with its day. */
export const day = (iso: string): string => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).replace(' ', '\u00a0');

export type RowButton = { kind: 'again' | 'withdraw'; label: string };
export type Line = { text: string; buttons: RowButton[] };
const again = (label: string): RowButton => ({ kind: 'again', label });
const withdraw = (label: string): RowButton => ({ kind: 'withdraw', label });
const CANCELLED = 'Cancelled: the entity now has two owners';

export function invitationLine(r: PendingInvitation): Line {
  switch (r.status) {
    case 'sent':
      return { text: `Sent ${day(r.sentAt)} · expires ${day(r.expiresAt)}`, buttons: [again('Resend'), withdraw('Withdraw')] };
    case 'waiting_mfa':
      return { text: 'Accepted, waiting for multi-factor authentication', buttons: [withdraw('Withdraw')] };
    case 'declined':
      return { text: `Declined ${day(r.statusAt)}`, buttons: [again('Re-invite')] };
    case 'expired':
      return { text: `Expired ${day(r.statusAt)}`, buttons: [again('Re-invite')] };
    case 'cap_reached':
      return { text: 'Couldn’t join: the new-account limit is reached', buttons: [again('Re-invite')] };
    case 'cancelled':
      return { text: CANCELLED, buttons: [] };
  }
}

/** The second line of a seated member's row, for an offer to them. */
export function memberLine(r: PendingInvitation): Line {
  switch (r.status) {
    case 'sent':
    case 'cap_reached': // an account already exists, so an offer never meets the new-account cap
      return { text: `Offered ${r.role} · expires ${day(r.expiresAt)}`, buttons: [withdraw('Withdraw offer')] };
    case 'waiting_mfa':
      return { text: `Accepted ${r.role}, waiting for multi-factor authentication`, buttons: [withdraw('Withdraw offer')] };
    case 'declined':
      return { text: `Declined ${r.role} · ${day(r.statusAt)}`, buttons: [again('Offer again')] };
    case 'expired':
      return { text: `Expired ${r.role} · ${day(r.statusAt)}`, buttons: [again('Offer again')] };
    case 'cancelled':
      return { text: CANCELLED, buttons: [] };
  }
}

const OPEN: ReadonlySet<PendingStatus> = new Set(['sent', 'waiting_mfa']);
/** The one offer a member's row shows: the open one, else the closed one while it is still above their role. */
export function memberOffer(rows: readonly PendingInvitation[], member: EntityMember): PendingInvitation | null {
  const theirs = rows.filter((r) => member.userId !== null && r.offerUserId === member.userId && RANK[r.role] > RANK[member.role]);
  return theirs.find((r) => OPEN.has(r.status)) ?? theirs[0] ?? null;
}

/** The invitations list: every row that is not an offer to a member the card shows. Live rows lead; the closed ones follow, newest first. */
export function invitationRows(rows: readonly PendingInvitation[]): PendingInvitation[] {
  const at = (r: PendingInvitation) => Date.parse(OPEN.has(r.status) ? r.sentAt : r.statusAt);
  return rows
    .filter((r) => r.offerUserId === null)
    .sort((a, b) => Number(OPEN.has(b.status)) - Number(OPEN.has(a.status)) || at(b) - at(a));
}

/** An address in pieces that may be split between lines: only after the @ and after each dot, never inside a word. */
export const emailParts = (email: string): string[] => email.split(/(?<=[@.])/);

export type OfferAction = { label: string; unavailable: boolean };
/** The row menu's offer item: owners, on another's row, when a higher role exists. With two owners it is shown and unavailable. */
export function offerAction(entity: EntitySummary, member: EntityMember): OfferAction | null {
  const above = rolesAbove(member.role);
  if (entity.role !== 'owner' || member.me || above.length === 0) return null;
  return { label: above.length === 1 ? 'Offer owner role' : 'Offer a role', unavailable: entity.ownerCount >= 2 };
}

export function offerDialogCopy(entity: EntitySummary, member: EntityMember): { title: string; subtitle: string } {
  return rolesAbove(member.role).length === 1
    ? { title: `Offer ${member.name} the owner role on ${entity.name}`, subtitle: `${member.name} is a ${member.role} now.` }
    : { title: `Offer ${member.name} a role on ${entity.name}`, subtitle: `${member.name} is a ${member.role} now. Only roles above that are listed.` };
}

/** `name` is the member's, for an offer; an invitation is named by its address. */
export const sentAgainLine = (r: PendingInvitation, name: string | null): string =>
  r.offerUserId ? `Offer of ${r.role} sent again to ${name ?? r.email}. The earlier link no longer works.` : `Invitation sent again to ${r.email}. The earlier link no longer works.`;

export function withdrawCopy(r: PendingInvitation, member: EntityMember | null): { title: string; body: string } {
  return r.offerUserId && member
    ? { title: `Withdraw the offer of ${r.role} to ${member.name}?`, body: `The link we emailed stops working, and the offer disappears from ${member.name}’s account at once. Nobody is emailed. ${member.name} stays a ${member.role}.` }
    : { title: `Withdraw the invitation to ${r.email}?`, body: 'The link we emailed stops working, and the invitation disappears from their account at once. Nobody is emailed.' };
}

export const withdrawnLine = (r: PendingInvitation, name: string | null): string =>
  r.offerUserId ? `Offer of ${r.role} to ${name ?? r.email} withdrawn.` : `Invitation to ${r.email} withdrawn.`;

/** Where a refused send says why, by status and code only (wording.md §7). */
export function dialogRefusal(r: { status: number; code: string | null }, kind: 'invite' | 'offer' = 'invite'): { at: 'email' | 'limit' | 'form'; text: string } {
  if (r.status === 429) return { at: 'form', text: TOO_MANY };
  if (r.code === 'already_member') return { at: 'email', text: ALREADY_MEMBER };
  if (r.code === 'send_limit') return { at: 'limit', text: SEND_LIMIT };
  if (r.code === 'multi_owner') return { at: 'form', text: kind === 'offer' ? OFFERS_BLOCKED : INVITES_BLOCKED };
  return { at: 'form', text: FAILED };
}
