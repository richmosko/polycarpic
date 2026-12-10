import { withSession } from '@poly/db';
import { chartTree } from '@poly/ledger';
import { bankCategories } from '@poly/posting';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

// POLY-65 Addendum 7: Transactions › Rules. Bank categories is its first section: the entity's distinct bank categories with their mappings, and the
// categories a mapping may point at (the chart's postable categories). One session, two reads; the load writes nothing.
export const load: PageServerLoad = async ({ locals, parent }) => {
  const handle = locals.handle;
  if (!handle) error(401);
  const { current, switcher } = await parent();
  const entry = switcher?.find((e) => e.id === current);
  if (!current || !entry) return { entityId: null, entityName: '', bank: null };
  const bank = withSession(handle, async (tx) => ({ list: await bankCategories(tx, current), chart: await chartTree(tx, current) }));
  bank.catch(() => {});
  return { entityId: current, entityName: entry.name, bank };
};
