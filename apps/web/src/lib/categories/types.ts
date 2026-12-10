// The category screens' data, to ruling §8 and Addendum 3. Browser-safe: types only. Swapped for the ledger package's own once it publishes them.

/** The root's `system_key`, which names the group (ruling §4). */
export type GroupKey = 'income' | 'investment_expense' | 'deductible_expense' | 'living_expense';

export type CategoryAccount = {
  id: string;
  number: string;
  name: string;
  parentId: string | null;
  taxTag: string | null;
  postable: boolean;
  /** The root's system key: which of the four groups it sits in. */
  group: string;
  canParent: boolean;
  canRename: boolean;
  /** A group row (the four fixed roots). */
  isGroup?: boolean;
  /** A system account kept by the books: 'st_gain' / 'lt_gain' / 'legacy_expenses'. */
  systemKey?: string | null;
};

export type TaxTag = { code: string; chartGroup: string };
export type CategoryList = { accounts: CategoryAccount[]; tags: TaxTag[] };
export type Role = 'owner' | 'manager' | 'viewer';
