// What the page renders: ruling addendum 7's tables, with addendum 8's `displayName`. `money` is a signed two-decimal string,
// `journalNumber` the bare ledger number. Client code takes nothing from the @poly/posting root (D56).

export type Side = 'debit' | 'credit';

/** One of the manager's lines, as the routes take it. */
export type ManagerLine = { accountId: string | null; side: Side; amount: string; memo: string | null };
export type LineDTO = ManagerLine & { path: string | null };

export type RuleRef = { ruleId: string; ruleVersion: number; pattern: string; accountId: string; path: string; displayName: string | null };

export type Proposal =
  | { kind: 'rule'; ruleId: string; ruleVersion: number; accountId: string; path: string }
  | { kind: 'saved'; draftVersion: number; lines: LineDTO[] }
  | { kind: 'none' };

export type AccountType = 'checking' | 'savings' | 'brokerage' | 'crypto_wallet' | 'credit_card' | 'tax_authority';

/** `accountType` is null while the provider account is linked to no custodial account. */
export type Source = { custodialAccountId: string | null; accountName: string; institution: string; provider: string; accountType: AccountType | null };

export type ReviewRow = {
  rawTransactionId: string;
  postedDate: string;
  payee: string;
  amount: string;
  currency: string;
  source: Source;
  /** The locked bank line's account; null when the row has none. */
  lockedAccount: { accountId: string; path: string } | null;
  /** 0 when no draft is stored. */
  draftVersion: number;
  memo: string | null;
  /** The matching rule, saved draft or not. */
  rule: RuleRef | null;
  proposal: Proposal;
  ready: boolean;
  /** Why the row has no bank line to post to; the server's answer, never derived here. */
  blocked: 'unmapped_account' | 'unsupported_account' | null;
  bank: { description: string; reference: string | null; importedAt: string };
};

export type PostedBy = { kind: 'member'; name: string } | { kind: 'former' } | { kind: 'manager' };

export type PostedRow = {
  rawTransactionId: string;
  postedDate: string;
  payee: string;
  amount: string;
  currency: string;
  source: Source;
  journalNumber: string;
  postedAt: string;
  postedBy: PostedBy;
  description: string;
  lines: LineDTO[];
};

export type PostableAccount = { id: string; number: string; path: string; class: 'asset' | 'income' | 'expense' };

export type ReviewData = {
  forReview: ReviewRow[];
  /** At most 100, plus the row `?posted=<id>` asked for. */
  posted: PostedRow[];
  counts: { forReview: number; posted: number };
  lastImportAt: string | null;
  canPost: boolean;
  /** Empty for a viewer. */
  accounts: PostableAccount[];
};

/** What the dialog's Save draft and Post hand back; null lines follow the rule. */
export type Submit = { lines: ManagerLine[] | null; memo: string; createRule: boolean };
