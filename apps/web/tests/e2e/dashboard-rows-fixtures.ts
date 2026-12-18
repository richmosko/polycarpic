// POLY-226: Dash Rows, the entity dashboard-rows.spec.ts drives: every kind of row DESIGN 5.2 #rows draws. Held by dashboard-fixtures.ts'
// owner and viewer (seeded there); no other spec lists it. Entries go through @poly/ledger in the owner's session, as the app writes them,
// and are all posted BEFORE any feed range is planted (a hand line inside a feed is refused). Ranges, connections and batches are the
// importer's rows, planted as superuser (ranges under poly_journal, as tests/db/helpers/feeds.ts plantRange does). No journal SQL here.
// Every date and time is relative to the seed, so the words hold whatever day the suite runs.
//
//   Bank Y checking        1,000.00 opening 40 days ago; -100.00 20 days ago; -30.00 10 days ago -> $870.00   fed 16 hours ago
//   Hometown ... checking  9,020.00 opening 40 days ago; -855.42 5 days ago -> $8,164.58      fed 9 days ago, later batch failed, link expired: stale
//   Bank Y savings         5,000.00 opening today (one point: the slot kept, nothing drawn)                     fed 2 hours ago
//   Bank Q savings         nothing posted                                                                        linked, never run: Not fed yet
//   Custodian X brokerage  cash 2,000.00 and marketable 30,000.00 opening 40 days ago                         fed 16 hours ago
//   Hardware store card    hand-made under Credit cards: owed 100.00 15 days ago, 214.99 from 3 days ago          no feed: no line
import { HAND_GUARDS_OFF, HAND_GUARDS_ON } from '../../../../tests/db/helpers/hand-guards.ts';
import type { DashUsers } from './dashboard-fixtures.ts';
type Must = (sql: string, db?: string, as?: { role: string }) => { rows: string[][] };
type Tenant = <T>(uid: string, fn: (tx: any) => Promise<T>) => Promise<T>;
type Ledger = typeof import('@poly/ledger');

export const ROWS_NAMES = {
  checking: 'Bank Y checking',
  stale: 'Hometown Community Credit Union everyday checking',
  savings: 'Bank Y savings',
  never: 'Bank Q savings',
  brokerage: 'Custodian X brokerage',
  hand: 'Hardware store card',
} as const;
export type SeededRows = { rows: string; seededAt: string };

const DAY = 86_400_000;
const ago = (ms: number): string => new Date(Date.now() - ms).toISOString();
const dayAgo = (n: number): string => new Date(Date.now() - n * DAY).toISOString().slice(0, 10);

