// The bank's categories and the entity's mapping of them to accounts (POLY-65 ruling §1, §8, Addenda 2 and 3). Every function runs on the
// caller's transaction as the signed-in user. A viewer reads; a manager writes; anyone else is `BankCategoryRefused`, which the route answers
// as 404, never 403. The bank's text is never written to the audit log: the trigger records ids (S21).
import { sql, type Tx } from '@poly/db';
import { postableAccounts } from '@poly/ledger';
import { roleOf, UUID } from './reads.ts';

export class BankCategoryRefused extends Error {
  constructor() {
    super('not found');
    this.name = 'BankCategoryRefused';
  }
}
/** The mapping changed since the caller read it, or was removed. */
export class BankCategoryStale extends Error {
  constructor() {
    super('stale');
    this.name = 'BankCategoryStale';
  }
}
/** The account is not one a line may post to. */
export class BankCategoryBadAccount extends Error {
  constructor() {
    super('bad_account');
    this.name = 'BankCategoryBadAccount';
  }
}

export interface BankCategoryItem {
  provider: string;
  providerCategory: string;
  /** Unposted transactions that carry the category. */
  waiting: number;
  /** The mapping, or null when the pair is unmapped. */
  map: { mapId: string; mapVersion: number; account: { id: string; number: string; path: string; taxTag: string | null; inactive: boolean } | null } | null;
}
export interface BankCategoryList {
  items: BankCategoryItem[];
  canEdit: boolean;
}

/**
 * Every distinct (provider, category) across the entity's raw rows, posted or not, with the unposted count, and every mapped pair even where
 * no row carries it now. Viewers read the same fields. Sorted by provider, then category text.
 */
export async function bankCategories(tx: Tx, entityId: string): Promise<BankCategoryList> {
  if (!UUID.test(entityId)) throw new BankCategoryRefused();
  const role = await roleOf(tx, entityId);
  if (!role.member) throw new BankCategoryRefused();
  const seen = await tx.execute<{ provider: string; provider_category: string; waiting: number }>(sql`
    SELECT n.provider, r.provider_category, count(*) FILTER (WHERE r.status = 'unposted')::int AS waiting
      FROM public.raw_transaction r
      JOIN public.provider_connection n ON n.entity_id = r.entity_id AND n.id = r.connection_id
     WHERE r.entity_id = ${entityId}::uuid AND r.provider_category IS NOT NULL
     GROUP BY n.provider, r.provider_category`);
  const maps = await tx.execute<{ id: string; provider: string; provider_category: string; account_id: string; version: number }>(sql`
    SELECT m.id, m.provider, m.provider_category, m.account_id, m.version FROM public.provider_category_map m WHERE m.entity_id = ${entityId}::uuid`);
  const paths = await tx.execute<{ id: string; number: string; path: string; tax_tag: string | null; inactive: boolean }>(sql`
    WITH RECURSIVE tree AS (
      SELECT a.id, a.number, a.name::text AS path, a.tax_tag, a.inactive_at IS NOT NULL AS inactive FROM public.ledger_account a WHERE a.entity_id = ${entityId}::uuid
        -- POLY-243 K9: paths start at the four other roots and at the three groups under Expenses; Expenses is on no path.
        AND ((a.parent_id IS NULL AND a.system_key IS DISTINCT FROM 'expenses')
          OR a.parent_id IN (SELECT x.id FROM public.ledger_account x WHERE x.entity_id = ${entityId}::uuid AND x.system_key = 'expenses' AND x.parent_id IS NULL))
      UNION ALL
      SELECT c.id, c.number, tree.path || ' › ' || c.name, c.tax_tag, c.inactive_at IS NOT NULL FROM public.ledger_account c JOIN tree ON c.parent_id = tree.id WHERE c.entity_id = ${entityId}::uuid)
    SELECT id, number, path, tax_tag, inactive FROM tree WHERE id IN (SELECT m.account_id FROM public.provider_category_map m WHERE m.entity_id = ${entityId}::uuid)`);
  const accountOf = new Map(paths.rows.map((a) => [a.id, { id: a.id, number: a.number, path: a.path, taxTag: a.tax_tag, inactive: a.inactive }]));
  const key = (provider: string, category: string): string => JSON.stringify([provider, category]);
  const mapOf = new Map(maps.rows.map((m) => [key(m.provider, m.provider_category), m]));
  const rows = new Map<string, BankCategoryItem>();
  for (const s2 of seen.rows) rows.set(key(s2.provider, s2.provider_category), { provider: s2.provider, providerCategory: s2.provider_category, waiting: s2.waiting, map: null });
  for (const m of maps.rows) {
    if (!rows.has(key(m.provider, m.provider_category))) rows.set(key(m.provider, m.provider_category), { provider: m.provider, providerCategory: m.provider_category, waiting: 0, map: null });
  }
  for (const [k, row] of rows) {
    const m = mapOf.get(k);
    if (m) row.map = { mapId: m.id, mapVersion: m.version, account: accountOf.get(m.account_id) ?? null };
  }
  const items = [...rows.values()].sort((a, b) => (a.provider < b.provider ? -1 : a.provider > b.provider ? 1 : a.providerCategory < b.providerCategory ? -1 : a.providerCategory > b.providerCategory ? 1 : 0));
  return { items, canEdit: role.manager };
}

