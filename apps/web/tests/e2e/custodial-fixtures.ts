// POLY-108: the people and entities custodial-accounts.spec.ts drives. Superuser users; the entities, the custodial rows, their ledger
// sub-accounts and the opening entries are the owner's inserts as poly_app under the identity marker, as the app writes them, so the chart
// (the entity trigger's seed), the RLS and the balance rule are all exercised. The viewer's seat is a superuser statement.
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

export function seedCustodial(o: { db: string; must: Must; asUserSql: (uid: string, db: string) => string; users: CustodialUsers }): SeededCustodial {
  const { db, must, users: u } = o;
  const asOwner = (sql: string) => must(`BEGIN; ${o.asUserSql(u.owner, db)}\n${sql}\nCOMMIT;`, db, { role: 'poly_app' });
  const idOf = (name: string) => must(`SELECT id FROM public.entity WHERE name = '${name}'`, db).rows[0]![0]!;
  for (const name of ['Custodial Empty', 'Custodial Full', 'Custodial Tax Only'])
    asOwner(`INSERT INTO public.entity (type_id, name, tax_classification) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'trust'), '${name}', 'trust_grantor');`);
  const [empty, full, taxOnly] = ['Custodial Empty', 'Custodial Full', 'Custodial Tax Only'].map(idOf) as [string, string, string];
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${empty}', '${u.viewer}', 'viewer'), ('${full}', '${u.viewer}', 'viewer'), ('${taxOnly}', '${u.viewer}', 'viewer')`, db);
  const E = `'${full}'`;
  const cust = (name: string, inst: string, type: string, mask: string | null) =>
    `INSERT INTO public.custodial_account (entity_id, name, institution, account_type, number_mask) VALUES (${E}, '${name}', '${inst}', '${type}', ${mask ? `'${mask}'` : 'NULL'});`;
  const sub = (custName: string, number: string, parentNo: string, nature: string | null, cls: string, side: string, name: string) =>
    `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, nature_class, custodial_account_id)
     SELECT ${E}, '${number}', '${name}', '${cls}', '${side}', 'USD', p.id, ${nature ? `'${nature}'` : 'NULL'}, c.id
     FROM public.ledger_account p, public.custodial_account c WHERE p.entity_id = ${E} AND p.number = '${parentNo}' AND c.entity_id = ${E} AND c.name = '${custName}';`;
  /** One balanced opening entry: `amount` to the account numbered `acct`, the opposite to Opening Balance Equity (31). */
  const open = (acct: string, amount: string, other = '31') =>
    `WITH e AS (INSERT INTO public.journal_entry (entity_id, posting_date, description) VALUES (${E}, '2026-01-15', 'opening ${acct}') RETURNING id)
     INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount)
     SELECT e.id, ${E}, v.n, a.id, 'USD', v.amt::numeric, v.amt::numeric FROM e,
       (VALUES (1, '${acct}', '${amount}'), (2, '${other}', '-${amount.replace('-', '')}')) AS v(n, num, amt)
       JOIN public.ledger_account a ON a.entity_id = ${E} AND a.number = v.num;`;
  asOwner([
    cust('Primary Checking', 'Bank Y', 'checking', '1234'), sub('Primary Checking', '11-001', '11', 'cash', 'asset', 'debit', 'Bank Y checking'),
    cust('Brokerage', 'Custodian X', 'brokerage', '4821'), sub('Brokerage', '11-002', '11', 'cash', 'asset', 'debit', 'Custodian X brokerage'),
    sub('Brokerage', '13-001', '13', 'marketable', 'asset', 'debit', 'Custodian X brokerage'),
    cust('Visa', 'Bank Y', 'credit_card', '2208'), sub('Visa', '21-001', '21', null, 'liability', 'credit', 'Bank Y credit card'),
    cust('Crypto Wallet', 'Coinbase', 'crypto_wallet', null), sub('Crypto Wallet', '14-001', '14', 'alternative', 'asset', 'debit', 'Coinbase crypto wallet'),
    open('11-001', '17634.75'), open('11-002', '13504.98'), open('13-001', '186605.02'), open('14-001', '6900.00'),
    // the card owes: Opening Balance Equity is the debit side, the liability the credit
    open('31', '1204.00', '21-001'),
  ].join('\n'));
  // an entity with only a tax authority reads as empty (arch-ruling 9.1 item 11)
  asOwner(`INSERT INTO public.custodial_account (entity_id, name, institution, account_type) VALUES ('${taxOnly}', 'IRS', 'IRS', 'tax_authority');`);
  return { empty, full, taxOnly };
}
