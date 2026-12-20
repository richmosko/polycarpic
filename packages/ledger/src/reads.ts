// The ledger reads posting needs (POLY-191 ruling §4, Addendum 5). The journal-SQL lint keeps every journal table inside this package, reads
// included. Each runs on the caller's transaction, under the caller's row-level security.
import { sql, type Tx } from '@poly/db';
import type { Decimal } from './errors.ts';

export interface PostableAccount {
  id: string;
  number: string;
  /** Names from the root, joined with " › ". */
  path: string;
  class: 'asset' | 'liability' | 'equity' | 'income' | 'expense';
  /** The tax-treatment tag of a category; null on Suspense and other plain assets. */
  taxTag: string | null;
  /** POLY-215: stored; the pickers badge a contra account from `normalSide`, never from the class. */
  contra: boolean;
  /** The stored `normal_side`. */
  normalSide: 'debit' | 'credit';
  /** POLY-209 §2 picker data: the class root's number and stored name (the group header), and the depth below it (a root's child is 1). */
  groupNumber: string;
  groupName: string;
  depth: number;
  /** POLY-262 K3: the stored parent; the picker builds its tree from ids, never from `path`. */
  parentId: string;
}

/** POLY-262 K3: an in-between parent of a postable account, which takes no posting itself; the picker shows it as a node that cannot be chosen. */
export interface PickerParent {
  id: string;
  parentId: string;
  number: string;
  name: string;
  groupNumber: string;
  groupName: string;
  depth: number;
}

export type EntryLineSummary = {
  accountId: string;
  side: 'debit' | 'credit';
  amount: Decimal;
  memo: string | null;
  path: string;
  number: string;
  /** Null: not a category (Suspense, a transfer leg). */
  taxTag: string | null;
};
export interface EntrySummary {
  id: string;
  journalNumber: string;
  postingDate: string;
  actorId: string;
  description: string;
  /** ISO 8601. */
  createdAt: string;
  /** The entry's lines that are on no custodial account, in line order. */
  lines: EntryLineSummary[];
}

