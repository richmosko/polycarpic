// `@poly/posting/checks` (POLY-191 ruling §1, §4; D56): the gate ids, the failure codes, the check texts, the DTOs and the pure evaluators the
// screen, the server and the tests share. It imports NOTHING, so a browser may load it. What the browser computes here is display only: the
// server runs the same table again before it posts, and the database checks again at commit.

export const GATES = ['G1', 'G2', 'G3', 'G4', 'G5', 'G6'] as const;
export type Gate = (typeof GATES)[number];

export const CHECK_CODES = [
  'unbalanced',
  'no_account',
  'invalid_account',
  'dates_differ',
  'before_opening',
  'in_hand_range',
  'already_posted',
  'bank_line_mismatch',
  'unmapped_account',
  'card_account_missing',
  'unsupported_account',
  'currency',
  'zero_amount',
  'not_cents',
  'not_manager',
] as const;
export type CheckCode = (typeof CHECK_CODES)[number];

/** Refusals of a request's shape: each is a 400 `invalid` at the server. */
export type LineCode = 'no_lines' | 'too_many_lines' | 'bad_line_amount' | 'bad_line_side';

export const MAX_MANAGER_LINES = 50;
export const MAX_GROUP_ROWS = 200;
export const MAX_SELECTED_ROWS = 100;
export const MAX_MEMO = 500;
export const FOR_REVIEW_LIMIT = 500;
export const POSTED_LIMIT = 100;

// ---- the DTOs ---------------------------------------------------------------------------------------------------------------------------

export type Side = 'debit' | 'credit';
export interface ManagerLine {
  accountId: string | null;
  side: Side;
  /** A positive decimal in dollars and cents, as text. */
  amount: string;
  memo: string | null;
}
export type LineDTO = ManagerLine & { path: string | null; number: string | null; taxTag: string | null };

/** Why a row with no saved draft proposes nothing when a rule or the bank's category points at an account made inactive (POLY-210 §3, §8). */
export interface NoneQuiet {
  source: 'rule' | 'provider_category';
  number: string;
  name: string;
}

export type Proposal =
  | { kind: 'rule'; ruleId: string; ruleVersion: number; accountId: string; path: string; number: string; taxTag: string | null }
  | { kind: 'provider_category'; mapId: string; mapVersion: number; accountId: string; path: string; number: string; taxTag: string | null }
  | { kind: 'saved'; draftVersion: number; lines: LineDTO[] }
  | { kind: 'none'; quiet: NoneQuiet | null };

export interface RuleRef {
  ruleId: string;
  ruleVersion: number;
  pattern: string;
  accountId: string;
  path: string;
  /** The payee of the transaction the rule was made from; null where that is empty or unreadable. */
  displayName: string | null;
}

export type AccountType = 'checking' | 'savings' | 'brokerage' | 'crypto_wallet' | 'credit_card' | 'tax_authority';
/** Why a waiting row cannot post, as the server's locked-leg lookup finds it. */
export type Blocked = 'unmapped_account' | 'card_account_missing' | 'unsupported_account';

export interface Source {
  custodialAccountId: string | null;
  /** As stored; null while unmapped. */
  accountType: AccountType | null;
  /** The custodial account's name; the provider account's name while it is unmapped. */
  accountName: string;
  /** Empty while unmapped. */
  institution: string;
  provider: string;
}

