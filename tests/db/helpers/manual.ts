// POLY-211 test seam (qa, first commit). Source: process/cairn/reviews/POLY-211/ruling.md with Addendum 1, and security-conditions.md.
// Builders build to the NAMES and SHAPES below and to the ruling; they design no seam of their own. Texts here are copied from the
// ruling (§3, §4, Addendum 1), never from a builder's output; a wording gap goes to the lead.
//
// What the build must export (ruling §2):
//   @poly/ledger   postManualEntry(tx, entityId, {postingDate, description, lines: ManualLine[]}) -> {entryId, journalNumber}
//                  postOpeningBalance(tx, entityId, {accountId, postingDate, amount}) -> {entryId, journalNumber}
//                  correctManualEntry(tx, entityId, entryId, body: CorrectBody) -> {reversal, replacement}
//                  entryAccounts(tx, entityId) -> EntryAccount[]        manualEntries(tx, entityId, {limit, focus?}) -> ManualEntry[]
//                  manualEntryCount(tx, entityId) -> number             correctionOf(tx, entityId, entryId) -> {actorId, postedAt} | null
//                  LedgerForbidden; LedgerInputError.{line, journalNumber}; MANUAL_MAX_LINES = 50
//   @poly/posting  ReviewList.posted: (PostedRow | ManualRow)[]; ReviewList.entryAccounts (a manager's; [] for a viewer)
//   routes         POST /api/v1/entities/{id}/journal-entries            (kind 'entry' | 'opening')
//                  POST /api/v1/entities/{id}/journal-entries/{entryId}/correct
// Fixtures grant: a `world()` (helpers/posting.ts): checking account (custodial) with its cash account, Wages and Groceries categories,
// Suspense, the base chart. Balances are seeded two ways only: (1) the product path, postOpeningBalance / POST kind 'opening' on a
// NON-custodial asset or liability account; (2) UNMARKED entries (superuser or legacy helpers) against 3100, which 0053 does not govern
// (Q1's pinned limit), so every existing fixture that posts an opening balance on a bank or card account without a marker keeps working
// unchanged. No existing fixture changes.
import { expect } from 'vitest';
import { drizzle, NodePgTransaction } from '../../../packages/db/node_modules/drizzle-orm/node-postgres';
import { pgmod } from './second-step';
import { server } from './pg';
import { api, type Answer } from './web-api';
import { acct } from './chart';
import { must } from './sql';
import { plantRange } from './feeds';
import { asUser, custodialOf, one, rowsOf, type Q, type User, type World } from './posting';

// ------------------------------------------------------------------ DTOs (ruling §2.2, §2.3)
export type Side = 'debit' | 'credit';
export type ManualLine = { accountId: string; side: Side; amount: string; memo: string | null };
export type EntryAccount = {
  id: string;
  number: string;
  name: string;
  path: string;
  class: 'asset' | 'liability' | 'equity' | 'income' | 'expense';
  /** Addendum 2: read from ledger_account.normal_side, never from class. */
  normalSide: 'debit' | 'credit';
  takes: 'yes' | 'inactive' | 'custodial' | 'securities' | 'kept';
};
export type PostedBy = { kind: 'member'; name: string } | { kind: 'former' } | { kind: 'manager' };
/** Addendum 2: normalSide (the column) and inactive (inactive_at IS NOT NULL at read time) on every line, a viewer's too. */
export type TrailLine = { accountId: string; side: Side; amount: string; memo: string | null; path: string; number: string; normalSide: 'debit' | 'credit'; inactive: boolean };
export type TrailEntry = { journalNumber: string; role: 'original' | 'reversal'; postingDate: string; postedBy: PostedBy; postedAt: string; lines: TrailLine[] };
/** The Posted list's row for a hand entry (ruling §2.3). A viewer's postedBy is {kind:'manager'} and no actor id appears anywhere. */
export type ManualRow = {
  kind: 'manual';
  entryId: string;
  journalNumber: string;
  postedDate: string;
  description: string;
  source: 'entry' | 'opening';
  amount: string;
  currency: string;
  postedAt: string;
  postedBy: PostedBy;
  lines: TrailLine[];
  trail: TrailEntry[];
  corrected: boolean;
};
/** The LEDGER's own read (§2.2): actorId, never postedBy. Only @poly/posting turns actorId into postedBy; a viewer's page data holds neither (SC10). */
export type LedgerTrailEntry = { journalNumber: string; role: 'original' | 'reversal'; postingDate: string; actorId: string; postedAt: string; lines: TrailLine[] };
export type LedgerManualEntry = {
  entryId: string; journalNumber: string; postingDate: string; description: string; source: 'entry' | 'opening';
  amount: string; currency: string; actorId: string; postedAt: string; lines: TrailLine[]; trail: LedgerTrailEntry[];
};
export type CorrectBody =
  | { kind: 'entry'; postingDate: string; description: string; lines: ManualLine[] }
  | { kind: 'opening'; postingDate: string; amount: string };
