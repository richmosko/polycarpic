// POLY-63: the people and entities dashboard.spec.ts drives. Its own owner and viewer (no other spec uses them); entities are the owner's
// inserts as poly_app under the identity marker; accounts and entries go through @poly/ledger in the owner's session, as the app writes them.
// One opening balance sits on a securities sub-account no hand marker admits, so the hand-entry guards are off for that one post only
// (seceng F2); every other post runs with them armed. No journal SQL here (the U5 lint rule).
//
// Entities (letters-only names): Dash Full (every card has figures), Dash Empty (no account), Dash Zero (accounts, no entry), Dash Home
// (a Household holding its own account: criterion 1), Dash Other (the owner's; the viewer holds no seat: criterion 9's foreign entity).
import { HAND_GUARDS_OFF, HAND_GUARDS_ON } from '../../../../tests/db/helpers/hand-guards.ts';
type Must = (sql: string, db?: string, as?: { role: string }) => { rows: string[][] };
type Tenant = <T>(uid: string, fn: (tx: any) => Promise<T>) => Promise<T>;
type Ledger = typeof import('@poly/ledger');
export type DashUsers = Record<'owner' | 'viewer', string>;
const PEOPLE: [key: keyof DashUsers, name: string][] = [['owner', 'Dora Dashowner'], ['viewer', 'Vera Dashviewer']];
export const DASH_NAMES = Object.fromEntries(PEOPLE) as Record<keyof DashUsers, string>;

export function seedDashUsers(o: { db: string; hash: string; must: Must }): DashUsers {
  return Object.fromEntries(PEOPLE.map(([key, name]) => {
    const id = o.must(`INSERT INTO public."user" (name, email, email_verified) VALUES ('${name}', 'dash-${key}@e2e.test', true) RETURNING id`, o.db).rows[0]![0]!;
    o.must(`INSERT INTO public.account (account_id, provider_id, user_id, password) VALUES ('${id}', 'credential', '${id}', '${o.hash}')`, o.db);
    return [key, id];
  })) as DashUsers;
}

export type SeededDash = { full: string; empty: string; zero: string; home: string; other: string; groceryEntry: string };

/** Five days before the seed (UTC): inside the 1-month window whatever day the suite runs. */
const recentDay = (): string => new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10);

export async function seedDash(o: { db: string; must: Must; asUserSql: (uid: string, db: string) => string; users: DashUsers; tenant: Tenant; L: Ledger }): Promise<SeededDash> {
  const { db, must, users: u, tenant, L } = o;
  const one = (sql: string) => must(sql, db).rows[0]![0]!;
  const create = (name: string, type: 'trust' | 'household', tax: string) => {
    // POLY-209: bare keeps this fixture's chart as before 0060 (a trust or business; others take NULL, their templates unchanged)
    must(`BEGIN; ${o.asUserSql(u.owner, db)}\nINSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = '${type}'), '${name}', '${tax}', ${type === 'trust' || type === 'business' ? "'bare'" : 'NULL'});\nCOMMIT;`, db, { role: 'poly_app' });
    return one(`SELECT id FROM public.entity WHERE name = '${name}'`);
  };
  const full = create('Dash Full', 'trust', 'trust_grantor');
  const empty = create('Dash Empty', 'trust', 'trust_grantor');
  const zero = create('Dash Zero', 'trust', 'trust_grantor');
  const home = create('Dash Home', 'household', 'parent_joint_filers');
  const other = create('Dash Other', 'trust', 'trust_grantor');
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ${[full, empty, zero, home].map((e) => `('${e}', '${u.viewer}', 'viewer')`).join(', ')}`, db);

  const make = (entityId: string, name: string, institution: string, accountType: (typeof L.ACCOUNT_TYPES)[number]) =>
    tenant(u.owner, async (tx) => (await L.createCustodialAccount(tx, { entityId, name, institution, accountType })).id);
  const sub = (cust: string, nature: string | null) => one(`SELECT id FROM public.ledger_account WHERE custodial_account_id = '${cust}' ${nature ? `AND nature_class = '${nature}'` : ''}`);
  const key = (entity: string, k: string) => one(`SELECT id FROM public.ledger_account WHERE entity_id = '${entity}' AND system_key = '${k}'`);
  const post = (entityId: string, date: string, description: string, sourceRef: 'opening' | 'manual', debit: string, credit: string, amount: string) =>
    tenant(u.owner, (tx) => L.postEntry(tx, { entityId, postingDate: date, description, sourceRef, lines: [
      { accountId: debit, currency: 'USD', nativeAmount: amount, baseAmount: amount },
      { accountId: credit, currency: 'USD', nativeAmount: `-${amount}`, baseAmount: `-${amount}` },
    ] }));

  // Dash Full: checking, a brokerage holding cash and securities, a card owing; one recent grocery payment from checking.
  const chk = await make(full, 'Primary Checking', 'Bank Y', 'checking');
  const brk = await make(full, 'Brokerage', 'Custodian X', 'brokerage');
  const card = await make(full, 'Visa', 'Bank Y', 'credit_card');
  const marketable = await tenant(u.owner, (tx) => L.subAccountFor(tx, brk, 'marketable'));
  const groceries = await tenant(u.owner, async (tx) => (await L.createAccount(tx, full, { parentId: key(full, 'living_expense'), name: 'Groceries', taxTag: 'not_deductible' })).id);
  // Dash Zero: the same three kinds of account, nothing posted
  await make(zero, 'Zero Checking', 'Bank Y', 'checking');
  await make(zero, 'Zero Brokerage', 'Custodian X', 'brokerage');
  await make(zero, 'Zero Visa', 'Bank Y', 'credit_card');
  // Dash Home and Dash Other: one checking each
  const homeChk = await make(home, 'Home Checking', 'Bank H', 'checking');
  const otherChk = await make(other, 'XCANARY Checking', 'Bank Q', 'checking');

  // seceng F2: every post runs with the hand-entry guards armed, except the securities line (no hand marker admits one, POLY-216)
  const obe = key(full, 'opening_balance_equity');
  must(HAND_GUARDS_OFF, db);
  try {
    await post(full, '2026-01-15', 'opening balance', 'opening', marketable, obe, '30000.00');
  } finally {
    must(HAND_GUARDS_ON, db);
  }
  let groceryEntry = '';
  await post(full, '2026-01-15', 'opening balance', 'opening', sub(chk, 'cash'), obe, '10000.00');
  await post(full, '2026-01-15', 'opening balance', 'opening', sub(brk, 'cash'), obe, '2000.00');
  await post(full, '2026-01-15', 'opening balance', 'opening', obe, sub(card, null), '500.00');
  // two older payments, so seven rows could list and the card must cut at five (DESIGN §5.2)
  await post(full, '2026-02-01', 'Corner Shop', 'manual', groceries, sub(chk, 'cash'), '10.00');
  await post(full, '2026-02-02', 'Book Store', 'manual', groceries, sub(chk, 'cash'), '15.00');
  groceryEntry = (await post(full, recentDay(), 'Grocery Co.', 'manual', groceries, sub(chk, 'cash'), '84.20')).id;
  await post(home, '2026-01-15', 'opening balance', 'opening', sub(homeChk, 'cash'), key(home, 'opening_balance_equity'), '7000.00');
  await post(other, '2026-01-15', 'opening balance', 'opening', sub(otherChk, 'cash'), key(other, 'opening_balance_equity'), '98765.43');
  return { full, empty, zero, home, other, groceryEntry };
}
