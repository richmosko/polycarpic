import { listMyOffers, mySecondStep } from '@poly/auth/web';
import type { PageServerLoad } from './$types';

// POLY-174 R4 (O3): where every emailed link opens. This load never reads the address: the token reaches the server only in a request body, sent
// by the page's script. Signed out it reads nothing from the database and says the same thing for every link (seceng C6.1).
export const load: PageServerLoad = async ({ locals, setHeaders }) => {
  setHeaders({ 'referrer-policy': 'no-referrer', 'cache-control': 'no-store' });
  if (!locals.handle) return { signedIn: false as const };
  const [{ secondStep }, offers] = await Promise.all([mySecondStep(locals.handle), listMyOffers(locals.handle)]);
  // The newest offer still to be answered, for a visit with no link (the list is newest first).
  return { signedIn: true as const, email: secondStep.email, newest: offers.find((o) => !o.waiting)?.id ?? null };
};
