// POLY-222 test seam (qa, first commit). Source: process/cairn/reviews/POLY-222/ruling.md @ c3ba985c (§2–§5, §7, §8) with Addendum 1 @ 45b48943 and
// seceng-conditions.md @ e2dea979 (SC1–SC12). Texts and codes below are copied from the ruling, never from a builder's output; a wording gap
// goes to the architect through the lead.
//
// What the build must export (ruling §3, §4, §6):
//   @poly/ledger   pairBankLines(lines, rows) -> Map<rowId, lineIndex> | null                      (packages/ledger/src/pair.ts)
//                  ungroupImportEntry(tx, entityId, entryId, {groups}, bankText) -> UngroupResult  (packages/ledger/src/import-ungroup.ts)
//   @poly/posting  ungroupEntry(tx, entityId, entryId, {groups}) -> UngroupResult                 (packages/posting/src/ungroup.ts)
//   route          POST /api/v1/entities/{id}/journal-entries/{entryId}/ungroup
//   database       0057_ungroup_imported.sql: app.route_import_drafts(uuid, uuid[]) RETURNS integer (poly_journal definer, poly_app EXECUTE);
//                  journal_entry_replaces_entry_id_key as a partial UNIQUE index (source_ref IS DISTINCT FROM 'import'); repoint_import_drafts
//                  without its UPDATE (steps 1–2 only).
// Fixtures: a fedWorld (helpers/feeds.ts). A grouped imported entry is written two ways: `grouped` (the entry through @poly/ledger with each
// bank line's memo set as posting.confirm sets it, cleanBankText(payee, 500), so a memo can be planted), and `groupedViaPost` (the product's
// own POST …/drafts/post).
import { expect } from 'vitest';
import * as ledger from '../../../packages/ledger/src/index.ts';
import * as posting from '../../../packages/posting/src/index.ts';
import { postEntry } from '../../../packages/ledger/src/index.ts';
import { cleanBankText } from '../../../packages/import/src/text.ts';
import { api, type Answer } from './web-api';
import { asUser, debit, credit, draftOf, handDraft, one, post, raw, rowRef, rowsOf, type Q, type Raw, type User, type World } from './posting';

export const BANK_TEXT_MAX = 500;
export const MAX_GROUP_ROWS = 200;
/** The payee as the Posted read and the route clean it (posting's payeeOf, ruling §3.1, §4). */
export const cleaned = (payee: string): string => cleanBankText(payee, BANK_TEXT_MAX);

// ------------------------------------------------------------------ exact texts of the mover (ruling §2.3), each with its SQLSTATE
export const M = {
  /** step 1: no session user. 42501. */
  NO_USER: { code: '42501', message: 'no user in context' },
  /** step 2: the target is not an import successor written in this transaction. 42501. */
  NOT_SUCCESSOR: (successor: string) => ({ code: '42501', message: `journal entry ${successor} is not an import replacement of this transaction` }),
  /** step 3: not a manager, or a locked seat. 42501. */
  NOT_MANAGER: { code: '42501', message: 'a draft is routed only by a manager' },
  /** step 4: NULL, empty, over 200, a duplicate or a NULL element. 22023. */
  LIST: { code: '22023', message: 'a draft list is 1 to 200 distinct ids' },
  /** step 5: a named draft is not a draft of the original. 42501. */
  NOT_OF: (original: string) => ({ code: '42501', message: `a draft named is not a draft of journal entry ${original}` }),
} as const;
/** X4 (0056, unchanged): a reversed entry still linked by a draft. 23514. */
export const LIVE = (entry: string, drafts: string[]) => new RegExp(`^journal entry ${entry} is reversed but draft (${drafts.join('|')}) still links it$`);