const list = (ids: readonly string[]) => sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `);

/** Every account of the entity with its path. */
const tree = (entityId: string) => sql`
  WITH RECURSIVE tree AS (
    SELECT a.id, a.number, a.name, a.name::text AS path, a.class, a.nature_class, a.custodial_account_id, a.tax_tag, a.parent_id, a.system_key, a.inactive_at, a.contra, a.normal_side,
           a.number AS group_number, a.name AS group_name, 0 AS depth
      FROM public.ledger_account a WHERE a.entity_id = ${entityId}::uuid
        -- POLY-243 K9: paths start at the four other roots and at the three groups under Expenses; Expenses is on no path.
        AND ((a.parent_id IS NULL AND a.system_key IS DISTINCT FROM 'expenses')
          OR a.parent_id IN (SELECT x.id FROM public.ledger_account x WHERE x.entity_id = ${entityId}::uuid AND x.system_key = 'expenses' AND x.parent_id IS NULL))
    UNION ALL
    SELECT c.id, c.number, c.name, tree.path || ' › ' || c.name, c.class, c.nature_class, c.custodial_account_id, c.tax_tag, c.parent_id, c.system_key, c.inactive_at, c.contra, c.normal_side,
           tree.group_number, tree.group_name, tree.depth + 1
      FROM public.ledger_account c JOIN tree ON c.parent_id = tree.id
     WHERE c.entity_id = ${entityId}::uuid
  )`;

/** Account id to path, for the ids given. An id that is unknown, or another entity's, is absent. */
export async function accountPaths(tx: Tx, entityId: string, accountIds: readonly string[]): Promise<Map<string, string>> {
  if (accountIds.length === 0) return new Map();
  const res = await tx.execute<{ id: string; path: string }>(sql`${tree(entityId)} SELECT id, path FROM tree WHERE id IN (${list(accountIds)})`);
  return new Map(res.rows.map((r) => [r.id, r.path]));
}

/**
 * The accounts a manager's line of an imported entry may use (POLY-65 ruling §6, Addendum 1): every category, a parent category included, and
 * Suspense and other plain assets. Never a custodial account, a root, a group or a nature parent, Cash in Transit, equity, a liability, the
 * realized-gains accounts or the legacy group. app.check_import_entry() holds the database to the same predicate.
 */
export async function postableAccounts(tx: Tx, entityId: string): Promise<PostableAccount[]> {
  const res = await tx.execute<{ id: string; number: string; path: string; class: PostableAccount['class']; tax_tag: string | null; contra: boolean; normal_side: 'debit' | 'credit'; group_number: string; group_name: string; depth: number; parent_id: string }>(sql`${tree(entityId)}
    SELECT id, number, path, class, tax_tag, contra, normal_side, group_number, group_name, depth, parent_id FROM tree
     WHERE ${POSTABLE}
     ORDER BY number COLLATE "C"`);
  return res.rows.map((r) => ({ id: r.id, number: r.number, path: r.path, class: r.class, taxTag: r.tax_tag, contra: r.contra, normalSide: r.normal_side, groupNumber: r.group_number, groupName: r.group_name, depth: r.depth, parentId: r.parent_id }));
}

/** The postable predicate over a `tree` row; postableAccounts and pickerParents share it, so the two sets never drift. */
const POSTABLE = sql`custodial_account_id IS NULL AND depth > 0 AND inactive_at IS NULL
       AND ((class IN ('income', 'expense') AND system_key IS NULL AND tax_tag IS NOT NULL)
         OR (class IN ('asset', 'liability', 'equity') AND (system_key IS NULL OR system_key = 'suspense')))`;

/**
 * POLY-262 K3: every ancestor of a postable account that is not postable itself and not a root (depth > 0), in number order, from the same
 * `tree`. Never merged into postableAccounts' answer, which the pickers treat as the set that can be chosen.
 */
export async function pickerParents(tx: Tx, entityId: string): Promise<PickerParent[]> {
  const res = await tx.execute<{ id: string; parent_id: string; number: string; name: string; group_number: string; group_name: string; depth: number }>(sql`${tree(entityId)},
    postable AS (SELECT id, parent_id FROM tree WHERE ${POSTABLE}),
    up AS (
      SELECT t.id, t.parent_id FROM tree t WHERE t.id IN (SELECT parent_id FROM postable)
      UNION
      SELECT t.id, t.parent_id FROM tree t JOIN up ON t.id = up.parent_id
    )
    SELECT t.id, t.parent_id, t.number, t.name, t.group_number, t.group_name, t.depth FROM tree t
     WHERE t.id IN (SELECT id FROM up) AND t.depth > 0 AND t.id NOT IN (SELECT id FROM postable)
     ORDER BY t.number COLLATE "C"`);
  return res.rows.map((r) => ({ id: r.id, parentId: r.parent_id, number: r.number, name: r.name, groupNumber: r.group_number, groupName: r.group_name, depth: r.depth }));
}

/**
 * The one account an imported row's bank line goes to, per custodial account (D12): a card's liability account, or the cash account of a
 * checking, savings or brokerage account. Null for any other type, for an id that is not the entity's, and for a card with no liability
 * account or more than one: none is ever picked. app.check_import_entry() counts the same rows.
 */
export async function lockedLegAccounts(tx: Tx, entityId: string, custodialIds: readonly string[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>(custodialIds.map((id) => [id, null]));
  if (custodialIds.length === 0) return out;
  const res = await tx.execute<{ custodial: string; account: string }>(sql`
    SELECT c.id AS custodial, a.id AS account
      FROM public.custodial_account c
      JOIN public.ledger_account a ON a.entity_id = ${entityId}::uuid AND a.custodial_account_id = c.id
     WHERE c.entity_id = ${entityId}::uuid AND c.id IN (${list(custodialIds)})
       AND ((c.account_type = 'credit_card' AND a.class = 'liability'
              AND (SELECT count(*) FROM public.ledger_account x
                    WHERE x.entity_id = ${entityId}::uuid AND x.custodial_account_id = c.id AND x.class = 'liability') = 1)
         OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))`);
  for (const r of res.rows) out.set(r.custodial, r.account);
  return out;
}

export async function entrySummaries(tx: Tx, entityId: string, entryIds: readonly string[]): Promise<EntrySummary[]> {
  if (entryIds.length === 0) return [];
  const entries = await tx.execute<{ id: string; journal_number: string; posting_date: string; actor_id: string; description: string; created_at: string }>(sql`
    SELECT e.id, e.journal_number::text, e.posting_date::text, e.actor_id, e.description,
           to_char(e.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at
      FROM public.journal_entry e WHERE e.entity_id = ${entityId}::uuid AND e.id IN (${list(entryIds)})`);
  const lines = await tx.execute<{ entry_id: string } & EntryLineSummary>(sql`${tree(entityId)}
    SELECT l.entry_id, l.account_id AS "accountId", CASE WHEN l.native_amount > 0 THEN 'debit' ELSE 'credit' END AS side,
           round(abs(l.native_amount), 2)::text AS amount, l.memo, tree.path, tree.number, tree.tax_tag AS "taxTag"
      FROM public.journal_line l JOIN tree ON tree.id = l.account_id
     WHERE l.entity_id = ${entityId}::uuid AND l.entry_id IN (${list(entryIds)}) AND tree.custodial_account_id IS NULL
     ORDER BY l.entry_id, l.line_no`);
  const byEntry = new Map<string, EntryLineSummary[]>();
  for (const { entry_id, ...line } of lines.rows) byEntry.set(entry_id, [...(byEntry.get(entry_id) ?? []), line]);
  return entries.rows.map((e) => ({
    id: e.id,
    journalNumber: e.journal_number,
    postingDate: e.posting_date,
    actorId: e.actor_id,
    description: e.description,
    createdAt: e.created_at,
    lines: byEntry.get(e.id) ?? [],
  }));
}

/**
 * The entity's inactive accounts that are not custodial and not system accounts, by id, with the number and name the screen's quiet line names
 * (POLY-210 ruling §3, §8). The list reads it to say why a row proposes nothing.
 */
export async function inactiveAccounts(tx: Tx, entityId: string): Promise<Map<string, { number: string; name: string }>> {
  const res = await tx.execute<{ id: string; number: string; name: string }>(sql`
    SELECT a.id, a.number, a.name FROM public.ledger_account a
     WHERE a.entity_id = ${entityId}::uuid AND a.inactive_at IS NOT NULL AND a.system_key IS NULL AND a.custodial_account_id IS NULL`);
  return new Map(res.rows.map((r) => [r.id, { number: r.number, name: r.name }]));
}
