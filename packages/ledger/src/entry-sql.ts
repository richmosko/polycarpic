// The entry and line writes and the input helpers shared by index.ts (postEntry, correctEntry) and manual.ts (POLY-211), apart from both so that
// neither imports the other. Not part of the package's public surface except what index.ts re-exports.
import { sql, type Tx } from '@poly/db';
import { LedgerInputError, type Decimal } from './errors.ts';

export interface LineInput {
  accountId: string;
  currency: string;
  nativeAmount: Decimal;
  baseAmount: Decimal;
  fxRate?: string;
  memo?: string;
}
/** POLY-216 SC8: every entry that is not a reversal carries one of these; the database refuses any other (journal_entry_marked). */
export type EntryMarker = 'import' | 'manual' | 'opening' | 'adjustment';
export interface EntryInput {
  entityId: string;
  /** YYYY-MM-DD */
  postingDate: string;
  description: string;
  sourceRef: EntryMarker;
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

/** POLY-191 D31: control and bidirectional-control characters. The database refuses them too, on the same two columns. */
export const TEXT_CONTROLS = /[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/u;
export const checkText = (t: string): void => {
  if (TEXT_CONTROLS.test(t)) throw new LedgerInputError('bad_text', 'description and memo take no control or bidirectional characters');
};
export const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/** 'JE-000214': six digits minimum, more when needed. The number is text, so no float ever touches it. */
export function formatJournalId(n: string): string {
  return `JE-${n.padStart(6, '0')}`;
}

export function checkId(id: unknown): void {
  if (typeof id !== 'string' || !UUID.test(id)) throw new LedgerInputError('bad_id', 'entityId is not a uuid');
}

export function checkDate(d: unknown): string {
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new LedgerInputError('bad_date', 'a date is YYYY-MM-DD');
  const t = new Date(`${d}T00:00:00Z`);
  if (Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== d) throw new LedgerInputError('bad_date', `${d} is not a calendar date`);
  return d;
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

/** A reversal alone is unmarked (`sourceRef: null`, written by writeReversal); everything else names its marker. */
export type EntryHead = Omit<EntryInput, 'lines' | 'sourceRef'> & { sourceRef: EntryMarker | null };
export async function insertEntry(tx: Tx, e: EntryHead, link: { reverses?: string; replaces?: string }): Promise<PostedEntry> {
  const res = await tx.execute<EntryRow>(sql`
    INSERT INTO public.journal_entry (entity_id, posting_date, description, reverses_entry_id, replaces_entry_id, source_ref)
    VALUES (${e.entityId}::uuid, ${e.postingDate}::date, ${e.description}, ${link.reverses ?? null}::uuid, ${link.replaces ?? null}::uuid, ${e.sourceRef})
    RETURNING id, entity_id, journal_number::text, posting_date::text, actor_kind, actor_id, reverses_entry_id, replaces_entry_id`);
  return posted(res.rows[0]!);
}

export async function insertLines(tx: Tx, entityId: string, entryId: string, lines: LineInput[]): Promise<void> {
  const values = lines.map(
    (l, i) =>
      sql`(${entryId}::uuid, ${entityId}::uuid, ${i + 1}, ${l.accountId}::uuid, ${l.currency}, ${l.nativeAmount}::numeric, ${l.baseAmount}::numeric, ${l.fxRate ?? null}::numeric, ${l.memo ?? null})`,
  );
  await tx.execute(sql`
    INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount, fx_rate, memo)
    VALUES ${sql.join(values, sql`, `)}`);
}

/** The reversal of an original: its lines negated, dated as the original, described `Reversal of JE-…` (POLY-211 A7). Numbered n+1 when it is the next write. */
export async function writeReversal(
  tx: Tx,
  original: { id: string; entityId: string; postingDate: string; journalNumber: string },
): Promise<PostedEntry> {
  const reversal = await insertEntry(
    tx,
    { entityId: original.entityId, postingDate: original.postingDate, description: `Reversal of ${formatJournalId(original.journalNumber)}`, sourceRef: null },
    { reverses: original.id },
  );
  await tx.execute(sql`
    INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount, fx_rate, memo)
    SELECT ${reversal.id}::uuid, l.entity_id, l.line_no, l.account_id, l.currency, -l.native_amount, -l.base_amount, l.fx_rate, l.memo
    FROM public.journal_line l WHERE l.entry_id = ${original.id}::uuid`);
  return reversal;
}
