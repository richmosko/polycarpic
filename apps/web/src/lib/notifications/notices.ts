// POLY-174 R4, A1: the Notifications popover's words and its two readers. Every name comes from a reader the viewer already has, never from a
// notice's stored payload (the database resolves it). Types only from the server packages: this module ships to the browser.
import type { Notice } from '@poly/auth/web';
import { day } from '../entities/offers';
import { a, roleSentence } from './banner';
import { inviter, isRoleOffer, type MyOffer } from './offer';

export const NO_NOTIFICATIONS = 'No notifications.';

/** Each kind has its own line for an invitation and for a role offer (DESIGN § Invitations, Notices to the owner). A notice sends nothing: its button only opens Entities, whose row offers the send. */
export function noticeCopy(n: Notice): { text: string; meta: string; button: 'Open Entities' | null } | null {
  const when = day(n.createdAt);
  // POLY-303: the removed member's own line names no one.
  if (n.kind === 'access_ended') return { text: `Your access to ${n.entityName} ended.`, meta: `Access ended · ${when}`, button: null };
  // POLY-305: the member's own role change names no one either; without the old role there is no line.
  if (n.kind === 'own_role_changed') return n.fromRole ? { text: `Your role in ${n.entityName} changed from ${n.fromRole} to ${n.role}.`, meta: `Role changed · ${when}`, button: null } : null;
  const who = n.subject;
  if (!who) return null;
  switch (n.kind) {
    case 'joined':
      return { text: `${who} joined ${n.entityName} as ${a(n.role)}.`, meta: `Joined · ${when}`, button: null };
    case 'declined':
      return { text: `${who} declined your invitation to ${n.entityName}.`, meta: `Declined · ${when}`, button: 'Open Entities' };
    case 'cap_reached':
      return { text: `${who} couldn’t join ${n.entityName}: the new-account limit is reached. Ask the person who runs Polycarpic to raise it, then re-invite.`, meta: `Couldn’t join · ${when}`, button: 'Open Entities' };
    case 'cancelled':
      return { text: `Your invitation to ${who} for ${n.entityName} was cancelled: ${n.entityName} now has two owners.`, meta: `Cancelled · ${when}`, button: null };
    case 'offer_accepted':
      return { text: `${who} accepted your offer of the ${n.role} role on ${n.entityName}.`, meta: `Accepted · ${when}`, button: null };
    case 'offer_declined':
      return { text: `${who} declined your offer of the ${n.role} role on ${n.entityName}.`, meta: `Declined · ${when}`, button: 'Open Entities' };
    case 'member_joined':
      return { text: `${who} joined ${n.entityName} as ${a(n.role)}.`, meta: `Joined · ${when}`, button: null };
    case 'member_role_changed':
      return { text: `${who} is now ${a(n.role)} of ${n.entityName}.`, meta: `Role changed · ${when}`, button: null };
    case 'member_removed':
      return { text: `${who} was removed from ${n.entityName}.`, meta: `Removed · ${when}`, button: null };
    case 'offer_cancelled':
      return { text: `Your offer of the ${n.role} role to ${who} on ${n.entityName} was cancelled: ${n.entityName} now has two owners.`, meta: `Cancelled · ${when}`, button: null };
  }
}

/** A tick for what happened as asked and for every seat line; the info mark for a line the owner may act on (DESIGN § Notifications panel). */
const TICK: ReadonlySet<Notice['kind']> = new Set(['joined', 'offer_accepted', 'member_joined', 'member_role_changed', 'member_removed', 'access_ended', 'own_role_changed']);
export const noticeIcon = (kind: Notice['kind']): 'check' | 'info' => (TICK.has(kind) ? 'check' : 'info');

/** An accepted offer waiting for set-up no longer expires. */
const expiry = (o: MyOffer): string => (o.waiting ? '' : ` · expires ${day(o.expiresAt)}`);

export function offerNotice(o: MyOffer): { text: string; meta: string; view: string } {
  return isRoleOffer(o)
    ? { text: `${inviter(o)} offered you the ${o.role} role on ${o.entityName}. ${roleSentence(o.role)}`, meta: `Offer${expiry(o)}`, view: 'View offer' }
    : { text: `${inviter(o)} invited you to ${o.entityName} as ${a(o.role)}.`, meta: `Invitation${expiry(o)}`, view: 'View' };
}

export async function loadNotifications(fetcher: typeof fetch = fetch): Promise<{ offers: MyOffer[]; notices: Notice[] } | null> {
  try {
    const [o, n] = await Promise.all([fetcher('/api/v1/me/offers'), fetcher('/api/v1/me/notices')]);
    if (!o.ok || !n.ok) return null;
    return { offers: (await o.json()) as MyOffer[], notices: (await n.json()) as Notice[] };
  } catch {
    return null;
  }
}

/** Opening the popover reads them (ruling A1: at most twenty at once). A failure leaves them unread. */
export async function markRead(notices: readonly Notice[], fetcher: typeof fetch = fetch): Promise<void> {
  const ids = notices.filter((n) => !n.read).slice(0, 20).map((n) => n.id);
  if (!ids.length) return;
  await fetcher('/api/v1/me/notices/read', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids }) }).catch(() => {});
}
