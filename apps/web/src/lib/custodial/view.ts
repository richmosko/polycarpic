// What the Custodial Accounts page receives (POLY-108 ruling §5, seceng S2.4): the ledger's roll-up reduced to the strict account shape, so
// nothing a row carries beyond the mask can reach the page. Server only: it uses the API schema.
import type { CustodialItem, Group, Totals } from '@poly/ledger';
import { z } from 'zod';
import { custodialAccount } from '../api/schemas.ts';

const amount = z.string();
const group = z.strictObject({
  key: z.string(),
  label: z.string(),
  count: z.int().min(0),
  market: amount.nullable(),
  book: amount,
  cash: amount.nullable(),
  accounts: custodialAccount.array(),
});
const totals = z.strictObject({
  count: z.int().min(0),
  market: amount.nullable(),
  book: amount.nullable(),
  cash: amount.nullable(),
  unrealized: amount.nullable(),
  owed: amount.nullable(),
  net: amount.nullable(),
  netOf: z.enum(['market', 'book']),
});
export type AccountView = z.infer<typeof custodialAccount>;
export type GroupView = z.infer<typeof group>;
export type TotalsView = z.infer<typeof totals>;

/** One item as the page shows it: the nine keys of the API shape, and no `createdAt`. */
export const accountOf = (i: CustodialItem): AccountView =>
  custodialAccount.parse({
    id: i.id,
    name: i.name,
    institution: i.institution,
    accountType: i.accountType,
    numberLast4: i.numberLast4,
    book: i.book,
    cash: i.cash,
    market: i.market,
    unrealized: i.unrealized,
  });

const groupOf = (g: Group): GroupView => group.parse({ key: g.key, label: g.label, count: g.count, market: g.market, book: g.book, cash: g.cash, accounts: g.accounts.map(accountOf) });

export function viewOf(rolled: { byInstitution: Group[]; byType: Group[]; totals: Totals }) {
  const t = rolled.totals;
  return {
    totals: totals.parse({ count: t.count, market: t.market, book: t.book, cash: t.cash, unrealized: t.unrealized, owed: t.owed, net: t.net, netOf: t.netOf }),
    byInstitution: rolled.byInstitution.map(groupOf),
    byType: rolled.byType.map(groupOf),
  };
}

/** No entity, or none the caller can see: the page's empty state. */
export const EMPTY_VIEW = {
  totals: { count: 0, market: null, book: null, cash: null, unrealized: null, owed: null, net: null, netOf: 'book' as const },
  byInstitution: [] as GroupView[],
  byType: [] as GroupView[],
};
