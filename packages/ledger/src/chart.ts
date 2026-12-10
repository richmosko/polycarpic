// Categories (POLY-65 ruling §2, §8, Addenda 1 to 3): a manager adds and renames a category under Income and the three expense groups, and any
// member reads the list. Every function runs on the caller's transaction as the signed-in user (poly_app). The database decides who may write
// and what shape a row has (ledger_account_30_shape); the refusals here are the clear messages sent before a statement is, and the codes the
// routes map. The number is computed here, with the parent row locked.
import { sql, type Tx } from '@poly/db';
import { LedgerInputError, LedgerRefused } from './errors.ts';
import { guarded, nextChildNumber, refused } from './internal.ts';

import { GROUP_KEYS, type ChartRow, type ChartTree, type GroupKey } from './chart-types.ts';
import { postableAccounts } from './reads.ts';

export { GROUP_KEYS };
export type { GroupKey };

const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
/** The database's character class for stored names (ledger_account_name_text_check), plus the C0/C1 controls. */
const NAME_CONTROLS = /[\u0001-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;
const FOUR = /^[1-7][0-9]{3}$/;

/** NFC-normalized and trimmed, 1 to 120 characters, no control or bidirectional character. */
export function cleanAccountName(name: unknown): string {
  if (typeof name !== 'string') throw new LedgerInputError('bad_name', 'name is text');
  const n = name.normalize('NFC').trim();
  const len = Array.from(n).length;
  if (len < 1 || len > 120) throw new LedgerInputError('bad_name', 'name is 1 to 120 characters');
  if (NAME_CONTROLS.test(n)) throw new LedgerInputError('bad_name', 'name takes no control or bidirectional characters');
  return n;
}

type PgErr = { code?: unknown; constraint?: unknown; cause?: unknown };
function pgError(e: unknown): PgErr | null {
  for (let x = e as PgErr | undefined, i = 0; x && typeof x === 'object' && i < 5; x = x.cause as PgErr | undefined, i++) {
    if (typeof x.code === 'string') return x;
  }
  return null;
}
const isDuplicateName = (e: unknown): boolean => {
  const p = pgError(e);
  return p?.code === '23505' && p.constraint === 'ledger_account_category_name_key';
};

type ParentRow = {
  id: string;
  number: string;
  system_key: string | null;
  tax_tag: string | null;
  custodial_account_id: string | null;
  /** The system_key of the group root this parent reaches, and how many steps up it is (0 = the parent is the root). */
  root_key: string | null;
  steps: number;
};

/** Lock the parent and read where it sits. A parent that is not there or not visible is `not_found`. */
async function lockParent(tx: Tx, entityId: string, parentId: string): Promise<ParentRow> {
  const locked = await tx.execute<{ id: string }>(sql`
    SELECT a.id FROM public.ledger_account a WHERE a.entity_id = ${entityId}::uuid AND a.id = ${parentId}::uuid FOR UPDATE`);
  if (locked.rows.length === 0) throw new LedgerRefused();
  const res = await tx.execute<ParentRow>(sql`
    WITH RECURSIVE up AS (
      SELECT a.id, a.number, a.system_key, a.tax_tag, a.custodial_account_id, a.parent_id, 0 AS steps
        FROM public.ledger_account a WHERE a.entity_id = ${entityId}::uuid AND a.id = ${parentId}::uuid
      UNION ALL
      SELECT p.id, p.number, p.system_key, p.tax_tag, p.custodial_account_id, p.parent_id, up.steps + 1
        FROM public.ledger_account p JOIN up ON p.id = up.parent_id WHERE p.entity_id = ${entityId}::uuid AND up.steps < 12)
    SELECT (SELECT u.id FROM up u WHERE u.steps = 0) AS id, (SELECT u.number FROM up u WHERE u.steps = 0) AS number,
           (SELECT u.system_key FROM up u WHERE u.steps = 0) AS system_key, (SELECT u.tax_tag FROM up u WHERE u.steps = 0) AS tax_tag,
           (SELECT u.custodial_account_id FROM up u WHERE u.steps = 0) AS custodial_account_id,
           (SELECT u.system_key FROM up u WHERE u.parent_id IS NULL) AS root_key, (SELECT u.steps FROM up u WHERE u.parent_id IS NULL) AS steps`);
  const r = res.rows[0];
  if (!r || r.id === null) throw new LedgerRefused();
  return r;
}

const range = (from: number, to: number, step: number): number[] => {
  const out: number[] = [];
  for (let n = from; n <= to; n += step) out.push(n);
  return out;
};

/** Of `candidates` in order, the first after the highest existing child that is free, else the lowest free; null when none. */
function pick(candidates: number[], children: number[], used: Set<string>): number | null {
  const highest = children.length === 0 ? -1 : Math.max(...children);
  const after = candidates.find((n) => n > highest && !used.has(String(n)));
  if (after !== undefined) return after;
  return candidates.find((n) => !used.has(String(n))) ?? null;
}

/**
 * The number of a new category (Addendum 2). Directly under a group root `N000`: a multiple of 50 from N050 to N950, `N000-NNN` when full.
 * Under a level-1 category `P`: `P+1` to `P+49`, `P-NNN` when full. Anywhere deeper: `P-NNN`. Past `-999`: `range_full`. The level is read from
 * the parent chain, never from the digits. Call with the parent locked.
 */
async function nextCategoryNumber(tx: Tx, entityId: string, parent: ParentRow): Promise<string> {
  const level1 = parent.steps === 0 && parent.system_key !== null;
  const level2 = parent.steps === 1 && parent.system_key === null && FOUR.test(parent.number);
  if ((level1 || level2) && FOUR.test(parent.number)) {
    const p = Number(parent.number);
    const candidates = level1 ? range(p + 50, p + 950, 50) : range(p + 1, p + 49, 1);
    const low = candidates[0]!;
    const high = candidates[candidates.length - 1]!;
    const res = await tx.execute<{ number: string }>(sql`
      SELECT a.number FROM public.ledger_account a
       WHERE a.entity_id = ${entityId}::uuid AND a.number ~ '^[1-7][0-9]{3}$' AND a.number::int BETWEEN ${low} AND ${high}`);
    const used = new Set(res.rows.map((r) => r.number));
    const kids = await tx.execute<{ number: string }>(sql`
      SELECT a.number FROM public.ledger_account a
       WHERE a.entity_id = ${entityId}::uuid AND a.parent_id = ${parent.id}::uuid AND a.number ~ '^[1-7][0-9]{3}$'`);
    const n = pick(candidates, kids.rows.map((r) => Number(r.number)).filter((x) => x >= low && x <= high), used);
    if (n !== null) return String(n);
  }
  return nextChildNumber(tx, entityId, parent.number);
}

export interface CreateCategoryInput {
  parentId: string;
  name: string;
  taxTag: string;
}

/** Add a category: the server picks the number. Refusals: `bad_parent`, `bad_tag`, `range_full`, `bad_name`, `duplicate`; an unseen parent is `not_found`. */
export async function createCategory(tx: Tx, entityId: string, i: CreateCategoryInput): Promise<{ id: string; number: string }> {
  if (typeof entityId !== 'string' || !UUID.test(entityId)) throw new LedgerInputError('bad_id', 'entityId is not a uuid');
  if (typeof i.parentId !== 'string' || !UUID.test(i.parentId)) throw new LedgerInputError('bad_id', 'parentId is not a uuid');
  if (typeof i.taxTag !== 'string') throw new LedgerInputError('bad_tag', 'taxTag is text');
  const name = cleanAccountName(i.name);
  return guarded(async () => {
    const parent = await lockParent(tx, entityId, i.parentId);
    const isGroup = parent.steps === 0 && parent.system_key !== null && (GROUP_KEYS as readonly string[]).includes(parent.system_key);
    const isCategory = parent.system_key === null && parent.tax_tag !== null && parent.custodial_account_id === null;
    if (!(isGroup || isCategory) || parent.root_key === null || !(GROUP_KEYS as readonly string[]).includes(parent.root_key)) {
      throw new LedgerInputError('bad_parent', 'a category goes under Income or one of the expense groups, or under a category of one');
    }
    const tag = await tx.execute<{ chart_group: string }>(sql`SELECT t.chart_group FROM public.tax_tag t WHERE t.code = ${i.taxTag}`);
    if (tag.rows[0]?.chart_group !== parent.root_key) throw new LedgerInputError('bad_tag', 'the tax tag does not belong to the parent\'s group');
    const number = await nextCategoryNumber(tx, entityId, parent);
    const income = parent.root_key === 'income';
    try {
      const res = await tx.execute<{ id: string }>(sql`
        INSERT INTO public.ledger_account (entity_id, number, name, parent_id, class, normal_side, currency, tax_tag)
        VALUES (${entityId}::uuid, ${number}, ${name}, ${parent.id}::uuid, ${income ? 'income' : 'expense'}, ${income ? 'credit' : 'debit'}, 'USD', ${i.taxTag})
        RETURNING id`);
      return { id: res.rows[0]!.id, number };
    } catch (e) {
      if (isDuplicateName(e)) throw new LedgerInputError('duplicate', 'a category of that name is already under this parent');
      throw e;
    }
  });
}

/** Rename a category. Only an account with a tax tag and no system_key is one; any other account is `bad_parent`. */
export async function renameCategory(tx: Tx, entityId: string, accountId: string, rawName: string): Promise<void> {
  if (typeof entityId !== 'string' || !UUID.test(entityId)) throw new LedgerInputError('bad_id', 'entityId is not a uuid');
  if (typeof accountId !== 'string' || !UUID.test(accountId)) throw new LedgerInputError('bad_id', 'accountId is not a uuid');
  const name = cleanAccountName(rawName);
  return guarded(async () => {
    const found = await tx.execute<{ tax_tag: string | null; system_key: string | null; custodial_account_id: string | null }>(sql`
      SELECT a.tax_tag, a.system_key, a.custodial_account_id FROM public.ledger_account a
       WHERE a.entity_id = ${entityId}::uuid AND a.id = ${accountId}::uuid FOR UPDATE`);
    const a = found.rows[0];
    if (!a) throw new LedgerRefused();
    if (a.tax_tag === null || a.system_key !== null || a.custodial_account_id !== null) {
      throw new LedgerInputError('bad_parent', 'only a category can be renamed');
    }
    try {
      await tx.execute(sql`UPDATE public.ledger_account SET name = ${name} WHERE entity_id = ${entityId}::uuid AND id = ${accountId}::uuid`);
    } catch (e) {
      if (isDuplicateName(e)) throw new LedgerInputError('duplicate', 'a category of that name is already under this parent');
      if (refused(e)) throw new LedgerRefused();
      throw e;
    }
  });
}

/**
 * The whole chart as the Chart of accounts tab draws it (POLY-65 Addendum 7): every account of the entity, roots included, flat and in number
 * order (text order is tree order), with its class, group, tag, custodial marker and the three flags. Any member reads it; a non-member, a
 * malformed id and an unknown entity are one refusal (S38). It runs as the caller under RLS and filters `entity_id` itself.
 */
export async function chartTree(tx: Tx, entityId: string): Promise<ChartTree> {
  if (typeof entityId !== 'string' || !UUID.test(entityId)) throw new LedgerRefused();
  const role = await tx.execute<{ member: boolean; manager: boolean }>(
    sql`SELECT coalesce(app.has_role(${entityId}::uuid, 'viewer'), false) AS member, coalesce(app.has_role(${entityId}::uuid, 'manager'), false) AS manager`,
  );
  if (!role.rows[0]?.member) throw new LedgerRefused();
  const rows = await tx.execute<{
    id: string; number: string; name: string; parent_id: string | null; depth: number; class: ChartRow['class']; tax_tag: string | null;
    nature_class: string | null; system_key: string | null; group_key: string | null;
    c_id: string | null; c_name: string | null; c_institution: string | null; c_type: string | null; c_mask: string | null;
  }>(sql`
    WITH RECURSIVE tree AS (
      SELECT a.id, a.number, a.name, a.parent_id, 0 AS depth, a.class, a.tax_tag, a.nature_class, a.system_key, a.custodial_account_id,
             CASE WHEN a.system_key IN ('income', 'investment_expense', 'deductible_expense', 'living_expense') THEN a.system_key END AS group_key
        FROM public.ledger_account a WHERE a.entity_id = ${entityId}::uuid AND a.parent_id IS NULL
      UNION ALL
      SELECT c.id, c.number, c.name, c.parent_id, tree.depth + 1, c.class, c.tax_tag, c.nature_class, c.system_key, c.custodial_account_id, tree.group_key
        FROM public.ledger_account c JOIN tree ON c.parent_id = tree.id WHERE c.entity_id = ${entityId}::uuid)
    SELECT t.id, t.number, t.name, t.parent_id, t.depth, t.class, t.tax_tag, t.nature_class, t.system_key, t.group_key,
           k.id AS c_id, k.name AS c_name, k.institution AS c_institution, k.account_type AS c_type, k.number_mask AS c_mask
      FROM tree t LEFT JOIN public.custodial_account k ON k.entity_id = ${entityId}::uuid AND k.id = t.custodial_account_id
     ORDER BY t.number COLLATE "C"`);
  if (rows.rows.length === 0) throw new Error('chart tree: a member sees an entity with no accounts');
  const tags = await tx.execute<{ code: string; chart_group: string }>(sql`SELECT t.code, t.chart_group FROM public.tax_tag t ORDER BY t.chart_group, t.code`);
  const postable = new Set((await postableAccounts(tx, entityId)).map((p) => p.id));
  const accounts: ChartRow[] = rows.rows.map((r) => {
    const category = r.group_key !== null && r.parent_id !== null && r.system_key === null && r.tax_tag !== null;
    const groupRoot = r.group_key !== null && r.parent_id === null;
    return {
      id: r.id, number: r.number, name: r.name, parentId: r.parent_id, depth: r.depth, class: r.class,
      group: r.group_key as ChartRow['group'], taxTag: r.tax_tag, natureClass: r.nature_class,
      custodial: r.c_id === null ? null : { id: r.c_id, name: r.c_name!, institution: r.c_institution!, accountType: r.c_type!, numberLast4: r.c_mask },
      postable: postable.has(r.id),
      canParent: groupRoot || (category && postable.has(r.id)),
      canRename: category && postable.has(r.id),
    };
  });
  return { accounts, tags: tags.rows.map((t) => ({ code: t.code, chartGroup: t.chart_group })), canEdit: role.rows[0]!.manager };
}