export interface SetBankCategoryInput {
  provider: string;
  providerCategory: string;
  /** Null clears the mapping. */
  accountId: string | null;
  /** The version the caller read; omitted when the pair was unmapped. A mismatch is `BankCategoryStale`. */
  mapVersion?: number | undefined;
}

/** Map, remap or clear one pair. Returns the mapping as it stands (accountId null once cleared). */
export async function setBankCategory(tx: Tx, entityId: string, i: SetBankCategoryInput): Promise<{ mapId: string; mapVersion: number } | null> {
  if (!UUID.test(entityId)) throw new BankCategoryRefused();
  const role = await roleOf(tx, entityId);
  if (!role.member || !role.manager) throw new BankCategoryRefused();
  if (i.accountId !== null) {
    if (!UUID.test(i.accountId)) throw new BankCategoryRefused();
    const known = await tx.execute<{ id: string }>(sql`SELECT a.id FROM public.ledger_account a WHERE a.entity_id = ${entityId}::uuid AND a.id = ${i.accountId}::uuid`);
    if (known.rows.length === 0) throw new BankCategoryRefused();
    // Addendum 9: an account of the entity that is not a postable category answers bad_account; a foreign or unknown one answered not found above.
    if (!(await postableAccounts(tx, entityId)).some((a) => a.id === i.accountId!.toLowerCase() && a.taxTag !== null)) throw new BankCategoryBadAccount();
  }
  const current = await tx.execute<{ id: string; account_id: string; version: number }>(sql`
    SELECT m.id, m.account_id, m.version FROM public.provider_category_map m
     WHERE m.entity_id = ${entityId}::uuid AND m.provider = ${i.provider} AND m.provider_category = ${i.providerCategory} FOR UPDATE`);
  const cur = current.rows[0];
  if (i.accountId === null) {
    if (!cur) return null;
    // Addendum 7 (e): a save that does not name the version it read never overwrites an existing map.
    if (i.mapVersion !== cur.version) throw new BankCategoryStale();
    await tx.execute(sql`DELETE FROM public.provider_category_map WHERE id = ${cur.id}::uuid AND entity_id = ${entityId}::uuid`);
    return null;
  }
  if (cur) {
    if (i.mapVersion !== cur.version) throw new BankCategoryStale();
    if (cur.account_id === i.accountId.toLowerCase()) return { mapId: cur.id, mapVersion: cur.version };
    const res = await tx.execute<{ version: number }>(sql`
      UPDATE public.provider_category_map SET account_id = ${i.accountId}::uuid WHERE id = ${cur.id}::uuid AND entity_id = ${entityId}::uuid RETURNING version`);
    return { mapId: cur.id, mapVersion: res.rows[0]!.version };
  }
  if (i.mapVersion !== undefined) throw new BankCategoryStale();
  let res: { rows: { id: string; version: number }[] };
  try {
    res = await tx.execute<{ id: string; version: number }>(sql`
      INSERT INTO public.provider_category_map (entity_id, provider, provider_category, account_id)
      VALUES (${entityId}::uuid, ${i.provider}, ${i.providerCategory}, ${i.accountId}::uuid) RETURNING id, version`);
  } catch (e) {
    // Two first maps at once: the loser hit the pair's unique key, which Addendum 7 (e) answers as stale.
    for (let c = e as { code?: unknown; constraint?: unknown; cause?: unknown } | undefined, d = 0; c && typeof c === 'object' && d < 5; c = c.cause as typeof c, d++)
      if (c.code === '23505' && c.constraint === 'provider_category_map_entity_provider_category_key') throw new BankCategoryStale();
    throw e;
  }
  return { mapId: res.rows[0]!.id, mapVersion: res.rows[0]!.version };
}
