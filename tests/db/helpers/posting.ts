// POLY-191 test seam. Sources: process/cairn/reviews/POLY-191/architect-ruling.md (with addenda) and seceng-conditions.md.
// The wire is camelCase and its formats are ruling addendum 7's: money is a signed two-decimal string, journalNumber is the bare text.
//
// A posting test reaches the build two ways:
//   - the routes, through the real hooks (helpers/web-api.ts): save, post, post-selected, remove rule. Bodies are the ruled ones
//     (ruling §5, as re-issued by addenda 5 and 7);
//   - the database, as superuser (helpers/sql.ts `must`) to seed and to read what was written.
// Seeding of bank data is superuser SQL; journal rows are never written here (only the build writes them, through @poly/ledger).
//
// Fixture identities: each `world()` makes its own Trust with four fresh users, so tests share no state:
//   owner "Olive Owner-<tag>", manager "Mara Manager-<tag>", viewer "Vic Viewer-<tag>", outsider "Otto Outsider-<tag>".
// The names carry the tag so a test can assert a name is absent from a response (D54).
import { expect } from 'vitest';
import { clientOf } from '../../../packages/db/src/auth.ts';
import { withSession } from '../../../packages/db/src/index.ts';
import { postEntry } from '../../../packages/ledger/src/index.ts';
import { must } from './sql';
import { acct } from './chart';
import { api, signedIn, type Answer } from './web-api';

export type User = { id: string; handle: string; name: string };
export type World = {
  db: string;
  e: string;
  owner: User;
  manager: User;
  viewer: User;
  outsider: User;
  /** The checking custodial account and its locked (cash) ledger account. */
  custodial: string;
  cash: string;
  /** Postable accounts: two categories made through the product route (an Income one and a living-expense one), and Suspense found by system_key. */
  income: string;
  expenses: string;
  suspense: string;
  connection: string;
  providerAccount: string;
  batch: string;
};

const q = (v: string | null) => (v === null ? 'NULL' : `'${v.replace(/'/g, "''")}'`);
export const rowsOf = (db: string, sql: string): string[][] => must(sql, db).rows;
export const one = (db: string, sql: string): string => must(sql, db).rows[0]![0]!;
export const count = (db: string, sql: string): number => Number(one(db, sql));

/** POLY-65: a category made through the product route (POST …/categories) under the group with this system_key; returns its account id. */
export async function categoryOf(db: string, e: string, handle: string, groupKey: string, name: string, taxTag: string): Promise<string> {
  const r = await api('POST', `/api/v1/entities/${e}/accounts`, { handle, body: { parentId: acct(db, e, groupKey).id, name, taxTag } });
  expect(r.status, r.text).toBe(201);
  return r.body.id;
}
/** The ledger account of the entity's seeded chart with this number. */
export const accountNo = (db: string, e: string, number: string): string => one(db, `SELECT id FROM public.ledger_account WHERE entity_id = '${e}' AND number = '${number}'`);

/** A custodial account made through the real route, so its ledger sub-accounts are the product's own. */
export async function custodialOf(db: string, e: string, handle: string, accountType: string, institution = 'Bank Y'): Promise<{ custodial: string; account: string | null }> {
  const r = await api('POST', `/api/v1/entities/${e}/custodial-accounts`, { handle, body: { name: `${accountType} ${institution}`, institution, accountType } });
  expect(r.status, r.text).toBe(201);
  const custodial: string = r.body.id;
  const acct = rowsOf(db, `SELECT id FROM public.ledger_account WHERE custodial_account_id = '${custodial}'`);
  return { custodial, account: acct[0]?.[0] ?? null };
}

/** A tracked provider account under the world's connection, mapped to `custodial` (null: unmapped). POLY-204 (ruling C7): `tracked` is named, since the default is false. */
export function providerAccountOf(db: string, e: string, connection: string, custodial: string | null, ref: string, tracked = true): string {
  return one(db, `INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name, custodial_account_id, tracked)
    VALUES ('${e}', '${connection}', ${q(ref)}, ${q(`Acct ${ref}`)}, ${q(custodial)}, ${tracked}) RETURNING id`);
}

