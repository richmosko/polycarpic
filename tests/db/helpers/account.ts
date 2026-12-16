// POLY-210g test seam: hand-added accounts (ruling §2, §8). Raw inserts as poly_app through a real session (the branch the guard tells apart by
// current_user) and as the superuser (every other inserter), plus the product path createAccount of @poly/ledger.
// Kept apart from helpers/chart.ts so that file stays SQL-only (tests/ci/db-filter-imports).
import { must } from './pg';
import { runAs, type LedgerFx, type Tx } from './ledger';

export const RLS = 'new row violates row-level security policy for table "ledger_account"';
export const PERM = 'permission denied for table ledger_account';

export type Ins = {
  number: string; parent: string | null; name?: string; cls?: string; side?: string; tag?: string | null;
  key?: string; nature?: string; cust?: string; currency?: string;
  /** POLY-215: omitted -> the column is not named; null -> named as NULL (seceng S8); true/false -> named. */
  contra?: boolean | null;
};
/** The class side, flipped when the row is contra (ruling §1). */
const sideOf = (cls: string, contra?: boolean | null) => ((cls === 'asset' || cls === 'expense') !== (contra === true) ? 'debit' : 'credit');
const cols = (e: string, o: Ins) => {
  const cls = o.cls ?? 'expense';
  const m: [string, unknown][] = [['entity_id', e], ['number', o.number], ['name', o.name ?? `qa ${o.number}`], ['class', cls],
    ['normal_side', o.side ?? sideOf(cls, o.contra)], ['currency', o.currency ?? 'USD'], ['parent_id', o.parent]];
  if (o.tag !== undefined) m.push(['tax_tag', o.tag]);
  if (o.key) m.push(['system_key', o.key]);
  if (o.nature) m.push(['nature_class', o.nature]);
  if (o.cust) m.push(['custodial_account_id', o.cust]);
  if (o.contra !== undefined) m.push(['contra', o.contra]);
  return m;
};

/** INSERT as poly_app signed in as `uid`, naming exactly the columns given. Resolves to the new id; rejects with the database error. */
export const insApp = (f: LedgerFx, uid: string, e: string, o: Ins): Promise<string> => f.tenant(uid, async (tx: Tx) => {
  const m = cols(e, o);
  return (await f.q(tx, `INSERT INTO public.ledger_account (${m.map(([c]) => c).join(', ')}) VALUES (${m.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, m.map(([, v]) => v)))[0].id as string;
});

const lit = (v: unknown) => (v === null ? 'NULL' : typeof v === 'boolean' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
/** INSERT as the superuser (a seed, a migration, any non-app inserter). Returns runAs's result: { ok, err }. */
export const insSuper = (db: string, e: string, o: Ins) => {
  const m = cols(e, o);
  return runAs(db, null, `INSERT INTO public.ledger_account (${m.map(([c]) => c).join(', ')}) VALUES (${m.map(([, v]) => lit(v)).join(', ')});`);
};
/** The same INSERT, returning the new id (throws on a refusal). */
export const plant = (db: string, e: string, o: Ins): string => {
  const m = cols(e, o);
  return must(`INSERT INTO public.ledger_account (${m.map(([c]) => c).join(', ')}) VALUES (${m.map(([, v]) => lit(v)).join(', ')}) RETURNING id`, db).rows[0]![0]!;
};

/**
 * Superuser FIXTURE only: a row the new guard refuses, planted with ledger_account_30_shape disabled for the one statement (an old row, a bad seed). The
 * trigger is re-enabled ALWAYS in the same transaction. Returns the new id.
 */
export const plantBypass = (db: string, e: string, o: Ins): string => {
  const m = cols(e, o);
  return must(`BEGIN; ALTER TABLE public.ledger_account DISABLE TRIGGER ledger_account_30_shape;
    INSERT INTO public.ledger_account (${m.map(([c]) => c).join(', ')}) VALUES (${m.map(([, v]) => lit(v)).join(', ')}) RETURNING id;
    ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_30_shape; COMMIT;`, db).rows[0]![0]!;
};

/** createAccount of @poly/ledger (ruling §8 POST …/accounts): (tx, entityId, { parentId, name, taxTag?, contra? }) -> { id, number }; refusals are LedgerInputError codes. */
export async function createAccount(tx: Tx, entity: string, i: { parentId: string; name: string; taxTag?: string; contra?: boolean }): Promise<{ id: string; number: string }> {
  const m: any = await import('../../../packages/ledger/src/index.ts');
  return m.createAccount(tx, entity, i);
}