export interface ReviewRow {
  rawTransactionId: string;
  postedDate: string;
  /** The bank's description with control and bidirectional characters removed. */
  payee: string;
  /** Signed, as the bank sent it: positive is money in. */
  amount: string;
  currency: string;
  source: Source;
  /** The locked bank line's account. Null while unmapped, or for a type with no bank line. */
  lockedAccount: { accountId: string; path: string } | null;
  /** 0 when no draft is stored. */
  draftVersion: number;
  /** The saved entry memo, null to use the payee. */
  memo: string | null;
  /** The rule that matches the payee, whether or not a saved draft overrides it. */
  rule: RuleRef | null;
  proposal: Proposal;
  /** The bank's own category text, cleaned; null when the bank sent none. `mapped` is false when no mapping applies or its account takes no postings. */
  bankCategory: { text: string; mapped: boolean } | null;
  /** Set when the row cannot post whatever its lines say. It is then Review only. */
  blocked: Blocked | null;
  /** The proposed lines pass every check. A display hint: the server checks again at post. */
  ready: boolean;
  bank: { description: string; reference: string | null; importedAt: string };
  /** POLY-216 R10: a live adjustment on this row's custodial account with the same signed amount, dated within a day of the row (computed on read). Advice only. */
  adjustmentMatch: { entryId: string; journalNumber: string; date: string; amount: string } | null;
  /** POLY-216 R8 (A2): the live opening balance on this row's account that is dated on or after the row, so posting it is refused. Computed on read. */
  beforeOpening: { journalNumber: string; date: string } | null;
  /** POLY-220 V1: this row's account is kept by hand on the row's day, so it is held: listed with why, no Review, never posted. `feedStart` is the next range's start, `feedEnd` the end of the one before, `noRange` an account with no range. */
  held: { feedStart: string } | { feedEnd: string } | { noRange: true } | null;
}

export type PostedBy = { kind: 'member'; name: string } | { kind: 'former' } | { kind: 'manager' };

/** One leg of a hand entry as the popover draws it (POLY-211 ruling §2.3). */
export interface ManualLineDTO {
  accountId: string;
  side: 'debit' | 'credit';
  amount: string;
  memo: string | null;
  path: string;
  number: string;
  /** The account's stored normal side. */
  normalSide: 'debit' | 'credit';
  /** POLY-215 Addendum 2 §6: the account's class and contra flag, stored; never inferred from the side. */
  class: 'asset' | 'liability' | 'equity' | 'income' | 'expense';
  contra: boolean;
  /** The account is inactive at read time. */
  inactive: boolean;
  /** POLY-206 (C13): the account's tax treatment, a viewer included; null when it has none. */
  taxTag: string | null;
}
export interface ManualTrailEntry {
  journalNumber: string;
  role: 'original' | 'reversal';
  /** 1 for an immediate original or its reversal (POLY-223 §3.3). Two or more depth-1 originals read "Combined". */
  depth: number;
  postingDate: string;
  postedBy: PostedBy;
  /** ISO 8601. */
  postedAt: string;
  lines: ManualLineDTO[];
  /** On an `original`: every entry that replaces it (POLY-222 §3.5). Two or more reads "Ungrouped", else "Corrected". No actor. */
  replacedBy: { entryId: string; journalNumber: string; rawTransactionId: string | null }[];
}
/** A live hand entry on the Posted list: a manual entry or an opening balance. A viewer's `postedBy` is `{ kind: 'manager' }` and no actor id appears. */
export interface ManualRow {
  kind: 'manual';
  entryId: string;
  journalNumber: string;
  postedDate: string;
  description: string;
  source: 'entry' | 'opening' | 'adjustment';
  /** An adjustment, or an opening balance on a locked account: the custodial account and its line on the locked account, signed (debit positive); null otherwise. */
  custodial: { id: string; name: string; institution: string; last4: string | null; accountType: 'checking' | 'savings' | 'brokerage' | 'credit_card' } | null;
  signedAmount: string | null;
  amount: string;
  currency: string;
  /** ISO 8601. */
  postedAt: string;
  postedBy: PostedBy;
  lines: ManualLineDTO[];
  trail: ManualTrailEntry[];
  /** The entry replaced an earlier one: its trail holds the originals and their reversals. */
  corrected: boolean;
}

