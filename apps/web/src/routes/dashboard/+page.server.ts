import { listMyEntities, listMyOffers, mySecondStep } from '@poly/auth/web';
import { error } from '@sveltejs/kit';
import { bannerFor } from '../../lib/notifications/banner';
import type { PageServerLoad } from './$types';

// POLY-174 R4: the dashboard's one banner, from the viewer's own offers (sent to their address) and the entities they hold, and what the
// set-up dialog opens with. `entity` and `joined` in the address only choose which of the viewer's own lines is drawn.
export const load: PageServerLoad = async ({ locals, url }) => {
  if (!locals.handle) error(401);
  const [{ secondStep }, offers, entities] = await Promise.all([mySecondStep(locals.handle), listMyOffers(locals.handle), listMyEntities(locals.handle)]);
  return {
    banner: bannerFor(offers, entities.map((e) => ({ id: e.id, name: e.name, role: e.role, ownPerson: e.ownPerson })), url.searchParams.get('entity'), url.searchParams.get('joined') === '1'),
    resume: secondStep.step,
    hasPassword: secondStep.hasPassword,
    resetCodeNeeded: secondStep.resetCodeNeeded,
  };
};