export type PostBody =
  | { kind: 'entry'; postingDate: string; description: string; lines: ManualLine[] }
  | { kind: 'opening'; accountId: string; postingDate: string; amount: string };

export const MANUAL_MAX_LINES = 50;
export const LONGEST_TEXT = 500;

// ------------------------------------------------------------------ exact texts (ruling §3 and Addendum 1; each raise is 23514 except CHAINED)
export const T = {
  S1: (e: string) => `journal entry ${e} does not keep the source of the entry it replaces`,
  R1: (e: string) => `journal entry ${e} replaces an entry that is not reversed`,
  D1: (e: string) => `journal entry ${e} is dated after today`,
  C1: (e: string) => `journal entry ${e} has a line outside its account's currency`,
  M1: (account: string) => `journal line posts to account ${account}, which takes no postings`,
  /** POLY-220 (ruling §3.6): the locked account on a covered day. */
  COVERED: (account: string) => `journal line posts to account ${account} on a day its feed covers`,
  O1: (e: string) => `journal entry ${e} is not an opening balance`,
  O2: (account: string) => `ledger account ${account} already has an opening balance`,
  L0: (e: string) => `journal entry ${e} is a reversal and carries a hand-entry marker`,
  L1: (e: string, original: string) => `journal entry ${e} does not mirror ${original}`,
  /** SQLSTATE 42501, not 23514 (0042). */
  CHAINED: (e: string) => `journal entry ${e} is chained`,
} as const;
/** 0053's functions, triggers and the texts its prosrc must carry (ruling §3, Addendum 1 SC1/SC3). */
export const MANUAL_FUNCTIONS = ['app.check_manual_entry()', 'app.check_manual_line()'] as const;
export const MANUAL_TRIGGERS = ['public.journal_entry:journal_entry_45_manual', 'public.journal_line:journal_line_13_manual'] as const;
export const PROSRC_FRAGMENTS = [
  'does not keep the source of the entry it replaces',
  'replaces an entry that is not reversed',
  'is dated after today',
  "has a line outside its account's currency",
  ', which takes no postings',
  'is not an opening balance',
  'already has an opening balance',
  'is a reversal and carries a hand-entry marker',
  'does not mirror',
] as const;

// ------------------------------------------------------------------ route answers (ruling §4): status and code
export const R = {
  forbidden: { status: 403, body: { code: 'forbidden' } },
  notFound: { status: 404, body: { code: 'not_found' } },
  tooMany: { status: 429, body: { code: 'too_many' } },
  tooLarge: { status: 413, body: { code: 'too_large' } },
  invalid: { status: 400, body: { code: 'invalid' } },
  unbalanced: { status: 422, body: { code: 'unbalanced' } },
  futureDate: { status: 422, body: { code: 'future_date' } },
  notCorrectable: { status: 422, body: { code: 'not_correctable' } },
} as const;
/** Answers that carry more than {code} (SC8, F1). Compare bodies whole with toEqual. */
export const Rb = {
  inactive: (line: number) => ({ status: 422, body: { code: 'inactive_account', line } }),
  notPostable: (line: number) => ({ status: 422, body: { code: 'not_postable', line } }),
  openingExists: (journalNumber: string) => ({ status: 409, body: { code: 'opening_exists', journalNumber } }),
  alreadyCorrected: (by: PostedBy, at: string) => ({ status: 409, body: { code: 'already_corrected', by, at } }),
  alreadyCorrectedBare: { status: 409, body: { code: 'already_corrected' } },
} as const;
const idsOf = { entryId: expect.any(String), journalNumber: expect.any(String) };
export const POSTED_201 = idsOf;
export const CORRECTED_201 = { reversal: idsOf, replacement: idsOf };
export const REVERSAL_TEXT = (journalNumber: string): string => `Reversal of JE-${journalNumber.padStart(6, '0')}`;
export const OPENING_TEXT = (accountName: string): string => `Opening balance · ${accountName}`;

// ------------------------------------------------------------------ dates (UTC, from the database clock)
export const utcToday = (db: string, plusDays = 0): string => one(db, `SELECT ((statement_timestamp() AT TIME ZONE 'UTC')::date + ${plusDays})::text`);

// ------------------------------------------------------------------ routes
const base = (w: World) => `/api/v1/entities/${w.e}/journal-entries`;
export const postEntryRoute = (w: World, u: User | null, body: unknown): Promise<Answer> => api('POST', base(w), { handle: u?.handle, body });
export const correctRoute = (w: World, u: User | null, entryId: string, body: unknown): Promise<Answer> =>
  api('POST', `${base(w)}/${entryId}/correct`, { handle: u?.handle, body });
