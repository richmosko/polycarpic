// The reads of journal entries by hand (POLY-211 ruling §2.2). Each runs on the caller's transaction as `poly_app`, under row-level security,
// and filters `entity_id` itself (SC10); none is a definer. The journal-SQL lint keeps journal tables inside this package, reads included.
import { sql, type Tx } from '@poly/db';
import { LedgerForbidden, LedgerInputError, LedgerRefused, type Decimal } from './errors.ts';
import { checkDate, UUID } from './entry-sql.ts';
import { MANUAL_AMOUNT } from './chart-types.ts';
import type { AccountClass, DuplicateCandidate, EntryAccount, EntrySide, EntryTakes } from './chart-types.ts';

/**
 * The possible-duplicate read of Adjust balance (POLY-216 ruling R10): bank rows of the custodial account with the same signed amount on its locked
 * account, dated within a day of the adjustment, For review (`unposted`) or Posted. Advice only, never a control. Runs as the caller under row-level
 * security (no definer), so it shows only rows the caller already reads. Nearest date first, For review first on a tie, at most 3.
 */
export async function duplicateCandidates(
  tx: Tx, entityId: string, custodialAccountId: string, q: { date: string; direction: 'increase' | 'decrease'; amount: string },
): Promise<DuplicateCandidate[]> {
  // Who may ask: a manager of the entity (a viewer is 403, anyone else and any custodial account that is not the entity's is the one 404).
  if (typeof entityId !== 'string' || !UUID.test(entityId) || typeof custodialAccountId !== 'string' || !UUID.test(custodialAccountId)) throw new LedgerRefused();
  const who = await tx.execute<{ member: boolean; manager: boolean; known: boolean }>(sql`
    SELECT coalesce(app.has_role(${entityId}::uuid, 'viewer'), false) AS member, coalesce(app.has_role(${entityId}::uuid, 'manager'), false) AS manager,
           EXISTS (SELECT 1 FROM public.custodial_account c WHERE c.entity_id = ${entityId}::uuid AND c.id = ${custodialAccountId}::uuid) AS known`);
  const w = who.rows[0]!;
  if (!w.member) throw new LedgerRefused();
  if (!w.manager) throw new LedgerForbidden();
  if (!w.known) throw new LedgerRefused();
  checkDate(q.date);
  if (typeof q.amount !== 'string' || !MANUAL_AMOUNT.test(q.amount) || Number(q.amount) <= 0) throw new LedgerInputError('bad_amount', 'an amount is dollars and cents above zero');
  if (q.direction !== 'increase' && q.direction !== 'decrease') throw new LedgerInputError('bad_amount', 'an adjustment increases or decreases the balance');
  const res = await tx.execute<{ id: string; date: string; payee: string; amount: string; status: string; entry_id: string | null; journal_number: string | null }>(sql`
    WITH locked AS (
      SELECT a.normal_side FROM public.ledger_account a JOIN public.custodial_account c ON c.entity_id = a.entity_id AND c.id = a.custodial_account_id
       WHERE a.entity_id = ${entityId}::uuid AND a.custodial_account_id = ${custodialAccountId}::uuid
         AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))
    ), want AS (
      -- The signed amount of the adjustment's line on the locked account: an increase lies on the stored normal side (debit is positive).
      SELECT CASE WHEN (${q.direction}::text = 'increase') = (l.normal_side = 'debit') THEN ${q.amount}::numeric ELSE -(${q.amount}::numeric) END AS amount
        FROM locked l
    )
    SELECT r.id, r.posted_date::text AS date, r.payee, round(r.amount, 2)::text AS amount, r.status, d.entry_id, e.journal_number::text AS journal_number
      FROM public.raw_transaction r
      JOIN public.provider_account p ON p.entity_id = r.entity_id AND p.id = r.provider_account_id
      JOIN want w ON r.amount = w.amount
      LEFT JOIN public.draft d ON d.entity_id = r.entity_id AND d.raw_transaction_id = r.id AND d.entry_id IS NOT NULL
      LEFT JOIN public.journal_entry e ON e.entity_id = d.entity_id AND e.id = d.entry_id
     WHERE r.entity_id = ${entityId}::uuid AND p.custodial_account_id = ${custodialAccountId}::uuid AND r.status IN ('unposted', 'posted')
       AND r.posted_date BETWEEN (${q.date}::date - 1) AND (${q.date}::date + 1)
     ORDER BY abs(r.posted_date - ${q.date}::date), CASE WHEN r.status = 'unposted' THEN 0 ELSE 1 END, r.id
     LIMIT 3`);
  return res.rows.map((r) => ({
    rawTransactionId: r.id,
    date: r.date,
    payee: r.payee,
    amount: r.amount,
    status: r.status === 'posted' ? 'posted' : 'review',
    entryId: r.status === 'posted' ? r.entry_id : null,
    journalNumber: r.status === 'posted' ? r.journal_number : null,
  }));
}

