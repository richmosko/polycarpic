import { CREATABLE_TYPES, TAX_BY_TYPE, listMyEntities, listMyOffers, myEntityInvitations, myEntityMembers, mySecondStep } from '@poly/auth/web';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

// POLY-129 R4: the caller's entities and the member rows the database lets them see. POLY-150 R1.1: whether they have set up
// multi-factor authentication yet, and what the set-up dialog starts from (POLY-169: no password field on a password-less account;
// the read-out code after a reset). POLY-174: the invitation rows the database gives (to owners only), and the caller's own offers.
export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.handle) error(401);
  const handle = locals.handle;
  const [{ secondStep }, entities, members, pending, offers] = await Promise.all([mySecondStep(handle), listMyEntities(handle), myEntityMembers(handle), myEntityInvitations(handle), listMyOffers(handle)]);
  return {
    entities,
    members,
    pending,
    offers,
    creatable: CREATABLE_TYPES.map((type) => ({ type, tax: [...TAX_BY_TYPE[type]] })),
    secondStepOff: secondStep.secondStepAt === null,
    resume: secondStep.step,
    hasPassword: secondStep.hasPassword,
    resetCodeNeeded: secondStep.resetCodeNeeded,
    // What Confirm it's you can ask for before a role is lowered or a member removed, or a send.
    hasApp: secondStep.totpAddedAt !== null,
    hasPasskey: secondStep.passkeys.length > 0,
  };
};
