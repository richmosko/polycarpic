// The chart and category screens' data, to ruling Addendum 7 (a). Browser-safe: types only. Replaced by `@poly/ledger/chart` once it lands.

/** The group a category sits in (ruling §4). */
export type GroupKey = 'income' | 'investment_expense' | 'deductible_expense' | 'living_expense';

export type Custodial = { id: string; name: string; institution: string; accountType: string; numberLast4: string | null };

/** The wire shape: every account of the entity, roots included, flat in number order. */
export type ChartRow = {
  id: string;
  number: string;
  name: string;
  parentId: string | null;
  depth: number;
  class: 'asset' | 'liability' | 'equity' | 'income' | 'expense';
  group: GroupKey | null;
  taxTag: string | null;
  natureClass: string | null;
  custodial: Custodial | null;
  postable: boolean;
  canParent: boolean;
  canRename: boolean;
};

export type TaxTag = { code: string; chartGroup: string };
export type ChartTreeDTO = { accounts: ChartRow[]; tags: TaxTag[]; canEdit: boolean };

/** The screens' row: the wire row plus what the tree decides from it. */
export type CategoryAccount = Omit<ChartRow, 'group'> & {
  /** The group a category sits in; the four group roots carry their own key. Empty for the other classes. */
  group: string;
  /** One of the four group roots (4000 to 7000): shaded, never renamed, never posted to. */
  isGroup?: boolean;
  /** A read-only account the books keep: 'gain' (4100, 4200) or 'legacy_expenses' (7990). */
  systemKey?: string | null;
};

export type CategoryList = { accounts: CategoryAccount[]; tags: TaxTag[] };
