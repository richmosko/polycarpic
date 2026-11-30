import { mySecondStep } from '@poly/auth/web';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

// POLY-150 R1.1: Entities needs whether the user has set up multi-factor authentication yet (the message with its button), and what the
// dialog that button opens starts from (POLY-169: no password field on a password-less account; the read-out code after a reset). It names no entity.
export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.handle) error(401);
  const { secondStep } = await mySecondStep(locals.handle);
  return { secondStepOff: secondStep.secondStepAt === null, resume: secondStep.step, hasPassword: secondStep.hasPassword, resetCodeNeeded: secondStep.resetCodeNeeded };
};
