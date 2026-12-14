// POLY-216 test seam (qa, first commit). Source: process/cairn/reviews/POLY-216/ruling.md with Addendum 1, and seceng-conditions.md.
// Builders build to the NAMES, SHAPES and TEXTS below and to the ruling; they design no seam of their own. Texts are copied from the
// ruling (§2, §3, §5, Addendum 1), never from a builder's output; a wording gap goes to architect-216.
//
// What the build must export (ruling §4, §5):
//   @poly/ledger   postAdjustment(tx, entityId, {custodialAccountId, direction, amount, postingDate, reason, offsetAccountId}) -> {entryId, journalNumber}
//                  postOpeningBalance(...) now accepts a locked account (feed start rule F1)
//                  correctManualEntry(tx, entityId, entryId, {kind: 'adjustment', direction, amount, postingDate, reason, offsetAccountId})
//                  duplicateCandidates(tx, entityId, custodialAccountId, {date, direction, amount}) -> DuplicateCandidate[]
//                  LedgerInputError.code gains not_adjustable | no_imports | before_feed (+ .feedStart)
//   routes         POST …/journal-entries kind 'adjustment' | 'opening' on a locked account; POST …/correct kind 'adjustment';
//                  GET …/custodial-accounts/{ca}/duplicates?date&direction&amount (new)
//   database       migration 0054: journal_entry_marked CHECK (SC1), the poly_app revokes (SC3), 3200 seed, F1, A1, L5.
// Fixtures: a linked account is world()'s checking custodial (w.custodial) and its locked cash account (w.cash); `feedFrom` makes the feed
// (raw rows on w.providerAccount). Every hand-written raw row here is seeded as the superuser (the worker's job; poly_app no longer may).
import { custodialOf, one, providerAccountOf, raw, rowsOf, type Raw, type World } from './posting';
import { must } from './sql';
import { plantRange } from './feeds';

// ------------------------------------------------------------------ DTOs (ruling §4)
export type Direction = 'increase' | 'decrease';
export type AdjustmentBody = {
  kind: 'adjustment';
  custodialAccountId: string;
  direction: Direction;
  amount: string;
  postingDate: string;
  reason: string;
  offsetAccountId: string | null;
};
export type AdjustmentCorrectBody = Omit<AdjustmentBody, 'custodialAccountId'>;
export type DuplicateCandidate = {
  rawTransactionId: string; date: string; payee: string; amount: string; status: 'review' | 'posted'; entryId: string | null; journalNumber: string | null;
};
export const MARKERS = ['import', 'manual', 'opening', 'adjustment'] as const;

// ------------------------------------------------------------------ exact texts (Addendum 1 SC1, ruling §3; SQLSTATE 23514 unless noted)
export const T216 = {
  /** F1, both clauses (SC2). `account` is the locked ledger account's id, as 0053's O2 names it. */
  F1: (account: string) => `ledger account ${account} opening balance is not before its feed`,
  /** L5 and A1 (ruling §3.6, §3.7). */
  L5: (entry: string) => `journal entry ${entry} is not a reconciliation adjustment`,
  /** §3.3 seed refusal. */
  SEED_TAKEN: (n: number) => `ledger account number 3200 is taken on ${n} entities`,
  /** SC1's constraint, by name; the error is 23514 `new row for relation "journal_entry" violates check constraint "journal_entry_marked"`. */
  CHECK_NAME: 'journal_entry_marked',
  CHECK_MESSAGE: 'new row for relation "journal_entry" violates check constraint "journal_entry_marked"',
  /** The exact SC1 expression, as pg_get_constraintdef prints it modulo whitespace is NOT pinned here: the pin test reads the definition and asserts its shape (never NULL). */
} as const;

// ------------------------------------------------------------------ route answers (ruling §5)
export const R216 = {
  notAdjustable: { status: 422, body: { code: 'not_adjustable' } },
  beforeFeed: (feedStart: string, bound: 'feed' | 'entry' = 'feed') => ({ status: 409, body: { code: 'before_feed', feedStart, bound } }), // Addendum 3 correction @ 824a3416: the body names its bound
} as const;

