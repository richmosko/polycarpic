// POLY-174: the waiting page's words for one accepted offer (wording.md §4; passkey-offer.html #invitation-waiting, #offer-waiting).
import { a } from './banner';
import { inviter, type MyOffer } from './offer';

const CHECK = 'It’s a quick check that it’s really you each time you sign in, usually Face ID or your fingerprint.';

/** Two or more accepted, invitations and offers together: any mix counts as invitations. */
export function severalCopy(offers: readonly MyOffer[]): { title: string; subtitle: string; after: string; foot: string } {
  const foot = 'This page comes back each time you sign in while they wait.';
  return {
    title: `You accepted ${offers.length} invitations`,
    subtitle: `Set up multi-factor authentication to open them. ${CHECK}`,
    after: 'As soon as it’s done, they all take effect.',
    foot: `Until then you see only your own account. ${foot}`,
  };
}

export function waitingCopy(o: MyOffer): { title: string; subtitle: string; after: string; foot: string } {
  return {
    title: `You accepted ${inviter(o)}’s invitation to ${o.entityName}`,
    subtitle: `Set up multi-factor authentication to open it as ${a(o.role)}. ${CHECK}`,
    after: `As soon as it’s done, ${o.entityName} appears.`,
    foot: 'Until then you see only your own account. This page comes back each time you sign in while the invitation waits.',
  };
}
