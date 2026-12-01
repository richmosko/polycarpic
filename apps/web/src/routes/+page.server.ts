import { listMyEntities, myLandingEntity } from '@poly/auth/web';
import { redirect } from '@sveltejs/kit';
import { ENTITY_HINT, readEntityHint, withEntity } from '../lib/shell/shell-data';
import type { PageServerLoad } from './$types';

// "/" sends a signed-in user to the entity last viewed on this device, else their landing entity (POLY-87 R3; POLY-133 R4).
// The hint is never an authority: it counts only when it is one of the user's own entities, and the Location is built from that list.
export const load: PageServerLoad = async ({ locals, cookies }) => {
  if (!locals.handle) redirect(307, '/dashboard');
  const raw = cookies.get(ENTITY_HINT);
  if (raw !== undefined) {
    const hinted = readEntityHint(raw, await listMyEntities(locals.handle));
    if (hinted) redirect(307, withEntity('/dashboard', hinted));
  }
  const entity = await myLandingEntity(locals.handle);
  redirect(307, entity ? withEntity('/dashboard', entity) : '/dashboard');
};