/** What the entry dialogs offer: every non-root account with its class and why it takes no entry by hand (`yes` when it does). */
export interface EntryAccountDTO {
  id: string;
  number: string;
  name: string;
  path: string;
  class: 'asset' | 'liability' | 'equity' | 'income' | 'expense';
  normalSide: 'debit' | 'credit';
  /** POLY-215: stored; its normal side is the opposite of its class's. */
  contra: boolean;
  takes: 'yes' | 'inactive' | 'custodial' | 'securities' | 'kept';
  systemKey: string | null;
  /** POLY-209 §2 picker data: the class root's number and stored name (the group header), and the depth below it (root 0, its child 1). */
  groupNumber: string;
  groupName: string;
  depth: number;
  /** POLY-262 K3: the stored parent; the picker builds its tree from ids, never from `path`. */
  parentId: string | null;
}

export interface PostedRow {
  kind: 'imported';
  rawTransactionId: string;
  postedDate: string;
  payee: string;
  amount: string;
  currency: string;
  source: Source;
  journalNumber: string;
  /** ISO 8601. */
  postedAt: string;
  postedBy: PostedBy;
  /** The entry's description. */
  description: string;
  /** The entry's manager's lines. */
  lines: LineDTO[];
  /** The live entry (POLY-219 §5). */
  entryId: string;
  /** The entry replaced an earlier one: `trail` is not empty. */
  corrected: boolean;
  /** Each replaced original and its reversal, newest correction first. A viewer's `postedBy` is `{ kind: 'manager' }`. */
  trail: ManualTrailEntry[];
  /** The entry's locked bank lines, read from the journal (never from sibling rows), in line order. */
  bankLines: { path: string; side: 'debit' | 'credit'; amount: string; memo: string | null }[];
  /** `transfer`: no manager line (D5). */
  correctable: 'yes' | 'transfer';
  /** Ungroup (POLY-222 §4, D8): `one_line` when the entry has fewer than two bank lines; `unmatched` when its loaded rows do not pair exactly with its bank lines. */
  ungroupable: 'yes' | 'one_line' | 'unmatched';
  /** Addendum 1 A1.1: the 0-based index into the entry's `bankLines` the read's pairing gave this row; null unless `ungroupable` is `yes`. */
  bankLine: number | null;
}

export interface PostableAccount {
  id: string;
  number: string;
  path: string;
  class: 'asset' | 'liability' | 'equity' | 'income' | 'expense';
  /** A category's tax-treatment tag; null on Suspense and other plain assets. */
  taxTag: string | null;
  /** POLY-215 ruling §3: stored; the pickers badge a contra account from `normalSide`, never from the class. */
  contra: boolean;
  /** The stored `normal_side`. */
  normalSide: 'debit' | 'credit';
  /** POLY-209 §2 picker data: the class root's number and stored name (the group header), and the depth below it (root 0, its child 1). */
  groupNumber: string;
  groupName: string;
  depth: number;
  /** POLY-262 K3: the stored parent; the picker builds its tree from ids, never from `path`. */
  parentId: string;
}

/** POLY-262 K3: an in-between parent of a postable account; a node in the picker that cannot be chosen. */
export interface PickerParent {
  id: string;
  parentId: string;
  number: string;
  name: string;
  groupNumber: string;
  groupName: string;
  depth: number;
}

export interface ReviewList {
  forReview: ReviewRow[];
  posted: (PostedRow | ManualRow)[];
  counts: { forReview: number; posted: number };
  /** ISO 8601 of the last finished import. */
  lastImportAt: string | null;
  canPost: boolean;
  /** Empty for a viewer. */
  accounts: PostableAccount[];
  /** POLY-262 K3: the parents between `accounts` and their group, which cannot be chosen; never merged into `accounts`. Empty for a viewer. */
  accountParents: PickerParent[];
  /** A manager's, for New journal entry's picker; empty for a viewer (POLY-211 §2.3). */
  entryAccounts: EntryAccountDTO[];
}

// ---- the texts the screen and the server share ------------------------------------------------------------------------------------------

