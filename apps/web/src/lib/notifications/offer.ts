// POLY-174: an offer as the person it was sent to sees it (GET /api/v1/me/offers), and the one way a press elsewhere in the app reaches the
// invitation page, where accepting and declining are done.
import type { Role } from '../entities/copy';

export type MyOffer = { id: string; entityId: string; entityName: string; inviterName: string; role: Role; currentRole: Role | null; expiresAt: string; waiting: boolean };

/** A role offer to a seated member; otherwise an invitation. */
export const isRoleOffer = (o: MyOffer): boolean => o.currentRole !== null;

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
