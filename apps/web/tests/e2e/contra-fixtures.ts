// POLY-215d: the people and books contra.spec.ts drives. Its own owner and viewer (no other spec signs in as them) and one Business, `Contra Co`,
// no other spec reads. Accounts go through @poly/ledger in the owner's session, as the app writes them; the one entry (an opening balance, so an
// account has entries) goes through postOpeningBalance. Names are letters only: a digit run in a name trips the name warning.
type Must = (sql: string, db?: string, as?: { role: string }) => { rows: string[][] };
type Tenant = <T>(uid: string, fn: (tx: any) => Promise<T>) => Promise<T>;
type Ledger = typeof import('@poly/ledger');
export type ContraUsers = Record<'owner' | 'viewer', string>;
const PEOPLE: [key: keyof ContraUsers, name: string][] = [['owner', 'Cora Contra'], ['viewer', 'Cass Contraview']];

export function seedContraUsers(o: { db: string; hash: string; must: Must }): ContraUsers {
  return Object.fromEntries(PEOPLE.map(([key, name]) => {
    const id = o.must(`INSERT INTO public."user" (name, email, email_verified) VALUES ('${name}', 'contra-${key}@e2e.test', true) RETURNING id`, o.db).rows[0]![0]!;
    o.must(`INSERT INTO public.account (account_id, provider_id, user_id, password) VALUES ('${id}', 'credential', '${id}', '${o.hash}')`, o.db);
    return [key, id];
  })) as ContraUsers;
}

export type SeededContra = {
  entity: string; db: string;
  /** Contra asset, unused: badge "Contra · Cr", Set opening balance (#opening-contra). */
  accumDep: { id: string; name: string };
  /** Contra liability, unused: #opening-contra-liability. */
  discount: { id: string; name: string };
  /** Contra equity: badge "Contra · Dr", #je-contra-equity. */
  draws: { id: string; name: string };
  /** Contra income category: #je-contra-income. */
  returns: { id: string; name: string };
  /** Contra expense category (stored side credit): badge "Contra · Cr" in the pickers. */
  reimb: { id: string; name: string };
  /** A plain asset and a plain category for the other side of an entry. */
  sailboat: { id: string; name: string };
  fees: { id: string; name: string };
  /** Contra asset with an opening balance posted: #edit-locked (contraLock 'entries'). */
  used: { id: string; name: string };
  /** Plain asset with one account under it: the 'children' lock. */
  parent: { id: string; name: string };
  /** Contra asset with a contra child: the child carries the 'parent' lock; Add account under the parent is #add-under-contra. */
  cparent: { id: string; name: string; number: string };
  cchild: { id: string; name: string; number: string };
  /** Plain asset, unused, kept for #edit-unused (turned contra by the spec). */
  editable: { id: string; name: string };
  /** Plain asset, unused, kept for #edit-refused (the spec gives it an entry after Edit opens). */
  racer: { id: string; name: string; number: string };
  /** Added with Addendum 2 (Edit account's toasts, point 5a): unused plain and contra assets, one per toast case. */
  toasts: Record<'nameOnly' | 'onOnly' | 'offOnly' | 'bothOn' | 'bothOff' | 'nothing', { id: string; name: string; number: string }>;
  /** Added with Addendum 2 point 6: a plain liability with an opening balance (Correct from Transactions › Posted). */
  loan: { id: string; name: string };
  /** Added with Addendum 1 point 2: a custodial checking account, whose ledger account (1100-NNN) has no Edit item. */
  custodialNumber: string;
};

export async function seedContra(o: { db: string; must: Must; asUserSql: (uid: string, db: string) => string; users: ContraUsers; tenant: Tenant; L: Ledger }): Promise<SeededContra> {
  const { db, must, users: u, tenant, L } = o;
  const one = (sql: string) => must(sql, db).rows[0]![0]!;
  must(`BEGIN; ${o.asUserSql(u.owner, db)}\nINSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'business'), 'Contra Co', 'business_c_corp', 'bare'); -- POLY-209 Addendum 1: bare keeps this fixture's chart as before 0060 (the Corporation template holds these names)\nCOMMIT;`, db, { role: 'poly_app' });
  const entity = one(`SELECT id FROM public.entity WHERE name = 'Contra Co'`);
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${entity}', '${u.viewer}', 'viewer')`, db);
  const key = (k: string) => one(`SELECT id FROM public.ledger_account WHERE entity_id = '${entity}' AND system_key = '${k}'`);
  const make = async (parentId: string, name: string, o2: { contra?: boolean; taxTag?: string } = {}) => {
    const r = await tenant(u.owner, (tx) => L.createAccount(tx, entity, { parentId, name, ...(o2.taxTag ? { taxTag: o2.taxTag } : {}), ...(o2.contra !== undefined ? { contra: o2.contra } : {}) } as never));
    return { id: r.id, name, number: r.number };
  };
  const accumDep = await make(key('assets'), 'Accumulated depreciation', { contra: true });
  const discount = await make(key('liabilities'), 'Discount on notes payable', { contra: true });
  const draws = await make(key('equity'), 'Owner draws', { contra: true });
  const returns = await make(key('income'), 'Sales returns and allowances', { contra: true, taxTag: 'ordinary_income' });
  const reimb = await make(key('deductible_expense'), 'Insurance reimbursements', { contra: true, taxTag: 'charitable' });
  const sailboat = await make(key('assets'), 'Sailboat');
  const fees = await make(key('deductible_expense'), 'Marina fees', { taxTag: 'charitable' });
  const used = await make(key('assets'), 'Honda depreciation', { contra: true });
  await tenant(u.owner, (tx) => L.postOpeningBalance(tx, entity, { accountId: used.id, postingDate: '2026-01-01', amount: '1500.00' }));
  const parent = await make(key('assets'), 'Vehicles');
  await make(parent.id, 'Pickup truck');
  const cparent = await make(key('assets'), 'Vehicle depreciation', { contra: true });
  const cchild = await make(cparent.id, 'Truck depreciation');
  const editable = await make(key('assets'), 'Tractor');
  const racer = await make(key('assets'), 'Trailer');
  const toasts = {
    nameOnly: await make(key('assets'), 'Barn'),
    onOnly: await make(key('assets'), 'Silo'),
    offOnly: await make(key('assets'), 'Kiln depreciation', { contra: true }),
    bothOn: await make(key('assets'), 'Shed'),
    bothOff: await make(key('assets'), 'Mill depreciation', { contra: true }),
    nothing: await make(key('assets'), 'Barrow'),
  };
  const loan = await make(key('liabilities'), 'Boat loan');
  await tenant(u.owner, (tx) => L.postOpeningBalance(tx, entity, { accountId: loan.id, postingDate: '2026-01-01', amount: '9000.00' }));
  const cust = await tenant(u.owner, (tx) => L.createCustodialAccount(tx, { entityId: entity, name: 'Contra Checking', institution: 'Bank Y', accountType: 'checking' }));
  const custodialNumber = one(`SELECT number FROM public.ledger_account WHERE custodial_account_id = '${cust.id}'`);
  return { entity, db, accumDep, discount, draws, returns, reimb, sailboat, fees, used, parent, cparent, cchild, editable, racer, toasts, loan, custodialNumber };
}
