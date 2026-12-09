// The ledger package (ARCH §3.2; POLY-107 ruling §2.2). Every function runs on the caller's transaction (from withSession): this package opens no
// connection and sets nothing. Identity, role, numbering and balance come from the database's rules; the checks here repeat them only so that
// a caller gets a clear message before a statement is sent. Amounts are decimal strings, summed as scaled bigints, never as floats.
import { sql, type Tx } from '@poly/db';
import { LedgerInputError } from './errors.ts';

export const name = '@poly/ledger';

export { journalRefusalGate, LedgerInputError, LedgerRefused, type JournalRefusal, type LedgerInputCode } from './errors.ts';
export { head, type ChainHead } from './chain.ts';
export type { ExportHeader, RecheckBody, RecheckCode, RecheckResult, LastExport, ExportCard, ExportCounts, ExportPageData } from './export-types.ts';
export { EXPORT_CONTENT_TYPE } from './export-types.ts';
export * from './custodial.ts';
export * from './reads.ts';

export type { Decimal } from './errors.ts';
import type { Decimal } from './errors.ts';

export interface LineInput {
  accountId: string;
  currency: string;
  nativeAmount: Decimal;
  baseAmount: Decimal;
  fxRate?: string;
  memo?: string;
}
export interface EntryInput {
  entityId: string;
  /** YYYY-MM-DD */
  postingDate: string;
  description: string;
  sourceRef?: string;
  lines: LineInput[];
}
export interface PostedEntry {
  id: string;
  entityId: string;
  /** bigint as text */
  journalNumber: string;
  postingDate: string;
  actorKind: 'user' | 'rule' | 'system';
  actorId: string;
  reversesEntryId: string | null;
  replacesEntryId: string | null;
}

/** The fixed bounds, each named in the review and given a case at its edge. */
const MAX_LINES = 500;
const AMOUNT = /^-?\d{1,16}(\.\d{1,4})?$/;
const FX_RATE = /^\d{1,10}(\.\d{1,10})?$/;
const SCALE = 4;
/** POLY-191 D31: control and bidirectional-control characters. The database refuses them too, on the same two columns. */
const TEXT_CONTROLS = /[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/u;
const checkText = (t: string): void => {
  if (TEXT_CONTROLS.test(t)) throw new LedgerInputError('bad_text', 'description and memo take no control or bidirectional characters');
};
const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/** 'JE-000214': six digits minimum, more when needed. The number is text, so no float ever touches it. */
export function formatJournalId(n: string): string {
  return `JE-${n.padStart(6, '0')}`;
}

function scaled(amount: unknown, what: string): bigint {
  if (typeof amount !== 'string' || !AMOUNT.test(amount)) throw new LedgerInputError('bad_amount', `${what} is not a decimal with at most 16 integer digits and 4 decimals`);
  const neg = amount.startsWith('-');
  const [int = '0', frac = ''] = (neg ? amount.slice(1) : amount).split('.');
  const v = BigInt(int + frac.padEnd(SCALE, '0'));
  return neg ? -v : v;
}

function checkId(id: unknown): void {
  if (typeof id !== 'string' || !UUID.test(id)) throw new LedgerInputError('bad_id', 'entityId is not a uuid');
}

function checkDate(d: unknown): string {
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new LedgerInputError('bad_date', 'a date is YYYY-MM-DD');
  const t = new Date(`${d}T00:00:00Z`);
  if (Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== d) throw new LedgerInputError('bad_date', `${d} is not a calendar date`);
  return d;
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

type EntryRow = {
  id: string;
  entity_id: string;
  journal_number: string;
  posting_date: string;
  actor_kind: PostedEntry['actorKind'];
  actor_id: string;
  reverses_entry_id: string | null;
  replaces_entry_id: string | null;
};
const posted = (r: EntryRow): PostedEntry => ({
  id: r.id,
  entityId: r.entity_id,
  journalNumber: r.journal_number,
  postingDate: r.posting_date,
  actorKind: r.actor_kind,
  actorId: r.actor_id,
  reversesEntryId: r.reverses_entry_id,
  replacesEntryId: r.replaces_entry_id,
});

async function insertEntry(tx: Tx, e: Omit<EntryInput, 'lines'>, link: { reverses?: string; replaces?: string }): Promise<PostedEntry> {
  const res = await tx.execute<EntryRow>(sql`
    INSERT INTO public.journal_entry (entity_id, posting_date, description, reverses_entry_id, replaces_entry_id, source_ref)
    VALUES (${e.entityId}::uuid, ${e.postingDate}::date, ${e.description}, ${link.reverses ?? null}::uuid, ${link.replaces ?? null}::uuid, ${e.sourceRef ?? null})
    RETURNING id, entity_id, journal_number::text, posting_date::text, actor_kind, actor_id, reverses_entry_id, replaces_entry_id`);
  return posted(res.rows[0]!);
}

async function insertLines(tx: Tx, entityId: string, entryId: string, lines: LineInput[]): Promise<void> {
  const values = lines.map(
    (l, i) =>
      sql`(${entryId}::uuid, ${entityId}::uuid, ${i + 1}, ${l.accountId}::uuid, ${l.currency}, ${l.nativeAmount}::numeric, ${l.baseAmount}::numeric, ${l.fxRate ?? null}::numeric, ${l.memo ?? null})`,
  );
  await tx.execute(sql`
    INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount, fx_rate, memo)
    VALUES ${sql.join(values, sql`, `)}`);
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
  const found = await tx.execute<{ entity_id: string; posting_date: string; description: string; reverses_entry_id: string | null; reversed: boolean }>(sql`
    SELECT e.entity_id, e.posting_date::text, e.description, e.reverses_entry_id,
           EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.reverses_entry_id = e.id) AS reversed
    FROM public.journal_entry e WHERE e.id = ${originalId}::uuid`);
  const original = found.rows[0];
  if (!original) throw new Error(`journal entry ${originalId} not found`);
  if (original.reverses_entry_id !== null) throw new LedgerInputError('is_reversal', 'a reversal cannot be corrected');
  if (original.reversed) throw new LedgerInputError('already_corrected', 'this entry has already been reversed');
  if (replacement) validate(replacement);

  const reversal = await insertEntry(
    tx,
    { entityId: original.entity_id, postingDate: original.posting_date, description: `Reversal of ${originalId}` },
    { reverses: originalId },
  );
  await tx.execute(sql`
    INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount, fx_rate, memo)
    SELECT ${reversal.id}::uuid, l.entity_id, l.line_no, l.account_id, l.currency, -l.native_amount, -l.base_amount, l.fx_rate, l.memo
    FROM public.journal_line l WHERE l.entry_id = ${originalId}::uuid`);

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
export { exportTables, entityTables, EXCLUDED_TABLES, NEVER_EXPORT, type ExportTable } from './export-tables.ts';
export { buildExport, completeExport, lastExport, exportCounts, exportCard, exportPage, recheckExport, ExportRefused, ExportDeadline, HEADER_MAX_BYTES, CHUNK_BYTES, type BuiltExport, type BuildOptions, type ExportRefusalCode } from './export.ts';
