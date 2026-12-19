// The two review-side reads over journal rows (POLY-216 R10, R8), computed on read as the caller. They live here because journal SQL belongs in
// @poly/ledger (POLY-108 U5); @poly/posting calls them to decorate the For review rows.
import { sql, type Tx } from '@poly/db';
import { lockedLegAccounts } from './reads.ts';

export interface AdjustmentMatch { entryId: string; journalNumber: string; date: string; amount: string }
export interface OpeningBefore { journalNumber: string; date: string }

/** R10, from the review side: per raw row, the nearest live adjustment on its custodial account with the same signed amount within a day. Read as the caller. */
export async function adjustmentMatches(tx: Tx, entityId: string, rawIds: readonly string[]): Promise<Map<string, AdjustmentMatch>> {
  const out = new Map<string, AdjustmentMatch>();
  if (rawIds.length === 0) return out;
  const res = await tx.execute<{ raw: string; id: string; journal_number: string; date: string; amount: string }>(sql`
    -- POLY-238: the rows asked about, and the entity's live entries of the kind, each read once; matched in memory, never re-read per row.
    WITH rr AS MATERIALIZED (
      SELECT r.id, r.amount, r.posted_date, a.id AS account_id
        FROM public.raw_transaction r
        JOIN public.provider_account p ON p.entity_id = ${entityId}::uuid AND p.id = r.provider_account_id
        JOIN public.ledger_account a ON a.entity_id = ${entityId}::uuid AND a.custodial_account_id = p.custodial_account_id
       WHERE r.entity_id = ${entityId}::uuid AND r.id IN (${sql.join(rawIds.map((id) => sql`${id}::uuid`), sql`, `)})),
    j AS MATERIALIZED (
      SELECT e.id, e.journal_number, e.posting_date, l.account_id, l.native_amount
        FROM public.journal_entry e
        CROSS JOIN LATERAL (SELECT l.account_id, l.native_amount FROM public.journal_line l WHERE l.entity_id = ${entityId}::uuid AND l.entry_id = e.id OFFSET 0) l
       WHERE e.entity_id = ${entityId}::uuid AND e.source_ref = 'adjustment' AND e.reverses_entry_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM public.journal_entry x WHERE x.entity_id = ${entityId}::uuid AND x.reverses_entry_id = e.id OFFSET 0))
    SELECT DISTINCT ON (rr.id) rr.id AS raw, j.id, j.journal_number::text, j.posting_date::text AS date, round(j.native_amount, 2)::text AS amount
      FROM rr JOIN j ON j.account_id = rr.account_id AND j.native_amount = rr.amount AND abs(j.posting_date - rr.posted_date) <= 1
     ORDER BY rr.id, abs(j.posting_date - rr.posted_date), j.journal_number DESC`);
  for (const m of res.rows) out.set(m.raw, { entryId: m.id, journalNumber: m.journal_number, date: m.date, amount: m.amount });
  return out;
}

