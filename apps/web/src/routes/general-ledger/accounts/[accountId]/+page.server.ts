import { entityReadSettings, withSession } from '@poly/db';
import { accountRegister, LedgerInputError, LedgerRefused } from '@poly/ledger';
import { error } from '@sveltejs/kit';
import { plainName } from '../../../../lib/shell/entity-switcher';
import type { PageServerLoad } from './$types';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// POLY-206 (test seam, Page route): one server read as the caller, so the page has no skeleton. Every refusal is the same 404 page: an unknown
// account, another entity's, a non-member and a locked seat alike (seceng G2), and a bad page or size too. The shell's entity is never switched here.
export const load: PageServerLoad = async ({ locals, parent, params, url }) => {
  const handle = locals.handle;
  if (!handle) error(401);
  const { current, switcher } = await parent();
  const member = switcher?.find((e) => e.id === current);
  const accountId = (params.accountId ?? '').toLowerCase();
  if (!current || !member || !UUID.test(accountId)) error(404);
  try {
    // POLY-238: the planner settings (SECURITY C-97) before the read's first table read.
    const register = await withSession(handle, async (tx) => { await entityReadSettings(tx); return accountRegister(tx, current, accountId, { page: url.searchParams.get('page'), size: url.searchParams.get('size') }); });
    return { entityId: current, entityName: plainName(member.name), register };
  } catch (e) {
    if (e instanceof LedgerRefused || e instanceof LedgerInputError) error(404);
    throw e;
  }
};
