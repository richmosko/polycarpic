import { withSession } from '@poly/db';
import { custodialSummary, rollUp } from '@poly/ledger';
import { error } from '@sveltejs/kit';
import { GROUP_COOKIE, parseGroupBy } from '../../lib/custodial/group-by';
import { emptyView, viewOf } from '../../lib/custodial/view';
import type { PageServerLoad } from './$types';

// POLY-108 ruling §5: one read of the current entity's custodial accounts as of today (UTC), rolled up in the ledger package.
// `canManage` only picks the empty-state sentence; the page has no action for any role.
export const load: PageServerLoad = async ({ locals, parent, cookies }) => {
  if (!locals.handle) error(401);
  const { current, switcher } = await parent();
  const groupBy = parseGroupBy(cookies.get(GROUP_COOKIE));
  const base = { entityId: current ?? null, groupBy, pricesAvailable: false as const };
  if (!current) return { ...base, canManage: false, ...emptyView() };
  const role = switcher?.find((e) => e.id === current)?.role;
  const canManage = role === 'owner' || role === 'manager';
  const asOf = new Date().toISOString().slice(0, 10);
  const items = await withSession(locals.handle, (tx) => custodialSummary(tx, current, asOf));
  return { ...base, canManage, ...viewOf(rollUp(items)) };
};
