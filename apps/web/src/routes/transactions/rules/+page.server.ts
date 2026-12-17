import { withEntityRead } from '@poly/db';
import { LINKABLE_PROVIDERS } from '@poly/import';
import { chartTree } from '@poly/ledger';
import { bankCategories } from '@poly/posting';
import { error } from '@sveltejs/kit';
import { plainName } from '../../../lib/shell/entity-switcher';
import type { PageServerLoad } from './$types';

// POLY-65 Addendum 7: Transactions › Rules. Bank categories is its first section: the entity's distinct bank categories with their mappings, and the
// categories a mapping may point at (the chart's postable categories). One session, two reads; the load writes nothing.
export const load: PageServerLoad = async ({ locals, parent }) => {
  const handle = locals.handle;
  if (!handle) error(401);
  const { current, switcher } = await parent();
  const entry = switcher?.find((e) => e.id === current);
  if (!current || !entry) return { entityId: null, entityName: '', bank: null, providers: {} as Record<string, string> };
  const bank = withEntityRead(handle, async (tx) => ({ list: await bankCategories(tx, current), chart: await chartTree(tx, current) }));
  bank.catch(() => {});
  const providers: Record<string, string> = Object.fromEntries(LINKABLE_PROVIDERS.map((x) => [x.id, x.name]));
  return { entityId: current, entityName: plainName(entry.name), bank, providers };
};
