// The package's error classes and the decimal type, apart from index.ts so that custodial.ts can use them without a cycle.

/** A decimal as text: `^-?\d{1,16}(\.\d{1,4})?$`. Never a JS number. */
export type Decimal = string;

export type LedgerInputCode = 'bad_id' | 'too_few_lines' | 'unbalanced' | 'bad_amount' | 'bad_date' | 'too_many_lines' | 'already_corrected' | 'is_reversal' | 'bad_custodial' | 'bad_text' | 'bad_parent' | 'bad_tag' | 'range_full' | 'bad_name' | 'duplicate' | 'stale' | 'not_editable' | 'has_children' | 'has_balance' | 'in_use' | 'inactive_account' | 'not_postable' | 'future_date' | 'opening_exists' | 'not_correctable' | 'not_adjustable' | 'no_imports' | 'before_feed';
export class LedgerInputError extends Error {
  code: LedgerInputCode;
  /** 1-based line of a hand entry that a step-5 refusal names (POLY-211 §2.1). */
  line?: number;
  /** The journal number of the live opening balance (`opening_exists`). */
  journalNumber?: string;
  /** The first day of the custodial account's feed (`before_feed`, POLY-216 ruling §4). */
  feedStart?: string;
  constructor(code: LedgerInputCode, message: string, extra?: { line?: number; journalNumber?: string; feedStart?: string }) {
    super(message);
    this.name = 'LedgerInputError';
    this.code = code;
    if (extra?.line !== undefined) this.line = extra.line;
    if (extra?.journalNumber !== undefined) this.journalNumber = extra.journalNumber;
    if (extra?.feedStart !== undefined) this.feedStart = extra.feedStart;
  }
}

/** The caller is a member below manager (POLY-211 §2.1 step 2). The route answers 403 `forbidden`. */
export class LedgerForbidden extends Error {
  code: 'forbidden' = 'forbidden';
  constructor() {
    super('forbidden');
    this.name = 'LedgerForbidden';
  }
}

/** The database refused the caller (a 42501) or a row the caller needs is not visible to it. The route answers 404, never 500. */
export class LedgerRefused extends Error {
  code: 'not_found' = 'not_found';
  constructor() {
    super('not found');
    this.name = 'LedgerRefused';
  }
}

export interface JournalRefusal {
  gate: 'G1' | 'G2' | 'G3' | 'G4' | 'G5' | 'G6';
  code: 'unbalanced' | 'invalid_account' | 'dates_differ' | 'already_posted' | 'unmapped_account' | 'card_account_missing' | 'bank_line_mismatch' | 'not_manager' | 'before_opening';
}

const whole = (text: string): RegExp => new RegExp(`^${text.replaceAll('%', '[0-9a-f-]{36}')}$`);
const rls = (table: string): RegExp => whole(`new row violates row-level security policy for table "${table}"`);

/** The refusals of the journal and of its import check (POLY-191 RR5): SQLSTATE and the exact text. */
const BY_MESSAGE: [sqlstate: string, message: RegExp, gate: JournalRefusal['gate'], code: JournalRefusal['code']][] = [
  ['23514', whole('journal entry % has fewer than two lines'), 'G1', 'unbalanced'],
  ['23514', whole('journal entry % is not balanced'), 'G1', 'unbalanced'],
  ['23514', whole('journal entry % date differs from its raw transactions'), 'G3', 'dates_differ'],
  // POLY-216 R10 (A2, architect-points §8): an import dated on or before a live opening balance on its account; the dates gate, its own code.
  ['23514', whole("raw transaction % is dated on or before its account's opening balance"), 'G3', 'before_opening'],
  ['23514', whole('journal entry % is linked to no draft'), 'G4', 'already_posted'],
  ['23514', whole('journal entry % links drafts but is not marked imported'), 'G4', 'already_posted'],
  ['23514', whole('raw transaction % is posted without an entry'), 'G4', 'already_posted'],
  ['23514', whole('raw transaction % has no custodial account'), 'G5', 'unmapped_account'],
  ['23514', whole('raw transaction % has no card account'), 'G5', 'card_account_missing'],
  ['23514', whole('journal entry % custodial leg does not match its raw transactions'), 'G5', 'bank_line_mismatch'],
  ['23514', whole('journal entry % posts to a custodial account its raw transactions do not touch'), 'G5', 'bank_line_mismatch'],
  ['23514', whole('journal line posts to account %, which takes no postings'), 'G2', 'invalid_account'],
  ['42501', rls('journal_entry'), 'G6', 'not_manager'],
  ['42501', rls('journal_line'), 'G6', 'not_manager'],
  ['23514', whole('posting date not allowed'), 'G6', 'not_manager'],
];

type PgError = { code?: unknown; message?: unknown; constraint?: unknown; cause?: unknown };

/** The gate a database error stands for, if it is one of the journal's own refusals. Anything else is null: the caller's failure. */
export function journalRefusalGate(err: unknown): JournalRefusal | null {
  for (let e = err as PgError | undefined, i = 0; e && typeof e === 'object' && i < 5; e = e.cause as PgError | undefined, i++) {
    if (e.code === '23503' && e.constraint === 'journal_line_account_fk') return { gate: 'G2', code: 'invalid_account' };
    const hit = BY_MESSAGE.find(([sqlstate, message]) => sqlstate === e.code && typeof e.message === 'string' && message.test(e.message));
    if (hit) return { gate: hit[2], code: hit[3] };
  }
  return null;
}
