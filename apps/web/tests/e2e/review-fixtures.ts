// POLY-191: the people, books and imported bank transactions transactions.spec.ts drives. Superuser users; the entities are the owner's
// inserts as poly_app under the identity marker; the bank account comes from @poly/ledger in the owner's session. The connection, batch
// and raw rows are superuser statements (what the import job writes), and the rules are the owner's inserts. No journal SQL here.
type Must = (sql: string, db?: string, as?: { role: string }) => { rows: string[][] };
export type ReviewUsers = Record<'owner' | 'viewer' | 'lone' | 'nobody', string>;
// `lone` and `nobody` name an entity that is not theirs. Web gives every signed-in user their own Person on first load, so `lone`'s
// one entity is that Person, seeded here with a bank transaction, and `nobody`'s is an empty one.
const PEOPLE: [key: keyof ReviewUsers, name: string][] = [['owner', 'Rhea Owner'], ['viewer', 'Val Viewer'], ['lone', 'Lou Lone'], ['nobody', 'Noa Nobody']];

/** The name each review user is seeded with: what a trail shows for an entry that user posted. */
export const REVIEW_NAMES = Object.fromEntries(PEOPLE) as ReviewUsers;

export function seedReviewUsers(o: { db: string; hash: string; must: Must }): ReviewUsers {
  return Object.fromEntries(PEOPLE.map(([key, name]) => {
    const id = o.must(`INSERT INTO public."user" (name, email, email_verified) VALUES ('${name}', 'rev-${key}@e2e.test', true) RETURNING id`, o.db).rows[0]![0]!;
    o.must(`INSERT INTO public.account (account_id, provider_id, user_id, password) VALUES ('${id}', 'credential', '${id}', '${o.hash}')`, o.db);
    return [key, id];
  })) as ReviewUsers;
}

/** `secrets`: every string of Foreign Trust that no non-member may be sent; `foreignPosted`: its posted bank transaction. */
export type SeededReview = { books: string; bulk: string; looks: string; db: string; foreign: string; foreignPosted: string; foreignAccount: string; secrets: string[];
  /** `lone`'s Person's Office supplies category (a postable account the list sends; the group root is not), and every account of every other entity seeded by now. */
  loneExpenses: string; notHers: string[] };
export const BULK_ROWS = 201; // three parts: 100, 100, 1

type Tenant = <T>(uid: string, fn: (tx: any) => Promise<T>) => Promise<T>;
type Ledger = typeof import('@poly/ledger');

