// The two review-side reads over journal rows (POLY-216 R10, R8), computed on read as the caller. They live here because journal SQL belongs in
// @poly/ledger (POLY-108 U5); @poly/posting calls them to decorate the For review rows.
import { sql, type Tx } from '@poly/db';

export interface AdjustmentMatch { entryId: string; journalNumber: string; date: string; amount: string }
export interface OpeningBefore { journalNumber: string; date: string }

/** R10, from the review side: per raw row, the nearest live adjustment on its custodial account with the same signed amount within a day. Read as the caller. */
export async function adjustmentMatches(tx: Tx, entityId: string, rawIds: readonly string[]): Promise<Map<string, AdjustmentMatch>> {
  const out = new Map<string, AdjustmentMatch>();
  if (rawIds.length === 0) return out;
  const res = await tx.execute<{ raw: string; id: string; journal_number: string; date: string; amount: string }>(sql`
    SELECT DISTINCT ON (r.id) r.id AS raw, e.id, e.journal_number::text, e.posting_date::text AS date, round(l.native_amount, 2)::text AS amount
      FROM public.raw_transaction r
      JOIN public.provider_account p ON p.entity_id = ${entityId}::uuid AND p.id = r.provider_account_id
      JOIN public.ledger_account a ON a.entity_id = ${entityId}::uuid AND a.custodial_account_id = p.custodial_account_id
      JOIN public.journal_line l ON l.entity_id = ${entityId}::uuid AND l.account_id = a.id
      JOIN public.journal_entry e ON e.entity_id = ${entityId}::uuid AND e.id = l.entry_id
     WHERE r.entity_id = ${entityId}::uuid AND r.id IN (${sql.join(rawIds.map((id) => sql`${id}::uuid`), sql`, `)})
       AND e.source_ref = 'adjustment' AND e.reverses_entry_id IS NULL AND l.native_amount = r.amount
       AND abs(e.posting_date - r.posted_date) <= 1
       AND NOT EXISTS (SELECT 1 FROM public.journal_entry x WHERE x.entity_id = ${entityId}::uuid AND x.reverses_entry_id = e.id)
     ORDER BY r.id, abs(e.posting_date - r.posted_date), e.journal_number DESC`);
  for (const m of res.rows) out.set(m.raw, { entryId: m.id, journalNumber: m.journal_number, date: m.date, amount: m.amount });
  return out;
}

/** R8, from the review side: per raw row, the live opening balance on its custodial account's locked account dated on or after the row (the import would be refused). */
export async function openingsBefore(tx: Tx, entityId: string, rawIds: readonly string[]): Promise<Map<string, OpeningBefore>> {
  const out = new Map<string, OpeningBefore>();
  if (rawIds.length === 0) return out;
  const res = await tx.execute<{ raw: string; journal_number: string; date: string }>(sql`
    SELECT DISTINCT ON (r.id) r.id AS raw, o.journal_number::text, o.posting_date::text AS date
      FROM public.raw_transaction r
      JOIN public.provider_account p ON p.entity_id = ${entityId}::uuid AND p.id = r.provider_account_id
      JOIN public.ledger_account a ON a.entity_id = ${entityId}::uuid AND a.custodial_account_id = p.custodial_account_id
      JOIN public.journal_line l ON l.entity_id = ${entityId}::uuid AND l.account_id = a.id
      JOIN public.journal_entry o ON o.entity_id = ${entityId}::uuid AND o.id = l.entry_id
     WHERE r.entity_id = ${entityId}::uuid AND r.id IN (${sql.join(rawIds.map((id) => sql`${id}::uuid`), sql`, `)})
       AND o.source_ref = 'opening' AND o.reverses_entry_id IS NULL AND r.posted_date <= o.posting_date
       AND NOT EXISTS (SELECT 1 FROM public.journal_entry x WHERE x.entity_id = ${entityId}::uuid AND x.reverses_entry_id = o.id)
     ORDER BY r.id, o.posting_date DESC, o.journal_number DESC`);
  for (const m of res.rows) out.set(m.raw, { journalNumber: m.journal_number, date: m.date });
  return out;
}

export type HeldInfo = { feedStart: string } | { feedEnd: string };

/**
 * POLY-220 V1, from the review side: per raw row mapped to a custodial account whose date no current range covers, why it is held. `feedStart` is the next
 * range's start after the row's date; `feedEnd` is the end of the range just before it, when no later range exists. A covered or unmapped row has no entry.
 */
export async function heldInfo(tx: Tx, entityId: string, rawIds: readonly string[]): Promise<Map<string, HeldInfo>> {
  const out = new Map<string, HeldInfo>();
  if (rawIds.length === 0) return out;
  const res = await tx.execute<{ raw: string; next_start: string | null; prev_end: string | null }>(sql`
    SELECT r.id AS raw,
           (SELECT min(f.starts_on)::text FROM public.custodial_feed_current f WHERE f.entity_id = ${entityId}::uuid AND f.custodial_account_id = p.custodial_account_id AND f.starts_on > r.posted_date) AS next_start,
           (SELECT max(f.ends_on)::text FROM public.custodial_feed_current f WHERE f.entity_id = ${entityId}::uuid AND f.custodial_account_id = p.custodial_account_id AND f.ends_on <= r.posted_date) AS prev_end
      FROM public.raw_transaction r
      JOIN public.provider_account p ON p.entity_id = ${entityId}::uuid AND p.id = r.provider_account_id AND p.custodial_account_id IS NOT NULL
     WHERE r.entity_id = ${entityId}::uuid AND r.id IN (${sql.join(rawIds.map((id) => sql`${id}::uuid`), sql`, `)})
       AND app.feed_start_at(r.entity_id, p.custodial_account_id, r.posted_date) IS NULL`);
  for (const m of res.rows) {
    if (m.next_start !== null) out.set(m.raw, { feedStart: m.next_start });
    else if (m.prev_end !== null) out.set(m.raw, { feedEnd: m.prev_end });
  }
  return out;
}
