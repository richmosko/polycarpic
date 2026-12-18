// POLY-222: the books ungroup.spec.ts drives (DESIGN styled-screens/ungroup-entry.html @ 16b894ca). `Ungroup Trust` is the review owner's; the review
// viewer is a viewer of it. Primary Checking and Savings at Bank Y have feeds from 2026-02-01. Each imported entry is written as posting.confirm writes it:
// the entry through @poly/ledger (marker import), each bank line's memo the cleaned payee (plain ASCII here, so the payee itself), then each row's
// draft linked to it as poly_app. One entry per test that changes it, so no test reads another's result.
// `done` is ungrouped here only when the build exports ungroupImportEntry; before the build the cases on it fail.
type Must = (sql: string, db?: string, as?: { role: string }) => { rows: string[][] };
type Tenant = <T>(uid: string, fn: (tx: any) => Promise<T>) => Promise<T>;
type Ledger = typeof import('@poly/ledger');
export type Posted = { entry: string; rows: string[] };
export type SeededUngroup = {
  entity: string; db: string; suspense: string; restaurants: string; groceries: string;
  pair: Posted; three: Posted; unmatched: Posted; single: Posted; transfer: Posted; zero: Posted; refused: Posted; phone: Posted; twoCat: Posted; wrap: Posted; trio: Posted & { successors: string[] };
  done: Posted & { successors: string[] };
};

