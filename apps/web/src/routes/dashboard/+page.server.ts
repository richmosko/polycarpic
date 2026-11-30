import { mySecondStep } from '@poly/auth/web';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

// POLY-169 addendum A2: the dashboard needs only whether an invitation waits on this user's set-up, and what the set-up dialog opens with.
// A count: no entity, owner or inviter is read or sent before the person is seated.
export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.handle) error(401);
  const { secondStep } = await mySecondStep(locals.handle);
  return {
    invitationWaiting: secondStep.secondStepAt === null && secondStep.invitationsWaiting > 0,
    resume: secondStep.step,
    hasPassword: secondStep.hasPassword,
    resetCodeNeeded: secondStep.resetCodeNeeded,
  };
};