export const line = (accountId: string, side: Side, amount: string, memo: string | null = null): ManualLine => ({ accountId, side, amount, memo });
/** A balanced two-line entry on two accounts. */
export const pair = (debit: string, credit: string, amount = '10.00'): ManualLine[] => [line(debit, 'debit', amount), line(credit, 'credit', amount)];
/** Post a valid entry as the manager (or `o.user`) and return its ids; fails the test on anything but a 201. */
export async function posted(w: World, lines: ManualLine[], o: { date?: string; description?: string; user?: User } = {}): Promise<{ entryId: string; journalNumber: string }> {
  const r = await postEntryRoute(w, o.user ?? w.manager, { kind: 'entry', postingDate: o.date ?? '2026-01-15', description: o.description ?? 'qa entry', lines });
  expect(r.status, r.text).toBe(201);
  expect(r.body).toEqual(POSTED_201);
  return r.body;
}
export async function opened(w: World, accountId: string, amount = '100.00', date = '2026-01-01', user?: User): Promise<{ entryId: string; journalNumber: string }> {
  const r = await postEntryRoute(w, user ?? w.manager, { kind: 'opening', accountId, postingDate: date, amount });
  expect(r.status, r.text).toBe(201);
  expect(r.body).toEqual(POSTED_201);
  return r.body;
}

