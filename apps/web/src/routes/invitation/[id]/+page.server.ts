import { listMyOffers, mySecondStep } from '@poly/auth/web';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

// POLY-174 R4: one offer, from the list of those sent to the signed-in address. Any other id, whatever it names, is simply not there
// (seceng C6.5), and the page shows the one dead-link state.
export const load: PageServerLoad = async ({ locals, params, setHeaders }) => {
  if (!locals.handle) error(401);
  setHeaders({ 'referrer-policy': 'no-referrer' });
  const [{ secondStep }, offers] = await Promise.all([mySecondStep(locals.handle), listMyOffers(locals.handle)]);
  return {
    id: params.id,
    offer: offers.find((o) => o.id === params.id) ?? null,
    email: secondStep.email,
    enrolled: secondStep.secondStepAt !== null,
    resume: secondStep.step,
    hasPassword: secondStep.hasPassword,
    resetCodeNeeded: secondStep.resetCodeNeeded,
    hasApp: secondStep.totpAddedAt !== null,
    hasPasskey: secondStep.passkeys.length > 0,
  };
};
