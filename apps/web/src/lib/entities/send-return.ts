// What Confirm it's you is told for a send from Entities: where a provider-only account comes back to after "Sign in again". Awaiting
// seceng's and the architect's ruling on a page-only `entities` form, and ux's sentence for it.
import type { PendingReturn } from '../auth/reauth-return';

export const entitiesReturn: { returnTo?: PendingReturn; comeBack?: string } = {};
