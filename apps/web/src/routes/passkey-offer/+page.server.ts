import { mySecondStep } from '@poly/auth/web';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

// POLY-169 R1.3: the offer after a sign-in that used no passkey. Gated like every page (the set-up page takes a gated user first), and a
// convenience only: the server trusts nothing from it. The invitations are a count; no entity, owner or inviter is read (addendum A2).
export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.handle) error(401);
  const { secondStep, recentAuthOk } = await mySecondStep(locals.handle);
  return { secondStep, recentAuthOk };
};
