// POLY-174: the waiting page's words for one accepted offer (wording.md §4; passkey-offer.html #invitation-waiting, #offer-waiting).
import { a } from './banner';
import { isRoleOffer, type MyOffer } from './offer';

const CHECK = 'It’s a quick check that it’s really you each time you sign in, usually Face ID or your fingerprint.';

export function waitingCopy(o: MyOffer): { title: string; subtitle: string; after: string; foot: string } {
  return isRoleOffer(o)
    ? {
        title: `You accepted the ${o.role} role on ${o.entityName}`,
        subtitle: `Set up multi-factor authentication to start as ${a(o.role)}. You stay ${a(o.currentRole!)} until it’s done. ${CHECK}`,
        after: `As soon as it’s done, you’re ${a(o.role)} of ${o.entityName}.`,
        foot: 'This page comes back each time you sign in while the offer waits.',
      }
    : {
        title: `You accepted ${o.inviterName}’s invitation to ${o.entityName}`,
        subtitle: `Set up multi-factor authentication to open it as ${a(o.role)}. ${CHECK}`,
        after: `As soon as it’s done, ${o.entityName} appears.`,
        foot: 'Until then you see only your own account. This page comes back each time you sign in while the invitation waits.',
      };
}
