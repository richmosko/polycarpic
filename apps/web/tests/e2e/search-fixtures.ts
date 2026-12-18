// POLY-225: the people and books search.spec.ts drives (DESIGN styled-screens/search.html; ruling.md §1, §5). Its own three users, signed in
// by serve.ts, and four entities no other spec lists, so every count the spec reads is this file's:
//   owner  "Sage Seeker"    owns Seeker Works, Seeker Trust and Seeker Holdings (three seats: each row names its entity)
//   viewer "Vera Seekview"  a viewer of Seeker Works and Seeker Trust (#viewer: the same rows, the masked number included)
//   single "Sol Seeksolo"   holds only his own Person, Sol Seeksolo (#single-entity: no entity names)
// Bank rows are written as posting.confirm writes them (the entry through @poly/ledger, marker import, then the draft linked as poly_app); rows
// not posted yet are bank rows alone. Names are letters only (a digit run in a name trips the name warning).
type Must = (sql: string, db?: string, as?: { role: string }) => { rows: string[][] };
type Tenant = <T>(uid: string, fn: (tx: any) => Promise<T>) => Promise<T>;
type Ledger = typeof import('@poly/ledger');
export type SearchUsers = Record<'owner' | 'viewer' | 'single', string>;
const PEOPLE: [key: keyof SearchUsers, name: string][] = [['owner', 'Sage Seeker'], ['viewer', 'Vera Seekview'], ['single', 'Sol Seeksolo']];

export function seedSearchUsers(o: { db: string; hash: string; must: Must }): SearchUsers {
  return Object.fromEntries(PEOPLE.map(([key, name]) => {
    const id = o.must(`INSERT INTO public."user" (name, email, email_verified) VALUES ('${name}', 'srch-${key}@e2e.test', true) RETURNING id`, o.db).rows[0]![0]!;
    o.must(`INSERT INTO public.account (account_id, provider_id, user_id, password) VALUES ('${id}', 'credential', '${id}', '${o.hash}')`, o.db);
    return [key, id];
  })) as SearchUsers;
}

export type Bank = { raw: string; entry: string | null; journalNumber: string | null; payee: string; date: string; amount: string };
export type SeededSearch = {
  db: string;
  works: string; trust: string; holdings: string; solo: string;
  names: { works: string; trust: string; holdings: string; solo: string };
  /** "bank" (#results): ledger accounts Bank Y checking ··4821 and Bank Y credit card ··0917 (Works; the custodial route names them institution + type), Bank Z checking ··7710 (Trust), Bank fees (Holdings), and Sage's own Person's Bank fees and charges. */
  bankAccounts: { checking: string; visa: string; trustChecking: string; fees: string };
  bankPosted: Bank[];
  bankWaiting: Bank[];
  /** #journal-id: Grocery Co, posted in Works. */
  grocery: Bank;
  /** #long and #show-all: 7 Cobalt accounts, 55 Cobalt Mart posted, 3 Cobalt Depot waiting (all in Works). */
  cobalt: { accounts: number; posted: number; waiting: number };
  /** #single-entity: Sol's own Person's Bank Y row and Bank fees. */
  soloPosted: Bank;
  /** SC4: "Seekvault" finds this row alone. */
  canary: Bank;
};

