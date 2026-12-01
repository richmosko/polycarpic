// What Confirm it's you is told for a send from Entities: a provider-only account comes back to the page alone (ruling A2; wording.md §5.1).
import type { PendingReturn } from '../auth/reauth-return';

export const entitiesReturn: { returnTo: PendingReturn; comeBack: string } = { returnTo: { key: 'entities' }, comeBack: 'You come back to Entities to finish' };
