import { mySecondStep } from '@poly/auth/web';
import { withEntityRead } from '@poly/db';
import { custodialSummary, entryAccounts, linkedInfo, rollUp } from '@poly/ledger';
import { error } from '@sveltejs/kit';
import { GROUP_COOKIE, parseGroupBy } from '../../lib/custodial/group-by';
import { linkedCards, type LinkedCard } from '../../lib/custodial/linked';
import { EMPTY_VIEW, viewOf } from '../../lib/custodial/view';
import type { EntryAccount } from '../../lib/journal/types';
import type { PageServerLoad } from './$types';

// POLY-108 ruling §5: one read of the current entity's custodial accounts as of today (UTC), rolled up in the ledger package.
// `canManage` decides whether the page renders the New account control at all (POLY-192; the API refuses a viewer regardless).
export const load: PageServerLoad = async ({ locals, parent, cookies }) => {
  if (!locals.handle) error(401);
  const { current, switcher } = await parent();
  const groupBy = parseGroupBy(cookies.get(GROUP_COOKIE));
  const entry = current ? switcher?.find((e) => e.id === current) : undefined;
  const base = { entityId: current ?? null, entity: entry && current ? { id: current, name: entry.name } : null, groupBy, pricesAvailable: false as const };
  if (!current) return { ...base, canManage: false, secondStep: null, linked: {} as Record<string, LinkedCard>, entryAccounts: [] as EntryAccount[], ...EMPTY_VIEW };
  const role = entry?.role;
  const canManage = role === 'owner' || role === 'manager';
  const asOf = new Date().toISOString().slice(0, 10);
  // POLY-216 §4: the card's linked read (Adjust balance, Set opening balance, the adjustments row) and, for a manager, the accounts the Other side may name.
  const { items, infos, accounts } = await withEntityRead(locals.handle, async (tx) => ({
    items: await custodialSummary(tx, current, asOf),
    infos: await linkedInfo(tx, current, canManage),
    accounts: canManage ? await entryAccounts(tx, current) : [],
  }));
  // Move feed start asks for Confirm it's you when the server says so: the second-step state is read for a manager only.
  let secondStep: { on: boolean; resume: unknown; hasPassword: boolean; hasApp: boolean; hasPasskey: boolean } | null = null;
  if (canManage) {
    const s = (await mySecondStep(locals.handle)).secondStep;
    secondStep = { on: s.secondStepAt !== null, resume: s.step, hasPassword: s.hasPassword, hasApp: s.totpAddedAt !== null, hasPasskey: s.passkeys.length > 0 };
  }
  return { ...base, secondStep, canManage, linked: linkedCards(infos, accounts, canManage), entryAccounts: accounts, ...viewOf(rollUp(items)) };
};
