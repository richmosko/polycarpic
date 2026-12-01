// POLY-174: an offer as the person it was sent to sees it (GET /api/v1/me/offers), and the one way a press elsewhere in the app reaches the
// invitation page, where accepting and declining are done.
// Types only from the server packages: this module ships to the browser.
import type { MyOffer } from '@poly/auth/web';

export type { MyOffer };

/** The inviter's name; one that is empty once control characters are stripped reads as the emails do (wording.md §6). */
export const inviter = (o: MyOffer): string => o.inviterName || 'Someone';

/** A role offer to a seated member; otherwise an invitation. */
export const isRoleOffer = (o: MyOffer): boolean => o.currentRole !== null;

/** Said once on the dashboard after an accept that raised a role, so its line says so. A display hint in memory. */
let raisedIn: string | null = null;
export function holdRaised(entityId: string): void {
  raisedIn = entityId;
}
export const wasRaised = (entityId: string): boolean => raisedIn === entityId;

export type Intent = 'accept' | 'decline';

// A press made elsewhere in the app, held for the one navigation it starts (seceng's condition on the architect's item 3). Memory alone: it
// is in no address and no storage, so a crafted link or a reload carries nothing. Any other navigation drops it, back and forward included.
let held: { id: string; intent: Intent } | null = null;

export function holdIntent(id: string, intent: Intent): void {
  held = { id, intent };
}

/** For a link: only a plain click navigates this tab, so only a plain click holds anything. */
export function holdOnClick(e: MouseEvent, id: string, intent: Intent): void {
  const plain = !e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
  held = plain ? { id, intent } : null;
}

/** The app is navigating: what is held survives only the navigation to its own offer's page. */
export function onNavigation(type: string, to: string | null): void {
  if (type === 'popstate' || to !== `/invitation/${held?.id}`) held = null;
}

/** The held press, once, for the loaded row. An owner offer is never accepted on arrival: the page waits for a press. */
export function claimIntent(row: Pick<MyOffer, 'id' | 'role'> | null): Intent | null {
  const taken = held && row && held.id === row.id ? held.intent : null;
  held = null;
  return taken === 'accept' && row?.role === 'owner' ? null : taken;
}
