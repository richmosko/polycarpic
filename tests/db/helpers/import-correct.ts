// POLY-219 test seam (qa, first commit). Source: process/cairn/reviews/POLY-219/ruling.md @ 739064d4 (§2–§4, §8, Addendum 1) and
// seceng-conditions.md @ e3df155d. Texts and codes below are copied from the ruling, never from a builder's output; a wording gap goes to
// the architect through the lead.
//
// What the build must export (ruling §3, §4):
//   @poly/ledger   correctImportEntry(tx, entityId, entryId, {kind: 'import', description, lines: ManualLine[]}) -> ManualCorrected
//                  (Addendum 2: no bank_account_closed; a bank-linked account cannot be inactive)
//   route          POST /api/v1/entities/{id}/journal-entries/{entryId}/correct, body kind 'import' (z.strictObject)
//   database       0056_correct_imported.sql: app.repoint_import_drafts() + journal_entry_41_import_repoint (X5),
//                  app.refuse_posted_draft() with the poly_journal branch (X1–X3), app.check_draft_entry_live() +
//                  journal_entry_49_reversed_drafts / draft_49_entry_live (X4).
// Fixtures: a fedWorld (helpers/feeds.ts) so the checking account's raw rows are feed-covered; an imported entry is written by
// handPost (helpers/posting.ts), which posts through @poly/ledger and links each bank row's draft, as posting.confirm does.
import { expect } from 'vitest';
import * as ledger from '../../../packages/ledger/src/index.ts';
import { asUser, categoryOf, handPost, legs, one, raw, rowsOf, type Raw, type User, type World } from './posting';
import { correctRoute, type ManualLine } from './manual';

// ------------------------------------------------------------------ exact texts (ruling §2.2, §2.3, §2.4)
export const X = {
  /** §2.2 step 1 (S1's text). 23514. */
  S1: (r: string) => `journal entry ${r} does not keep the source of the entry it replaces`,
  /** §2.2 step 2 (X5a / M1). 23514. */
  NOT_REVERSED_HERE: (r: string) => `journal entry ${r} replaces an entry that is not reversed in this transaction`,
  /** §2.2 step 4. 23514. */
  NO_DRAFT: (r: string) => `journal entry ${r} replaces an entry that links no draft`,
  /** §2.3: D14. 42501. */
  FROZEN: 'a posted draft is frozen',
  /** §2.4 (X4). 23514. */
  LIVE: (entry: string, draft: string) => `journal entry ${entry} is reversed but draft ${draft} still links it`,
} as const;

/** 0056's objects (§2.2–§2.4). */
export const NEW_TRIGGERS = ['public.journal_entry:journal_entry_41_import_repoint', 'public.journal_entry:journal_entry_49_reversed_drafts', 'public.draft:draft_49_entry_live'] as const;
export const NEW_DEFINERS = ['repoint_import_drafts', 'check_draft_entry_live'] as const;
/** §2.2 as written: the 25 poly_journal SECURITY DEFINER functions before 0056 (seceng SC3 measured the same names). */
export const DEFINERS_BEFORE = [
  'apply_chart_template', 'bump_write_seq', 'chain_entry', 'check_entry_balanced', 'check_import_entry', 'check_import_feed', 'check_import_opening',
  'check_manual_entry', 'check_manual_line', 'check_reversal_mirror', 'create_journal_counter', 'create_write_seq', 'draft_link_own_entry',
  'drop_posted_lines', 'end_connection_feeds', 'flip_raw_posted', 'journal_entry_stamp', 'journal_line_chain_guard', 'journal_line_open_entry',
  'journal_line_postable', 'ledger_account_lifecycle', 'map_provider_account', 'move_feed_start', 'remove_ledger_account', 'seed_chart',
] as const;

// ------------------------------------------------------------------ body (ruling §3, §4)
export type ImportCorrectBody = { kind: 'import'; description: string; lines: ManualLine[] };
export const importBody = (lines: ManualLine[], description = 'Corrected by qa'): ImportCorrectBody => ({ kind: 'import', description, lines });

/** The ledger call as `u`, in one withSession transaction. Rejects with the ledger's error (LedgerInputError, LedgerForbidden, LedgerRefused) or the database's. */
export const correctImport = (w: World, u: User, entryId: string, body: unknown): Promise<ledger.ManualCorrected> =>
  asUser(u, (_q, tx) => {
    const fn = (ledger as Record<string, unknown>).correctImportEntry as undefined | ((...a: unknown[]) => Promise<ledger.ManualCorrected>);
    expect(typeof fn, '@poly/ledger exports correctImportEntry (ruling §3)').toBe('function');
    return fn!(tx, w.e, entryId, body);
  });