export async function seedDashRows(o: { db: string; must: Must; asUserSql: (uid: string, db: string) => string; users: DashUsers; tenant: Tenant; L: Ledger }): Promise<SeededRows> {
  const { db, must, users: u, tenant, L } = o;
  const one = (sql: string) => must(sql, db).rows[0]![0]!;
  must(`BEGIN; ${o.asUserSql(u.owner, db)}\nINSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'trust'), 'Dash Rows', 'trust_grantor', 'bare');\nCOMMIT;`, db, { role: 'poly_app' });
  const e = one(`SELECT id FROM public.entity WHERE name = 'Dash Rows'`);
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${e}', '${u.viewer}', 'viewer')`, db);

  const make = (name: string, institution: string, accountType: (typeof L.ACCOUNT_TYPES)[number]) =>
    tenant(u.owner, async (tx) => (await L.createCustodialAccount(tx, { entityId: e, name, institution, accountType })).id);
  const sub = (cust: string, nature: string | null) => one(`SELECT id FROM public.ledger_account WHERE custodial_account_id = '${cust}' ${nature ? `AND nature_class = '${nature}'` : ''}`);
  const key = (k: string) => one(`SELECT id FROM public.ledger_account WHERE entity_id = '${e}' AND system_key = '${k}'`);
  const post = (date: string, description: string, sourceRef: 'opening' | 'manual', debit: string, credit: string, amount: string) =>
    tenant(u.owner, (tx) => L.postEntry(tx, { entityId: e, postingDate: date, description, sourceRef, lines: [
      { accountId: debit, currency: 'USD', nativeAmount: amount, baseAmount: amount },
      { accountId: credit, currency: 'USD', nativeAmount: `-${amount}`, baseAmount: `-${amount}` },
    ] }));

  const chk = await make(ROWS_NAMES.checking, 'Bank Y', 'checking');
  const stale = await make(ROWS_NAMES.stale, 'Hometown Credit Union', 'checking');
  const sav = await make(ROWS_NAMES.savings, 'Bank Y', 'savings');
  const never = await make(ROWS_NAMES.never, 'Bank Q', 'savings');
  const brk = await make(ROWS_NAMES.brokerage, 'Custodian X', 'brokerage');
  const marketable = await tenant(u.owner, (tx) => L.subAccountFor(tx, brk, 'marketable'));
  const groceries = await tenant(u.owner, async (tx) => (await L.createAccount(tx, e, { parentId: key('living_expense'), name: 'Groceries', taxTag: 'not_deductible' })).id);
  const handCard = await tenant(u.owner, async (tx) => (await L.createAccount(tx, e, { parentId: key('credit_cards'), name: ROWS_NAMES.hand })).id);
  const obe = key('opening_balance_equity');

  must(HAND_GUARDS_OFF, db);
  try {
    await post(dayAgo(40), 'opening balance', 'opening', marketable, obe, '30000.00');
  } finally {
    must(HAND_GUARDS_ON, db);
  }
  await post(dayAgo(40), 'opening balance', 'opening', sub(chk, 'cash'), obe, '1000.00');
  await post(dayAgo(20), 'Corner Shop', 'manual', groceries, sub(chk, 'cash'), '100.00');
  await post(dayAgo(10), 'Book Store', 'manual', groceries, sub(chk, 'cash'), '30.00');
  await post(dayAgo(40), 'opening balance', 'opening', sub(stale, 'cash'), obe, '9020.00');
  await post(dayAgo(5), 'Hardware', 'manual', groceries, sub(stale, 'cash'), '855.42');
  await post(dayAgo(0), 'opening balance', 'opening', sub(sav, 'cash'), obe, '5000.00');
  await post(dayAgo(40), 'opening balance', 'opening', sub(brk, 'cash'), obe, '2000.00');
  await post(dayAgo(15), 'Paint', 'manual', groceries, handCard, '100.00');
  await post(dayAgo(3), 'Lumber', 'manual', groceries, handCard, '114.99');

  // the feeds: one connection each, planted after every entry
  const feed = (cust: string, ref: string): string => {
    const conn = one(`INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id) VALUES ('${e}', 'fake', 'aggregator', '${u.owner}') RETURNING id`);
    const pa = one(`INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name, custodial_account_id, tracked) VALUES ('${e}', '${conn}', 'rows-${ref}', 'Acct rows-${ref}', '${cust}', true) RETURNING id`);
    must(`BEGIN; SET LOCAL ROLE poly_journal; INSERT INTO public.custodial_feed_range (id, entity_id, custodial_account_id, feed_id, kind, starts_on, connection_id, provider_account_id)
      SELECT n.id, '${e}', '${cust}', n.id, 'backfilled', DATE '${dayAgo(60)}', '${conn}', '${pa}' FROM (SELECT gen_random_uuid() AS id) n; COMMIT;`, db);
    return conn;
  };
  const batch = (conn: string, status: 'done' | 'failed', finished: string) =>
    must(`INSERT INTO public.import_batch (entity_id, connection_id, status, started_at, finished_at, range_from, range_to, failure_code)
      VALUES ('${e}', '${conn}', '${status}', TIMESTAMPTZ '${finished}' - interval '5 minutes', TIMESTAMPTZ '${finished}', DATE '${dayAgo(60)}', DATE '${dayAgo(0)}', ${status === 'failed' ? "'internal'" : 'NULL'})`, db);
  batch(feed(chk, 'chk'), 'done', ago(16 * 3_600_000 + 60_000));
  const cH = feed(stale, 'stale');
  batch(cH, 'done', ago(9 * DAY + 3_600_000));
  batch(cH, 'failed', ago(DAY));
  must(`UPDATE public.provider_connection SET link_health = 'token_expired' WHERE id = '${cH}'`, db);
  batch(feed(sav, 'sav'), 'done', ago(2 * 3_600_000 + 60_000));
  feed(never, 'never');
  batch(feed(brk, 'brk'), 'done', ago(16 * 3_600_000 + 60_000));
  return { rows: e, seededAt: new Date().toISOString() };
}
