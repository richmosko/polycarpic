// POLY-174 R4: the dashboard's one banner (wording.md §2). Everything comes from the viewer's own readers; `?joined=1` is a display hint that
// shows a line only about an entity they really hold, and grants nothing.
import type { Role } from '../entities/copy';
import { isRoleOffer, type MyOffer } from './offer';

export type Held = { id: string; name: string; role: Role; ownPerson: boolean };

export type Banner =
  | { kind: 'joined'; entity: Held }
  | { kind: 'invitation-open' | 'offer-open' | 'invitation-waiting' | 'offer-waiting'; offer: MyOffer };

/** `current` is the dashboard's entity, from the address; none is the viewer's own. */
export function bannerFor(offers: readonly MyOffer[], entities: readonly Held[], current: string | null, joined: boolean): Banner | null {
  const entity = entities.find((e) => e.id === current);
  if (joined && entity && !entity.ownPerson) return { kind: 'joined', entity };
  const own = current === null || entity?.ownPerson === true;
  // Invitations belong to the viewer's own dashboard; a role offer to the dashboard of its entity.
  const here = offers.filter((o) => (isRoleOffer(o) ? o.entityId === current : own));
  const offer = here.find((o) => o.waiting) ?? here[0];
  if (!offer) return null;
  const kind = isRoleOffer(offer) ? 'offer' : 'invitation';
  return { kind: `${kind}-${offer.waiting ? 'waiting' : 'open'}`, offer };
}

const SEES: Record<Role, string> = {
  viewer: 'Viewers see balances, activity and reports.',
  manager: 'Managers record and edit transactions and accounts.',
  owner: 'Owners do everything a manager does, plus inviting and removing members and closing the entity.',
};
export const roleSentence = (role: Role): string => SEES[role];

const CAN: Partial<Record<Role, string>> = { manager: 'You can record and edit transactions and accounts.', owner: 'You can invite and remove members and close the entity.' };
export const a = (role: Role): string => `${role === 'owner' ? 'an' : 'a'} ${role}`;

export function joinedCopy(entity: Held, raised: boolean): { title: string; line: string } {
  return raised
    ? { title: `You’re now ${a(entity.role)} of ${entity.name}.`, line: CAN[entity.role] ?? '' }
    : { title: `You’ve joined ${entity.name} as ${a(entity.role)}.`, line: SEES[entity.role] };
}