export async function seedUngroup(o: { db: string; must: Must; asUserSql: (uid: string, db: string) => string; users: Record<'owner' | 'viewer', string>; tenant: Tenant; L: Ledger }): Promise<SeededUngroup> {
  const { db, must, users: u, tenant, L } = o;
  const one = (sql: string) => must(sql, db).rows[0]![0]!;
  // POLY-209: bare keeps this fixture's chart as before 0060
  must(`BEGIN; ${o.asUserSql(u.owner, db)}\nINSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'trust'), 'Ungroup Trust', 'trust_grantor', 'bare');\nCOMMIT;`, db, { role: 'poly_app' });
  const entity = one(`SELECT id FROM public.entity WHERE name = 'Ungroup Trust'`);
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${entity}', '${u.viewer}', 'viewer')`, db);
  const living = one(`SELECT id FROM public.ledger_account WHERE entity_id = '${entity}' AND system_key = 'living_expense'`);
  const suspense = one(`SELECT id FROM public.ledger_account WHERE entity_id = '${entity}' AND system_key = 'suspense'`);
  const category = (name: string) => tenant(u.owner, async (tx) => (await L.createAccount(tx, entity, { parentId: living, name, taxTag: 'not_deductible' })).id);
  const restaurants = await category('Restaurants');
  const groceries = await category('Groceries');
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
  /** An imported entry over `rows` ([provider account, payee, amount, memo?]) on `date`; the rest on `lines`. A memo other than the payee is a planted mismatch. */
  const post = async (rows: [string, string, string, string?][], date: string, description: string, lines: [string, string][]): Promise<Posted> => {
    const ids = rows.map(([pa, payee, amount]) => raw(pa, payee, amount, date));
    const bank = rows.map(([pa, payee, amount, memo]) => ({ accountId: ledgerOf(pa === paChecking ? checking : savings), currency: 'USD', nativeAmount: amount, baseAmount: amount, memo: memo ?? payee }));
    const entry = await tenant(u.owner, async (tx) => {
      const made = await L.postEntry(tx, { entityId: entity, postingDate: date, description, sourceRef: 'import',
        lines: [...bank, ...lines.map(([accountId, a]) => ({ accountId, currency: 'USD', nativeAmount: a, baseAmount: a }))] });
      // ids are the database's own uuids, so inlining them is safe; execute takes a string (drizzle 0.45)
      for (const id of ids) {
        await tx.execute(`INSERT INTO public.draft (entity_id, raw_transaction_id) VALUES ('${entity}', '${id}')`);
        await tx.execute(`UPDATE public.draft SET entry_id = '${made.id}' WHERE raw_transaction_id = '${id}'`);
      }
      return made.id;
    });
    return { entry, rows: ids };
  };
  const c = (payee: string, amount: string, memo?: string): [string, string, string, string?] => [paChecking, payee, amount, memo];
  const pair = await post([c('Dinner Spot', '-40.00'), c('Fresh Market', '-25.00')], '2026-03-02', '2 transactions, Mar 2', [[groceries, '65.00']]);
  const three = await post([c('Hardware A', '-6.00'), c('Hardware B', '-7.00'), c('Hardware C', '-8.00')], '2026-03-03', 'Hardware', [[groceries, '21.00']]);
  const unmatched = await post([c('Drift One', '-3.00'), c('Drift Two', '-4.00', 'not the payee')], '2026-03-04', 'Drift', [[groceries, '7.00']]);
  const single = await post([c('Lone Cafe', '-9.00')], '2026-03-05', 'Lone Cafe', [[restaurants, '9.00']]);
  const transfer = await post([c('To savings', '-30.00'), [paSavings, 'From checking', '30.00']], '2026-03-06', 'Transfer', []);
  const zero = await post([c('Refund In', '5.00'), c('Charge Out', '-5.00'), c('Other Out', '-7.00')], '2026-03-07', 'Mixed', [[groceries, '7.00']]);
  const refused = await post([c('Race One', '-1.00'), c('Race Two', '-2.00')], '2026-03-08', 'Race', [[groceries, '3.00']]);
  const phone = await post([c('Phone One', '-11.00'), c('Phone Two', '-12.00')], '2026-03-09', 'Phone', [[groceries, '23.00']]);
  // #ungroup-suspense: a grouped entry over two categories, so each new entry starts in Suspense with the reason.
  const twoCat = await post([c('Split Diner', '-16.00'), c('Split Grocer', '-17.00')], '2026-03-11', 'Two categories', [[restaurants, '16.00'], [groceries, '17.00']]);
  const doneE = await post([c('Viewer One', '-13.00'), c('Viewer Two', '-14.00')], '2026-03-10', 'Viewer pair', [[groceries, '27.00']]);
  // The 390 px wrap pin: a long category path in the popover, then an ungroup whose toast holds four Journal IDs.
  const longCat = await category('Household furnishings, appliances and long-lived equipment purchases');
  const wrap = await post([c('Wrap Store One', '-123456.78'), c('Wrap Store Two', '-98765.43')], '2026-03-13', 'Wrap', [[longCat, '222222.21']]);
  // V1 (form b): a 3-row ungroup, whose original's import line names no payee.
  const trioE = await post([c('Trio One', '-2.00'), c('Trio Two', '-3.00'), c('Trio Three', '-4.00')], '2026-03-12', 'Trio', [[groceries, '9.00']]);
  let successors: string[] = [];
  let trio: string[] = [];
  const fn = (L as Record<string, unknown>).ungroupImportEntry as undefined | ((...a: unknown[]) => Promise<{ entries: { entryId: string }[] }>);
  if (typeof fn === 'function') {
    const body = { groups: doneE.rows.map((r, i) => ({ rawTransactionIds: [r], description: `Viewer part ${i + 1}`, accountId: suspense })) };
    successors = (await tenant(u.owner, (tx) => fn(tx, entity, doneE.entry, body, (p: string) => p))).entries.map((e) => e.entryId);
    const tbody = { groups: trioE.rows.map((r, i) => ({ rawTransactionIds: [r], description: `Trio part ${i + 1}`, accountId: suspense })) };
    trio = (await tenant(u.owner, (tx) => fn(tx, entity, trioE.entry, tbody, (p: string) => p))).entries.map((e) => e.entryId);
  }
  return { entity, db, suspense, restaurants, groceries, pair, three, unmatched, single, transfer, zero, refused, phone, twoCat, wrap, trio: { ...trioE, successors: trio }, done: { ...doneE, successors } };
}
