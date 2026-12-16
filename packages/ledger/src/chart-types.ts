// `@poly/ledger/chart` (POLY-65 ruling Addendum 7, S32): the chart's wire shapes and the pure constants the screen and the server share. It
// imports NOTHING, so a browser may load it; tests/layers pins that. The reads that fill these shapes live in chart.ts, which a browser never loads.

/** POLY-215 ruling §3: the reason the contra flag cannot change, in the order checked. */
export type ContraLock = 'parent' | 'entries' | 'children';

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
  /** The stored `normal_side` (POLY-211 Addendum 2): the side that raises the account. Never computed from the class. */
  normalSide: EntrySide;
  /** POLY-215: stored; its normal side is the opposite of its class's. */
  contra: boolean;
  /** POLY-215: why Edit cannot change `contra`, first that applies (a contra parent, a journal line, a sub-account); null when it can, or the row is not editable. */
  contraLock: ContraLock | null;
  /** POLY-211: a manager, and the account is on the hand predicate (New journal entry may name it). */
  canEnter: boolean;
  /** POLY-211: the live opening entry with a line on this account, or null. */
  opening: { entryId: string; journalNumber: string } | null;
  /** POLY-211: `canEnter`, an asset or liability account, and no live opening balance yet. POLY-216: also a locked account with a feed start and no opening. POLY-220: with no feed an opening is a hand-kept account's. */
  canOpen: boolean;
  /** POLY-216: a manager, and this is the active locked account of a custodial account (Adjust balance may name it). POLY-220: and it has a current feed range. */
  canAdjust: boolean;
  /** POLY-220: the current feed ranges of this locked account's custodial account, earliest first (a manager's screen); `end` null is the open range. Empty when none. */
  feedRanges: { start: string; end: string | null }[];
  /** POLY-206: the account's own lines dated on or before `asOf` (income and expense: inside `period`), on its own `normalSide`, two decimals. */
  balance: string;
  /** POLY-206: `balance` plus every account under it (by parent id), summed debit-positive and shown on this row's own `normalSide`. */
  total: string;
}

// ---- hand entries (POLY-211 ruling §2, §4): the shapes the entry dialogs and the two routes share --------------------------------------------

/** At most this many lines in a hand entry; at least two. */
export const MANUAL_MAX_LINES = 50;
/** Description and line memo: 1 to 500 code points of the NFC form (a memo may be absent). */
export const MANUAL_TEXT_MAX = 500;
/** One side, dollars and cents: `^[0-9]{1,14}(\.[0-9]{1,2})?$` and above zero. */
export const MANUAL_AMOUNT = /^[0-9]{1,14}(\.[0-9]{1,2})?$/;

export type EntrySide = 'debit' | 'credit';
export interface ManualLine {
  accountId: string;
  side: EntrySide;
  amount: string;
  memo: string | null;
}
export type EntryTakes = 'yes' | 'inactive' | 'custodial' | 'securities' | 'kept';
/** Every non-root account with its class and why it takes no entries by hand (`takes` is `yes` when it does). */
export interface EntryAccount {
  id: string;
  number: string;
  name: string;
  path: string;
  class: AccountClass;
  normalSide: EntrySide;
  /** POLY-215: stored; the picker badges it "Contra · Cr|Dr" from `normalSide`. */
  contra: boolean;
  takes: EntryTakes;
  /** POLY-220: the current feed ranges of a locked, active account (`takes` is `yes`); the dialog marks the days they cover. Empty otherwise. */
  feedRanges: { start: string; end: string | null }[];
  /** POLY-220 Addendum 5 §7: true exactly for an active locked account (`takes` yes with `feedRanges`), so the picker can say "By hand, no feed". */
  lockedAccount: boolean;
  /** The system key the picker words its texts by (`#picker-*`), or null. */
  systemKey: string | null;
  /** POLY-209 §2 picker data: the class root's number and stored name (the group header), and the depth below it (a root's child is 1). */
  groupNumber: string;
  groupName: string;
  depth: number;
}
/** The two routes' bodies. Set opening balance names its account; its correction does not (the account is the original's). */
export type PostBody =
  | { kind: 'entry'; postingDate: string; description: string; lines: ManualLine[] }
  | { kind: 'opening'; accountId: string; postingDate: string; amount: string }
  | ({ kind: 'adjustment'; custodialAccountId: string } & AdjustmentFields);
export type CorrectBody =
  | { kind: 'entry'; postingDate: string; description: string; lines: ManualLine[] }
  | { kind: 'opening'; postingDate: string; amount: string }
  | ({ kind: 'adjustment' } & AdjustmentFields);