/** A credit card with this many liability sub-accounts (the product makes one; 0 and 2 are reachable only through the database) and one bank transaction on it. */
export async function cardWith(w: World, liabilities: 0 | 1 | 2): Promise<{ custodial: string; accounts: string[]; r: Raw }> {
  let custodial: string;
  const accounts: string[] = [];
  if (liabilities === 0) {
    custodial = one(w.db, `INSERT INTO public.custodial_account (entity_id, name, institution, account_type) VALUES ('${w.e}', 'bare card', 'Card Co', 'credit_card') RETURNING id`);
  } else {
    const card = await custodialOf(w.db, w.e, w.owner.handle, 'credit_card', `Card ${liabilities}`);
    custodial = card.custodial;
    accounts.push(card.account!);
    if (liabilities === 2) {
      // POLY-65 (ruling §6): the index makes a second liability impossible through the product; check_import_entry and lockedLegAccounts still count rows, so the case is kept by dropping the index in this clone only (seceng item 21)
      must(`DROP INDEX IF EXISTS public.ledger_account_custodial_liability_key`, w.db);
      accounts.push(one(w.db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, custodial_account_id)
        SELECT entity_id, number || '-901', 'second card leg', class, normal_side, currency, parent_id, custodial_account_id FROM public.ledger_account WHERE id = '${card.account}' RETURNING id`));
    }
  }
  expect(count(w.db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${w.e}' AND custodial_account_id = '${custodial}' AND class = 'liability'`), 'the fixture').toBe(liabilities);
  // POLY-220: the card's bank row is held until a feed covers it: a backfilled range from 2000 (inline: helpers/feeds.ts imports this file)
  must(`SET ROLE poly_journal; WITH n AS (SELECT gen_random_uuid() AS id) INSERT INTO public.custodial_feed_range (id, entity_id, custodial_account_id, feed_id, kind, starts_on, actor_user_id)
    SELECT n.id, '${w.e}', '${custodial}', n.id, 'backfilled', DATE '2000-01-01', NULL FROM n; RESET ROLE;`, w.db);
  return { custodial, accounts, r: raw(w, { amount: '-12.00', providerAccount: providerAccountOf(w.db, w.e, w.connection, custodial, `card-${custodial}`) }) };
}

export async function world(db: string): Promise<World> {
  const tag = Math.random().toString(36).slice(2, 8);
  const owner = signedIn(db, { name: `Olive Owner-${tag}` });
  const manager = signedIn(db, { name: `Mara Manager-${tag}` });
  const viewer = signedIn(db, { name: `Vic Viewer-${tag}` });
  const outsider = signedIn(db, { name: `Otto Outsider-${tag}` });
  // POLY-209: bare keeps this fixture's chart as before 0060
  const made = await api('POST', '/api/v1/entities', { handle: owner.handle, body: { name: `Trust ${tag}`, type: 'trust', taxClassification: 'trust_grantor', chartTemplate: 'bare' } });
  expect(made.status, made.text).toBe(201);
  const e: string = made.body.id;
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${e}', '${manager.id}', 'manager'), ('${e}', '${viewer.id}', 'viewer')`, db);
  const chk = await custodialOf(db, e, owner.handle, 'checking');
  const connection = one(db, `INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id)
    VALUES ('${e}', 'fake', 'aggregator', '${owner.id}') RETURNING id`);
  const providerAccount = providerAccountOf(db, e, connection, chk.custodial, 'fake-chk-001');
  const batch = one(db, `INSERT INTO public.import_batch (entity_id, connection_id, status, range_from, range_to, finished_at)
    VALUES ('${e}', '${connection}', 'done', DATE '2026-01-01', DATE '2026-01-31', now()) RETURNING id`);
  return {
    db, e, owner, manager, viewer, outsider, custodial: chk.custodial, cash: chk.account!,
    income: await categoryOf(db, e, owner.handle, 'income', 'Wages', 'ordinary_income'), expenses: await categoryOf(db, e, owner.handle, 'living_expense', 'Groceries', 'not_deductible'), suspense: acct(db, e, 'suspense').id,
    connection, providerAccount, batch,
  };
}

export type RawSpec = { providerCategory?: string | null; amount?: string; date?: string; payee?: string; memo?: string | null; currency?: string; providerAccount?: string; txnId?: string | null; payload?: object; /** For a case about row order; otherwise the database's random id. */ id?: string };
export type Raw = { id: string; amount: string; date: string; payee: string };
/** One imported bank transaction with its payload. It names no status: the column's default is what ingest gets. */
export function raw(w: World, o: RawSpec = {}): Raw {
  const amount = o.amount ?? '-84.20';
  const date = o.date ?? '2026-01-12';
  const payee = o.payee ?? 'Office Supply Co.';
  const id = one(w.db, `INSERT INTO public.raw_transaction (${o.id ? 'id, ' : ''}entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, memo, provider_txn_id${o.providerCategory !== undefined ? ', provider_category' : ''}, dedup_hash)
    VALUES (${o.id ? `'${o.id}', ` : ''}'${w.e}', '${w.connection}', '${w.batch}', '${o.providerAccount ?? w.providerAccount}', DATE '${date}', ${amount}, '${o.currency ?? 'USD'}', ${q(payee)}, ${q(o.memo ?? null)}, ${q(o.txnId ?? null)}${o.providerCategory !== undefined ? `, ${q(o.providerCategory)}` : ''}, sha256(convert_to(gen_random_uuid()::text, 'UTF8'))) RETURNING id`);
  must(`INSERT INTO public.raw_transaction_payload (raw_transaction_id, entity_id, payload) VALUES ('${id}', '${w.e}', ${q(JSON.stringify(o.payload ?? { source: 'qa' }))}::jsonb)`, w.db);
  return { id, amount, date, payee };
}

// ---------------------------------------------------------------------------- by hand, as poly_app (the database's own rules)
export type Q = (text: string, values?: unknown[]) => Promise<any[]>;
/** One transaction as `u` through the real withSession (poly_app, session marker). Commit-time refusals reject the promise. */
export const asUser = <T>(u: User, fn: (q: Q, tx: any) => Promise<T>): Promise<T> =>
  withSession(u.handle, (tx) => fn((text, values) => clientOf(tx).query(text, values).then((x: any) => x.rows), tx));

export type HandLine = { account: string; amount: string; currency?: string };
/** The draft of a bank transaction, made by hand if it has none. */
export async function handDraft(q: Q, w: World, r: Raw): Promise<string> {
  await q(`INSERT INTO public.draft (entity_id, raw_transaction_id) VALUES ($1, $2) ON CONFLICT (raw_transaction_id) DO NOTHING`, [w.e, r.id]);
  return (await q(`SELECT id FROM public.draft WHERE raw_transaction_id = $1`, [r.id]))[0].id as string;
}
/**
 * An import entry written without posting.confirm: the entry through @poly/ledger (debits positive), then each bank transaction's
 * draft linked to it. None of the application's gates run, so what refuses here is the database.
 */
export async function handPost(w: World, as: User, rows: Raw[], lines: HandLine[], o: { date?: string; sourceRef?: 'import' | 'manual' | 'opening' | 'adjustment' } = {}): Promise<{ entry: string; drafts: string[] }> {
  return asUser(as, async (q, tx) => {
    const drafts: string[] = [];
    for (const r of rows) drafts.push(await handDraft(q, w, r));
    const made = await postEntry(tx, {
      entityId: w.e, postingDate: o.date ?? rows[0]!.date, description: 'by hand', sourceRef: o.sourceRef ?? 'import', // POLY-216 SC8: the marker is required; no caller can ask for none any more
      lines: lines.map((l) => ({ accountId: l.account, currency: l.currency ?? 'USD', nativeAmount: l.amount, baseAmount: l.amount })),
    });
    for (const d of drafts) await q(`UPDATE public.draft SET entry_id = $1 WHERE id = $2`, [made.id, d]);
    return { entry: made.id, drafts };
  });
}
/** The correct hand lines for one bank transaction: the cash leg as the bank says, the other side on `offset`. */
export const legs = (w: World, r: Raw, offset = w.expenses): HandLine[] => [{ account: w.cash, amount: r.amount }, { account: offset, amount: r.amount.startsWith('-') ? r.amount.slice(1) : `-${r.amount}` }];

// ---------------------------------------------------------------------------- the routes (ruling §5, addenda 5 and 7)
export type Line = { accountId: string | null; side: 'debit' | 'credit'; amount: string; memo: string | null };
export const debit = (accountId: string | null, amount: string, memo: string | null = null): Line => ({ accountId, side: 'debit', amount, memo });
export const credit = (accountId: string | null, amount: string, memo: string | null = null): Line => ({ accountId, side: 'credit', amount, memo });
/** A dialog-post row: what the person saw of the bank transaction. `draftVersion` 0 means no draft row was shown. */
export const rowRef = (r: Raw, draftVersion = 0) => ({ rawTransactionId: r.id, draftVersion, amount: r.amount, postedDate: r.date });

const base = (w: World) => `/api/v1/entities/${w.e}`;
export const save = (w: World, as: User, r: Raw, body: { draftVersion: number; lines: Line[] | null; memo: string | null; createRule?: boolean }): Promise<Answer> =>
  api('PUT', `${base(w)}/drafts/${r.id}`, { handle: as.handle, body });
export const post = (w: World, as: User, body: { rows: unknown[]; lines: Line[]; memo?: string | null; createRule?: boolean }): Promise<Answer> =>
  api('POST', `${base(w)}/drafts/post`, { handle: as.handle, body });
export const postSelected = (w: World, as: User, rows: unknown[]): Promise<Answer> => api('POST', `${base(w)}/drafts/post-selected`, { handle: as.handle, body: { rows } });
export const removeRule = (w: World, as: User, ruleId: string, version: number): Promise<Answer> => api('DELETE', `${base(w)}/rules/${ruleId}?version=${version}`, { handle: as.handle });

// ---------------------------------------------------------------------------- reads (superuser)
export const statusOf = (db: string, rawId: string): string => one(db, `SELECT status FROM public.raw_transaction WHERE id = '${rawId}'`);
export type Draft = { id: string; version: number; actorKind: string; actorId: string; entryId: string | null; memo: string | null };
export function draftOf(db: string, rawId: string): Draft | null {
  const r = rowsOf(db, `SELECT id, version, actor_kind, actor_id, entry_id, memo FROM public.draft WHERE raw_transaction_id = '${rawId}'`);
  expect(r.length, 'at most one draft per bank transaction (D10)').toBeLessThanOrEqual(1);
  const x = r[0];
  return x ? { id: x[0]!, version: Number(x[1]), actorKind: x[2]!, actorId: x[3]!, entryId: x[4] || null, memo: x[5] || null } : null;
}
/** The draft's saved lines as [line_no, account_id, side, amount]. */
export const draftLines = (db: string, draftId: string): string[][] =>
  rowsOf(db, `SELECT line_no, coalesce(account_id::text, ''), side, amount::text FROM public.draft_line WHERE draft_id = '${draftId}' ORDER BY line_no`);
export const entriesOf = (db: string, e: string): number => count(db, `SELECT count(*) FROM public.journal_entry WHERE entity_id = '${e}'`);
export type Entry = { id: string; number: string; date: string; description: string; sourceRef: string | null; actorKind: string; actorId: string; lines: string[][] };
/** The entry with its lines as [account_id, native_amount, base_amount, currency, memo], in line order. */
export function entry(db: string, id: string): Entry {
  const x = rowsOf(db, `SELECT journal_number::text, posting_date::text, description, source_ref, actor_kind, actor_id FROM public.journal_entry WHERE id = '${id}'`)[0]!;
  const lines = rowsOf(db, `SELECT account_id, native_amount::text, base_amount::text, currency, coalesce(memo, '') FROM public.journal_line WHERE entry_id = '${id}' ORDER BY line_no`);
  return { id, number: x[0]!, date: x[1]!, description: x[2]!, sourceRef: x[3] || null, actorKind: x[4]!, actorId: x[5]!, lines };
}
