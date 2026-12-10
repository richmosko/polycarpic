import { withSession } from '@poly/db';
import { custodialSummary, rollUp } from '@poly/ledger';
import { error } from '@sveltejs/kit';
import { GROUP_COOKIE, parseGroupBy } from '../../lib/custodial/group-by';
import { EMPTY_VIEW, viewOf } from '../../lib/custodial/view';
import type { PageServerLoad } from './$types';

// POLY-108 ruling §5: one read of the current entity's custodial accounts as of today (UTC), rolled up in the ledger package.
// `canManage` decides whether the page renders the New account control at all (POLY-192; the API refuses a viewer regardless).
export const load: PageServerLoad = async ({ locals, parent, cookies }) => {
  if (!locals.handle) error(401);
  const { current, switcher } = await parent();
  const groupBy = parseGroupBy(cookies.get(GROUP_COOKIE));
  const entry = current ? switcher?.find((e) => e.id === current) : undefined;
  const base = { entityId: current ?? null, entity: entry && current ? { id: current, name: entry.name } : null, groupBy, pricesAvailable: false as const };
  if (!current) return { ...base, canManage: false, ...EMPTY_VIEW };
  const role = entry?.role;
  const canManage = role === 'owner' || role === 'manager';
  const asOf = new Date().toISOString().slice(0, 10);
  const items = await withSession(locals.handle, (tx) => custodialSummary(tx, current, asOf));
  return { ...base, canManage, ...viewOf(rollUp(items)) };
};
