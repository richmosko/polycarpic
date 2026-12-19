// POLY-216: the books linked-entries.spec.ts drives (DESIGN styled-screens/linked-entries.html @ 908fafce). `Linked Trust` is the review owner's, the review
// viewer a viewer of it. It holds Primary Checking ··1234 at Bank Y with a feed (a provider account linked to it, imported rows from 2026-02-20 and one For
// review row, Stripe Payout +1,500.00 on 2026-03-10: the possible duplicate), a Brokerage ··4821 at Custodian X with a feed from the same day, and a Spare Checking with no feed (Adjust balance is disabled there).
// The connection, batch and raw rows are superuser statements (what the import job writes); the accounts come from @poly/ledger in the owner's session.
// Nothing is posted here but the one opening on Savings (through the ledger writer, no journal SQL): every other journal row in the spec is made through the page.
type Must = (sql: string, db?: string, as?: { role: string }) => { rows: string[][] };
type Tenant = <T>(uid: string, fn: (tx: any) => Promise<T>) => Promise<T>;
type Ledger = typeof import('@poly/ledger');
export type SeededLinked = { entity: string; db: string; checking: string; brokerage: string; bare: string; card: string; savings: string; closed: string; feedStart: string; dupDate: string; noFeed: { entity: string; account: string; raw: string } };

