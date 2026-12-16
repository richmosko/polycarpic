// The chart and category screens' data: the wire types are `@poly/ledger/chart`'s (ruling Addendum 7 (a)); the screens' row adds what the tree decides.

import type { ChartRow, ChartTree, CustodialType, GroupKey, TaxTagRow } from '@poly/ledger/chart';

export type { ChartRow, CustodialType, GroupKey };
export type ChartTreeDTO = ChartTree;
export type TaxTag = TaxTagRow;

/** The screens' row: the wire row plus what the tree decides from it. */
export type CategoryAccount = Omit<ChartRow, 'group'> & {
  /** The group a category sits in; the four group roots carry their own key. Empty for the other classes. */
  group: string;
  /** One of the four group roots (4000 to 7000): shaded, never renamed, never posted to. */
  isGroup?: boolean;
  /** A read-only account the books keep: 'gain' (4100, 4200) or 'legacy_expenses' (7990). */
  systemKey?: string | null;
  /** The stored `system_key` as the chart read gives it (POLY-212 §6), which `moveTargets` reads; `systemKey` above is the screens' own. */
  storedKey?: string | null;
};

/** POLY-206: the day and period the balances are read at, and the two computed equity lines (absent where a list is built without them). */
export type ChartPeriod = Pick<ChartTree, 'asOf' | 'period' | 'equity'>;
export type CategoryList = { accounts: CategoryAccount[]; tags: TaxTag[]; pageCustodialTypes: CustodialType[]; gl?: ChartPeriod };
