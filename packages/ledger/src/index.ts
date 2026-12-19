// The ledger package (ARCH §3.2; POLY-107 ruling §2.2). Every function runs on the caller's transaction (from withSession): this package opens no
// connection and sets nothing. Identity, role, numbering and balance come from the database's rules; the checks here repeat them only so that
// a caller gets a clear message before a statement is sent. Amounts are decimal strings, summed as scaled bigints, never as floats.
import { sql, type Tx } from '@poly/db';
import { LedgerInputError } from './errors.ts';
import { checkDate, checkId, checkText, insertEntry, insertLines, writeReversal, type EntryInput, type PostedEntry } from './entry-sql.ts';

export const name = '@poly/ledger';

export { journalRefusalGate, LedgerForbidden, LedgerInputError, LedgerRefused, type JournalRefusal, type LedgerInputCode } from './errors.ts';
export { head, type ChainHead } from './chain.ts';
export type { ExportHeader, RecheckBody, RecheckCode, RecheckResult, LastExport, ExportCard, ExportCounts, ExportPageData } from './export-types.ts';
export { EXPORT_CONTENT_TYPE } from './export-types.ts';
export * from './custodial.ts';
export { adjustmentMatches, openingsBefore, heldInfo, type AdjustmentMatch, type OpeningBefore, type HeldInfo } from './review-reads.ts';
export { createAndMapProviderAccount, mapProviderAccount, type MappedProviderAccount, moveFeedStart, feedPreview, heldRows, type HeldRow } from './feeds.ts';
// Named, not `export *`: createAccountAt stays inside the package (POLY-209 T5).
export { GROUP_KEYS, chartTree, cleanAccountName, createAccount, renameAccount, editAccount, setAccountInactive, removeAccount, type GroupKey, type CreateAccountInput, type EditAccountInput } from './chart.ts';
// POLY-212 §6: Move account (the preview, the move, the picker's hint) and its shapes.
export { moveAccountPreview, moveAccount, moveTargets } from './chart.ts';
export { RESERVED_EQUITY_NAMES, isReservedEquityName, reservedNameKey } from './chart-types.ts';
export { MOVE_MAX_ACCOUNTS, MOVE_REASONS, MOVE_REFUSALS, type MoveDone, type MoveReason, type MoveTargets, type MoveEnd, type MovePreview, type MoveRefusal, type MoveRow, type NatureClass } from './chart-types.ts';
export * from './reads.ts';
export { netWorth, netWorthSeries, balanceSheet, accountGroups, liabilityAccounts, recentHandEntries, rowSeries, lastFed, type RowSeries, type FeedState, type RecentHandEntry, type LiabilityAccount, type NetWorthAt, type NetWorthPair, type SeriesRange, type SeriesPoint, type SheetGroup, type BalanceSheet, type GroupAccount, type NatureGroup } from './dashboard.ts';

export type { Decimal } from './errors.ts';
export { formatJournalId, type EntryInput, type EntryMarker, type LineInput, type PostedEntry } from './entry-sql.ts';
// Named, not `export *`: policyRefusal stays inside the package (ruling line 523; the export list is pinned).
export { MANUAL_MAX_LINES, postManualEntry, postOpeningBalance, correctManualEntry, postAdjustment } from './manual.ts';
export type { AdjustmentInput, AdjustmentFields, DuplicateCandidate, CorrectBody, ManualCorrected, ManualLine, ManualPosted, PostBody, EntryAccount, EntrySide, EntryTakes, ManualEntryInput, OpeningInput } from './manual.ts';
export { correctImportEntry, type ImportCorrectBody } from './import-correct.ts';
export { ungroupImportEntry, type ImportUngroupBody, type ImportUngrouped } from './import-ungroup.ts';
export { combineImportEntries, type ImportCombineBody, type ImportCombined } from './import-combine.ts';
export { pairBankLines, type PairLine, type PairRow } from './pair.ts';
// POLY-209 ruling §2, §4: the chooser's reads, the copy and its cap.
export { chartTemplates, templateRows, copySources, copyPreview, copyChart } from './chart-copy.ts';
export { COPY_ROW_CAP, COPY_ROW_REASONS, type ChartPreview, type ChartPreviewRow, type ChartTemplateOption, type CopyRowReason, type CopySource } from './chart-types.ts';
// POLY-206: the General Ledger reads (register, journal list, one entry) and the chart's period constant. chartBalances stays inside (chartTree reaches it).
export { CATEGORY_PERIOD, accountRegister, journalEntries, ledgerEntry } from './gl-reads.ts';
export { LEDGER_PAGE_SIZES, LEDGER_MAX_PAGE, JOURNAL_SORTS, type AccountRegister, type RegisterRow, type RegisterQuery, type JournalList, type JournalRow, type JournalQuery, type JournalSort, type LedgerEntry, type LedgerTrailEntry, type EntryLeg, type LedgerEntryStatus, type LedgerPostedBy, type LedgerPageSize } from './chart-types.ts';
export { duplicateCandidates, entryAccounts, manualEntries, manualEntryCount, correctionOf, entryTrails, bankLinesOf, type BankLine, type ManualEntry, type ManualEntryLine, type TrailEntry, type TrailSuccessor } from './manual-reads.ts';
// POLY-225 ruling §6: header search's accounts, posted and Journal ID statements, each with the bound membership array (SC1).
export { searchAccounts, searchPosted, searchJournal, type SearchMatch, type SearchAccountHit, type SearchPostedHit, type SearchJournalHit, type Found } from './search.ts';
import type { Decimal } from './errors.ts';