/** POLY-216 ruling §4/§5. `offsetAccountId: null` = the entity's Reconciliation adjustments account; else a hand-predicate account. `reason` becomes the entry's description. */
export interface AdjustmentFields {
  direction: 'increase' | 'decrease';
  amount: string;
  postingDate: string;
  reason: string;
  offsetAccountId: string | null;
}
export interface AdjustmentInput extends AdjustmentFields {
  custodialAccountId: string;
}
/** POLY-216 ruling §4: one candidate of the possible-duplicate read. */
export interface DuplicateCandidate {
  rawTransactionId: string;
  date: string;
  payee: string;
  amount: string;
  status: 'review' | 'posted';
  entryId: string | null;
  journalNumber: string | null;
}
export interface ManualPosted {
  entryId: string;
  journalNumber: string;
}
export interface ManualCorrected {
  reversal: ManualPosted;
  replacement: ManualPosted;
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
  /** POLY-206: the day every balance is read at (UTC today unless the caller names one). */
  asOf: string;
  /** POLY-206: the days the income and expense rows count (CATEGORY_PERIOD to date, ending `asOf`). */
  period: { from: string; to: string };
  /** POLY-206 (ARCH §3.2): computed on read, credit-positive. Retained earnings: income less expense dated before 1 Jan of asOf's year. Net income: 1 Jan to asOf. No account id (G13). */
  equity: { retainedEarnings: string; netIncome: string };
}

// ---- General Ledger reads (POLY-206 test seam): the register, the journal list and one entry ------------------------------------------------

/** D54: who posted, as the caller may see it. A viewer gets `{ kind: 'manager' }`; a manager a current member's name, or `former`. Never an actor id. */
export type LedgerPostedBy = { kind: 'member'; name: string } | { kind: 'former' } | { kind: 'manager' };

/** Page sizes of the register and the journal list (G8); the first is the default. */
export const LEDGER_PAGE_SIZES = [25, 50, 100] as const;
export type LedgerPageSize = (typeof LEDGER_PAGE_SIZES)[number];
/** The highest page number accepted (G8). */
export const LEDGER_MAX_PAGE = 100000;
/** The journal list's sorts; the first is the default. Ties go by journal number in the sort's direction. */
export const JOURNAL_SORTS = ['date_desc', 'date_asc', 'amount_desc', 'amount_asc', 'jid_desc', 'jid_asc'] as const;
export type JournalSort = (typeof JOURNAL_SORTS)[number];

/**
 * An entry's state. `posted`: none of the others. `corrected`: it replaces or combines an earlier entry. `reversed`: a reversal points at it.
 * `reversal`: it reverses another entry. In the register these are read at `asOf` (a reversal dated after `asOf` has not happened yet).
 */
export type LedgerEntryStatus = 'posted' | 'corrected' | 'reversed' | 'reversal';

/**
 * One row of an account register: one entry (Q-A2), its lines on this account summed per side. An original and its reversal are hidden together
 * when both are dated on or before `asOf` (and, on an income or expense account, in the same calendar year); otherwise each shown is a row, the
 * original `reversed` when its reversal is dated on or before `asOf`, the reversal `reversal`.
 */
export interface RegisterRow {
  entryId: string;
  journalNumber: string;
  postingDate: string;
  description: string;
  /** `posted`, `corrected` (it replaces or combines another), `reversed` or `reversal`, all read at `asOf`. */
  status: LedgerEntryStatus;
  /** Sum of this entry's debit lines on the account, two decimals; "0.00" when none. */
  debit: string;
  /** Sum of this entry's credit lines on the account, two decimals, positive; "0.00" when none. */
  credit: string;
  /** The account's balance after this row, on its own normal side. On an income or expense account it restarts at zero each 1 January. */
  balance: string;
  /**
   * Income or expense account only: true on the newest row of a calendar year before asOf's year, so the screen draws that year's
   * "ended at" line above it on whatever page it falls (the lead's plan, fourth part §3). Always false on any other class.
   */
  lastOfYear: boolean;
  /** On a `reversed` row its reversal, on a `reversal` row its original ("reversed by JE-n, date" / "reversal of JE-n, date"); null otherwise. */
  link: { journalNumber: string; postingDate: string } | null;
}
export interface AccountRegister {
  account: {
    id: string;
    number: string;
    name: string;
    /** Names from the root, joined with " › ". */
    path: string;
    class: AccountClass;
    normalSide: EntrySide;
    contra: boolean;
    inactive: boolean;
    custodial: ChartCustodial | null;
  };
  asOf: string;
  /** Equals the chart's `balance` for this account at the same `asOf` (its own lines; the register has no children): year to date on an income or expense account. */
  balance: string;
  /** Newest first: posting date, then journal number, descending. */
  rows: RegisterRow[];
  page: number;
  size: LedgerPageSize;
  /** Rows on every page. */
  total: number;
}

