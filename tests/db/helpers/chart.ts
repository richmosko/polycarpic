// POLY-65f test seam: the chart by system_key (ruling §1, §2). Numbers are never pinned here except where the ruling
// writes them (BASE_NUMBERS); every other test finds an account through acct()/numberOf() or createCategory().
import { must } from './pg';
import { scratchEntity, type LedgerFx, type Tx } from './ledger';

/** The 18 base rows of a new entity (ruling §5 `base`), key -> [number, parent key]. Numbers are the ruling's map (§3), the only literals. */
export const BASE_NUMBERS: Readonly<Record<string, [string, string | null]>> = {
  assets: ['1000', null], cash: ['1100', 'assets'], fixed_income: ['1200', 'assets'], marketable: ['1300', 'assets'],
  alternative: ['1400', 'assets'], cash_in_transit: ['1500', 'assets'], suspense: ['1900', 'assets'],
  liabilities: ['2000', null], credit_cards: ['2100', 'liabilities'], equity: ['3000', null], opening_balance_equity: ['3100', 'equity'], reconciliation_adjustments: ['3200', 'equity'], // 3200: POLY-216 D1 (ruling R2), one per entity
  income: ['4000', null], st_gain: ['4100', 'income'], lt_gain: ['4200', 'income'],
  // POLY-243 (ruling K1, Decision 1A): an Expenses root takes 5000; the investment group moves to 5010; the three groups sit under Expenses.
  expenses: ['5000', null], investment_expense: ['5010', 'expenses'], deductible_expense: ['6000', 'expenses'], living_expense: ['7000', 'expenses'],
};
/** The count of base rows an entity holds. */
export const BASE_COUNT = Object.keys(BASE_NUMBERS).length;
export const GROUP_KEYS = ['income', 'investment_expense', 'deductible_expense', 'living_expense'] as const;
/** Keys that take no posting from a product path (ruling §6, Addendum 2 P1): the roots, the groups, the custodial parents. */
export const SYSTEM_KEYS = Object.keys(BASE_NUMBERS);

export type Acct = { id: string; number: string; name: string; parentId: string | null; taxTag: string | null };

/** Superuser: the entity's account with this system_key. Fails the test (not a null) when there is none. */
export function acct(db: string, entity: string, key: string): Acct {
  const r = must(`SELECT id, number, name, coalesce(parent_id::text, ''), coalesce(tax_tag, '') FROM public.ledger_account
    WHERE entity_id = '${entity}' AND system_key = '${key}'`, db).rows;
  if (r.length !== 1) throw new Error(`entity ${entity} holds ${r.length} accounts with system_key ${key}, expected 1`);
  const [id, number, name, parentId, taxTag] = r[0]!;
  return { id: id!, number: number!, name: name!, parentId: parentId || null, taxTag: taxTag || null };
}
export const numberOf = (db: string, entity: string, key: string): string => acct(db, entity, key).number;

/** Superuser: [number, name, tax_tag, parent number] of every account under (any depth) or at `key`, by number as text (C collation). */
export function subtree(db: string, entity: string, key: string): string[][] {
  return must(`WITH RECURSIVE t AS (SELECT * FROM public.ledger_account WHERE entity_id = '${entity}' AND system_key = '${key}'
      UNION ALL SELECT a.* FROM public.ledger_account a JOIN t ON a.parent_id = t.id AND a.entity_id = t.entity_id)
    SELECT t.number, t.name, coalesce(t.tax_tag, ''), coalesce(p.number, '') FROM t LEFT JOIN public.ledger_account p ON p.id = t.parent_id
    ORDER BY t.number COLLATE "C"`, db).rows as string[][];
}

/** A scratch entity of the given entity_type.system_key ('person', 'household', 'trust', 'business', 'holding'), made through poly_app as owner. */
let typedN = 0;
/** Classification each system type accepts (0003 entity rule); types not listed take none. */
const CLASSIFICATION: Record<string, string> = { person: 'individual', household: 'parent_joint_filers', trust: 'trust_grantor', business: 'business_c_corp' };
export async function entityOfType(f: LedgerFx, owner: string, systemKey: string): Promise<string> {
  if (systemKey === 'business') return scratchEntity(f, owner);
  const name = `qa-chart-${systemKey}-${++typedN}`;
  return f.tenant(owner, async (tx) => {
    // POLY-209: bare keeps this fixture's chart as before 0060 (trust; business goes through scratchEntity)
    await f.q(tx, `INSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = $1), $2, $3, $4)`,
      [systemKey, name, CLASSIFICATION[systemKey] ?? null, systemKey === 'trust' ? 'bare' : null]);
    return (await f.q(tx, `SELECT id FROM public.entity WHERE name = $1`, [name]))[0].id as string;
  });
}

/**
 * Superuser FIXTURE only (never the product path): a category of the group `groupKey`, numbered the next multiple of 50 above the
 * highest level-1 number (POLY-243 K5: the block starts at the group's first digit x 1000, so 5050 under 5010). For fixtures that need a postable account without a session; use createCategory/categoryOf to test the product.
 */
export function plantCategory(db: string, entity: string, groupKey: string, name: string, taxTag: string): string {
  const g = acct(db, entity, groupKey);
  const top = Number(must(`SELECT coalesce(max(number::int), ${Math.floor(Number(g.number) / 1000) * 1000}) FROM public.ledger_account WHERE entity_id = '${entity}' AND parent_id = '${g.id}' AND number ~ '^[0-9]+$' AND number::int % 50 = 0`, db).rows[0]![0]);
  const cls = groupKey === 'income' ? 'income' : 'expense';
  return must(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, tax_tag)
    VALUES ('${entity}', '${top + 50}', '${name}', '${cls}', '${cls === 'income' ? 'credit' : 'debit'}', 'USD', '${g.id}', '${taxTag}') RETURNING id`, db).rows[0]![0]!;
}
