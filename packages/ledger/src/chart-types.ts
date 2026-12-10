// `@poly/ledger/chart` (POLY-65 ruling Addendum 7, S32): the chart's wire shapes and the pure constants the screen and the server share. It
// imports NOTHING, so a browser may load it; tests/layers pins that. The reads that fill these shapes live in chart.ts, which a browser never loads.

export const GROUP_KEYS = ['income', 'investment_expense', 'deductible_expense', 'living_expense'] as const;
export type GroupKey = (typeof GROUP_KEYS)[number];

export type AccountClass = 'asset' | 'liability' | 'equity' | 'income' | 'expense';

/** The custodial marker on a row of a custodial account (the card, the account, the wallet it stands for). */
export interface ChartCustodial {
  id: string;
  name: string;
  institution: string;
  accountType: string;
  numberLast4: string | null;
}

/** One account of the entity's chart. Every account is a row, roots included, flat and in number order (which is tree order). */
export interface ChartRow {
  id: string;
  number: string;
  name: string;
  parentId: string | null;
  depth: number;
  class: AccountClass;
  /** Set only on a row under one of the four category groups (the group roots included). */
  group: GroupKey | null;
  taxTag: string | null;
  natureClass: string | null;
  custodial: ChartCustodial | null;
  postable: boolean;
  /** Made inactive (POLY-210 §4): it takes no new postings, and every account under it is inactive as well. */
  inactive: boolean;
  /** What a manager may add under this row; null when nothing can be added (§6, §8). */
  add: ChartAdd | null;
  /** True exactly for an account of the chart's own making (no system_key, no custodial), active or inactive. */
  canRename: boolean;
  canDeactivate: boolean;
  canReactivate: boolean;
  canRemove: boolean;
}

/** The custodial account types as stored (the stored key `crypto_wallet` is labelled "Crypto exchange"). */
export const CUSTODIAL_TYPES = ['checking', 'savings', 'brokerage', 'crypto_wallet', 'credit_card', 'tax_authority'] as const;
export type CustodialType = (typeof CUSTODIAL_TYPES)[number];

/** `ledger` is true on every row that takes children: the ledger form is the "No" branch of the held-at question. */
export interface ChartAdd {
  ledger: boolean;
  custodialTypes: CustodialType[];
  preselect: 'custodial' | 'ledger';
}

export interface TaxTagRow {
  code: string;
  chartGroup: string;
}

export interface ChartTree {
  accounts: ChartRow[];
  tags: TaxTagRow[];
  canEdit: boolean;
  /** The types the page-level Add account offers: every type but tax_authority. */
  pageCustodialTypes: CustodialType[];
}

/** `POST …/accounts` answers 201 with this; `PATCH …/accounts/{accountId}` answers 200 `{ id }`. */
export interface AccountMade {
  id: string;
  number: string;
}

/** The refusal codes of the account routes, as the body's `code` (invalid 400, not_found 404, duplicate, has_children and in_use 409, the rest 422). */
export const ACCOUNT_REFUSALS = ['invalid', 'not_found', 'duplicate', 'bad_parent', 'bad_tag', 'bad_name', 'range_full', 'not_editable', 'has_children', 'has_balance', 'in_use'] as const;
export type AccountRefusal = (typeof ACCOUNT_REFUSALS)[number];

export interface ProviderCategoryAccount {
  id: string;
  number: string;
  path: string;
  taxTag: string | null;
  /** Made inactive: a map to it suggests nothing until the account is active again. */
  inactive: boolean;
}

/** One distinct (provider, category text) the entity's bank rows carry, or a mapped pair none carries any more. */
export interface ProviderCategoryItem {
  provider: string;
  providerCategory: string;
  /** Unposted rows that carry the pair. */
  waiting: number;
  /** `account` is null when the mapped account is no longer in the tree. */
  map: { mapId: string; mapVersion: number; account: ProviderCategoryAccount | null } | null;
}

export interface ProviderCategoryList {
  items: ProviderCategoryItem[];
  canEdit: boolean;
}

/** The request of `PUT …/provider-categories`: `accountId: null` clears the mapping. A mismatch of `mapVersion` answers 409 `{ code: 'stale' }`. */
export interface ProviderCategoryPut {
  provider: string;
  providerCategory: string;
  accountId: string | null;
  mapVersion?: number;
}
/** 200 `{ mapId, mapVersion }` on a set, 200 `{}` on a clear. */
export type ProviderCategoryPutAnswer = { mapId: string; mapVersion: number } | Record<string, never>;