export interface JournalRow {
  entryId: string;
  journalNumber: string;
  postingDate: string;
  description: string;
  postedBy: LedgerPostedBy;
  status: LedgerEntryStatus;
  /** The sum of the debits, two decimals (GL: an entry has no single direction). */
  amount: string;
  /** Journal numbers of the entries this one is linked to, or null. */
  reverses: string | null;
  reversedBy: string | null;
  /** Every original it replaces or combines, by journal number; empty when none. */
  corrects: string[];
}
export interface JournalList {
  rows: JournalRow[];
  from: string;
  to: string;
  sort: JournalSort;
  page: number;
  size: LedgerPageSize;
  /** Entries dated in [from, to]. */
  total: number;
  /** Every entry of the entity, any date, future-dated ones included (no asOf); the same entity filter as the list (G3). */
  allTotal: number;
}

/** One leg of an entry (Q-S1): every leg, custodial legs included. */
export interface EntryLeg {
  accountId: string;
  number: string;
  path: string;
  side: EntrySide;
  amount: string;
  memo: string | null;
  /** The account's tax treatment; null when it has none. */
  taxTag: string | null;
  class: AccountClass;
  normalSide: EntrySide;
  contra: boolean;
  /** The account stands for a custodial account. Nothing else of the custodial account is sent (Q-S1). */
  custodial: boolean;
}
export interface LedgerTrailEntry {
  journalNumber: string;
  role: 'original' | 'reversal';
  depth: number;
  postingDate: string;
  postedBy: LedgerPostedBy;
  postedAt: string;
  lines: EntryLeg[];
  replacedBy: { entryId: string; journalNumber: string; rawTransactionId: string | null }[];
}
export interface LedgerEntry {
  entryId: string;
  journalNumber: string;
  postingDate: string;
  description: string;
  postedBy: LedgerPostedBy;
  /** ISO 8601, UTC. */
  postedAt: string;
  status: LedgerEntryStatus;
  source: 'import' | 'entry' | 'opening' | 'adjustment';
  amount: string;
  lines: EntryLeg[];
  /** As Transactions' trail: each replaced original and its reversal; empty when never corrected. */
  trail: LedgerTrailEntry[];
  reverses: string | null;
  reversedBy: string | null;
  /** A hint: a manager, and the entry is live. The correct routes re-check. */
  canCorrect: boolean;
}

/** The query strings as received; the read gates on the entity first, then refuses a bad value with LedgerInputError `invalid` (Q-S2: 400 after the gate). */
export interface RegisterQuery {
  page?: string | null;
  size?: string | null;
}
export interface JournalQuery {
  from?: string | null;
  to?: string | null;
  sort?: string | null;
  page?: string | null;
  size?: string | null;
  focus?: string | null;
}

/** `POST …/accounts` answers 201 with this; `PATCH …/accounts/{accountId}` answers 200 `{ id }`. */
export interface AccountMade {
  id: string;
  number: string;
}

/** The refusal codes of the account routes, as the body's `code` (invalid 400, not_found 404, duplicate, has_children, in_use, contra_has_entries and contra_has_children 409, the rest 422). */
export const ACCOUNT_REFUSALS = ['invalid', 'not_found', 'duplicate', 'bad_parent', 'bad_tag', 'bad_name', 'range_full', 'not_editable', 'has_children', 'has_balance', 'in_use',
  'contra_has_entries', 'contra_has_children', 'contra_parent'] as const;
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

// POLY-209 ruling §2, §4: chart templates and the copy of another entity's chart.
/** §4: the most copyable rows one copy takes; the copy_too_large refusal names it. */
export const COPY_ROW_CAP = 500;
/** Addendum 1 §3: why one source row could not be copied (the UI words each). */
export const COPY_ROW_REASONS = ['bad_number', 'duplicate', 'bad_name', 'other'] as const;
export type CopyRowReason = (typeof COPY_ROW_REASONS)[number];
/** A built-in template as the chooser lists it: the rows it adds beyond base (categories = income and expense; others), and the types it suggests. */
export interface ChartTemplateOption {
  key: 'person' | 'trust' | 'corporation' | 'bare';
  categories: number;
  others: number;
  /** Entity-type system keys that preselect it. */
  suggests: string[];
  /** Every one of its other (non-category) accounts is under Equity, so the option line can say "equity accounts". False when it has none. */
  othersEquity: boolean;
}
/** An entity whose chart the caller may copy (manager or owner, not purged), with its copyable counts. */
export interface CopySource {
  id: string;
  name: string;
  /** The type's system key; null for a user's own type. */
  type: string | null;
  categories: number;
  others: number;
}
/** One row of a Preview, flat in number order. `system` rows are every chart's own (the groups and their kin); the rest are what the choice adds. */
export interface ChartPreviewRow {
  number: string;
  name: string;
  depth: number;
  class: AccountClass;
  contra: boolean;
  taxTag: string | null;
  system: boolean;
}
export interface ChartPreview {
  rows: ChartPreviewRow[];
  categories: number;
  others: number;
}
