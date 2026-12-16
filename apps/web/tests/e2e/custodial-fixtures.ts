// POLY-108: the people and entities custodial-accounts.spec.ts drives. Superuser users; the entities are the owner's inserts as poly_app under
// the identity marker; the custodial accounts, their ledger sub-accounts and the opening entries go through @poly/ledger as the owner's
// session, as the app writes them (createCustodialAccount, subAccountFor, postEntry), so the chart (the entity trigger's seed), the RLS and
// the balance rule are all exercised and no journal SQL is written here (the U5 lint rule). The viewer's seat is a superuser statement.
import { HAND_GUARDS_OFF, HAND_GUARDS_ON } from '../../../../tests/db/helpers/hand-guards.ts';
type Must = (sql: string, db?: string, as?: { role: string }) => { rows: string[][] };
export type CustodialUsers = Record<'owner' | 'viewer', string>;
const PEOPLE: [key: keyof CustodialUsers, name: string][] = [['owner', 'Cora Owner'], ['viewer', 'Vic Viewer']];

export function seedCustodialUsers(o: { db: string; hash: string; must: Must }): CustodialUsers {
  return Object.fromEntries(PEOPLE.map(([key, name]) => {
    const id = o.must(`INSERT INTO public."user" (name, email, email_verified) VALUES ('${name}', 'cus-${key}@e2e.test', true) RETURNING id`, o.db).rows[0]![0]!;
    o.must(`INSERT INTO public.account (account_id, provider_id, user_id, password) VALUES ('${id}', 'credential', '${id}', '${o.hash}')`, o.db);
    return [key, id];
  })) as CustodialUsers;
}

export type SeededCustodial = { empty: string; full: string; taxOnly: string };
/** The figures the spec asserts, in dollars, as DESIGN's #no-prices draws the shapes (checking, brokerage, card, crypto). */
export const FIGURES = { totalsBook: '$224,644.75', totalsCash: '$31,139.73', owed: '−$1,204.00', net: '$223,440.75' };

type Tenant = <T>(uid: string, fn: (tx: any) => Promise<T>) => Promise<T>;
type Ledger = typeof import('@poly/ledger');

export async function seedCustodial(o: { db: string; must: Must; asUserSql: (uid: string, db: string) => string; users: CustodialUsers; tenant: Tenant; L: Ledger }): Promise<SeededCustodial> {
  const { db, must, users: u, tenant, L } = o;
  const asOwner = (sql: string) => must(`BEGIN; ${o.asUserSql(u.owner, db)}\n${sql}\nCOMMIT;`, db, { role: 'poly_app' });
  const idOf = (name: string) => must(`SELECT id FROM public.entity WHERE name = '${name}'`, db).rows[0]![0]!;
  for (const name of ['Custodial Empty', 'Custodial Full', 'Custodial Tax Only'])
    // POLY-209: bare keeps this fixture's chart as before 0060
    asOwner(`INSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'trust'), '${name}', 'trust_grantor', 'bare');`);
  const [empty, full, taxOnly] = ['Custodial Empty', 'Custodial Full', 'Custodial Tax Only'].map(idOf) as [string, string, string];
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${empty}', '${u.viewer}', 'viewer'), ('${full}', '${u.viewer}', 'viewer'), ('${taxOnly}', '${u.viewer}', 'viewer')`, db);

  // The accounts, as the API's create does: the custodial row and its sub-accounts in the owner's session.
  const make = (name: string, institution: string, accountType: (typeof L.ACCOUNT_TYPES)[number], numberLast4?: string) =>
    tenant(u.owner, async (tx) => (await L.createCustodialAccount(tx, { entityId: full, name, institution, accountType, ...(numberLast4 ? { numberLast4 } : {}) })).id);
  const checking = await make('Primary Checking', 'Bank Y', 'checking', '1234');
  const brokerage = await make('Brokerage', 'Custodian X', 'brokerage', '4821');
  const card = await make('Visa', 'Bank Y', 'credit_card', '2208');
  const wallet = await make('Crypto Wallet', 'Coinbase', 'crypto_wallet');
  const marketable = await tenant(u.owner, (tx) => L.subAccountFor(tx, brokerage, 'marketable'));
  await tenant(u.owner, (tx) => L.createCustodialAccount(tx, { entityId: taxOnly, name: 'IRS', institution: 'IRS', accountType: 'tax_authority' }));

  const sub = (cust: string, nature: string | null) =>
    must(`SELECT id FROM public.ledger_account WHERE custodial_account_id = '${cust}' ${nature ? `AND nature_class = '${nature}'` : ''}`, db).rows[0]![0]!;
  const obe = must(`SELECT id FROM public.ledger_account WHERE entity_id = '${full}' AND system_key = 'opening_balance_equity'`, db).rows[0]![0]!;
  /** One balanced opening entry: `amount` to `account`, the opposite to `other` (Opening Balance Equity unless said). */
  const open = (account: string, amount: string, other = obe) =>
    tenant(u.owner, (tx) =>
      L.postEntry(tx, {
        sourceRef: 'opening', // POLY-216 SC1/SC8: every entry carries a marker
        entityId: full,
        postingDate: '2026-01-15',
        description: 'opening balance',
        lines: [
          { accountId: account, currency: 'USD', nativeAmount: amount, baseAmount: amount },
          { accountId: other, currency: 'USD', nativeAmount: `-${amount}`, baseAmount: `-${amount}` },
        ],
      }),
    );
  // POLY-216 (seceng §4.3, recorded in qa-fixture-changes.md): two of these six balances sit on a securities and an alternative sub-account, which only the lot and
  // wallet loops will own and no hand marker admits; the hand-entry guards are off while this one-shot seed runs (a throwaway e2e database), then armed again.
  must(HAND_GUARDS_OFF, db);
  try {
    await open(sub(checking, 'cash'), '17634.75');
    await open(sub(brokerage, 'cash'), '13504.98');
    await open(marketable, '186605.02');
    await open(sub(wallet, 'alternative'), '6900.00');
    // the card owes: Opening Balance Equity is the debit side, the liability the credit
    await open(obe, '1204.00', sub(card, null));
  } finally {
    must(HAND_GUARDS_ON, db);
  }
  return { empty, full, taxOnly };
}