/**
 * Every non-root account of the entity, in number order, with its class and whether a hand line may name it (`takes`, ruling §2.2). The order
 * of the answer: custodial, then inactive, then securities, then `yes` on the postable predicate, else `kept`.
 */
export async function entryAccounts(tx: Tx, entityId: string): Promise<EntryAccount[]> {
  const res = await tx.execute<EntryAccount & Record<string, unknown>>(sql`
    WITH RECURSIVE tree AS (
      SELECT a.id, a.number, a.name, a.name::text AS path, a.class, a.normal_side, a.contra, a.nature_class, a.custodial_account_id, a.tax_tag, a.parent_id, a.system_key, a.inactive_at,
             a.number AS group_number, a.name AS group_name, 0 AS depth
        FROM public.ledger_account a WHERE a.entity_id = ${entityId}::uuid
        -- POLY-243 K9: paths start at the four other roots and at the three groups under Expenses; Expenses is on no path.
        AND ((a.parent_id IS NULL AND a.system_key IS DISTINCT FROM 'expenses')
          OR a.parent_id IN (SELECT x.id FROM public.ledger_account x WHERE x.entity_id = ${entityId}::uuid AND x.system_key = 'expenses' AND x.parent_id IS NULL))
      UNION ALL
      SELECT c.id, c.number, c.name, tree.path || ' › ' || c.name, c.class, c.normal_side, c.contra, c.nature_class, c.custodial_account_id, c.tax_tag, c.parent_id, c.system_key, c.inactive_at,
             tree.group_number, tree.group_name, tree.depth + 1
        FROM public.ledger_account c JOIN tree ON c.parent_id = tree.id
       WHERE c.entity_id = ${entityId}::uuid
    )
    SELECT tree.id, tree.number, tree.name, tree.path, tree.class, tree.normal_side AS "normalSide", tree.contra, tree.system_key AS "systemKey",
           tree.group_number AS "groupNumber", tree.group_name AS "groupName", tree.depth, tree.parent_id AS "parentId",
           (locked.is_locked AND tree.inactive_at IS NULL) AS "lockedAccount",
           -- POLY-220 H1: an active locked account takes a hand entry on a day no feed covers; the dialog reads its ranges to mark the days.
           CASE WHEN locked.is_locked AND tree.inactive_at IS NULL THEN 'yes'
                WHEN custodial_account_id IS NOT NULL THEN 'custodial'
                WHEN inactive_at IS NOT NULL THEN 'inactive'
                WHEN nature_class IN ('fixed_income', 'marketable') THEN 'securities'
                WHEN depth > 0
                 AND ((class IN ('income', 'expense') AND system_key IS NULL AND tax_tag IS NOT NULL)
                   OR (class IN ('asset', 'liability', 'equity') AND (system_key IS NULL OR system_key = 'suspense'))) THEN 'yes'
                ELSE 'kept' END AS takes,
           CASE WHEN locked.is_locked AND tree.inactive_at IS NULL
                THEN coalesce((SELECT jsonb_agg(jsonb_build_object('start', f.starts_on::text, 'end', f.ends_on::text) ORDER BY f.starts_on)
                                 FROM public.custodial_feed_current f WHERE f.entity_id = ${entityId}::uuid AND f.custodial_account_id = tree.custodial_account_id), '[]'::jsonb)
                ELSE '[]'::jsonb END AS "feedRanges"
      FROM tree
      LEFT JOIN public.custodial_account kc ON kc.entity_id = ${entityId}::uuid AND kc.id = tree.custodial_account_id
      CROSS JOIN LATERAL (SELECT coalesce((kc.account_type = 'credit_card' AND tree.class = 'liability')
                                        OR (kc.account_type IN ('checking', 'savings', 'brokerage') AND tree.nature_class = 'cash'), false) AS is_locked) locked
     WHERE tree.depth > 0
     ORDER BY tree.number COLLATE "C"`);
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
  /** POLY-215 Addendum 2 §6: the account's class and contra flag, stored, so no reader infers the class from the side. */
  class: AccountClass;
  contra: boolean;
  /** The account is inactive now (read time), not when the line posted. */
  inactive: boolean;
  /** POLY-206 (C13, seceng Q-S1): the account's tax treatment, for every reader, a viewer included; null when it has none. */
  taxTag: string | null;
}
/** A successor of a replaced original (POLY-222 §3.5): its id, number and one raw transaction it holds (null on a hand entry). No actor. */
export interface TrailSuccessor {
  entryId: string;
  journalNumber: string;
  rawTransactionId: string | null;
}
export interface TrailEntry {
  journalNumber: string;
  role: 'original' | 'reversal';
  /** 1 for an immediate original of the live entry or its reversal; one more per step up (POLY-223 §3.3). */
  depth: number;
  postingDate: string;
  actorId: string;
  /** ISO 8601, UTC. */
  postedAt: string;
  lines: ManualEntryLine[];
  /** On an `original`: every entry that replaces or combines it, by journal number (two or more after an ungroup). Empty on a reversal. */
  replacedBy: TrailSuccessor[];
}
export interface LinkedCustodial {
  id: string;
  name: string;
  institution: string;
  last4: string | null;
  accountType: 'checking' | 'savings' | 'brokerage' | 'credit_card';
}
export interface ManualEntry {
  entryId: string;
  journalNumber: string;
  postingDate: string;
  description: string;
  source: 'entry' | 'opening' | 'adjustment';
  /** An adjustment, or an opening balance on a locked account: the custodial account it sets or adjusts, and its line on the locked account signed (debit positive); null otherwise. */
  custodial: LinkedCustodial | null;
  signedAmount: Decimal | null;
  /** The sum of the debits, two decimals. */
  amount: Decimal;
  currency: string;
  actorId: string;
  postedAt: string;
  lines: ManualEntryLine[];
  /** Each replaced original and its reversal, newest correction first; empty for an entry never corrected. */
  trail: TrailEntry[];
}

