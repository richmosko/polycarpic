// The chart and category screens' data: the wire types are `@poly/ledger/chart`'s (ruling Addendum 7 (a)); the screens' row adds what the tree decides.

import type { ChartRow, ChartTree, CustodialType, GroupKey, TaxTagRow } from '@poly/ledger/chart';

export type { ChartRow, CustodialType, GroupKey };
export type ChartTreeDTO = ChartTree;
export type TaxTag = TaxTagRow;

/** What the chart says of hand entries on an account (POLY-211 ruling §2.2): it takes them, may be given an opening balance, or already has one. */
export type HandEntryFields = { normalSide?: 'debit' | 'credit'; canEnter?: boolean; canOpen?: boolean; opening?: { entryId: string; journalNumber: string } | null };

/** The screens' row: the wire row plus what the tree decides from it. */
export type CategoryAccount = Omit<ChartRow, 'group'> & HandEntryFields & {
  /** The group a category sits in; the four group roots carry their own key. Empty for the other classes. */
  group: string;
  /** One of the four group roots (4000 to 7000): shaded, never renamed, never posted to. */
  isGroup?: boolean;
  /** A read-only account the books keep: 'gain' (4100, 4200) or 'legacy_expenses' (7990). */
  systemKey?: string | null;
};

export type CategoryList = { accounts: CategoryAccount[]; tags: TaxTag[]; pageCustodialTypes: CustodialType[] };
