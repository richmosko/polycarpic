// The General Ledger reads (POLY-206; seceng-206-read.md G1–G13): the chart's balances and computed equity, an account's register, the journal
// list and one entry. Each runs as the caller under row-level security, gates on app.has_role(entity, 'viewer') before any other query (G1),
// filters entity_id itself (G3), and writes nothing (G7). A refused caller, and an account or entry that is not the entity's, is LedgerRefused
// (the routes' one 404); a bad query value, checked after the gate, is LedgerInputError `invalid` (400).
import type { Tx } from '@poly/db';
import type { AccountRegister, JournalList, JournalQuery, LedgerEntry, RegisterQuery } from './chart-types.ts';

/**
 * The period the chart's income and expense rows count, ending `asOf`: `year` is 1 January of asOf's year to asOf (the Principal, Q-P2), so
 * Income less Expenses on the chart equals the Net income line; `month` would be the month to date.
 */
export const CATEGORY_PERIOD: 'month' | 'year' = 'year';

/** What chartTree adds to the chart (package-internal; reached through chartTree). Keyed by account id. */
export interface ChartBalances {
  asOf: string;
  period: { from: string; to: string };
  byAccount: Map<string, { balance: string; total: string }>;
  equity: { retainedEarnings: string; netIncome: string };
}

/** Today in UTC, as the Dashboard and Custodial Accounts read it. */
export const utcToday = (): string => new Date().toISOString().slice(0, 10);

/**
 * Every account's balance and rolled-up total at `asOf`, and the two computed equity lines, in one aggregate query (G9). Called by chartTree
 * after its own gate. SEAM: not built.
 */
export async function chartBalances(_tx: Tx, _entityId: string, _asOf: string): Promise<ChartBalances> {
  throw new Error('POLY-206 seam: chartBalances not built');
}

/** One account's register at `asOf` (default UTC today): live rows only, newest first, a running balance that ends at the chart's balance. SEAM: not built. */
export async function accountRegister(_tx: Tx, _entityId: string, _accountId: string, _q: RegisterQuery, _asOf?: string): Promise<AccountRegister> {
  throw new Error('POLY-206 seam: accountRegister not built');
}

/** The entity's journal entries dated in [from, to], every entry a row (reversals included), sorted and paged. SEAM: not built. */
export async function journalEntries(_tx: Tx, _entityId: string, _q: JournalQuery): Promise<JournalList> {
  throw new Error('POLY-206 seam: journalEntries not built');
}

/** One entry with every leg, its trail and who posted it as the caller may see it. SEAM: not built. */
export async function ledgerEntry(_tx: Tx, _entityId: string, _entryId: string): Promise<LedgerEntry> {
  throw new Error('POLY-206 seam: ledgerEntry not built');
}
