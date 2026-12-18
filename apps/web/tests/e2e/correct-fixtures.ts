// POLY-219: the books correct-imported.spec.ts drives (DESIGN styled-screens/correct-imported.html, spec § Correcting an imported entry @ 23945081).
// `Correct Trust` is the review owner's; the review viewer is a viewer of it. Primary Checking at Bank Y has a feed from 2026-02-01, and every bank
// row below is posted as an imported entry in the owner's session: the entry through @poly/ledger (postEntry, marker import), then each row's draft
// linked to it as poly_app (what posting.confirm does). One entry per test that changes it, so no test reads another's result.
// The one corrected entry (`corrected`) is corrected here only when the build exports correctImportEntry; before the build the spec's cases on it fail.
type Must = (sql: string, db?: string, as?: { role: string }) => { rows: string[][] };
type Tenant = <T>(uid: string, fn: (tx: any) => Promise<T>) => Promise<T>;
type Ledger = typeof import('@poly/ledger');
export type Posted = { entry: string; rows: string[] };
export type SeededCorrect = {
  entity: string; db: string; checking: string;
  restaurants: string; groceries: string; coffee: string;
  quick: Posted; dbl: Posted; enter: Posted; blank: Posted; split: Posted; grouped: Posted; grouped3: Posted; transfer: Posted; twice: Posted;
  raced: Posted; inactive: Posted; network: Posted; corrected: Posted & { replacement: string | null };
};

