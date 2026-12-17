import { listMyEntities, listMyOffers, mySecondStep } from '@poly/auth/web';
import { entityReadSettings, withSession } from '@poly/db';
import { accountGroups, balanceSheet, lastFed, liabilityAccounts, netWorth, netWorthSeries, rowSeries } from '@poly/ledger';
import { recentActivity } from '@poly/posting';
import { error } from '@sveltejs/kit';
import { accountCard, changeVisible, summary } from '../../lib/dashboard/compose';
import { activityView } from '../../lib/dashboard/activity';
import { bannerFor } from '../../lib/notifications/banner';
import type { PageServerLoad } from './$types';

/** Recent activity shows five rows (DESIGN §5.2). */
const RECENT_ROWS = 5;

// POLY-174 R4: the dashboard's one banner, from the viewer's own offers (sent to their address) and the entities they hold, and what the
// set-up dialog opens with. `entity` and `joined` in the address only choose which of the viewer's own lines is drawn.
// POLY-63: the current entity's figures at book value, as of today (UTC), read in one transaction as the caller (RLS decides what is read).
// The entity is the shell's: an id the caller holds no seat on never reaches here (shell-data resolves it to one of their own).
export const load: PageServerLoad = async ({ locals, url, parent }) => {
  const handle = locals.handle;
  if (!handle) error(401);
  const [{ current, switcher }, [{ secondStep }, offers, entities]] = await Promise.all([
    parent(),
    Promise.all([mySecondStep(handle), listMyOffers(handle), listMyEntities(handle)]),
  ]);
  const base = {
    banner: bannerFor(offers, entities.map((e) => ({ id: e.id, name: e.name, role: e.role, ownPerson: e.ownPerson })), url.searchParams.get('entity'), url.searchParams.get('joined') === '1'),
    resume: secondStep.step,
    hasPassword: secondStep.hasPassword,
    resetCodeNeeded: secondStep.resetCodeNeeded,
  };
  const entry = current ? switcher?.find((e) => e.id === current) : undefined;
  if (!current || !entry) return { ...base, dash: null };

  // One clock for the load: asOf here, and the "Fed N ago" lines on the rows.
  const now = new Date();
  const asOf = now.toISOString().slice(0, 10);
  // POLY-238: the read transaction's planner settings (SECURITY C-97), before its first table read.
  const r = await withSession(handle, async (tx) => {
    await entityReadSettings(tx);
    return {
      worth: await netWorth(tx, current, asOf),
      month: await netWorthSeries(tx, current, asOf, '1m'),
      year: await netWorthSeries(tx, current, asOf, '1y'),
      sheet: await balanceSheet(tx, current, asOf),
      groups: await accountGroups(tx, current, asOf),
      cards: await liabilityAccounts(tx, current, asOf),
      recent: await recentActivity(tx, current, RECENT_ROWS),
      // POLY-226: each sparkline row's book over both ranges, and when each fed account was last fed; one query each for all rows.
      rowMonth: await rowSeries(tx, current, asOf, '1m'),
      rowYear: await rowSeries(tx, current, asOf, '1y'),
      feeds: await lastFed(tx, current),
    };
  });
  const sum = summary(r.groups, r.sheet);
  return {
    ...base,
    dash: {
      entityId: current,
      canManage: entry.role === 'owner' || entry.role === 'manager',
      netWorth: r.worth.current.netWorth,
      change: changeVisible(r.worth.current.netWorth, r.worth.monthAgo.netWorth) ? { amount: r.worth.change, percent: r.worth.percent } : null,
      // The chart starts with the first posted entry: no live entry, no chart and no range tabs (DESIGN §5.2).
      hasEntries: r.worth.firstPostingDate !== null,
      series: { '1m': r.month, '1y': r.year },
      accounts: accountCard(r.groups, r.cards, r.sheet, { '1m': r.rowMonth, '1y': r.rowYear }, r.feeds, now),
      // accountGroups lists every custodial with a nature at least once and liabilityAccounts every card, so together they are every account shown.
      hasAccounts: r.cards.length > 0 || r.groups.some((g) => g.accounts.length > 0),
      summary: sum,
      recent: r.recent.map((row) => activityView(row, current)),
    },
  };
};
