// POLY-223: the books combine.spec.ts drives (DESIGN styled-screens/combine-entries.html @ f737dba7). `Combine Trust` is the review owner's; the review
// viewer is a viewer of it. `Combine Empty Trust` has nothing posted. Primary Checking at Bank Y has a feed from 2026-02-01. Each imported entry is written
// as posting.confirm writes it: the entry through @poly/ledger (marker import), each bank line's memo the payee, then each row's draft linked to it as
// poly_app. One set of entries per test that changes them, so no test reads another's result.
// `done` is combined here only when the build exports combineImportEntries; before the build the cases on it fail.
type Must = (sql: string, db?: string, as?: { role: string }) => { rows: string[][] };
type Tenant = <T>(uid: string, fn: (tx: any) => Promise<T>) => Promise<T>;
type Ledger = typeof import('@poly/ledger');
export type Posted = { entry: string; rows: string[] };
export type SeededCombine = {
  entity: string; empty: string; db: string;
  /** Combine Cap Trust, holding only `cap`. */
  capEntity: string; suspense: string; coffee: string; restaurants: string; groceries: string;
  /** #combine: three entries of Mar 2 (−$6.50 and −$5.75 Coffee shops, −$4.25 Restaurants), all Blue Bottle Coffee. */
  trio: Posted[];
  /** Two entries of Mar 3 for the line editor (Restaurants, Groceries). */
  pair: Posted[];
  /** #combine-zero: a charge and its refund on Mar 4, each in Suspense. */
  zero: Posted[];
  /** The phone run of #combine-zero: a second charge and its refund, Mar 12. */
  zeroPhone: Posted[];
  /** #select-dates: one entry on Mar 5, one on Mar 6. */
  dates: Posted[];
  /** #select-hand: an imported entry and an entry by hand, both Mar 7. */
  hand: Posted; manual: string;
  /** Refusals answered by a mocked route: two entries of Mar 8, never written to. */
  refused: Posted[];
  /** #select-cap, in `capEntity`: an entry of 200 bank transactions and one of 1, Mar 11. */
  cap: Posted[];
  /** Phone width: two entries of Mar 10. */
  phone: Posted[];
  /** Already combined (Mar 9): the originals and the combined entry. */
  done: { originals: Posted[]; entry: string | null };
};