/** D31: control and bidirectional-control characters. */
const CONTROLS = /[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/u;
export const hasControls = (text: string): boolean => CONTROLS.test(text);

/** The Post selected banner line for a row dated on or before its account's opening balance (POLY-216, design-system-spec Post selected). One source: the page imports it. */
export const BEFORE_OPENING_TEXT = 'dated on or before the account’s opening balance, so it can’t post. Its line in the list says how to fix it.';
export const MEMO_PROBLEM_TEXT = 'A memo can be up to 500 characters with no hidden formatting characters.';

/** The memo's error line, or null when the memo may be stored. */
export function memoProblem(text: string): string | null {
  return [...text].length > MAX_MEMO || hasControls(text) ? MEMO_PROBLEM_TEXT : null;
}

// ---- amounts ----------------------------------------------------------------------------------------------------------------------------

const LINE_AMOUNT = /^[0-9]{1,14}(\.[0-9]{1,2})?$/;
const DECIMAL = /^-?\d{1,16}(\.\d{1,4})?$/;

/** A decimal as ten-thousandths. Null when the text is not a decimal. */
export function scaled(amount: string): bigint | null {
  if (!DECIMAL.test(amount)) return null;
  const neg = amount.startsWith('-');
  const [int = '0', frac = ''] = (neg ? amount.slice(1) : amount).split('.');
  const v = BigInt(int + frac.padEnd(4, '0'));
  return neg ? -v : v;
}

/** L1: a manager's line amount, positive, dollars and cents. */
export function lineAmountOk(amount: unknown): boolean {
  return typeof amount === 'string' && LINE_AMOUNT.test(amount) && scaled(amount)! > 0n;
}

/** Ten-thousandths as a decimal with two decimals (more only when the value has them). */
export function decimalOf(v: bigint): string {
  const neg = v < 0n;
  const s = (neg ? -v : v).toString().padStart(5, '0');
  const frac = s.slice(-4).replace(/0{1,2}$/, '');
  return `${neg ? '-' : ''}${s.slice(0, -4)}.${frac}`;
}

/** "$1,500.00", without a sign. */
export function money(amount: string): string {
  const v = scaled(amount) ?? 0n;
  const [int = '0', frac = '00'] = decimalOf(v < 0n ? -v : v).split('.');
  return `$${int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${frac}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Sep 12" from 2026-09-12. */
export const shortDate = (date: string): string => `${MONTHS[Number(date.slice(5, 7)) - 1] ?? ''} ${Number(date.slice(8, 10))}`;

/** The request-shape refusal of a set of manager's lines, or null. `min` is 0 for a save and 1 for a post. */
export function lineProblem(lines: readonly ManagerLine[], min: 0 | 1 = 1): LineCode | null {
  if (lines.length < min) return 'no_lines';
  if (lines.length > MAX_MANAGER_LINES) return 'too_many_lines';
  for (const l of lines) {
    if (l.side !== 'debit' && l.side !== 'credit') return 'bad_line_side';
    if (!lineAmountOk(l.amount)) return 'bad_line_amount';
  }
  return null;
}

// ---- the gates --------------------------------------------------------------------------------------------------------------------------

export interface CheckRow {
  amount: string;
  currency: string;
  postedDate: string;
  posted: boolean;
  /** Why the row cannot post, as the locked-leg lookup finds it; null when it can. */
  blocked: Blocked | null;
  /** The locked bank line's account; null for a type that has none. */
  bankAccountId: string | null;
}
export interface CheckInput {
  rows: readonly CheckRow[];
  lines: readonly ManagerLine[];
  /** The accounts a manager's line may use. */
  postableAccountIds: Iterable<string>;
  canPost: boolean;
}
export interface Check {
  gate: Gate;
  pass: boolean;
  code: CheckCode | null;
  /** G1: debits less credits, signed. */
  difference?: string;
  /** G2: the entry's line numbers that need work, counted after the bank lines. */
  lines?: number[];
  /** G5 `currency`. */
  currency?: string;
}
export interface GateResult {
  ok: boolean;
  checks: Check[];
}

const pass = (gate: Gate): Check => ({ gate, pass: true, code: null });
const fail = (gate: Gate, code: CheckCode, extra: Partial<Check> = {}): Check => ({ gate, pass: false, code, ...extra });

/** The manager's line as the ledger signs it: a debit positive, a credit negative. */
export const signedLine = (l: Pick<ManagerLine, 'side' | 'amount'>): bigint => (l.side === 'debit' ? 1n : -1n) * (scaled(l.amount) ?? 0n);

export function evaluate(input: CheckInput): GateResult {
  const { rows, lines } = input;
  const postable = new Set(input.postableAccountIds);
  const numbers = (wanted: (l: ManagerLine) => boolean): number[] => lines.flatMap((l, i) => (wanted(l) ? [rows.length + i + 1] : []));

  const difference = rows.reduce((sum, r) => sum + (scaled(r.amount) ?? 0n), 0n) + lines.reduce((sum, l) => sum + signedLine(l), 0n);
  const g1 = difference === 0n && lines.length > 0 ? pass('G1') : fail('G1', 'unbalanced', { difference: decimalOf(difference) });

  const empty = numbers((l) => l.accountId === null);
  const foreign = numbers((l) => l.accountId !== null && !postable.has(l.accountId));
  const g2 = empty.length ? fail('G2', 'no_account', { lines: empty }) : foreign.length ? fail('G2', 'invalid_account', { lines: foreign }) : pass('G2');

  const g3 = new Set(rows.map((r) => r.postedDate)).size <= 1 ? pass('G3') : fail('G3', 'dates_differ');
  const g4 = rows.some((r) => r.posted) ? fail('G4', 'already_posted') : pass('G4');

  const other = rows.find((r) => r.currency !== 'USD');
  const g5 = rows.some((r) => r.blocked === 'unmapped_account')
    ? fail('G5', 'unmapped_account')
    : rows.some((r) => r.blocked === 'card_account_missing')
      ? fail('G5', 'card_account_missing')
      : rows.some((r) => r.blocked !== null || r.bankAccountId === null)
        ? fail('G5', 'unsupported_account')
        : other
        ? fail('G5', 'currency', { currency: other.currency })
        : rows.some((r) => scaled(r.amount) === 0n)
          ? fail('G5', 'zero_amount')
          : rows.some((r) => (scaled(r.amount) ?? 0n) % 100n !== 0n)
            ? fail('G5', 'not_cents')
            : pass('G5');

  const g6 = input.canPost ? pass('G6') : fail('G6', 'not_manager');
  const checks = [g1, g2, g3, g4, g5, g6];
  return { ok: checks.every((c) => c.pass), checks };
}

// ---- the check lines (design-system-spec § Reviewing and posting imported drafts) --------------------------------------------------------

export interface TextContext {
  entityName: string;
  rows: readonly CheckRow[];
  lines: readonly ManagerLine[];
  /** The bank account's name, for G5's lines. */
  bankAccountName?: string;
  /** The custodial account's type, where the caller knows it. */
  bankAccountType?: string;
  /** The caller's role, for G6's passing line. */
  role?: 'manager' | 'owner';
  /** G4: who posted it, when, and as what. A former member is "Another manager". */
  poster?: { name: string; time: string; journalId: string };
}

const netOf = (rows: readonly CheckRow[]): bigint => rows.reduce((sum, r) => sum + (scaled(r.amount) ?? 0n), 0n);

export const PASS_TEXT: Record<Gate, (c: TextContext) => string> = {
  G1: () => 'Debits equal credits',
  G2: (c) => `Every line has an account in ${c.entityName}’s books`,
  G3: (c) => {
    const group = c.rows.length < 2 ? '' : c.rows.length === 2 ? ' of both transactions' : ` of all ${c.rows.length} transactions`;
    return `Dated ${shortDate(c.rows[0]?.postedDate ?? '')}, the bank date${group}`;
  },
  G4: () => 'Not posted already',
  G5: (c) => {
    const direction = netOf(c.rows) < 0n ? 'out of' : 'into';
    return c.rows.length > 1
      ? `Bank lines match the bank: ${c.rows.length} transactions ${direction} ${c.bankAccountName ?? ''}`
      : `Bank line matches the bank: ${money(c.rows[0]?.amount ?? '0')} ${direction} ${c.bankAccountName ?? ''}`;
  },
  G6: (c) => `You can post in ${c.entityName} (you’re ${c.role === 'owner' ? 'an owner' : 'a manager'})`,
};

const listed = (n: readonly number[]): string => (n.length <= 1 ? `${n[0] ?? ''}` : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`);

const CANNOT_POST = "Can’t be posted yet.";
const UNSUPPORTED: Record<string, string> = { crypto_wallet: 'a crypto exchange', tax_authority: 'a tax authority account' };

/** The failing line of a check, keyed by its code. */
export const CHECK_TEXT: Record<CheckCode, (check: Check, c: TextContext) => string> = {
  unmapped_account: (_check, c) =>
    `${c.bankAccountName ?? ''} isn’t linked to an account in ${c.entityName}’s books yet. Link it on Custodial Accounts, then post.`,
  card_account_missing: (_check, c) =>
    `${c.bankAccountName ?? ''} has no liability account in ${c.entityName}’s books, so nothing from this card can be posted. Its transactions wait here and nothing is lost. Whoever runs this Polycarpic server can add the account.`,
  unsupported_account: (_check, c) => {
    const kind = UNSUPPORTED[c.bankAccountType ?? ''];
    return kind ? `Transactions from ${kind} can’t be posted here.` : CANNOT_POST;
  },
  not_cents: () => CANNOT_POST,
  unbalanced: (check) => {
    const d = scaled(check.difference ?? '0') ?? 0n;
    const [short, other] = d < 0n ? ['Debits', 'credits'] : ['Credits', 'debits'];
    return `${short} are ${money(check.difference ?? '0')} short of ${other}. Change an amount or add a line.`;
  },
  no_account: (check, c) => {
    const n = check.lines ?? [];
    if (n.length === 2) return `Lines ${n[0]} and ${n[1]} need a category. Choose what each was for.`;
    if (n.length > 2) return `Lines ${listed(n)} need a category. Choose what each was for.`;
    const line = c.lines[(n[0] ?? 0) - c.rows.length - 1];
    // "this" for a transaction with one line to fill, "its" when the dialog names lines among several (design spec, Categories and tax treatments).
    const who = c.lines.length > 1 || c.rows.length > 1 ? 'its' : 'this';
    return `Line ${n[0]} needs a category. Choose what ${who} ${money(line?.amount ?? '0')} was for.`;
  },
  invalid_account: (_check, c) => `That account isn’t in ${c.entityName}’s books. Choose another account.`,
  dates_differ: () => 'These transactions are from more than one bank date. Group transactions from one date at a time.',
  before_opening: () => BEFORE_OPENING_TEXT,
  in_hand_range: () => 'This account is kept by hand on this day, so the transaction can’t be posted. It waits here and nothing is lost.',
  already_posted: (_check, c) => (c.poster ? `${c.poster.name} posted it at ${c.poster.time} as ${c.poster.journalId}.` : 'Another manager posted it.'),
  bank_line_mismatch: () => "The bank line no longer matches the bank’s amount. Close and open the transaction again.",
  currency: (check) => `This transaction is in ${check.currency ?? ''}; only US dollars post for now.`,
  zero_amount: () => "$0.00 from the bank, so it can’t be posted.",
  not_manager: (_check, c) => `You can view ${c.entityName} but not post in it. An owner can change your role.`,
};

/** An imported entry's default description (Q4-A): the one payee every row shares, else `n transactions, <date>`. Payees are already cleaned. */
export function entryDescription(payees: readonly string[], postedDate: string): string {
  const one = new Set(payees);
  return one.size === 1 ? [...one][0]! : `${payees.length} transactions, ${shortDate(postedDate)}`;
}