// ------------------------------------------------------------------ body and result (ruling §3.4, §5)
export type Group = { rawTransactionIds: string[]; description: string; accountId: string };
export type UngroupBody = { groups: Group[] };
export type Ids = { entryId: string; journalNumber: string };
export type UngroupResult = { reversal: Ids; entries: Ids[] };
export const group = (rows: Raw[], accountId: string, description = 'Ungrouped by qa'): Group => ({ rawTransactionIds: rows.map((r) => r.id), description, accountId });
/** One group per row, each on `accountId` (D3: the dialog's opening state). */
export const eachAlone = (rows: Raw[], accountId: string): UngroupBody => ({ groups: rows.map((r, i) => group([r], accountId, `Part ${i + 1}`)) });
const ids = { entryId: expect.any(String), journalNumber: expect.any(String) };
export const UNGROUPED_201 = (n: number) => ({ reversal: ids, entries: Array.from({ length: n }, () => ids) });

const fnOf = <F>(mod: Record<string, unknown>, name: string, where: string): F => {
  const fn = mod[name];
  expect(typeof fn, `${where} exports ${name} (ruling §3, §4)`).toBe('function');
  return fn as F;
};
/** @poly/ledger's ungroupImportEntry as `u`, the cleaner given as posting's payeeOf would be. */
export const ungroupLedger = (w: World, u: User, entryId: string, body: unknown, bankText: (payee: string) => string = cleaned): Promise<UngroupResult> =>
  asUser(u, (_q, tx) => fnOf<(...a: unknown[]) => Promise<UngroupResult>>(ledger as never, 'ungroupImportEntry', '@poly/ledger')(tx, w.e, entryId, body, bankText));
/** @poly/posting's ungroupEntry as `u` (the route's call). */
export const ungroupPosting = (w: World, u: User, entryId: string, body: unknown): Promise<UngroupResult> =>
  asUser(u, (_q, tx) => fnOf<(...a: unknown[]) => Promise<UngroupResult>>(posting as never, 'ungroupEntry', '@poly/posting')(tx, w.e, entryId, body));
export const pairBankLines = (lines: unknown[], rows: unknown[]): Map<string, number> | null =>
  fnOf<(l: unknown[], r: unknown[]) => Map<string, number> | null>(ledger as never, 'pairBankLines', '@poly/ledger')(lines, rows);
export const ungroupRoute = (w: World, u: User | null, entryId: string, body: unknown): Promise<Answer> =>
  api('POST', `/api/v1/entities/${w.e}/journal-entries/${entryId}/ungroup`, { handle: u?.handle, body });

// ------------------------------------------------------------------ fixtures
export type RowSpec = { amount: string; payee?: string; date?: string; providerAccount?: string };
export type Grouped = { entry: string; drafts: string[]; rows: Raw[] };
const centsOf = (a: string): number => Math.round(Number(a) * 100);
export const money = (c: number): string => `${c < 0 ? '-' : ''}${Math.floor(Math.abs(c) / 100)}.${String(Math.abs(c) % 100).padStart(2, '0')}`;

/**
 * A grouped imported entry over `specs` (each a bank row of the world's checking account unless `providerAccount` is given), its bank lines in
 * row order with memo = cleaned(payee) unless `memos` plants one, then one manager line on `offset` for the negated sum (none when `offset` is
 * null and the bank lines balance, a transfer). Every draft links the entry.
 */
export async function grouped(w: World, specs: RowSpec[], o: { memos?: (string | null)[]; offset?: string | null; bankAccounts?: string[] } = {}): Promise<Grouped> {
  const rows = specs.map((s, i) => raw(w, { amount: s.amount, payee: s.payee ?? `QA Payee ${i + 1}`, date: s.date ?? '2026-01-12', ...(s.providerAccount ? { providerAccount: s.providerAccount } : {}) }));
  const total = rows.reduce((n, r) => n + centsOf(r.amount), 0);
  const offset = o.offset === undefined ? w.expenses : o.offset;
  return asUser(w.manager, async (q, tx) => {
    const drafts: string[] = [];
    for (const r of rows) drafts.push(await handDraft(q, w, r));
    const bank = rows.map((r, i) => {
      const memo = o.memos && o.memos[i] !== undefined ? o.memos[i] : cleaned(specs[i]!.payee ?? `QA Payee ${i + 1}`);
      return { accountId: o.bankAccounts?.[i] ?? w.cash, currency: 'USD', nativeAmount: r.amount, baseAmount: r.amount, ...(memo === null ? {} : { memo }) };
    });
    const lines = offset === null ? bank : [...bank, { accountId: offset, currency: 'USD', nativeAmount: money(-total), baseAmount: money(-total) }];
    const made = await postEntry(tx, { entityId: w.e, postingDate: rows[0]!.date, description: 'grouped by qa', sourceRef: 'import', lines });
    for (const d of drafts) await q(`UPDATE public.draft SET entry_id = $1 WHERE id = $2`, [made.id, d]);
    return { entry: made.id, drafts, rows };
  });
}