/**
 * A live hand entry of `entityId`: marked manual, opening or adjustment, not a reversal and not reversed. dashboard.ts shares it. It carries
 * the entity filter on `e` itself, so no caller can use it without one (POLY-244, seceng F2 on POLY-238). Callers still write
 * `e.entity_id = ${entityId}::uuid` in their own text too (POLY-238: every read carries the page's filter where it is read); the planner
 * folds the two equal constants into one index condition.
 */
export const LIVE = (entityId: string) => sql`
  e.entity_id = ${entityId}::uuid
  AND e.source_ref IN ('manual', 'opening', 'adjustment') AND e.reverses_entry_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = ${entityId}::uuid AND r.reverses_entry_id = e.id OFFSET 0)`;

const list = (ids: readonly string[]) => sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `);
const ISO = (col: string) => sql.raw(`to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`);

type EntryCols = { id: string; journal_number: string; posting_date: string; description: string; source_ref: string; actor_id: string; posted_at: string; replaces_entry_id: string | null };

/**
 * The live hand entries (marked `manual`, `opening` or `adjustment`, not a reversal, not reversed), newest posting date first, then highest journal number: at
 * most `limit` rows, plus the entry `focus` names when it is a live hand entry of this entity (anything else adds nothing).
 */
export async function manualEntries(tx: Tx, entityId: string, o: { limit: number; focus?: string | undefined }): Promise<ManualEntry[]> {
  const top = await tx.execute<{ id: string }>(sql`
    SELECT e.id FROM public.journal_entry e WHERE e.entity_id = ${entityId}::uuid AND ${LIVE(entityId)}
     ORDER BY e.posting_date DESC, e.journal_number DESC LIMIT ${o.limit}`);
  const ids = new Set(top.rows.map((r) => r.id));
  if (o.focus !== undefined && UUID.test(o.focus)) {
    const f = await tx.execute<{ id: string }>(sql`SELECT e.id FROM public.journal_entry e WHERE e.entity_id = ${entityId}::uuid AND ${LIVE(entityId)} AND e.id = ${o.focus}::uuid`);
    for (const r of f.rows) ids.add(r.id);
  }
  if (ids.size === 0) return [];
  const live = [...ids];

  const main = await tx.execute<EntryCols>(sql`
    SELECT e.id, e.journal_number::text, e.posting_date::text, e.description, e.source_ref, e.actor_id, ${ISO('e.created_at')} AS posted_at, e.replaces_entry_id
      FROM public.journal_entry e WHERE e.entity_id = ${entityId}::uuid AND e.id IN (${list(live)})`);

  const byEntry = await linesFor(tx, entityId, live);
  const trails = await entryTrails(tx, entityId, live);
  const custodial = await linkedLegs(tx, entityId, main.rows);
  const linesOf = (id: string): ManualEntryLine[] => byEntry.get(id)?.lines ?? [];

  const rows = main.rows.map((m): ManualEntry => {
    const own = linesOf(m.id);
    const cents = own.filter((l) => l.side === 'debit').reduce((n, l) => n + BigInt(l.amount.replace('.', '')), 0n);
    const trail = trails.get(m.id) ?? [];
    const digits = cents.toString().padStart(3, '0');
    return {
      entryId: m.id,
      journalNumber: m.journal_number,
      postingDate: m.posting_date,
      description: m.description,
      source: m.source_ref === 'opening' ? 'opening' : m.source_ref === 'adjustment' ? 'adjustment' : 'entry',
      custodial: custodial.get(m.id)?.custodial ?? null,
      signedAmount: custodial.get(m.id)?.signed ?? null,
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

/**
 * An adjustment's or an opening's custodial account and the signed amount of its line on the locked account (the one line of a custodial
 * account's locked kind), by entry id. Other entries are not read. Posted (manualEntries) and header search (POLY-225) share it.
 */
export async function linkedLegs(tx: Tx, entityId: string, entries: readonly { id: string; source_ref: string | null }[]): Promise<Map<string, { custodial: LinkedCustodial; signed: string }>> {
  const adj = entries.filter((m) => m.source_ref === 'adjustment' || m.source_ref === 'opening').map((m) => m.id);
  const custodial = new Map<string, { custodial: LinkedCustodial; signed: string }>();
  if (adj.length === 0) return custodial;
  const cr = await tx.execute<{ entry_id: string; id: string; name: string; institution: string; last4: string | null; account_type: LinkedCustodial['accountType']; signed: string }>(sql`
    SELECT l.entry_id, c.id, c.name, c.institution, c.number_mask AS last4, c.account_type, l.native_amount::text AS signed
      FROM public.journal_line l
      JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
      JOIN public.custodial_account c ON c.entity_id = a.entity_id AND c.id = a.custodial_account_id
     WHERE l.entity_id = ${entityId}::uuid AND l.entry_id IN (${list(adj)})
       AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))`);
  for (const r of cr.rows) custodial.set(r.entry_id, { custodial: { id: r.id, name: r.name, institution: r.institution, last4: r.last4, accountType: r.account_type }, signed: r.signed });
  return custodial;
}

/** Each entry's lines in line order, with the account's path, number, stored normal side and whether it is inactive now. */
async function linesFor(tx: Tx, entityId: string, ids: readonly string[]): Promise<Map<string, { currency: string; lines: ManualEntryLine[] }>> {
  const byEntry = new Map<string, { currency: string; lines: ManualEntryLine[] }>();
  if (ids.length === 0) return byEntry;
  const lines = await tx.execute<{ entry_id: string; line_no: number; account_id: string; currency: string; side: EntrySide; amount: string; memo: string | null; path: string; number: string; normal_side: EntrySide; class: AccountClass; contra: boolean; inactive: boolean; tax_tag: string | null }>(sql`
    WITH RECURSIVE tree AS (
      SELECT a.id, a.number, a.name::text AS path, a.parent_id, a.normal_side, a.class, a.contra, a.inactive_at, a.tax_tag FROM public.ledger_account a WHERE a.entity_id = ${entityId}::uuid
        -- POLY-243 K9: paths start at the four other roots and at the three groups under Expenses; Expenses is on no path.
        AND ((a.parent_id IS NULL AND a.system_key IS DISTINCT FROM 'expenses')
          OR a.parent_id IN (SELECT x.id FROM public.ledger_account x WHERE x.entity_id = ${entityId}::uuid AND x.system_key = 'expenses' AND x.parent_id IS NULL))
      UNION ALL
      SELECT c.id, c.number, tree.path || ' › ' || c.name, c.parent_id, c.normal_side, c.class, c.contra, c.inactive_at, c.tax_tag FROM public.ledger_account c JOIN tree ON c.parent_id = tree.id WHERE c.entity_id = ${entityId}::uuid
    )
    SELECT l.entry_id, l.line_no, l.account_id, l.currency, CASE WHEN l.native_amount > 0 THEN 'debit' ELSE 'credit' END AS side,
           round(abs(l.native_amount), 2)::text AS amount, l.memo, tree.path, tree.number, tree.normal_side, tree.class, tree.contra, tree.inactive_at IS NOT NULL AS inactive, tree.tax_tag
      FROM public.journal_line l JOIN tree ON tree.id = l.account_id
     WHERE l.entity_id = ${entityId}::uuid AND l.entry_id IN (${list(ids)})
     ORDER BY l.entry_id, l.line_no`);
  for (const l of lines.rows) {
    const slot = byEntry.get(l.entry_id) ?? { currency: l.currency, lines: [] };
    slot.lines.push({ accountId: l.account_id, side: l.side, amount: l.amount, memo: l.memo, path: l.path, number: l.number, normalSide: l.normal_side, class: l.class, contra: l.contra, inactive: l.inactive, taxTag: l.tax_tag });
    byEntry.set(l.entry_id, slot);
  }
  return byEntry;
}

/**
 * The trail behind each live entry given (POLY-211 §2.2; POLY-219 §5; POLY-223 §3.3, A3.2): every original, walked up through replaces_entry_id
 * and the link rows of a combined entry (journal_entry_original), once per head at its least depth, each with the reversal that points at it. Sorted by depth, then the journal number of the
 * original a row belongs to (a reversal belongs to the entry it reverses), the reversal first. An entry never corrected maps to an empty list.
 * Read as the caller under row-level security; every read is on the path's entity.
 */
export async function entryTrails(tx: Tx, entityId: string, liveIds: readonly string[]): Promise<Map<string, TrailEntry[]>> {
  const out = new Map<string, TrailEntry[]>(liveIds.map((id) => [id, []]));
  if (liveIds.length === 0) return out;
  const parents = (child: ReturnType<typeof sql>) => sql`
    SELECT p.replaces_entry_id AS parent FROM public.journal_entry p WHERE p.entity_id = ${entityId}::uuid AND p.id = ${child} AND p.replaces_entry_id IS NOT NULL
    UNION ALL
    SELECT x.original_id FROM public.journal_entry_original x WHERE x.entity_id = ${entityId}::uuid AND x.entry_id = ${child}`;
  const chain = await tx.execute<EntryCols & { head: string; depth: number; role: 'original' | 'reversal'; owner_number: string; successors: TrailSuccessor[] | null }>(sql`
    WITH RECURSIVE up(head, id, depth) AS (
      SELECT e.id, p.parent, 1 FROM public.journal_entry e CROSS JOIN LATERAL (${parents(sql`e.id`)}) AS p
       WHERE e.entity_id = ${entityId}::uuid AND e.id IN (${list(liveIds)})
      UNION
      SELECT up.head, p.parent, up.depth + 1 FROM up CROSS JOIN LATERAL (${parents(sql`up.id`)}) AS p
       WHERE up.depth < 100
    ),
    -- A3.2: the walk is over a DAG (an ungroup then a combine reaches one ancestor by two paths); each ancestor once per head, at its least depth.
    kept AS (
      SELECT DISTINCT ON (up.head, up.id) up.head, up.id, up.depth FROM up ORDER BY up.head, up.id, up.depth
    )
    SELECT up.head, up.depth, 'original' AS role, o.journal_number::text AS owner_number, o.id, o.journal_number::text, o.posting_date::text, o.description,
           o.source_ref, o.actor_id, ${ISO('o.created_at')} AS posted_at, o.replaces_entry_id,
           (SELECT json_agg(json_build_object('entryId', s.id, 'journalNumber', s.journal_number::text,
                     'rawTransactionId', (SELECT min(d.raw_transaction_id::text) FROM public.draft d WHERE d.entity_id = ${entityId}::uuid AND d.entry_id = s.id))
                     ORDER BY s.journal_number)
              FROM public.journal_entry s
             WHERE s.entity_id = ${entityId}::uuid
               AND (s.replaces_entry_id = o.id
                    OR EXISTS (SELECT 1 FROM public.journal_entry_original o2 WHERE o2.entity_id = ${entityId}::uuid AND o2.entry_id = s.id AND o2.original_id = o.id))) AS successors
      FROM kept up JOIN public.journal_entry o ON o.entity_id = ${entityId}::uuid AND o.id = up.id
    UNION ALL
    SELECT up.head, up.depth, 'reversal', o.journal_number::text, r.id, r.journal_number::text, r.posting_date::text, r.description, r.source_ref, r.actor_id,
           ${ISO('r.created_at')}, r.replaces_entry_id, NULL
      FROM kept up JOIN public.journal_entry o ON o.entity_id = ${entityId}::uuid AND o.id = up.id
      JOIN public.journal_entry r ON r.entity_id = ${entityId}::uuid AND r.reverses_entry_id = up.id`);
  if (chain.rows.length === 0) return out;
  const byEntry = await linesFor(tx, entityId, [...new Set(chain.rows.map((r) => r.id))]);
  const num = (n: string): bigint => BigInt(n);
  for (const id of liveIds) {
    out.set(
      id,
      chain.rows
        .filter((c) => c.head === id)
        .sort((a, b) => {
          if (a.depth !== b.depth) return a.depth - b.depth;
          const owner = num(a.owner_number) - num(b.owner_number);
          if (owner !== 0n) return owner < 0n ? -1 : 1;
          return a.role === b.role ? 0 : a.role === 'reversal' ? -1 : 1;
        })
        .map((c): TrailEntry => ({ journalNumber: c.journal_number, role: c.role, depth: c.depth, postingDate: c.posting_date, actorId: c.actor_id, postedAt: c.posted_at, lines: byEntry.get(c.id)?.lines ?? [], replacedBy: c.role === 'original' ? (c.successors ?? []) : [] })),
    );
  }
  return out;
}

export interface BankLine {
  path: string;
  side: EntrySide;
  /** Two decimals, positive. */
  amount: Decimal;
  memo: string | null;
  /** Server side only (POLY-222 §3.5, SC7): the pairing key. `PostedRow.bankLines` keeps the four fields above. */
  custodialAccountId: string;
  currency: string;
  /** Signed, at the journal's scale. */
  native: Decimal;
}

/** Each entry's lines on a custodial-linked account (an imported entry's locked bank lines), in line order, read from the journal only (SC8). */
export async function bankLinesOf(tx: Tx, entityId: string, entryIds: readonly string[]): Promise<Map<string, BankLine[]>> {
  const out = new Map<string, BankLine[]>();
  if (entryIds.length === 0) return out;
  const res = await tx.execute<{ entry_id: string; path: string; side: EntrySide; amount: string; memo: string | null; custodialAccountId: string; currency: string; native: string }>(sql`
    WITH RECURSIVE tree AS (
      SELECT a.id, a.name::text AS path, a.custodial_account_id FROM public.ledger_account a WHERE a.entity_id = ${entityId}::uuid
        -- POLY-243 K9: paths start at the four other roots and at the three groups under Expenses; Expenses is on no path.
        AND ((a.parent_id IS NULL AND a.system_key IS DISTINCT FROM 'expenses')
          OR a.parent_id IN (SELECT x.id FROM public.ledger_account x WHERE x.entity_id = ${entityId}::uuid AND x.system_key = 'expenses' AND x.parent_id IS NULL))
      UNION ALL
      SELECT c.id, tree.path || ' › ' || c.name, c.custodial_account_id FROM public.ledger_account c JOIN tree ON c.parent_id = tree.id WHERE c.entity_id = ${entityId}::uuid
    )
    SELECT l.entry_id, tree.path, CASE WHEN l.native_amount > 0 THEN 'debit' ELSE 'credit' END AS side, round(abs(l.native_amount), 2)::text AS amount, l.memo,
           tree.custodial_account_id AS "custodialAccountId", l.currency, l.native_amount::text AS native
      FROM public.journal_line l JOIN tree ON tree.id = l.account_id
     WHERE l.entity_id = ${entityId}::uuid AND l.entry_id IN (${list(entryIds)}) AND tree.custodial_account_id IS NOT NULL
     ORDER BY l.entry_id, l.line_no`);
  for (const { entry_id, ...line } of res.rows) out.set(entry_id, [...(out.get(entry_id) ?? []), line]);
  return out;
}

/** How many live hand entries the entity has (the Posted tab's count). */
export async function manualEntryCount(tx: Tx, entityId: string): Promise<number> {
  const res = await tx.execute<{ n: string }>(sql`SELECT count(*)::text AS n FROM public.journal_entry e WHERE e.entity_id = ${entityId}::uuid AND ${LIVE(entityId)}`);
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
    SELECT l.account_id, e.id, e.journal_number::text FROM public.journal_entry e CROSS JOIN LATERAL (SELECT l.account_id FROM public.journal_line l WHERE l.entity_id = ${entityId}::uuid AND l.entry_id = e.id OFFSET 0) l
     WHERE e.entity_id = ${entityId}::uuid AND ${LIVE(entityId)} AND e.source_ref = 'opening'`);
  return new Map(res.rows.map((r) => [r.account_id, { entryId: r.id, journalNumber: r.journal_number }]));
}