export async function seedCorrect(o: { db: string; must: Must; asUserSql: (uid: string, db: string) => string; users: Record<'owner' | 'viewer', string>; tenant: Tenant; L: Ledger }): Promise<SeededCorrect> {
  const { db, must, users: u, tenant, L } = o;
  const one = (sql: string) => must(sql, db).rows[0]![0]!;
  // POLY-209: bare keeps this fixture's chart as before 0060
  must(`BEGIN; ${o.asUserSql(u.owner, db)}\nINSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'trust'), 'Correct Trust', 'trust_grantor', 'bare');\nCOMMIT;`, db, { role: 'poly_app' });
  const entity = one(`SELECT id FROM public.entity WHERE name = 'Correct Trust'`);
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${entity}', '${u.viewer}', 'viewer')`, db);
  const living = one(`SELECT id FROM public.ledger_account WHERE entity_id = '${entity}' AND system_key = 'living_expense'`);
  const category = (name: string) => tenant(u.owner, async (tx) => (await L.createAccount(tx, entity, { parentId: living, name, taxTag: 'not_deductible' })).id);
  const restaurants = await category('Restaurants');
  const groceries = await category('Groceries');
  const coffee = await category('Coffee shops');
  const make = (name: string, accountType: 'checking' | 'savings', last4: string) =>
    tenant(u.owner, async (tx) => (await L.createCustodialAccount(tx, { entityId: entity, name, institution: 'Bank Y', accountType, numberLast4: last4 })).id);
  const checking = await make('Primary Checking', 'checking', '1234');
  const savings = await make('Savings', 'savings', '5555');
  const connection = one(`INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id) VALUES ('${entity}', 'fake', 'aggregator', '${u.owner}') RETURNING id`);
  const batch = one(`INSERT INTO public.import_batch (entity_id, connection_id, status, range_from, range_to, finished_at) VALUES ('${entity}', '${connection}', 'done', '2026-02-01', '2026-03-31', now()) RETURNING id`);
  const ledgerOf = (custodial: string) => one(`SELECT id FROM public.ledger_account WHERE custodial_account_id = '${custodial}'`);
  const feed = (custodial: string, ref: string) => {
    const pa = one(`INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name, custodial_account_id, tracked) VALUES ('${entity}', '${connection}', '${ref}-${entity}', '${ref}', '${custodial}', true) RETURNING id`);
    one(`SET ROLE poly_journal; WITH n AS (SELECT gen_random_uuid() AS id) INSERT INTO public.custodial_feed_range
      (id, entity_id, custodial_account_id, feed_id, kind, starts_on, connection_id, provider_account_id, actor_user_id)
      SELECT n.id, '${entity}', '${custodial}', n.id, 'started', DATE '2026-02-01', '${connection}', '${pa}', '${u.owner}' FROM n RETURNING id; RESET ROLE;`);
    return pa;
  };
  const paChecking = feed(checking, 'chk');
  const paSavings = feed(savings, 'sav');
  let n = 0;
  const raw = (pa: string, payee: string, amount: string, date: string) =>
    one(`INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, dedup_hash)
      VALUES ('${entity}', '${connection}', '${batch}', '${pa}', '${date}', ${amount}, 'USD', '${payee}', sha256(convert_to('${entity}|${payee}|${++n}', 'UTF8'))) RETURNING id`);
  /** An imported entry over `rows` ([provider account, payee, amount]) on `date`: the bank lines as the bank says, the rest on `lines`. */
  const post = async (rows: [string, string, string][], date: string, description: string, lines: [string, string][]): Promise<Posted> => {
    const ids = rows.map(([pa, payee, amount]) => raw(pa, payee, amount, date));
    const bank = rows.map(([pa, , amount]) => [ledgerOf(pa === paChecking ? checking : savings), amount] as [string, string]);
    const entry = await tenant(u.owner, async (tx) => {
      const made = await L.postEntry(tx, { entityId: entity, postingDate: date, description, sourceRef: 'import',
        lines: [...bank, ...lines].map(([accountId, a]) => ({ accountId, currency: 'USD', nativeAmount: a, baseAmount: a })) });
      // ids are the database's own uuids, so inlining them is safe; execute takes a string (drizzle 0.45)
      for (const id of ids) {
        await tx.execute(`INSERT INTO public.draft (entity_id, raw_transaction_id) VALUES ('${entity}', '${id}')`);
        await tx.execute(`UPDATE public.draft SET entry_id = '${made.id}' WHERE raw_transaction_id = '${id}'`);
      }
      return made.id;
    });
    return { entry, rows: ids };
  };
  const one1 = (payee: string, amount: string, date: string, on = restaurants, description = payee) =>
    post([[paChecking, payee, amount]], date, description, [[on, amount.startsWith('-') ? amount.slice(1) : `-${amount}`]]);
  const quick = await one1('Whole Foods Market', '-84.12', '2026-03-02');
  const dbl = await one1('Corner Bakery', '-12.50', '2026-03-03');
  const enter = await one1('Bike Shop', '-40.00', '2026-03-04');
  const blank = await one1('Blank Payee', '-9.99', '2026-03-05', restaurants, '   ');
  const split = await one1('Market Run', '-100.00', '2026-03-06', groceries);
  const grouped = await post([[paChecking, 'Hardware North', '-10.00'], [paChecking, 'Hardware South', '-15.00']], '2026-03-07', 'Hardware', [[groceries, '25.00']]);
  // the drawn grouped state (three bank transactions), for the design-check shots; no case here corrects it
  const grouped3 = await post([[paChecking, 'Paint Store A', '-6.00'], [paChecking, 'Paint Store B', '-7.00'], [paChecking, 'Paint Store C', '-8.00']], '2026-03-09', 'Paint', [[groceries, '21.00']]);
  const transfer = await post([[paChecking, 'To savings', '-30.00'], [paSavings, 'From checking', '30.00']], '2026-03-08', 'Transfer', []);
  const raced = await one1('Raced Cafe', '-5.25', '2026-03-10');
  const inactive = await one1('Tea House', '-6.75', '2026-03-11');
  const network = await one1('Quiet Grill', '-18.00', '2026-03-12');
  const correctedE = await one1('Corrected Deli', '-21.00', '2026-03-13');
  // a Waiting row, ready to post on Groceries: its inline Post is refused by the spec (route) to raise the alert toast (A4)
  const waitingRaw = raw(paChecking, 'Refused Shop', '-11.00', '2026-03-20');
  await tenant(u.owner, async (tx) => {
    await tx.execute(`INSERT INTO public.draft (entity_id, raw_transaction_id) VALUES ('${entity}', '${waitingRaw}')`);
    await tx.execute(`INSERT INTO public.draft_line (entity_id, draft_id, line_no, account_id, side, amount)
      SELECT '${entity}', d.id, 1, '${groceries}', 'debit', 11.00 FROM public.draft d WHERE d.raw_transaction_id = '${waitingRaw}'`);
  });
  // changed twice by the quick path (the Principal's walk, finding 4)
  const twice = await one1('Twice Diner', '-14.00', '2026-03-14');
  let replacement: string | null = null;
  const fn = (L as Record<string, unknown>).correctImportEntry as undefined | ((...a: unknown[]) => Promise<{ replacement: { entryId: string } }>);
  if (typeof fn === 'function') {
    replacement = (await tenant(u.owner, (tx) => fn(tx, entity, correctedE.entry, { kind: 'import', description: 'Corrected Deli', lines: [{ accountId: groceries, side: 'debit', amount: '21.00', memo: null }] }))).replacement.entryId;
  }
  return { entity, db, checking, restaurants, groceries, coffee, quick, dbl, enter, blank, split, grouped, grouped3, transfer, twice, raced, inactive, network, corrected: { ...correctedE, replacement } };
}