// ------------------------------------------------------------------ fixtures
/** One imported bank row (and payload) on w's linked account, dated `date`; `status` defaults to the column's default (unposted). Superuser seed. */
export function feedRow(w: World, date: string, o: { amount?: string; providerAccount?: string } = {}): Raw {
  return raw(w, { date, amount: o.amount ?? '-5.00', ...(o.providerAccount ? { providerAccount: o.providerAccount } : {}) });
}
/** The feed starts on `first`: one row on `first` and one a week later. Returns the first row. */
export function feedFrom(w: World, first: string, later?: string): Raw {
  const r = feedRow(w, first);
  openOrExtend(w, w.providerAccount, first);
  feedRow(w, later ?? one(w.db, `SELECT (DATE '${first}' + 7)::text`));
  return r;
}
/** The entity's Reconciliation adjustments account by system_key (never by number: ruling §10.1). Null before 0054. */
export function reconAccount(db: string, entity: string): string | null {
  return rowsOf(db, `SELECT id FROM public.ledger_account WHERE entity_id = '${entity}' AND system_key = 'reconciliation_adjustments'`)[0]?.[0] ?? null;
}
/** A fresh checking custodial account with its locked cash account, one provider account linked to it, and no raw rows (feedRowOn starts its feed). */
export async function linked(w: World, tag: string): Promise<{ custodial: string; account: string; providerAccount: string }> {
  const c = await custodialOf(w.db, w.e, w.owner.handle, 'checking', `Bank ${tag}`);
  return { custodial: c.custodial, account: c.account!, providerAccount: providerAccountOf(w.db, w.e, w.connection, c.custodial, `pa-${tag}-${c.custodial.slice(0, 8)}`) };
}
/** One bank row on this provider account (superuser seed). */
export const feedRowOn = (w: World, providerAccount: string, date: string, amount = '-5.00'): Raw => {
  const r = raw(w, { date, amount, providerAccount });
  openOrExtend(w, providerAccount, date);
  return r;
};
/**
 * POLY-220 re-pin (qa-fixture-changes.md): a raw row no longer makes the feed start; the range does. Every old call that meant "the feed starts at the earliest row of the
 * account" still reads that way: the first row plants a started range at its date (poly_journal, the one writer the guard admits), and a row dated earlier plants a
 * moved version that supersedes it. A provider account on no custodial account opens nothing. Synchronous on purpose (dozens of call sites).
 */
export function openOrExtend(w: World, providerAccount: string, date: string): void {
  const custodial = one(w.db, `SELECT COALESCE(custodial_account_id::text, '') FROM public.provider_account WHERE id = '${providerAccount}'`);
  if (!custodial) return;
  const cur = rowsOf(w.db, `SELECT id, starts_on::text, ends_on::text FROM public.custodial_feed_current WHERE custodial_account_id = '${custodial}' ORDER BY starts_on DESC LIMIT 1`)[0];
  if (!cur) { plantRange(w.db, w, { custodial, kind: 'started', start: date, provider: { connection: w.connection, providerAccount } }); return; }
  if (cur[2] === '' && date < cur[1]!) plantRange(w.db, w, { custodial, kind: 'moved', start: date, supersedes: cur[0]!, feedId: one(w.db, `SELECT feed_id FROM public.custodial_feed_range WHERE id = '${cur[0]}'`), reason: 'qa fixture: the earliest row' });
}
/** Superuser: set a custodial's provider account's link (null: unlink). The SC2 unlink-then-relink fixture. */
export function linkProviderAccount(db: string, providerAccount: string, custodial: string | null): void {
  must(`UPDATE public.provider_account SET custodial_account_id = ${custodial ? `'${custodial}'` : 'NULL'} WHERE id = '${providerAccount}'`, db);
}
