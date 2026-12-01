// POLY-174 R4, A1: the Notifications popover's words and its two readers. Every name comes from a reader the viewer already has, never from a
// notice's stored payload (the database resolves it). Types only from the server packages: this module ships to the browser.
import type { Notice, Role } from '@poly/auth/web';
import { writable } from 'svelte/store';
import { day } from '../entities/offers';
import { a, roleSentence } from './banner';
import { isRoleOffer, type MyOffer } from './offer';

export function noticeCopy(n: Notice): { text: string; meta: string; reinvite: boolean } | null {
  const who = n.subject;
  if (!who) return null;
  const when = day(n.createdAt);
  switch (n.kind) {
    case 'joined':
      return { text: `${who} joined ${n.entityName} as ${a(n.role)}.`, meta: `Joined · ${when}`, reinvite: false };
    case 'declined':
      return { text: `${who} declined your invitation to ${n.entityName}.`, meta: `Declined · ${when}`, reinvite: true };
    case 'cap_reached':
      return { text: `${who} couldn’t join ${n.entityName}: the new-account limit is reached. Ask the person who runs Polycarpic to raise it, then re-invite.`, meta: `Couldn’t join · ${when}`, reinvite: true };
    case 'cancelled':
      return null; // no words yet (wording.md)
  }
}

export function offerNotice(o: MyOffer): { text: string; meta: string; view: string } {
  return isRoleOffer(o)
    ? { text: `${o.inviterName} offered you the ${o.role} role on ${o.entityName}. ${roleSentence(o.role)}`, meta: `Offer · expires ${day(o.expiresAt)}`, view: 'View offer' }
    : { text: `${o.inviterName} invited you to ${o.entityName} as ${a(o.role)}.`, meta: `Invitation · expires ${day(o.expiresAt)}`, view: 'View' };
}

export async function loadNotifications(fetcher: typeof fetch = fetch): Promise<{ offers: MyOffer[]; notices: Notice[] } | null> {
  try {
    const [o, n] = await Promise.all([fetcher('/api/v1/me/offers'), fetcher('/api/v1/me/notices')]);
    if (!o.ok || !n.ok) return null;
    const offers = (await o.json()) as MyOffer[];
    return { offers: offers.filter((x) => !x.waiting), notices: (await n.json()) as Notice[] };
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

/** A notice's Re-invite: the Entities page finds the closed row and sends it again, as that row's own button does. Memory only. */
export const reinvite = writable<{ entityId: string; email: string; role: Role } | null>(null);