/** The fixed bounds, each named in the review and given a case at its edge. */
const MAX_LINES = 500;
const AMOUNT = /^-?\d{1,16}(\.\d{1,4})?$/;
const FX_RATE = /^\d{1,10}(\.\d{1,10})?$/;
const SCALE = 4;
function scaled(amount: unknown, what: string): bigint {
  if (typeof amount !== 'string' || !AMOUNT.test(amount)) throw new LedgerInputError('bad_amount', `${what} is not a decimal with at most 16 integer digits and 4 decimals`);
  const neg = amount.startsWith('-');
  const [int = '0', frac = ''] = (neg ? amount.slice(1) : amount).split('.');
  const v = BigInt(int + frac.padEnd(SCALE, '0'));
  return neg ? -v : v;
}

/** Everything the package can refuse without the database, in one place and before anything is sent. */
function validate(e: Pick<EntryInput, 'postingDate' | 'description' | 'lines'>): void {
  if (e.lines.length > MAX_LINES) throw new LedgerInputError('too_many_lines', `an entry has at most ${MAX_LINES} lines`);
  if (e.lines.length < 2) throw new LedgerInputError('too_few_lines', 'an entry has at least two lines');
  checkDate(e.postingDate);
  checkText(e.description);
  let sum = 0n;
  for (const l of e.lines) {
    if (l.memo !== undefined) checkText(l.memo);
    scaled(l.nativeAmount, 'nativeAmount');
    sum += scaled(l.baseAmount, 'baseAmount');
    if (l.fxRate !== undefined && (typeof l.fxRate !== 'string' || !FX_RATE.test(l.fxRate))) throw new LedgerInputError('bad_amount', 'fxRate is not a decimal with at most 10 decimals');
  }
  if (sum !== 0n) throw new LedgerInputError('unbalanced', 'the base amounts of an entry sum to zero');
}

/** Post one balanced entry. The database numbers it, stamps the actor and checks the balance again at commit. */
export async function postEntry(tx: Tx, e: EntryInput): Promise<PostedEntry> {
  checkId(e.entityId);
  validate(e);
  const entry = await insertEntry(tx, e, {});
  await insertLines(tx, e.entityId, entry.id, e.lines);
  return entry;
}

/**
 * Post several entries in one transaction. Entities are taken in ascending entity_id order, whatever the input order, so two transactions
 * posting to the same entities in opposite orders cannot deadlock on the counters (X4). Every entry is checked before any is sent; results
 * come back in input order.
 */
export async function postEntries(tx: Tx, es: EntryInput[]): Promise<PostedEntry[]> {
  for (const e of es) {
    checkId(e.entityId);
    validate(e);
  }
  // Postgres orders a uuid by its bytes, which is lower-case hex order: compare the lower-cased text, so every caller takes the locks in one order.
  const key = (i: number) => es[i]!.entityId.toLowerCase();
  const order = es.map((_, i) => i).sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : a - b));
  const out: PostedEntry[] = new Array(es.length);
  for (const i of order) out[i] = await postEntry(tx, es[i]!);
  return out;
}

/**
 * "Correct entry": a reversal (the original's lines negated, dated as the original) and then, unless `replacement` is null, a replacement
 * dated as the caller says. Both are written in the caller's transaction; the reversal takes number n+1 and the replacement n+2. A reversal
 * cannot be corrected, and an entry is reversed once; the database's unique key on reverses_entry_id backs the second rule under concurrency.
 */
export async function correctEntry(
  tx: Tx,
  originalId: string,
  replacement: Omit<EntryInput, 'entityId'> | null,
): Promise<{ reversal: PostedEntry; replacement: PostedEntry | null }> {
  const found = await tx.execute<{ entity_id: string; posting_date: string; journal_number: string; reverses_entry_id: string | null; reversed: boolean }>(sql`
    SELECT e.entity_id, e.posting_date::text, e.journal_number::text, e.reverses_entry_id,
           EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.reverses_entry_id = e.id) AS reversed
    FROM public.journal_entry e WHERE e.id = ${originalId}::uuid`);
  const original = found.rows[0];
  if (!original) throw new Error(`journal entry ${originalId} not found`);
  if (original.reverses_entry_id !== null) throw new LedgerInputError('is_reversal', 'a reversal cannot be corrected');
  if (original.reversed) throw new LedgerInputError('already_corrected', 'this entry has already been reversed');
  if (replacement) validate(replacement);

  const reversal = await writeReversal(tx, { id: originalId, entityId: original.entity_id, postingDate: original.posting_date, journalNumber: original.journal_number });

  if (!replacement) return { reversal, replacement: null };
  const entry = await insertEntry(tx, { ...replacement, entityId: original.entity_id }, { replaces: originalId });
  await insertLines(tx, original.entity_id, entry.id, replacement.lines);
  return { reversal, replacement: entry };
}

/** Per-account sum of base_amount for entries dated on or before `asOf`, summed in SQL. */
export async function balances(tx: Tx, entityId: string, asOf: string): Promise<{ accountId: string; balance: Decimal }[]> {
  checkDate(asOf);
  const res = await tx.execute<{ account_id: string; balance: string }>(sql`
    SELECT l.account_id, sum(l.base_amount)::text AS balance
    FROM public.journal_line l JOIN public.journal_entry e ON e.id = l.entry_id
    WHERE l.entity_id = ${entityId}::uuid AND e.posting_date <= ${asOf}::date
    GROUP BY l.account_id ORDER BY l.account_id`);
  return res.rows.map((r) => ({ accountId: r.account_id, balance: r.balance }));
}
export { exportTables, type ExportTable } from './export-tables.ts';
export { buildExport, completeExport, lastExport, exportPage, recheckExport, ExportRefused, ExportDeadline, type BuiltExport, type BuildOptions, type ExportRefusalCode } from './export.ts';