export async function seedLinked(o: { db: string; must: Must; asUserSql: (uid: string, db: string) => string; users: Record<'owner' | 'viewer', string>; tenant: Tenant; L: Ledger }): Promise<SeededLinked> {
  const { db, must, users: u, tenant, L } = o;
  const one = (sql: string) => must(sql, db).rows[0]![0]!;
  // POLY-209: bare keeps this fixture's chart as before 0060
  must(`BEGIN; ${o.asUserSql(u.owner, db)}\nINSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'trust'), 'Linked Trust', 'trust_grantor', 'bare');\nCOMMIT;`, db, { role: 'poly_app' });
  const entity = one(`SELECT id FROM public.entity WHERE name = 'Linked Trust'`);
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${entity}', '${u.viewer}', 'viewer')`, db);
  const make = (name: string, institution: string, accountType: (typeof L.ACCOUNT_TYPES)[number], numberLast4?: string) =>
    tenant(u.owner, async (tx) => (await L.createCustodialAccount(tx, { entityId: entity, name, institution, accountType, ...(numberLast4 ? { numberLast4 } : {}) })).id);
  const checking = await make('Primary Checking', 'Bank Y', 'checking', '1234');
  const brokerage = await make('Brokerage', 'Custodian X', 'brokerage', '4821');
  const bare = await make('Spare Checking', 'Bank Y', 'checking', '9999');
  // ux-216's recheck: a card (liability) with a feed and one bank row, so the adjust-card state is reachable
  // ruling §8 / V12: a savings account whose opening (2026-02-10, posted through the ledger writer) already counts a later-arriving bank row dated the same day
  const savings = await make('Savings', 'Bank Y', 'savings', '5555');
  const card = await make('Travel Card', 'Bank Z', 'credit_card', '7777');
  const connection = one(`INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id) VALUES ('${entity}', 'fake', 'aggregator', '${u.owner}') RETURNING id`);
  const account = one(`INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name, custodial_account_id, tracked) VALUES ('${entity}', '${connection}', 'e2e-linked-${entity}', 'Primary Checking', '${checking}', true) RETURNING id`);
  const batch = one(`INSERT INTO public.import_batch (entity_id, connection_id, status, range_from, range_to, finished_at) VALUES ('${entity}', '${connection}', 'done', '2026-02-01', '2026-03-31', now()) RETURNING id`);
  const feedStart = '2026-02-20';
  const dupDate = '2026-03-10';
  const raw = (payee: string, amount: string, date: string, n: number) =>
    one(`INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, dedup_hash)
      VALUES ('${entity}', '${connection}', '${batch}', '${account}', '${date}', ${amount}, 'USD', '${payee}', sha256(convert_to('${entity}|${payee}|${amount}|${date}|${n}', 'UTF8'))) RETURNING id`);
  // F2: the brokerage needs a feed start for Adjust balance to be offered (Spare Checking stays without one, for the disabled-menu case)
  const brokerAccount = one(`INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name, custodial_account_id, tracked) VALUES ('${entity}', '${connection}', 'e2e-broker-${entity}', 'Brokerage', '${brokerage}', true) RETURNING id`);
  one(`INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, dedup_hash)
    VALUES ('${entity}', '${connection}', '${batch}', '${brokerAccount}', '${feedStart}', -3.00, 'USD', 'Broker fee', sha256(convert_to('${entity}|broker|1', 'UTF8'))) RETURNING id`);
  const cardAccount = one(`INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name, custodial_account_id, tracked) VALUES ('${entity}', '${connection}', 'e2e-card-${entity}', 'Travel Card', '${card}', true) RETURNING id`);
  one(`INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, dedup_hash)
    VALUES ('${entity}', '${connection}', '${batch}', '${cardAccount}', '${feedStart}', -25.00, 'USD', 'Card purchase', sha256(convert_to('${entity}|card|1', 'UTF8'))) RETURNING id`);
  const savingsAccount = one(`INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name, custodial_account_id, tracked) VALUES ('${entity}', '${connection}', 'e2e-savings-${entity}', 'Savings', '${savings}', true) RETURNING id`);
  one(`INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, dedup_hash)
    VALUES ('${entity}', '${connection}', '${batch}', '${savingsAccount}', '${feedStart}', 1.00, 'USD', 'Interest', sha256(convert_to('${entity}|savings|1', 'UTF8'))) RETURNING id`);
  const savingsLedger = one(`SELECT id FROM public.ledger_account WHERE custodial_account_id = '${savings}'`);
  await tenant(u.owner, (tx) => L.postOpeningBalance(tx, entity, { accountId: savingsLedger, postingDate: '2026-02-10', amount: '100.00' }));
  one(`INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, dedup_hash)
    VALUES ('${entity}', '${connection}', '${batch}', '${savingsAccount}', '2026-02-10', -2100.00, 'USD', 'Rent', sha256(convert_to('${entity}|savings|2', 'UTF8'))) RETURNING id`);
  raw('Comcast', '-42.00', feedStart, 1);
  raw('Stripe Payout', '1500.00', dupDate, 2);
  // POLY-220: a feed is a stored range, opened through the map, no longer the first raw row's date. The fixture plants each started version as poly_journal (the
  // guard admits no other writer). 
  const openFeed = (custodial: string, provider: string, start: string) =>
    one(`SET ROLE poly_journal; WITH n AS (SELECT gen_random_uuid() AS id) INSERT INTO public.custodial_feed_range
      (id, entity_id, custodial_account_id, feed_id, kind, starts_on, connection_id, provider_account_id, actor_user_id)
      SELECT n.id, '${entity}', '${custodial}', n.id, 'started', DATE '${start}', '${connection}', '${provider}', '${u.owner}' FROM n RETURNING id; RESET ROLE;`);
  openFeed(checking, account, feedStart);
  openFeed(brokerage, brokerAccount, feedStart);
  openFeed(card, cardAccount, feedStart);
  // V12 (a bank row on the opening's own day, which the opening already counts) is the migration's legacy shape: a backfilled range from the first raw row's day, no actor.
  one(`SET ROLE poly_journal; WITH n AS (SELECT gen_random_uuid() AS id) INSERT INTO public.custodial_feed_range
      (id, entity_id, custodial_account_id, feed_id, kind, starts_on, connection_id, provider_account_id, actor_user_id)
      SELECT n.id, '${entity}', '${savings}', n.id, 'backfilled', DATE '2026-02-10', '${connection}', '${savingsAccount}', NULL FROM n RETURNING id; RESET ROLE;`);
  // an ended feed (design spec, the actions menu, "Feed ended"): it ran Jan 5 to Jan 31, 2026 (ends_on is the first day after it)
  const closed = await make('Closed Savings', 'Bank Y', 'savings', '3131');
  const closedAccount = one(`INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name, custodial_account_id, tracked) VALUES ('${entity}', '${connection}', 'e2e-closed-${entity}', 'Closed Savings', '${closed}', true) RETURNING id`);
  const first = openFeed(closed, closedAccount, '2026-01-05');
  one(`SET ROLE poly_journal; INSERT INTO public.custodial_feed_range (id, entity_id, custodial_account_id, feed_id, supersedes_id, kind, starts_on, ends_on, connection_id, provider_account_id, actor_user_id)
    VALUES (gen_random_uuid(), '${entity}', '${closed}', '${first}', '${first}', 'ended', DATE '2026-01-05', DATE '2026-02-01', '${connection}', '${closedAccount}', '${u.owner}') RETURNING id; RESET ROLE;`);
  // POLY-221 C7: its own entity (no Linked Trust count changes), Nofeed Trust: a provider account mapped to a custodial account with no feed range at
  // all (the product never makes one: the map opens a range), one imported row. For review holds it with neither date and offers no Post.
  must(`BEGIN; ${o.asUserSql(u.owner, db)}\nINSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'trust'), 'Nofeed Trust', 'trust_grantor', 'bare');\nCOMMIT;`, db, { role: 'poly_app' });
  const nfEntity = one(`SELECT id FROM public.entity WHERE name = 'Nofeed Trust'`);
  const nfCustodial = await tenant(u.owner, async (tx) => (await L.createCustodialAccount(tx, { entityId: nfEntity, name: 'Rainy Day Savings', institution: 'Bank Z', accountType: 'savings', numberLast4: '7070' })).id);
  const nfConnection = one(`INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id) VALUES ('${nfEntity}', 'fake', 'aggregator', '${u.owner}') RETURNING id`);
  const nfAccount = one(`INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name, custodial_account_id, tracked) VALUES ('${nfEntity}', '${nfConnection}', 'e2e-nofeed-${nfEntity}', 'Rainy Day Savings', '${nfCustodial}', true) RETURNING id`);
  const nfBatch = one(`INSERT INTO public.import_batch (entity_id, connection_id, status, range_from, range_to, finished_at) VALUES ('${nfEntity}', '${nfConnection}', 'done', '2026-02-01', '2026-03-31', now()) RETURNING id`);
  const nfRaw = one(`INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, dedup_hash)
    VALUES ('${nfEntity}', '${nfConnection}', '${nfBatch}', '${nfAccount}', '2026-03-02', 12.50, 'USD', 'Nofeed Interest', sha256(convert_to('${nfEntity}|nofeed|1', 'UTF8'))) RETURNING id`);
  if (one(`SELECT count(*) FROM public.custodial_feed_range WHERE custodial_account_id = '${nfCustodial}'`) !== '0') throw new Error('the fixture: Rainy Day Savings must have no feed range');
  return { entity, db, checking, brokerage, bare, card, savings, closed, feedStart, dupDate, noFeed: { entity: nfEntity, account: nfCustodial, raw: nfRaw } };
}