export async function seedSearch(o: { db: string; must: Must; asUserSql: (uid: string, db: string) => string; users: SearchUsers; tenant: Tenant; L: Ledger }): Promise<SeededSearch> {
  const { db, must, users: u, tenant, L } = o;
  const one = (sql: string) => must(sql, db).rows[0]![0]!;
  const entity = (owner: string, type: 'business' | 'trust', name: string, tax: string) => {
    must(`BEGIN; ${o.asUserSql(owner, db)}\nINSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = '${type}'), '${name}', '${tax}', 'bare');\nCOMMIT;`, db, { role: 'poly_app' });
    return one(`SELECT id FROM public.entity WHERE name = '${name}'`);
  };
  const names = { works: 'Seeker Works', trust: 'Seeker Trust', holdings: 'Seeker Holdings', solo: 'Sol Seeksolo' };
  const works = entity(u.owner, 'business', names.works, 'business_c_corp');
  const trust = entity(u.owner, 'trust', names.trust, 'trust_grantor');
  const holdings = entity(u.owner, 'business', names.holdings, 'business_c_corp');
  // #single-entity: every signed-in person holds their own Person (hooks.server.ts provisions it), so one seat means that Person alone.
  // It is provisioned here, as the hook would, so Sol's books live in it.
  const { provisionPerson } = await import('@poly/tenancy');
  const solo = (await tenant(u.single, (tx) => provisionPerson(tx, names.solo))).personId!;
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${works}', '${u.viewer}', 'viewer'), ('${trust}', '${u.viewer}', 'viewer')`, db);

  const key = (e: string, k: string) => one(`SELECT id FROM public.ledger_account WHERE entity_id = '${e}' AND system_key = '${k}'`);
  const category = (owner: string, e: string, name: string) =>
    tenant(owner, async (tx) => (await L.createAccount(tx, e, { parentId: key(e, 'deductible_expense'), name, taxTag: 'charitable' } as never)).id as string);
  const custodial = (owner: string, e: string, name: string, institution: string, accountType: 'checking' | 'credit_card', last4: string) =>
    tenant(owner, async (tx) => (await L.createCustodialAccount(tx, { entityId: e, name, institution, accountType, numberLast4: last4 })).id as string);
  const ledgerOf = (c: string) => one(`SELECT id FROM public.ledger_account WHERE custodial_account_id = '${c}' ORDER BY number LIMIT 1`);

  /** A connection, batch and a fed provider account for custodial `c` of entity `e`; returns a bank-row writer and an import poster. */
  const books = (owner: string, e: string, c: string, ref: string, offset: string) => {
    const connection = one(`INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id) VALUES ('${e}', 'fake', 'aggregator', '${owner}') RETURNING id`);
    const batch = one(`INSERT INTO public.import_batch (entity_id, connection_id, status, range_from, range_to, finished_at) VALUES ('${e}', '${connection}', 'done', '2026-01-01', '2026-09-30', now()) RETURNING id`);
    const pa = one(`INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name, custodial_account_id, tracked) VALUES ('${e}', '${connection}', '${ref}-${e}', '${ref}', '${c}', true) RETURNING id`);
    one(`SET ROLE poly_journal; WITH n AS (SELECT gen_random_uuid() AS id) INSERT INTO public.custodial_feed_range
      (id, entity_id, custodial_account_id, feed_id, kind, starts_on, connection_id, provider_account_id, actor_user_id)
      SELECT n.id, '${e}', '${c}', n.id, 'started', DATE '2026-01-01', '${connection}', '${pa}', '${owner}' FROM n RETURNING id; RESET ROLE;`);
    const cash = ledgerOf(c);
    let n = 0;
    const raw = (payee: string, amount: string, date: string, category: string | null = null) =>
      one(`INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, provider_category, dedup_hash)
        VALUES ('${e}', '${connection}', '${batch}', '${pa}', '${date}', ${amount}, 'USD', '${payee.replace(/'/g, "''")}', ${category === null ? 'NULL' : `'${category}'`}, sha256(convert_to('${e}|${ref}|${++n}', 'UTF8'))) RETURNING id`);
    const waiting = (payee: string, amount: string, date: string, category: string | null = null): Bank => ({ raw: raw(payee, amount, date, category), entry: null, journalNumber: null, payee, date, amount });
    const posted = async (payee: string, amount: string, date: string, description: string, memo: string | null = null): Promise<Bank> => {
      const id = raw(payee, amount, date);
      const neg = amount.startsWith('-') ? amount.slice(1) : `-${amount}`;
      const made = await tenant(owner, async (tx) => {
        const m = await L.postEntry(tx, { entityId: e, postingDate: date, description, sourceRef: 'import',
          lines: [{ accountId: cash, currency: 'USD', nativeAmount: amount, baseAmount: amount, memo: payee }, { accountId: offset, currency: 'USD', nativeAmount: neg, baseAmount: neg, ...(memo ? { memo } : {}) }] });
        await tx.execute(`INSERT INTO public.draft (entity_id, raw_transaction_id) VALUES ('${e}', '${id}')`);
        await tx.execute(`UPDATE public.draft SET entry_id = '${m.id}' WHERE raw_transaction_id = '${id}'`);
        return m;
      });
      return { raw: id, entry: made.id, journalNumber: made.journalNumber, payee, date, amount };
    };
    return { waiting, posted };
  };

  // Works: two bank accounts at Bank Y, the drawing's #results rows, and the Cobalt volume for #long and #show-all
  const checking = await custodial(u.owner, works, 'Bank Y checking', 'Bank Y', 'checking', '4821');
  const visa = await custodial(u.owner, works, 'Bank Y Visa', 'Bank Y', 'credit_card', '0917');
  const worksFees = await category(u.owner, works, 'Card fees');
  const wChk = books(u.owner, works, checking, 'chk', worksFees);
  const wVisa = books(u.owner, works, visa, 'visa', worksFees);
  const bankPosted = [await wChk.posted('Bank Y', '-12.00', '2026-09-10', 'Monthly service fee')];
  const grocery = await wVisa.posted('Grocery Co', '-84.20', '2026-08-28', 'Groceries', 'paid from the bank card by mistake');
  const bankWaiting = [wChk.waiting('Bank Y', '-3.00', '2026-09-12'), wChk.waiting('Transfer to Bank Z', '-500.00', '2026-09-11', 'Transfer')];
  for (const w of ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf']) await category(u.owner, works, `Cobalt ${w}`);
  for (let i = 0; i < 55; i++) {
    const month = 1 + (i % 8);
    const day = 1 + ((i * 3) % 27);
    await wVisa.posted('Cobalt Mart', `-${10 + i}.00`, `2026-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`, 'Cobalt Mart');
  }
  for (const d of ['2026-09-12', '2026-09-12', '2026-09-11']) wVisa.waiting('Cobalt Depot', '-48.90', d, 'Shopping');
  // SC4's canary: the one row the word "Seekvault" finds, posted in Works
  const canary = await wChk.posted('Seekvault Store', '-7.00', '2026-09-09', 'Seekvault Store');

  // Trust: Bank Z trust checking ··7710 and an incoming wire not posted yet
  const trustChecking = await custodial(u.owner, trust, 'Bank Z trust checking', 'Bank Z', 'checking', '7710');
  const trustFees = await category(u.owner, trust, 'Trust fees');
  const tChk = books(u.owner, trust, trustChecking, 'tchk', trustFees);
  bankWaiting.push(tChk.waiting('Bank Z', '4000.00', '2026-09-10'));

  // Holdings: the Bank fees category only
  const fees = await category(u.owner, holdings, 'Bank fees');

  // Solo: one seat; its own Bank Y row and Bank fees
  const soloChecking = await custodial(u.single, solo, 'Solo checking', 'Bank Y', 'checking', '1357');
  const soloFees = await category(u.single, solo, 'Bank fees');
  const sChk = books(u.single, solo, soloChecking, 'solo', soloFees);
  const soloPosted = await sChk.posted('Bank Y', '-12.00', '2026-09-10', 'Monthly service fee');

  return {
    db, works, trust, holdings, solo, names,
    bankAccounts: { checking: ledgerOf(checking), visa: ledgerOf(visa), trustChecking: ledgerOf(trustChecking), fees },
    bankPosted, bankWaiting, grocery,
    cobalt: { accounts: 7, posted: 55, waiting: 3 },
    soloPosted, canary,
  };
}
