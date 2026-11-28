import { redirect } from '@sveltejs/kit';
import { settingsTarget } from '../../lib/auth/settings-target';
import type { PageServerLoad } from './$types';

// The sign-in service sends a link attempt back to /settings?link=… (ruling R4); the provider rows live on the second-step page. There are no
// actions, so a POST gets Kit's 405.
export const load: PageServerLoad = ({ url }) => {
  redirect(303, settingsTarget(url.searchParams));
};
