// The reads of journal entries by hand (POLY-211 ruling §2.2). Each runs on the caller's transaction as `poly_app`, under row-level security,
// and filters `entity_id` itself (SC10); none is a definer. The journal-SQL lint keeps journal tables inside this package, reads included.
import { sql, type Tx } from '@poly/db';
import type { Decimal } from './errors.ts';
import { UUID } from './entry-sql.ts';
import type { AccountClass, DuplicateCandidate, EntryAccount, EntrySide, EntryTakes } from './chart-types.ts';

// POLY-216 seam (qa, test seam commit): signature only; backend-lead builds the body (ruling §4, R10).
export async function duplicateCandidates(
  _tx: Tx, _entityId: string, _custodialAccountId: string, _q: { date: string; direction: 'increase' | 'decrease'; amount: string },
): Promise<DuplicateCandidate[]> {
  throw new Error('POLY-216: duplicateCandidates is not built');
}

/**
 * Every non-root account of the entity, in number order, with its class and whether a hand line may name it (`takes`, ruling §2.2). The order
 * of the answer: custodial, then inactive, then securities, then `yes` on the postable predicate, else `kept`.
 */
export async function entryAccounts(tx: Tx, entityId: string): Promise<EntryAccount[]> {
  const res = await tx.execute<{ id: string; number: string; name: string; path: string; class: AccountClass; normalSide: EntrySide; takes: EntryTakes }>(sql`
    WITH RECURSIVE tree AS (
      SELECT a.id, a.number, a.name, a.name::text AS path, a.class, a.normal_side, a.nature_class, a.custodial_account_id, a.tax_tag, a.parent_id, a.system_key, a.inactive_at
        FROM public.ledger_account a WHERE a.entity_id = ${entityId}::uuid AND a.parent_id IS NULL
      UNION ALL
      SELECT c.id, c.number, c.name, tree.path || ' › ' || c.name, c.class, c.normal_side, c.nature_class, c.custodial_account_id, c.tax_tag, c.parent_id, c.system_key, c.inactive_at
        FROM public.ledger_account c JOIN tree ON c.parent_id = tree.id
       WHERE c.entity_id = ${entityId}::uuid
    )
    SELECT id, number, name, path, class, normal_side AS "normalSide",
           CASE WHEN custodial_account_id IS NOT NULL THEN 'custodial'
                WHEN inactive_at IS NOT NULL THEN 'inactive'
                WHEN nature_class IN ('fixed_income', 'marketable') THEN 'securities'
                WHEN parent_id IS NOT NULL
                 AND ((class IN ('income', 'expense') AND system_key IS NULL AND tax_tag IS NOT NULL)
                   OR (class IN ('asset', 'liability', 'equity') AND (system_key IS NULL OR system_key = 'suspense'))) THEN 'yes'
                ELSE 'kept' END AS takes
      FROM tree WHERE parent_id IS NOT NULL
     ORDER BY number COLLATE "C"`);
  return res.rows;
}

export interface ManualEntryLine {
  accountId: string;
  side: EntrySide;
  amount: Decimal;
  memo: string | null;
  path: string;
  number: string;
  /** The account's stored normal side, read from the column (POLY-211 Addendum 2). */
  normalSide: EntrySide;
  /** The account is inactive now (read time), not when the line posted. */
  inactive: boolean;
}
export interface TrailEntry {
  journalNumber: string;
  role: 'original' | 'reversal';
  postingDate: string;
  actorId: string;
  /** ISO 8601, UTC. */
  postedAt: string;
  lines: ManualEntryLine[];
}
export interface ManualEntry {
  entryId: string;
  journalNumber: string;
  postingDate: string;
  description: string;
  source: 'entry' | 'opening';
  /** The sum of the debits, two decimals. */
  amount: Decimal;
  currency: string;
  actorId: string;
  postedAt: string;
  lines: ManualEntryLine[];
  /** Each replaced original and its reversal, newest correction first; empty for an entry never corrected. */
  trail: TrailEntry[];
}

const LIVE = (entityId: string) => sql`
  e.entity_id = ${entityId}::uuid AND e.source_ref IN ('manual', 'opening') AND e.reverses_entry_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id)`;

