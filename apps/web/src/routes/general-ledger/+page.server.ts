import { entityReadSettings, withSession } from '@poly/db';
import { chartTree, entryAccounts } from '@poly/ledger';
import { error } from '@sveltejs/kit';
import { plainName } from '../../lib/shell/entity-switcher';
import type { PageServerLoad } from './$types';

// POLY-65 Addendum 7: the Chart of accounts tab reads the whole chart (ChartTree) in one call, as the caller under RLS, streamed so the page can draw its
// loading state. The load writes nothing; a non-member is refused by the read itself.
export const load: PageServerLoad = async ({ locals, parent }) => {
  const handle = locals.handle;
  if (!handle) error(401);
  const { current, switcher } = await parent();
  const entry = switcher?.find((e) => e.id === current);
  if (!current || !entry) return { entityId: null, entityName: '', chart: null, entryAccounts: null };
  // POLY-238: each read transaction sets the planner settings (SECURITY C-97) before its first table read.
  const chart = withSession(handle, async (tx) => { await entityReadSettings(tx); return chartTree(tx, current); });
  // POLY-211 ruling §2.2: the accounts a hand entry may name, with why each other one may not be, for a manager; a viewer reads none.
  const accounts = entry.role === 'viewer' ? Promise.resolve([]) : withSession(handle, async (tx) => { await entityReadSettings(tx); return entryAccounts(tx, current); });
  // A read that fails before the response is streamed must not count as an unhandled rejection.
  chart.catch(() => {});
  accounts.catch(() => {});
  return { entityId: current, entityName: plainName(entry.name), chart, entryAccounts: accounts };
};