/** R8, from the review side: per raw row, the live opening balance on its custodial account's locked account dated on or after the row (the import would be refused). */
export async function openingsBefore(tx: Tx, entityId: string, rawIds: readonly string[]): Promise<Map<string, OpeningBefore>> {
  const out = new Map<string, OpeningBefore>();
  if (rawIds.length === 0) return out;
  const res = await tx.execute<{ raw: string; journal_number: string; date: string }>(sql`
    -- POLY-238: the rows asked about, and the entity's live entries of the kind, each read once; matched in memory, never re-read per row.
    WITH rr AS MATERIALIZED (
      SELECT r.id, r.amount, r.posted_date, a.id AS account_id
        FROM public.raw_transaction r
        JOIN public.provider_account p ON p.entity_id = ${entityId}::uuid AND p.id = r.provider_account_id
        JOIN public.ledger_account a ON a.entity_id = ${entityId}::uuid AND a.custodial_account_id = p.custodial_account_id
       WHERE r.entity_id = ${entityId}::uuid AND r.id IN (${sql.join(rawIds.map((id) => sql`${id}::uuid`), sql`, `)})),
    j AS MATERIALIZED (
      SELECT o.id, o.journal_number, o.posting_date, l.account_id, l.native_amount
        FROM public.journal_entry o
        CROSS JOIN LATERAL (SELECT l.account_id, l.native_amount FROM public.journal_line l WHERE l.entity_id = ${entityId}::uuid AND l.entry_id = o.id OFFSET 0) l
       WHERE o.entity_id = ${entityId}::uuid AND o.source_ref = 'opening' AND o.reverses_entry_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM public.journal_entry x WHERE x.entity_id = ${entityId}::uuid AND x.reverses_entry_id = o.id OFFSET 0))
    SELECT DISTINCT ON (rr.id) rr.id AS raw, j.journal_number::text, j.posting_date::text AS date
      FROM rr JOIN j ON j.account_id = rr.account_id AND rr.posted_date <= j.posting_date
     ORDER BY rr.id, j.posting_date DESC, j.journal_number DESC`);
  for (const m of res.rows) out.set(m.raw, { journalNumber: m.journal_number, date: m.date });
  return out;
}

export type HeldInfo = { feedStart: string } | { feedEnd: string } | { noRange: true };

/**
 * POLY-220 V1, from the review side: per raw row mapped to a custodial account whose date no current range covers, why it is held. `feedStart` is the next
 * range's start after the row's date; `feedEnd` is the end of the range just before it, when no later range exists; `noRange` when an account G5 would pass (it has its
 * bank leg) has no current range at all (POLY-221 C7), so neither date. A covered or unmapped row has no entry.
 */
export async function heldInfo(tx: Tx, entityId: string, rawIds: readonly string[]): Promise<Map<string, HeldInfo>> {
  const out = new Map<string, HeldInfo>();
  if (rawIds.length === 0) return out;
  const res = await tx.execute<{ raw: string; custodial: string; next_start: string | null; prev_end: string | null }>(sql`
    SELECT r.id AS raw, p.custodial_account_id AS custodial,
           (SELECT min(f.starts_on)::text FROM public.custodial_feed_current f WHERE f.entity_id = ${entityId}::uuid AND f.custodial_account_id = p.custodial_account_id AND f.starts_on > r.posted_date) AS next_start,
           (SELECT max(f.ends_on)::text FROM public.custodial_feed_current f WHERE f.entity_id = ${entityId}::uuid AND f.custodial_account_id = p.custodial_account_id AND f.ends_on <= r.posted_date) AS prev_end
      FROM public.raw_transaction r
      JOIN public.provider_account p ON p.entity_id = ${entityId}::uuid AND p.id = r.provider_account_id AND p.custodial_account_id IS NOT NULL
     WHERE r.entity_id = ${entityId}::uuid AND r.id IN (${sql.join(rawIds.map((id) => sql`${id}::uuid`), sql`, `)})
       AND app.feed_start_at(r.entity_id, p.custodial_account_id, r.posted_date) IS NULL`);
  // POLY-221 C7: no range at all holds a row only when G5 would pass it, so G5 keeps precedence: the account has the bank leg G5 reads (the same
  // lockedLegAccounts). A crypto wallet, a tax authority or a card with no single liability account has none and meets G5's own refusal instead.
  const bare = [...new Set(res.rows.filter((m) => m.next_start === null && m.prev_end === null).map((m) => m.custodial))];
  const legs = await lockedLegAccounts(tx, entityId, bare);
  for (const m of res.rows) {
    if (m.next_start !== null) out.set(m.raw, { feedStart: m.next_start });
    else if (m.prev_end !== null) out.set(m.raw, { feedEnd: m.prev_end });
    else if (legs.get(m.custodial)) out.set(m.raw, { noRange: true });
  }
  return out;
}
