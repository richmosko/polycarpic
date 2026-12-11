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
import { api, type Answer } from './web-api';
import { acct } from './chart';
import { must } from './sql';
import { asUser, one, rowsOf, type Q, type User, type World } from './posting';

// ------------------------------------------------------------------ DTOs (ruling §2.2, §2.3)
export type Side = 'debit' | 'credit';
export type ManualLine = { accountId: string; side: Side; amount: string; memo: string | null };
export type EntryAccount = {
  id: string;
  number: string;
  name: string;
  path: string;
  class: 'asset' | 'liability' | 'equity' | 'income' | 'expense';
  takes: 'yes' | 'inactive' | 'custodial' | 'securities' | 'kept';
};
export type PostedBy = { kind: 'member'; name: string } | { kind: 'former' } | { kind: 'manager' };
export type TrailLine = { accountId: string; side: Side; amount: string; memo: string | null; path: string; number: string };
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
export type CorrectBody =
  | { kind: 'entry'; postingDate: string; description: string; lines: ManualLine[] }
  | { kind: 'opening'; postingDate: string; amount: string };
export type PostBody =
  | { kind: 'entry'; postingDate: string; description: string; lines: ManualLine[] }
  | { kind: 'opening'; accountId: string; postingDate: string; amount: string };

export const MANUAL_MAX_LINES = 50;
export const LONGEST_TEXT = 500;

// ------------------------------------------------------------------ exact texts (ruling §3 and Addendum 1; each raise is 23514)
export const T = {
  S1: (e: string) => `journal entry ${e} does not keep the source of the entry it replaces`,
  R1: (e: string) => `journal entry ${e} replaces an entry that is not reversed`,
  D1: (e: string) => `journal entry ${e} is dated after today`,
  C1: (e: string) => `journal entry ${e} has a line outside its account's currency`,
  M1: (account: string) => `journal line posts to account ${account}, which takes no postings`,
  O1: (e: string) => `journal entry ${e} is not an opening balance`,
  O2: (account: string) => `ledger account ${account} already has an opening balance`,
  L0: (e: string) => `journal entry ${e} is a reversal and carries a hand-entry marker`,
  L1: (e: string, original: string) => `journal entry ${e} does not mirror ${original}`,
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
  return r.body;
}
export async function opened(w: World, accountId: string, amount = '100.00', date = '2026-01-01', user?: User): Promise<{ entryId: string; journalNumber: string }> {
  const r = await postEntryRoute(w, user ?? w.manager, { kind: 'opening', accountId, postingDate: date, amount });
  expect(r.status, r.text).toBe(201);
  return r.body;
}

// ------------------------------------------------------------------ accounts a hand line may or may not use (a world's chart)
/** `ok` takes hand lines. Every other account is refused with not_postable, and `inactive` with inactive_account. */
export type HandAccounts = {
  ok: [string, string];
  asset: string;
  liability: string;
  equity: string;
  custodialCash: string;
  obe: string;
  cashInTransit: string;
  gains: string;
  gainsLoss: string;
  root: string;
  lots: string;
  inactive: string;
};
/** Superuser fixture: an asset, liability and equity account under their groups, an inactive account, and an account under 1300 (lots). */
export function handAccounts(w: World): HandAccounts {
  const mk = (parentKey: string, number: string, name: string, cls: string, side: string, nature = ''): string =>
    one(
      w.db,
      `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id${nature ? ', nature_class' : ''})
       SELECT entity_id, '${number}', '${name}', '${cls}', '${side}', 'USD', id${nature ? `, '${nature}'` : ''} FROM public.ledger_account
        WHERE entity_id = '${w.e}' AND system_key = '${parentKey}' RETURNING id`,
    );
  const asset = mk('assets', '1450', 'Boat', 'asset', 'debit');
  const liability = mk('liabilities', '2450', 'Boat loan', 'liability', 'credit');
  const equity = mk('equity', '3450', 'Partner capital', 'equity', 'credit');
  const lots = mk('marketable', '1350', 'Brokerage lots', 'asset', 'debit', 'marketable');
  const inactive = mk('assets', '1460', 'Closed safe', 'asset', 'debit');
  must(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${inactive}'`, w.db);
  return {
    ok: [w.income, w.expenses],
    asset,
    liability,
    equity,
    custodialCash: w.cash,
    obe: acct(w.db, w.e, 'opening_balance_equity').id,
    cashInTransit: acct(w.db, w.e, 'cash_in_transit').id,
    gains: acct(w.db, w.e, 'st_gain').id,
    gainsLoss: acct(w.db, w.e, 'lt_gain').id,
    root: acct(w.db, w.e, 'assets').id,
    lots,
    inactive,
  };
}

// ------------------------------------------------------------------ raw SQL as poly_app (the database's own rules, past the package)
export { asUser, one, rowsOf };
export type { Q };
/** An entry inserted by raw SQL inside `asUser`; `marker` is the source_ref. Returns its id. */
export async function rawEntry(q: Q, w: World, marker: string | null, o: { date?: string; replaces?: string; reverses?: string; description?: string } = {}): Promise<string> {
  return (
    await q(
      `INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref, replaces_entry_id, reverses_entry_id) VALUES ($1, $2::date, $3, $4, $5, $6) RETURNING id`,
      [w.e, o.date ?? '2026-01-15', o.description ?? 'qa raw', marker, o.replaces ?? null, o.reverses ?? null],
    )
  )[0].id as string;
}
export async function rawLine(q: Q, w: World, entry: string, n: number, accountId: string, amount: string, o: { currency?: string; base?: string; fx?: string | null } = {}): Promise<void> {
  await q(
    `INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount, fx_rate) VALUES ($1, $2, $3, $4, $5, $6::numeric, $7::numeric, $8::numeric)`,
    [entry, w.e, n, accountId, o.currency ?? 'USD', amount, o.base ?? amount, o.fx ?? null],
  );
}
export const bodyOf = (db: string, fn: string): string => one(db, `SELECT prosrc FROM pg_proc WHERE oid = '${fn}'::regprocedure`);
export const journalNumbers = (db: string, e: string): string[] =>
  rowsOf(db, `SELECT journal_number::text FROM public.journal_entry WHERE entity_id = '${e}' ORDER BY journal_number`).map((r) => r[0]!);