/** A grouped entry posted through the product (POST …/drafts/post), one manager line on Groceries for the negated sum. */
export async function groupedViaPost(w: World, specs: RowSpec[]): Promise<Grouped> {
  const rows = specs.map((s, i) => raw(w, { amount: s.amount, payee: s.payee ?? `QA Payee ${i + 1}`, date: s.date ?? '2026-01-12' }));
  const total = rows.reduce((n, r) => n + centsOf(r.amount), 0);
  const line = total < 0 ? debit(w.expenses, money(-total)) : credit(w.expenses, money(total));
  const a = await post(w, w.manager, { rows: rows.map((r) => rowRef(r)), lines: [line] });
  expect(a.body?.status, a.text).toBe('posted');
  const entry = draftOf(w.db, rows[0]!.id)!.entryId!;
  return { entry, drafts: rows.map((r) => draftOf(w.db, r.id)!.id), rows };
}

// ------------------------------------------------------------------ raw writers (one statement per table, as the ledger writes)
/** V: the reversal of E, its lines negated (writeReversal's form). */
export async function reverseRaw(q: Q, E: string): Promise<string> {
  const v = (await q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, reverses_entry_id, source_ref)
    SELECT entity_id, posting_date, 'qa reversal', id, NULL FROM public.journal_entry WHERE id = $1 RETURNING id`, [E]))[0].id as string;
  await q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount, fx_rate, memo)
    SELECT $2::uuid, entity_id, line_no, account_id, currency, -native_amount, -base_amount, fx_rate, memo FROM public.journal_line WHERE entry_id = $1`, [E, v]);
  return v;
}
/** A successor header of E (import, replaces E, dated as E), no lines. */
export async function successorRaw(q: Q, E: string, marker: string | null = 'import'): Promise<string> {
  return (await q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, replaces_entry_id, source_ref)
    SELECT entity_id, posting_date, 'qa successor', id, $2 FROM public.journal_entry WHERE id = $1 RETURNING id`, [E, marker]))[0].id as string;
}
/** R's lines: E's bank lines of `rawIds` (paired by draft order: the i-th bank line of E is the i-th row), then one balancing line on `offset`. */
export async function successorLines(q: Q, w: World, E: Grouped, R: string, rowIdx: number[], offset = w.suspense): Promise<void> {
  const bank = (await q(`SELECT l.account_id, l.currency, l.native_amount::text AS native, l.base_amount::text AS base, l.fx_rate, l.memo
    FROM public.journal_line l JOIN public.ledger_account a ON a.id = l.account_id WHERE l.entry_id = $1 AND a.custodial_account_id IS NOT NULL ORDER BY l.line_no`, [E.entry]));
  const mine = rowIdx.map((i) => bank[i]);
  let n = 0;
  for (const [i, l] of mine.entries()) {
    await q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount, fx_rate, memo) VALUES ($1, $2, $3, $4, $5, $6::numeric, $7::numeric, $8, $9)`,
      [R, w.e, i + 1, l.account_id, l.currency, l.native, l.base, l.fx_rate, l.memo]);
    n += centsOf(l.native);
  }
  await q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, $3, $4, 'USD', $5::numeric, $5::numeric)`, [R, w.e, mine.length + 1, offset, money(-n)]);
}
/** SELECT app.route_import_drafts(successor, drafts) as the caller. */
export const route = async (q: Q, successor: string, drafts: (string | null)[] | null): Promise<number> =>
  Number((await q(`SELECT app.route_import_drafts($1::uuid, $2::uuid[]) AS n`, [successor, drafts]))[0].n);

/** The refusal of `p` as {code, message} (fails if it resolves). */
export async function refusalOf(p: Promise<unknown>): Promise<{ code: string; message: string }> {
  try { await p; } catch (e: any) { const x = e?.code ? e : (e?.cause ?? e); return { code: String(x.code ?? ''), message: String(x.message ?? e) }; }
  throw new Error('expected a refusal, but the statement succeeded');
}

// ------------------------------------------------------------------ reads (superuser)
export const entryOfDraft = (db: string, draft: string): string => one(db, `SELECT coalesce(entry_id::text, '') FROM public.draft WHERE id = '${draft}'`);
export const draftsOn = (db: string, entry: string): string[] => rowsOf(db, `SELECT id FROM public.draft WHERE entry_id = '${entry}' ORDER BY id`).map((r) => r[0]!);
/** Bank lines as [account_id, currency, native, base, fx_rate, memo] in line order. */
export const bankOf = (db: string, entry: string): string[][] =>
  rowsOf(db, `SELECT l.account_id, l.currency, l.native_amount::text, l.base_amount::text, coalesce(l.fx_rate::text, ''), coalesce(l.memo, '<null>')
    FROM public.journal_line l JOIN public.ledger_account a ON a.id = l.account_id WHERE l.entry_id = '${entry}' AND a.custodial_account_id IS NOT NULL ORDER BY l.line_no`);
export const managerOf = (db: string, entry: string): string[][] =>
  rowsOf(db, `SELECT l.account_id, l.currency, l.native_amount::text, l.base_amount::text, coalesce(l.memo, '<null>')
    FROM public.journal_line l JOIN public.ledger_account a ON a.id = l.account_id WHERE l.entry_id = '${entry}' AND a.custodial_account_id IS NULL ORDER BY l.line_no`);
/** Live balance per custodial ledger account: the sum of lines on entries that are neither reversed nor reversals. */
export const liveBank = (db: string, e: string): string[][] =>
  rowsOf(db, `SELECT a.id, sum(l.native_amount)::text FROM public.journal_line l JOIN public.ledger_account a ON a.id = l.account_id
    JOIN public.journal_entry j ON j.id = l.entry_id
    WHERE l.entity_id = '${e}' AND a.custodial_account_id IS NOT NULL AND j.reverses_entry_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.journal_entry v WHERE v.reverses_entry_id = j.id) GROUP BY a.id ORDER BY a.id`);
/** All lines per custodial account, reversals included (the reconciled balance a statement checks). */
export const bookBank = (db: string, e: string): string[][] =>
  rowsOf(db, `SELECT a.id, sum(l.native_amount)::text FROM public.journal_line l JOIN public.ledger_account a ON a.id = l.account_id
    WHERE l.entity_id = '${e}' AND a.custodial_account_id IS NOT NULL GROUP BY a.id ORDER BY a.id`);
export const headerOf = (db: string, id: string): { sourceRef: string; replaces: string; reverses: string; date: string; description: string } => {
  const x = rowsOf(db, `SELECT coalesce(source_ref, ''), coalesce(replaces_entry_id::text, ''), coalesce(reverses_entry_id::text, ''), posting_date::text, description FROM public.journal_entry WHERE id = '${id}'`)[0]!;
  return { sourceRef: x[0]!, replaces: x[1]!, reverses: x[2]!, date: x[3]!, description: x[4]! };
};
export const rawState = (db: string, ids: string[]): string[][] =>
  rowsOf(db, `SELECT id, status, encode(dedup_hash, 'hex'), amount::text, coalesce(payee, ''), coalesce(memo, ''), provider_account_id FROM public.raw_transaction WHERE id IN ('${ids.join("','")}') ORDER BY id`);
export const draftState = (db: string, ids: string[]): string[][] =>
  rowsOf(db, `SELECT id, version::text, actor_kind, actor_id::text, coalesce(memo, ''), updated_at::text, raw_transaction_id FROM public.draft WHERE id IN ('${ids.join("','")}') ORDER BY id`);