export const correctImportRoute = (w: World, u: User | null, entryId: string, body: unknown) => correctRoute(w, u, entryId, body);
/** The rejection of `p` (fails the test if it resolves). */
export const rejection = async (p: Promise<unknown>): Promise<any> => p.then(() => { throw new Error('expected a refusal, but the call succeeded'); }, (e) => e);

// ------------------------------------------------------------------ fixtures
/** One posted imported entry over `n` bank rows of the world's checking account (a grouped entry when n ≥ 2), on Groceries. */
export async function postedImport(w: World, n = 1, o: { amounts?: string[]; date?: string; draftMemo?: string } = {}): Promise<{ entry: string; drafts: string[]; rows: Raw[] }> {
  const date = o.date ?? '2026-01-12';
  const rows = Array.from({ length: n }, (_, i) => raw(w, { amount: o.amounts?.[i] ?? `-${10 + i}.25`, date, payee: `QA Payee ${i + 1}` }));
  const cashLines = rows.map((r) => ({ account: w.cash, amount: r.amount }));
  const total = rows.reduce((s, r) => s + Math.round(Number(r.amount) * 100), 0);
  const offset = { account: w.expenses, amount: cents(-total) };
  // a draft memo is saved before posting (a posted draft is frozen); handPost keeps an existing draft (ON CONFLICT DO NOTHING)
  if (o.draftMemo !== undefined) await asUser(w.manager, async (q) => { for (const r of rows) await q(`INSERT INTO public.draft (entity_id, raw_transaction_id, memo) VALUES ($1, $2, $3)`, [w.e, r.id, o.draftMemo]); });
  const made = await handPost(w, w.manager, rows, n === 1 ? legs(w, rows[0]!) : [...cashLines, offset]);
  return { ...made, rows };
}
export const cents = (c: number): string => `${c < 0 ? '-' : ''}${Math.floor(Math.abs(c) / 100)}.${String(Math.abs(c) % 100).padStart(2, '0')}`;
/** The negated bank total of an entry: what the manager lines must sum to, as a positive debit for an outflow. */
export const bankTotal = (rows: Raw[]): string => cents(-rows.reduce((s, r) => s + Math.round(Number(r.amount) * 100), 0));
/** A second living-expense category (a "new category" for a change). */
export const newCategory = (w: World, name = `Dining ${Math.random().toString(36).slice(2, 6)}`): Promise<string> => categoryOf(w.db, w.e, w.owner.handle, 'living_expense', name, 'not_deductible');

// ------------------------------------------------------------------ reads (superuser)
export const draftsOf = (db: string, entry: string): string[] => rowsOf(db, `SELECT id FROM public.draft WHERE entry_id = '${entry}' ORDER BY id`).map((r) => r[0]!);
/** E's lines on a custodial (bank) account as [account_id, currency, native, base, fx_rate, memo] in line order. */
export const bankLinesOf = (db: string, entry: string): string[][] =>
  rowsOf(db, `SELECT l.account_id, l.currency, l.native_amount::text, l.base_amount::text, coalesce(l.fx_rate::text, ''), coalesce(l.memo, '')
    FROM public.journal_line l JOIN public.ledger_account a ON a.id = l.account_id WHERE l.entry_id = '${entry}' AND a.custodial_account_id IS NOT NULL ORDER BY l.line_no`);
export const managerLinesOf = (db: string, entry: string): string[][] =>
  rowsOf(db, `SELECT l.account_id, l.currency, l.native_amount::text, l.base_amount::text, coalesce(l.memo, '')
    FROM public.journal_line l JOIN public.ledger_account a ON a.id = l.account_id WHERE l.entry_id = '${entry}' AND a.custodial_account_id IS NULL ORDER BY l.line_no`);
export const counterOf = (db: string, e: string): string => one(db, `SELECT count(*)::text || ':' || coalesce(max(journal_number), 0)::text FROM public.journal_entry WHERE entity_id = '${e}'`);
export const linkOf = (db: string, id: string): { sourceRef: string; replaces: string; reverses: string; date: string } => {
  const x = rowsOf(db, `SELECT coalesce(source_ref, ''), coalesce(replaces_entry_id::text, ''), coalesce(reverses_entry_id::text, ''), posting_date::text FROM public.journal_entry WHERE id = '${id}'`)[0]!;
  return { sourceRef: x[0]!, replaces: x[1]!, reverses: x[2]!, date: x[3]! };
};
export const reversalOf = (db: string, entry: string): string | null => rowsOf(db, `SELECT id FROM public.journal_entry WHERE reverses_entry_id = '${entry}'`)[0]?.[0] ?? null;
