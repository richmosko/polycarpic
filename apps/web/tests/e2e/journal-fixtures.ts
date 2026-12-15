// POLY-211: the books journal-entry.spec.ts drives. `Journal Trust` is the review owner's; the review viewer is a viewer of it. Accounts that take hand
// entries: a Sailboat (asset), a Boat loan (liability), Office supplies and Consulting income (categories). Nothing is posted here: every journal
// row in the specs is made through the page. No journal SQL.
type Must = (sql: string, db?: string, as?: { role: string }) => { rows: string[][] };
type Tenant = <T>(uid: string, fn: (tx: any) => Promise<T>) => Promise<T>;
type Ledger = typeof import('@poly/ledger');
export type SeededJournal = { entity: string; db: string; sailboat: string; loan: string };

export async function seedJournal(o: { db: string; must: Must; asUserSql: (uid: string, db: string) => string; users: Record<'owner' | 'viewer', string>; tenant: Tenant; L: Ledger }): Promise<SeededJournal> {
  const { db, must, users: u, tenant, L } = o;
  const one = (sql: string) => must(sql, db).rows[0]![0]!;
  // POLY-209: bare keeps this fixture's chart as before 0060
  must(`BEGIN; ${o.asUserSql(u.owner, db)}\nINSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'trust'), 'Journal Trust', 'trust_grantor', 'bare');\nCOMMIT;`, db, { role: 'poly_app' });
  const entity = one(`SELECT id FROM public.entity WHERE name = 'Journal Trust'`);
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${entity}', '${u.viewer}', 'viewer')`, db);
  const group = (key: string) => one(`SELECT id FROM public.ledger_account WHERE entity_id = '${entity}' AND system_key = '${key}'`);
  const make = (parent: string, name: string, taxTag?: string) => tenant(u.owner, async (tx) => (await L.createAccount(tx, entity, { parentId: group(parent), name, ...(taxTag ? { taxTag } : {}) })).id);
  await make('living_expense', 'Office supplies', 'not_deductible');
  await make('income', 'Consulting income', 'ordinary_income');
  const sailboat = await make('assets', 'Sailboat');
  const loan = await make('liabilities', 'Boat loan');
  return { entity, db, sailboat, loan };
}