const list = (ids: readonly string[]) => sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `);
const ISO = (col: string) => sql.raw(`to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`);

type EntryCols = { id: string; journal_number: string; posting_date: string; description: string; source_ref: string; actor_id: string; posted_at: string; replaces_entry_id: string | null };

/**
 * The live hand entries (marked `manual` or `opening`, not a reversal, not reversed), newest posting date first, then highest journal number: at
 * most `limit` rows, plus the entry `focus` names when it is a live hand entry of this entity (anything else adds nothing).
 */
export async function manualEntries(tx: Tx, entityId: string, o: { limit: number; focus?: string | undefined }): Promise<ManualEntry[]> {
  const top = await tx.execute<{ id: string }>(sql`
    SELECT e.id FROM public.journal_entry e WHERE ${LIVE(entityId)}
     ORDER BY e.posting_date DESC, e.journal_number DESC LIMIT ${o.limit}`);
  const ids = new Set(top.rows.map((r) => r.id));
  if (o.focus !== undefined && UUID.test(o.focus)) {
    const f = await tx.execute<{ id: string }>(sql`SELECT e.id FROM public.journal_entry e WHERE ${LIVE(entityId)} AND e.id = ${o.focus}::uuid`);
    for (const r of f.rows) ids.add(r.id);
  }
  if (ids.size === 0) return [];
  const live = [...ids];

  const main = await tx.execute<EntryCols>(sql`
    SELECT e.id, e.journal_number::text, e.posting_date::text, e.description, e.source_ref, e.actor_id, ${ISO('e.created_at')} AS posted_at, e.replaces_entry_id
      FROM public.journal_entry e WHERE e.entity_id = ${entityId}::uuid AND e.id IN (${list(live)})`);

  // The chain of replaced originals behind each live entry, walked up through replaces_entry_id, each with the reversal that points at it.
  const chain = await tx.execute<EntryCols & { head: string; depth: number; role: 'original' | 'reversal' }>(sql`
    WITH RECURSIVE up(head, id, depth) AS (
      SELECT e.id, e.replaces_entry_id, 1 FROM public.journal_entry e WHERE e.entity_id = ${entityId}::uuid AND e.id IN (${list(live)}) AND e.replaces_entry_id IS NOT NULL
      UNION ALL
      SELECT up.head, o.replaces_entry_id, up.depth + 1 FROM up JOIN public.journal_entry o ON o.entity_id = ${entityId}::uuid AND o.id = up.id
       WHERE o.replaces_entry_id IS NOT NULL AND up.depth < 100
    )
    SELECT up.head, up.depth, 'original' AS role, o.id, o.journal_number::text, o.posting_date::text, o.description, o.source_ref, o.actor_id,
           ${ISO('o.created_at')} AS posted_at, o.replaces_entry_id
      FROM up JOIN public.journal_entry o ON o.entity_id = ${entityId}::uuid AND o.id = up.id
    UNION ALL
    SELECT up.head, up.depth, 'reversal', r.id, r.journal_number::text, r.posting_date::text, r.description, r.source_ref, r.actor_id,
           ${ISO('r.created_at')}, r.replaces_entry_id
      FROM up JOIN public.journal_entry r ON r.entity_id = ${entityId}::uuid AND r.reverses_entry_id = up.id`);

  const all = [...new Set([...live, ...chain.rows.map((r) => r.id)])];
  const lines = await tx.execute<{ entry_id: string; line_no: number; account_id: string; currency: string; side: EntrySide; amount: string; memo: string | null; path: string; number: string; normal_side: EntrySide; inactive: boolean }>(sql`
    WITH RECURSIVE tree AS (
      SELECT a.id, a.number, a.name::text AS path, a.parent_id, a.normal_side, a.inactive_at FROM public.ledger_account a WHERE a.entity_id = ${entityId}::uuid AND a.parent_id IS NULL
      UNION ALL
      SELECT c.id, c.number, tree.path || ' › ' || c.name, c.parent_id, c.normal_side, c.inactive_at FROM public.ledger_account c JOIN tree ON c.parent_id = tree.id WHERE c.entity_id = ${entityId}::uuid
    )
    SELECT l.entry_id, l.line_no, l.account_id, l.currency, CASE WHEN l.native_amount > 0 THEN 'debit' ELSE 'credit' END AS side,
           round(abs(l.native_amount), 2)::text AS amount, l.memo, tree.path, tree.number, tree.normal_side, tree.inactive_at IS NOT NULL AS inactive
      FROM public.journal_line l JOIN tree ON tree.id = l.account_id
     WHERE l.entity_id = ${entityId}::uuid AND l.entry_id IN (${list(all)})
     ORDER BY l.entry_id, l.line_no`);
  const byEntry = new Map<string, { currency: string; lines: ManualEntryLine[] }>();
  for (const l of lines.rows) {
    const slot = byEntry.get(l.entry_id) ?? { currency: l.currency, lines: [] };
    slot.lines.push({ accountId: l.account_id, side: l.side, amount: l.amount, memo: l.memo, path: l.path, number: l.number, normalSide: l.normal_side, inactive: l.inactive });
    byEntry.set(l.entry_id, slot);
  }
  const linesOf = (id: string): ManualEntryLine[] => byEntry.get(id)?.lines ?? [];

  const rows = main.rows.map((m): ManualEntry => {
    const own = linesOf(m.id);
    const cents = own.filter((l) => l.side === 'debit').reduce((n, l) => n + BigInt(l.amount.replace('.', '')), 0n);
    const trail = chain.rows
      .filter((c) => c.head === m.id)
      .sort((a, b) => a.depth - b.depth || (a.role === b.role ? 0 : a.role === 'reversal' ? -1 : 1))
      .map((c): TrailEntry => ({ journalNumber: c.journal_number, role: c.role, postingDate: c.posting_date, actorId: c.actor_id, postedAt: c.posted_at, lines: linesOf(c.id) }));
    const digits = cents.toString().padStart(3, '0');
    return {
      entryId: m.id,
      journalNumber: m.journal_number,
      postingDate: m.posting_date,
      description: m.description,
      source: m.source_ref === 'opening' ? 'opening' : 'entry',
      amount: `${digits.slice(0, -2)}.${digits.slice(-2)}`,
      currency: byEntry.get(m.id)?.currency ?? 'USD',
      actorId: m.actor_id,
      postedAt: m.posted_at,
      lines: own,
      trail,
    };
  });
  return rows.sort((a, b) => (a.postingDate === b.postingDate ? Number(BigInt(b.journalNumber) - BigInt(a.journalNumber)) : a.postingDate < b.postingDate ? 1 : -1));
}

/** How many live hand entries the entity has (the Posted tab's count). */
export async function manualEntryCount(tx: Tx, entityId: string): Promise<number> {
  const res = await tx.execute<{ n: string }>(sql`SELECT count(*)::text AS n FROM public.journal_entry e WHERE ${LIVE(entityId)}`);
  return Number(res.rows[0]?.n ?? '0');
}

/** The reversal of an entry, for the `already_corrected` answer: who wrote it and when. Null when nothing is visible (the route then answers the bare code). */
export async function correctionOf(tx: Tx, entityId: string, entryId: string): Promise<{ actorId: string; postedAt: string } | null> {
  if (!UUID.test(entityId) || !UUID.test(entryId)) return null;
  const res = await tx.execute<{ actor_id: string; posted_at: string }>(sql`
    SELECT r.actor_id, ${ISO('r.created_at')} AS posted_at FROM public.journal_entry r
     WHERE r.entity_id = ${entityId}::uuid AND r.reverses_entry_id = ${entryId}::uuid`);
  const r = res.rows[0];
  return r ? { actorId: r.actor_id, postedAt: r.posted_at } : null;
}

/** The live opening entry on each account of the entity: account id to the entry's id and number. */
export async function liveOpenings(tx: Tx, entityId: string): Promise<Map<string, { entryId: string; journalNumber: string }>> {
  const res = await tx.execute<{ account_id: string; id: string; journal_number: string }>(sql`
    SELECT l.account_id, e.id, e.journal_number::text FROM public.journal_entry e JOIN public.journal_line l ON l.entry_id = e.id
     WHERE ${LIVE(entityId)} AND e.source_ref = 'opening'`);
  return new Map(res.rows.map((r) => [r.account_id, { entryId: r.id, journalNumber: r.journal_number }]));
}
