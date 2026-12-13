// Every way a posting action is refused. A refusal is THROWN, so the caller's transaction rolls back and nothing of the action is written.
// Database refusals map by SQLSTATE and exact message, or by constraint name (RR5): anything not listed is not a refusal, and the caller
// answers 500. The journal's own rows are @poly/ledger's. No database text ever leaves this module.
import { journalRefusalGate } from '@poly/ledger';
import type { HeldInfo } from '@poly/ledger';
import type { CheckCode, Gate } from './checks.ts';

export type RefusalCode =
  | 'invalid'
  | 'forbidden'
  | 'not_found'
  | 'already_posted'
  | 'stale'
  | 'changed'
  | 'needs_review'
  | 'gate_failed'
  | 'invalid_account'
  | 'before_opening'
  | 'in_hand_range'
  | 'rule_not_possible'
  | 'rule_exists'
  | 'rule_limit_reached';

export class PostingRefused extends Error {
  readonly code: RefusalCode;
  readonly gate: Gate | undefined;
  readonly check: CheckCode | undefined;
  /** POLY-220: why a row is held (`in_hand_range`): the next feed's start, or the end of the one before. */
  readonly held: HeldInfo | undefined;
  constructor(code: RefusalCode, gate?: Gate, check?: CheckCode, held?: HeldInfo) {
    super(code);
    this.name = 'PostingRefused';
    this.code = code;
    this.gate = gate;
    this.check = check;
    this.held = held;
  }
}

type Mapped = [sqlstate: string, message: RegExp, refusal: RefusalCode, gate?: Gate, check?: CheckCode];
const whole = (text: string): RegExp => new RegExp(`^${text.replaceAll('%', '[0-9a-f-]{36}')}$`);

const BY_MESSAGE: Mapped[] = [
  ['42501', whole('draft % can only link an entry of its own transaction'), 'already_posted', 'G4', 'already_posted'],
  ['42501', whole('a posted draft is frozen'), 'already_posted', 'G4', 'already_posted'],
  ['42501', whole('a posted raw transaction is frozen'), 'already_posted', 'G4', 'already_posted'],
  ['42501', whole('new row violates row-level security policy for table "draft"'), 'gate_failed', 'G6', 'not_manager'],
  ['42501', whole('new row violates row-level security policy for table "draft_line"'), 'gate_failed', 'G6', 'not_manager'],
  ['54000', whole('rule limit reached'), 'rule_limit_reached'],
];

const BY_CONSTRAINT: Record<string, [sqlstate: string, refusal: RefusalCode, gate?: Gate, check?: CheckCode]> = {
  draft_line_account_fk: ['23503', 'invalid_account', 'G2', 'invalid_account'],
  rule_offset_account_fk: ['23503', 'invalid_account', 'G2', 'invalid_account'],
  rule_entity_id_match_kind_pattern_key: ['23505', 'rule_exists'],
  draft_memo_check: ['23514', 'invalid'],
  draft_memo_text_check: ['23514', 'invalid'],
  draft_line_memo_check: ['23514', 'invalid'],
  draft_line_memo_text_check: ['23514', 'invalid'],
  draft_line_amount_check: ['23514', 'invalid'],
  draft_line_amount_nan_check: ['23514', 'invalid'],
  draft_line_amount_cents_check: ['23514', 'invalid'],
};

type PgError = { code?: unknown; message?: unknown; constraint?: unknown; cause?: unknown };

/** The refusal an error stands for, or null when it is none of them. */
export function refusalOf(error: unknown): PostingRefused | null {
  if (error instanceof PostingRefused) return error;
  const journal = journalRefusalGate(error);
  if (journal) {
    const code: RefusalCode = journal.code === 'already_posted' ? 'already_posted' : journal.code === 'invalid_account' ? 'invalid_account' : journal.code === 'before_opening' ? 'before_opening' : journal.code === 'in_hand_range' ? 'in_hand_range' : 'gate_failed';
    return new PostingRefused(code, journal.gate, journal.code);
  }
  for (let e = error as PgError | undefined, i = 0; e && typeof e === 'object' && i < 5; e = e.cause as PgError | undefined, i++) {
    if (typeof e.code !== 'string') continue;
    if (typeof e.constraint === 'string') {
      const hit = BY_CONSTRAINT[e.constraint];
      if (hit && hit[0] === e.code) return new PostingRefused(hit[1], hit[2], hit[3]);
    }
    for (const [sqlstate, message, refusal, gate, check] of BY_MESSAGE) {
      if (sqlstate === e.code && typeof e.message === 'string' && message.test(e.message)) return new PostingRefused(refusal, gate, check);
    }
  }
  return null;
}
