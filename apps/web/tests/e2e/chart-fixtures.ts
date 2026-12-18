// POLY-65: the people and books chart.spec.ts and bank-categories.spec.ts drive. Their own owner and viewer (one identity per spec family).
// `Chart Person` is the owner's Person (self_user_id), so the entity trigger seeds the 71-row Person template; `Chart Trust` is a Trust (the
// bare template: four empty groups) the viewer reads. Users are superuser inserts; the entities are the owner's inserts as poly_app under the
// identity marker; the custodial accounts and categories go through @poly/ledger in the owner's session; the bank rows and connection are
// superuser statements (what the import job writes); the map row is the owner's insert. No journal SQL here.
type Must = (sql: string, db?: string, as?: { role: string }) => { rows: string[][] };
export type ChartUsers = Record<'owner' | 'viewer', string>;
const PEOPLE: [key: keyof ChartUsers, name: string][] = [['owner', 'Cleo Chart'], ['viewer', 'Vera Viewer']];

export function seedChartUsers(o: { db: string; hash: string; must: Must }): ChartUsers {
  return Object.fromEntries(PEOPLE.map(([key, name]) => {
    const id = o.must(`INSERT INTO public."user" (name, email, email_verified) VALUES ('${name}', 'chart-${key}@e2e.test', true) RETURNING id`, o.db).rows[0]![0]!;
    o.must(`INSERT INTO public.account (account_id, provider_id, user_id, password) VALUES ('${id}', 'credential', '${id}', '${o.hash}')`, o.db);
    return [key, id];
  })) as ChartUsers;
}

/** The bank categories seeded on `person`: mapped (with its account's number and name), unmapped with waiting rows, and the ids the spec needs. */
export type SeededChart = {
  person: string; trust: string;
  /** POLY-210: a bare Business (the base chart only) the accounts.spec.ts cases add to, remove from and make inactive in; no other spec reads it. */
  accounts: string;
  mapped: { bank: string; number: string; name: string; waiting: number };
  unmapped: { bank: string; waiting: number };
  /** A bank category kept for the rapid-save case (map, remap, clear, map again without a reload): never touched by another case. */
  rapid: { bank: string };
  /** An account the owner may map to (a postable category) other than the mapped one: its number and name. */
  other: { number: string; name: string };
  /** A credit card with no liability account: its custodial name, and the raw row on it. */
  card: { name: string; payee: string };
  total: number;
};
export const BANK = { mapped: 'FOOD_AND_DRINK_GROCERIES', unmapped: 'TRAVEL_FLIGHTS', rapid: 'GENERAL_SERVICES_INSURANCE' };

type Tenant = <T>(uid: string, fn: (tx: any) => Promise<T>) => Promise<T>;
type Ledger = typeof import('@poly/ledger');