export async function seedCombine(o: { db: string; must: Must; asUserSql: (uid: string, db: string) => string; users: Record<'owner' | 'viewer', string>; tenant: Tenant; L: Ledger }): Promise<SeededCombine> {
  const { db, must, users: u, tenant, L } = o;
  const one = (sql: string) => must(sql, db).rows[0]![0]!;
  const trust = (name: string) => {
    // POLY-209: bare keeps this fixture's chart as before 0060
    must(`BEGIN; ${o.asUserSql(u.owner, db)}\nINSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'trust'), '${name}', 'trust_grantor', 'bare');\nCOMMIT;`, db, { role: 'poly_app' });
    const id = one(`SELECT id FROM public.entity WHERE name = '${name}'`);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${id}', '${u.viewer}', 'viewer')`, db);
    return id;
  };
  const entity = trust('Combine Trust');
  const empty = trust('Combine Empty Trust');
  // #select-cap's 201 bank rows sit in their own entity, so Posted's latest 100 in Combine Trust are the other sets.
  const capEntity = trust('Combine Cap Trust');
  /** One entity's categories, Primary Checking with a feed from Feb 1, and `post` for its imported entries. */
  const books = async (entity: string) => {
    const living = one(`SELECT id FROM public.ledger_account WHERE entity_id = '${entity}' AND system_key = 'living_expense'`);
    const suspense = one(`SELECT id FROM public.ledger_account WHERE entity_id = '${entity}' AND system_key = 'suspense'`);
    const category = (name: string) => tenant(u.owner, async (tx) => (await L.createAccount(tx, entity, { parentId: living, name, taxTag: 'not_deductible' })).id);
    const coffee = await category('Coffee shops');
    const restaurants = await category('Restaurants');
    const groceries = await category('Groceries');
    const checking = await tenant(u.owner, async (tx) => (await L.createCustodialAccount(tx, { entityId: entity, name: 'Primary Checking', institution: 'Bank Y', accountType: 'checking', numberLast4: '1234' })).id);
    const connection = one(`INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id) VALUES ('${entity}', 'fake', 'aggregator', '${u.owner}') RETURNING id`);
    const batch = one(`INSERT INTO public.import_batch (entity_id, connection_id, status, range_from, range_to, finished_at) VALUES ('${entity}', '${connection}', 'done', '2026-02-01', '2026-03-31', now()) RETURNING id`);
    const bankAccount = one(`SELECT id FROM public.ledger_account WHERE custodial_account_id = '${checking}'`);
    const pa = one(`INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name, custodial_account_id, tracked) VALUES ('${entity}', '${connection}', 'chk-${entity}', 'chk', '${checking}', true) RETURNING id`);
    one(`SET ROLE poly_journal; WITH n AS (SELECT gen_random_uuid() AS id) INSERT INTO public.custodial_feed_range
      (id, entity_id, custodial_account_id, feed_id, kind, starts_on, connection_id, provider_account_id, actor_user_id)
      SELECT n.id, '${entity}', '${checking}', n.id, 'started', DATE '2026-02-01', '${connection}', '${pa}', '${u.owner}' FROM n RETURNING id; RESET ROLE;`);
    let n = 0;
    /** `count` raw rows of one payee and amount on `date`, in one statement. */
    const raws = (payee: string, amount: string, date: string, count = 1): string[] => {
      const from = n;
      n += count;
      return must(
        `INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, dedup_hash)
         SELECT '${entity}', '${connection}', '${batch}', '${pa}', '${date}', ${amount}, 'USD', '${payee}', sha256(convert_to('${entity}|${payee}|' || (${from} + g), 'UTF8'))
         FROM generate_series(1, ${count}) g ORDER BY g RETURNING id`,
        db,
      ).rows.map((r) => r[0]!);
    };
    /** An imported entry over `rows` ([payee, amount, count?]) on `date`, its manager lines on `lines`. */
    const post = async (rows: [string, string, number?][], date: string, description: string, lines: [string, string][]): Promise<Posted> => {
      const made = rows.map(([payee, amount, count]) => ({ payee, amount, ids: raws(payee, amount, date, count ?? 1) }));
      const bank = made.flatMap((r) => r.ids.map(() => ({ accountId: bankAccount, currency: 'USD', nativeAmount: r.amount, baseAmount: r.amount, memo: r.payee })));
      const ids = made.flatMap((r) => r.ids);
      const entry = await tenant(u.owner, async (tx) => {
        const e = await L.postEntry(tx, { entityId: entity, postingDate: date, description, sourceRef: 'import',
          lines: [...bank, ...lines.map(([accountId, a]) => ({ accountId, currency: 'USD', nativeAmount: a, baseAmount: a }))] });
        // ids are the database's own uuids, so inlining them is safe; execute takes a string (drizzle 0.45)
        for (const id of ids) {
          await tx.execute(`INSERT INTO public.draft (entity_id, raw_transaction_id) VALUES ('${entity}', '${id}')`);
          await tx.execute(`UPDATE public.draft SET entry_id = '${e.id}' WHERE raw_transaction_id = '${id}'`);
        }
        return e.id;
      });
      return { entry, rows: ids };
    };
    return { suspense, coffee, restaurants, groceries, post };
  };
  const { suspense, coffee, restaurants, groceries, post } = await books(entity);
  const trio = [
    await post([['Blue Bottle Coffee', '-6.50']], '2026-03-02', 'Blue Bottle Coffee', [[coffee, '6.50']]),
    await post([['Blue Bottle Coffee', '-5.75']], '2026-03-02', 'Blue Bottle Coffee', [[coffee, '5.75']]),
    await post([['Blue Bottle Coffee', '-4.25']], '2026-03-02', 'Blue Bottle Coffee', [[restaurants, '4.25']]),
  ];
  const pair = [await post([['Pair Diner', '-10.00']], '2026-03-03', 'Pair Diner', [[restaurants, '10.00']]), await post([['Pair Grocer', '-20.00']], '2026-03-03', 'Pair Grocer', [[groceries, '20.00']])];
  const zero = [await post([['Charge Out', '-6.50']], '2026-03-04', 'Charge Out', [[suspense, '6.50']]), await post([['Refund In', '6.50']], '2026-03-04', 'Refund In', [[suspense, '-6.50']])];
  const zeroPhone = [await post([['Phone Charge', '-7.25']], '2026-03-12', 'Phone Charge', [[suspense, '7.25']]), await post([['Phone Refund', '7.25']], '2026-03-12', 'Phone Refund', [[suspense, '-7.25']])];
  const dates = [await post([['Date One', '-3.00']], '2026-03-05', 'Date One', [[groceries, '3.00']]), await post([['Date Two', '-4.00']], '2026-03-06', 'Date Two', [[groceries, '4.00']])];
  const hand = await post([['Hand Day', '-2.00']], '2026-03-07', 'Hand Day', [[groceries, '2.00']]);
  const manual = await tenant(u.owner, async (tx) =>
    (await L.postManualEntry(tx, entity, { postingDate: '2026-03-07', description: 'Cash for groceries', lines: [{ accountId: groceries, side: 'debit', amount: '12.00', memo: null }, { accountId: restaurants, side: 'credit', amount: '12.00', memo: null }] })).entryId,
  );
  const refused = [await post([['Race One', '-1.00']], '2026-03-08', 'Race One', [[groceries, '1.00']]), await post([['Race Two', '-2.00']], '2026-03-08', 'Race Two', [[groceries, '2.00']])];
  const capBooks = await books(capEntity);
  // Posted's SQL keeps 100 rows by date, then the entry's least payee, so the single is named to sort first ("Cap Alone" < "Cap Many"): it is kept,
  // and the page then shows it on top (newest journal number first within a date), with Cap Many's first row under it.
  const cap = [await capBooks.post([['Cap Many', '-1.00', 200]], '2026-03-11', 'Cap Many', [[capBooks.groceries, '200.00']]), await capBooks.post([['Cap Alone', '-1.00']], '2026-03-11', 'Cap Alone', [[capBooks.groceries, '1.00']])];
  const phone = [await post([['Phone One', '-11.00']], '2026-03-10', 'Phone One', [[groceries, '11.00']]), await post([['Phone Two', '-12.00']], '2026-03-10', 'Phone Two', [[groceries, '12.00']])];
  const doneO = [await post([['Viewer One', '-13.00']], '2026-03-09', 'Viewer One', [[groceries, '13.00']]), await post([['Viewer Two', '-14.00']], '2026-03-09', 'Viewer Two', [[groceries, '14.00']])];
  let doneEntry: string | null = null;
  const fn = (L as Record<string, unknown>).combineImportEntries as undefined | ((...a: unknown[]) => Promise<{ entry: { entryId: string } }>);
  if (typeof fn === 'function') {
    const body = { entryIds: doneO.map((p) => p.entry), description: 'Viewer pair', lines: [{ accountId: groceries, side: 'debit', amount: '27.00', memo: null }] };
    doneEntry = (await tenant(u.owner, (tx) => fn(tx, entity, body))).entry.entryId;
  }
  return { entity, empty, capEntity, db, suspense, coffee, restaurants, groceries, trio, pair, zero, zeroPhone, dates, hand, manual, refused, cap, phone, done: { originals: doneO, entry: doneEntry } };
}