export async function seedReview(o: { db: string; must: Must; asUserSql: (uid: string, db: string) => string; users: ReviewUsers; tenant: Tenant; L: Ledger }): Promise<SeededReview> {
  const { db, must, users: u, tenant, L } = o;
  const asOwner = (sql: string) => must(`BEGIN; ${o.asUserSql(u.owner, db)}\n${sql}\nCOMMIT;`, db, { role: 'poly_app' });
  const one = (sql: string) => must(sql, db).rows[0]![0]!;
  // `Review Trust` is the one the flows change; `Bulk Trust` only meets a stubbed server; `Look Trust` is only read.
  // With `self`, the books are that user's own Person (made here as web makes it); without it, a Trust of the owner's the viewer reads.
  const entity = async (name: string, self?: string) => {
    const writer = self ?? u.owner;
    must(`BEGIN; ${o.asUserSql(writer, db)}\n${self
      ? `INSERT INTO public.entity (type_id, name, self_user_id) SELECT id, '${name}', '${self}' FROM public.entity_type WHERE system_key = 'person';`
      // POLY-209: bare keeps this fixture's chart as before 0060
      : `INSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'trust'), '${name}', 'trust_grantor', 'bare');`}\nCOMMIT;`, db, { role: 'poly_app' });
    const id = one(`SELECT id FROM public.entity WHERE name = '${name}'`);
    if (!self) must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${id}', '${u.viewer}', 'viewer')`, db);
    const custodial = await tenant(writer, async (tx) => (await L.createCustodialAccount(tx, { entityId: id, name: 'Primary Checking', institution: 'Bank Y', accountType: 'checking' })).id);
    const connection = one(`INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id) VALUES ('${id}', 'fake', 'aggregator', '${writer}') RETURNING id`);
    const account = one(`INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name, custodial_account_id, tracked) VALUES ('${id}', '${connection}', 'e2e-${id}', 'Primary Checking', '${custodial}', true) RETURNING id`);
    // POLY-220: bank rows on a mapped account are held until a feed range covers their dates; the feed is a started range from before the rows
    one(`SET ROLE poly_journal; WITH n AS (SELECT gen_random_uuid() AS id) INSERT INTO public.custodial_feed_range
      (id, entity_id, custodial_account_id, feed_id, kind, starts_on, connection_id, provider_account_id, actor_user_id)
      SELECT n.id, '${id}', '${custodial}', n.id, 'started', DATE '2025-12-01', '${connection}', '${account}', '${writer}' FROM n RETURNING id; RESET ROLE;`);
    const batch = one(`INSERT INTO public.import_batch (entity_id, connection_id, status, range_from, range_to, finished_at) VALUES ('${id}', '${connection}', 'done', '2026-01-01', '2026-01-31', now()) RETURNING id`);
    const expenses = await tenant(writer, async (tx) => (await L.createAccount(tx, id, { parentId: one(`SELECT id FROM public.ledger_account WHERE entity_id = '${id}' AND system_key = 'living_expense'`), name: 'Office supplies', taxTag: 'not_deductible' })).id);
    // an income category, so a credit has somewhere to go (the base chart's Income group takes no postings itself)
    await tenant(writer, async (tx) => L.createAccount(tx, id, { parentId: one(`SELECT id FROM public.ledger_account WHERE entity_id = '${id}' AND system_key = 'income'`), name: 'Consulting income', taxTag: 'ordinary_income' }));
    const raw = (payee: string, amount: string, date: string, n = 0) =>
      one(`INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, dedup_hash)
        VALUES ('${id}', '${connection}', '${batch}', '${account}', '${date}', ${amount}, 'USD', '${payee}', sha256(convert_to('${id}|${payee}|${amount}|${date}|${n}', 'UTF8'))) RETURNING id`);
    const rule = (pattern: string, source: string, offset: string = expenses) =>
      asOwner(`INSERT INTO public.rule (entity_id, match_kind, pattern, offset_account_id, source_raw_transaction_id) VALUES ('${id}', 'equals', '${pattern}', '${offset}', '${source}');`);
    return { id, raw, rule, connection, batch, account };
  };

  const books = await entity('Review Trust');
  books.rule('office supply co.', books.raw('Office Supply Co.', '-84.20', '2026-01-12'));
  books.rule('blue bottle coffee', books.raw('Blue Bottle Coffee', '-6.50', '2026-01-12'));
  books.rule('philz coffee', books.raw('Philz Coffee', '-4.25', '2026-01-12'));
  // ruling §3 (lead's call b): a rule whose target is a group root stops suggesting; its row is bare
  books.rule('root rule co.', books.raw('Root Rule Co.', '-3.00', '2026-01-10'), one(`SELECT id FROM public.ledger_account WHERE entity_id = '${books.id}' AND system_key = 'living_expense'`));
  books.raw('Stripe Payout', '1500.00', '2026-01-11');
  books.raw('Amazon', '-42.18', '2026-01-11');

  const looks = await entity('Look Trust');
  looks.rule('office supply co.', looks.raw('Office Supply Co.', '-84.20', '2026-01-12'));

  const bulk = await entity('Bulk Trust');
  bulk.rule('bulk vendor', bulk.raw('Bulk Vendor', '-1.00', '2026-01-12'));
  must(`INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, dedup_hash)
    SELECT '${bulk.id}', '${bulk.connection}', '${bulk.batch}', '${bulk.account}', '2026-01-12', -1.00, 'USD', 'Bulk Vendor', sha256(convert_to('bulk-' || i, 'UTF8')) FROM generate_series(2, ${BULK_ROWS}) i`, db);

  const lones = await entity('Lou Lone', u.lone);
  lones.raw('Lone Own Bakery', '-9.00', '2026-01-12');

  // Foreign Trust: a bank transaction with a saved line, one a rule fills, and one its owner posts in the spec (through the app's own
  // route: the posting package is server only).
  const foreign = await entity('Foreign Trust');
  await tenant(u.owner, (tx) => L.createAccount(tx, foreign.id, { parentId: one(`SELECT id FROM public.ledger_account WHERE entity_id = '${foreign.id}' AND system_key = 'living_expense'`), name: 'XCANARY-ACCOUNT', taxTag: 'not_deductible' }));
  const account = one(`SELECT id FROM public.ledger_account WHERE entity_id = '${foreign.id}' AND name = 'XCANARY-ACCOUNT'`);
  const drafted = foreign.raw('XCANARY-DRAFTED', '-11.00', '2026-01-12');
  asOwner(`INSERT INTO public.draft (entity_id, raw_transaction_id) VALUES ('${foreign.id}', '${drafted}');
    INSERT INTO public.draft_line (entity_id, draft_id, line_no, account_id, side, amount) SELECT entity_id, id, 1, '${account}', 'debit', 11 FROM public.draft WHERE raw_transaction_id = '${drafted}';`);
  const ruled = foreign.raw('XCANARY-RULED', '-12.00', '2026-01-12');
  asOwner(`INSERT INTO public.rule (entity_id, match_kind, pattern, offset_account_id, source_raw_transaction_id) VALUES ('${foreign.id}', 'equals', 'xcanary-ruled', '${account}', '${ruled}');`);
  const rule = one(`SELECT id FROM public.rule WHERE entity_id = '${foreign.id}'`);
  const posted = foreign.raw('XCANARY-POSTED', '-13.00', '2026-01-12');
  const loneExpenses = one(`SELECT id FROM public.ledger_account WHERE entity_id = '${lones.id}' AND name = 'Office supplies'`);
  const notHers = must(`SELECT id FROM public.ledger_account WHERE entity_id <> '${lones.id}'`, db).rows.map((r) => r[0]!);
  return {
    loneExpenses, notHers,
    books: books.id, bulk: bulk.id, looks: looks.id, db, foreign: foreign.id, foreignPosted: posted, foreignAccount: account,
    secrets: [foreign.id, drafted, ruled, posted, 'XCANARY-DRAFTED', 'XCANARY-RULED', 'XCANARY-POSTED', account, 'XCANARY-ACCOUNT', rule, 'xcanary-ruled'],
  };
}
