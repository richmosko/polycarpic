import { listMyOffers, mySecondStep } from '@poly/auth/web';
import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

// POLY-169 R1.3: the offer after a sign-in that used no passkey. Gated like every page (the set-up page takes a gated user first), and a
// convenience only: the server trusts nothing from it. POLY-174 R4: an account with no multi-factor authentication that holds an unanswered
// offer goes to it first (flow B4, D1); one that accepted is told what waits on set-up.
export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.handle) error(401);
  const [{ secondStep, recentAuthOk }, offers] = await Promise.all([mySecondStep(locals.handle), listMyOffers(locals.handle)]);
  if (secondStep.secondStepAt === null && offers.some((o) => !o.waiting)) redirect(303, '/invitation');
  return { secondStep, recentAuthOk, waiting: offers.filter((o) => o.waiting) };
};