// ------------------------------------------------------------------ accounts a hand line may or may not use (a world's chart)
/** `ok` takes hand lines. Every other account is refused with not_postable, and `inactive` with inactive_account. `expectTakes` is the entryAccounts row for each (F4). */
export type HandAccounts = {
  ok: [string, string];
  asset: string; liability: string; equity: string; suspense: string;
  custodialCash: string; cardLiability: string; obe: string; cashInTransit: string; gains: string; gainsLoss: string; root: string;
  lots: string; fixedIncomeChild: string; legacy7990: string; natureParent: string; inactive: string;
  expectTakes: Record<string, 'yes' | 'inactive' | 'custodial' | 'securities' | 'kept'>;
};
/** Fixture (superuser rows, plus a custodial card through the product route): the accounts a wrong predicate would mishandle (SC4.2, F4). */
export async function handAccounts(w: World): Promise<HandAccounts> {
  const mk = (parentKey: string, number: string, name: string, cls: string, side: string, extra: Record<string, string> = {}): string => {
    const cols = Object.keys(extra);
    return one(
      w.db,
      `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id${cols.map((c) => ', ' + c).join('')})
       SELECT entity_id, '${number}', '${name}', '${cls}', '${side}', 'USD', id${cols.map((c) => `, '${extra[c]}'`).join('')} FROM public.ledger_account
        WHERE entity_id = '${w.e}' AND system_key = '${parentKey}' RETURNING id`,
    );
  };
  const asset = mk('assets', '1450', 'Boat', 'asset', 'debit');
  const liability = mk('liabilities', '2450', 'Boat loan', 'liability', 'credit');
  const equity = mk('equity', '3450', 'Partner capital', 'equity', 'credit');
  const lots = mk('marketable', '1350', 'Brokerage lots', 'asset', 'debit', { nature_class: 'marketable' });
  const fixedIncomeChild = mk('fixed_income', '1250', 'Treasury ladder', 'asset', 'debit', { nature_class: 'fixed_income' });
  const inactive = mk('assets', '1460', 'Closed safe', 'asset', 'debit');
  must(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${inactive}'`, w.db);
  const legacy7990 = mk('living_expense', '7990', 'Uncategorized expenses', 'expense', 'debit', { system_key: 'legacy_expenses' });
  // No untagged-category fixture: the shape guard refuses such a row (23514 needs a tax tag), and SC4.2 no longer lists it.
  const card = await custodialOf(w.db, w.e, w.owner.handle, 'credit_card', `QA Card ${Math.random().toString(36).slice(2, 6)}`);
  const g = (k: string) => acct(w.db, w.e, k).id;
  // POLY-220 (qa-fixture-changes.md): both locked accounts sit inside an open range from 2000-01-01, so any date the tests use is a covered day (the refusal text is COVERED, not M1). The range is planted: the world's provider accounts are not mapped through the route.
  // a world already mapped through the definer (mappedWorld) has its range; planting a second would overlap
  if (one(w.db, `SELECT count(*) FROM public.custodial_feed_range WHERE custodial_account_id = '${w.custodial}'`) === '0') plantRange(w.db, w, { custodial: w.custodial, kind: 'started', start: '2000-01-01' });
  plantRange(w.db, w, { custodial: card.custodial, kind: 'started', start: '2000-01-01' });
  const out = {
    ok: [w.income, w.expenses] as [string, string], asset, liability, equity, suspense: g('suspense'),
    custodialCash: w.cash, cardLiability: card.account!, obe: g('opening_balance_equity'), cashInTransit: g('cash_in_transit'),
    gains: g('st_gain'), gainsLoss: g('lt_gain'), root: g('assets'), lots, fixedIncomeChild, legacy7990, natureParent: g('cash'), inactive,
  };
  return {
    ...out,
    expectTakes: {
      [w.income]: 'yes', [w.expenses]: 'yes', [asset]: 'yes', [liability]: 'yes', [equity]: 'yes', [out.suspense]: 'yes',
      [out.custodialCash]: 'yes', [out.cardLiability]: 'yes', [inactive]: 'inactive', [lots]: 'securities', [fixedIncomeChild]: 'securities',
      [out.obe]: 'kept', [out.cashInTransit]: 'kept', [out.gains]: 'kept', [out.gainsLoss]: 'kept', [legacy7990]: 'kept', [out.natureParent]: 'kept',
    },
  };
}

// ------------------------------------------------------------------ raw SQL as poly_app (the database's own rules, past the package)
export { asUser, one, rowsOf };
export type { Q };
/** An entry inserted by raw SQL inside `asUser`; `marker` is the source_ref. Returns its id. */
export async function rawEntry(q: Q, w: World, marker: string | null, o: { date?: string | { utcPlus: number }; replaces?: string; reverses?: string; description?: string } = {}): Promise<string> {
  return (
    await q(
      `INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref, replaces_entry_id, reverses_entry_id) VALUES ($1, COALESCE($2::date, (statement_timestamp() AT TIME ZONE 'UTC')::date + ${typeof o.date === 'object' ? Math.trunc(o.date.utcPlus) : 0}), $3, $4, $5, $6) RETURNING id`,
      [w.e, typeof o.date === 'object' ? null : (o.date ?? '2026-01-15'), o.description ?? 'qa raw', marker, o.replaces ?? null, o.reverses ?? null],
    )
  )[0].id as string;
}
export async function rawLine(q: Q, w: World, entry: string, n: number, accountId: string, amount: string, o: { currency?: string; base?: string; fx?: string | null } = {}): Promise<void> {
  await q(
    `INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount, fx_rate) VALUES ($1, $2, $3, $4, $5, $6::numeric, $7::numeric, $8::numeric)`,
    [entry, w.e, n, accountId, o.currency ?? 'USD', amount, o.base ?? amount, o.fx ?? null],
  );
}
/** Where a refusal came from (F6): 'insert' = a statement inside `fn` was refused; 'commit' = every statement passed and the commit was. */
export async function refusedAt(u: User, fn: (q: Q) => Promise<unknown>): Promise<{ stage: 'insert' | 'commit'; code: string; message: string }> {
  let reached = false;
  try {
    await asUser(u, async (q) => { await fn(q); reached = true; });
  } catch (e: any) {
    const x = e?.code ? e : (e?.cause ?? e);
    return { stage: reached ? 'commit' : 'insert', code: String(x.code ?? ''), message: String(x.message ?? e) };
  }
  throw new Error('expected a refusal, but the statement and commit succeeded');
}
/** The refusal text of a hand line on `a`: a locked account of the fixture says COVERED, every other off-predicate account M1. */
export const offText = (h: { custodialCash: string; cardLiability: string }, a: string): string => (a === h.custodialCash || a === h.cardLiability ? T.COVERED(a) : T.M1(a));
export const bodyOf = (db: string, fn: string): string => one(db, `SELECT prosrc FROM pg_proc WHERE oid = '${fn}'::regprocedure`);
export const journalNumbers = (db: string, e: string): string[] =>
  rowsOf(db, `SELECT e.journal_number::text FROM public.journal_entry e WHERE e.entity_id = '${e}' ORDER BY e.journal_number`).map((r) => r[0]!);

/**
 * seceng §7 rule 1: ONE superuser transaction holding the marker, the DISABLE, the planted rows and the poly_app call. Never commits: `end()` rolls back
 * (call it from `finally`). `tx` is a package Tx over the same connection, so a @poly/ledger writer sees the uncommitted planted account.
 */
export async function openPlanted(db: string, uid: string) {
  const c = new pgmod.Client({ connectionString: server().superUrl.replace(/\/[^/]*$/, `/${db}`) });
  await c.connect();
  const q = async (text: string, values?: unknown[]) => (await c.query({ text, values, queryMode: 'extended' })).rows as any[];
  await q('BEGIN');
  await q(`INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), $1, NULL, 'session')`, [uid]);
  // A NodePgTransaction, as packages/db/src/context.ts builds it: the database object's transaction() would issue its own BEGIN and COMMIT and commit the planted rows.
  const sess = (drizzle(c) as any)._.session;
  const tx = new (NodePgTransaction as any)(sess.dialect, sess, sess.schema) as any;
  return { q, tx, end: async () => { await c.query('ROLLBACK').catch(() => {}); await c.end(); } };
}