export async function seedChart(o: { db: string; must: Must; asUserSql: (uid: string, db: string) => string; users: ChartUsers; tenant: Tenant; L: Ledger }): Promise<SeededChart> {
  const { db, must, users: u, tenant, L } = o;
  const asOwner = (sql: string) => must(`BEGIN; ${o.asUserSql(u.owner, db)}\n${sql}\nCOMMIT;`, db, { role: 'poly_app' });
  const one = (sql: string) => must(sql, db).rows[0]![0]!;
  asOwner(`INSERT INTO public.entity (type_id, name, self_user_id) SELECT id, 'Chart Person', '${u.owner}' FROM public.entity_type WHERE system_key = 'person';`);
  // POLY-209: bare keeps this fixture's chart as before 0060
  asOwner(`INSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'trust'), 'Chart Trust', 'trust_grantor', 'bare');`);
  const person = one(`SELECT id FROM public.entity WHERE name = 'Chart Person'`);
  const trust = one(`SELECT id FROM public.entity WHERE name = 'Chart Trust'`);
  // POLY-209: bare keeps this fixture's chart as before 0060
  asOwner(`INSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'business'), 'Accounts Co', 'business_c_corp', 'bare');`);
  const accounts = one(`SELECT id FROM public.entity WHERE name = 'Accounts Co'`);
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${trust}', '${u.viewer}', 'viewer'), ('${person}', '${u.viewer}', 'viewer'), ('${accounts}', '${u.viewer}', 'viewer')`, db);

  const checking = await tenant(u.owner, async (tx) => (await L.createCustodialAccount(tx, { entityId: person, name: 'Chart Checking', institution: 'Bank Y', accountType: 'checking' })).id);
  const card = await tenant(u.owner, async (tx) => (await L.createCustodialAccount(tx, { entityId: person, name: 'Chart Visa', institution: 'Bank Y', accountType: 'credit_card' })).id);
  // the card loses its liability account: a card with none is the card_account_missing state (a real chart never reaches it through the app)
  must(`ALTER TABLE public.ledger_account DISABLE TRIGGER USER; DELETE FROM public.ledger_account WHERE custodial_account_id = '${card}' AND class = 'liability'; ALTER TABLE public.ledger_account ENABLE TRIGGER USER;`, db);

  const connection = one(`INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id) VALUES ('${person}', 'fake', 'aggregator', '${u.owner}') RETURNING id`);
  const batch = one(`INSERT INTO public.import_batch (entity_id, connection_id, status, range_from, range_to, finished_at) VALUES ('${person}', '${connection}', 'done', '2026-01-01', '2026-01-31', now()) RETURNING id`);
  const pa = (cust: string, ref: string) => one(`INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name, custodial_account_id, tracked) VALUES ('${person}', '${connection}', '${ref}', 'Acct ${ref}', '${cust}', true) RETURNING id`);
  const bankAcct = pa(checking, 'chart-checking');
  const cardAcct = pa(card, 'chart-card');
  const raw = (account: string, payee: string, amount: string, category: string | null, n: number) =>
    one(`INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, provider_category, dedup_hash)
      VALUES ('${person}', '${connection}', '${batch}', '${account}', '2026-01-12', ${amount}, 'USD', '${payee}', ${category ? `'${category}'` : 'NULL'}, sha256(convert_to('${person}|${payee}|${n}', 'UTF8'))) RETURNING id`);
  raw(bankAcct, 'Corner Grocer', '-31.40', BANK.mapped, 1);
  raw(bankAcct, 'Farm Stand', '-12.00', BANK.mapped, 2);
  raw(bankAcct, 'Airline Co', '-240.00', BANK.unmapped, 3);
  raw(bankAcct, 'No Category Inc', '-9.99', null, 4);
  raw(bankAcct, 'Cover Me Insurance', '-55.00', BANK.rapid, 6);
  raw(cardAcct, 'Card Merchant', '-12.00', null, 5);

  // the map: one postable category of the template (Groceries, under the living group) to the mapped bank category
  const pick = (name: string) => must(`SELECT id, number, name FROM public.ledger_account WHERE entity_id = '${person}' AND name = '${name}' AND tax_tag IS NOT NULL ORDER BY number LIMIT 1`, db).rows[0]!;
  const [mappedId, mappedNumber, mappedName] = pick('Groceries') as [string, string, string];
  const [, otherNumber, otherName] = pick('Restaurants') as [string, string, string];
  asOwner(`INSERT INTO public.provider_category_map (entity_id, provider, provider_category, account_id) VALUES ('${person}', 'fake', '${BANK.mapped}', '${mappedId}');`);
  return {
    person, trust, accounts,
    mapped: { bank: BANK.mapped, number: mappedNumber, name: mappedName, waiting: 2 },
    unmapped: { bank: BANK.unmapped, waiting: 1 },
    rapid: { bank: BANK.rapid },
    other: { number: otherNumber, name: otherName },
    card: { name: 'Chart Visa', payee: 'Card Merchant' },
    total: Number(one(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${person}'`)),
  };
}
