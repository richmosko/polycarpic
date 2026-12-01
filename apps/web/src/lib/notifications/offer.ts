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

// Memory alone, for one in-app navigation after a press: it is in no address and no storage, so a link or a reload carries nothing.
let held: { id: string; intent: Intent } | null = null;

export function holdIntent(id: string, intent: Intent): void {
  held = { id, intent };
}

/** The held press, once, and only for the offer it was made on. */
export function claimIntent(id: string): Intent | null {
  const taken = held?.id === id ? held.intent : null;
  held = null;
  return taken;
}
