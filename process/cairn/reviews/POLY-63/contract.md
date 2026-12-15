# POLY-63 read contract (qa-engineer, agreed with backend-lead)

The seam the tests are written against. Builders implement these names and shapes; a change goes through qa and backend-lead, and is a commit to this file.
Every read runs on the caller's `Tx` (from `withSession`), opens nothing and sets nothing. Amounts are `Decimal` strings at 4 places (`numeric(24,4)::text`).
Dates are `YYYY-MM-DD`, UTC. A bad `entityId` throws `LedgerInputError('bad_id')`; a bad date throws `LedgerInputError('bad_date')`, as `custodialSummary` does.
An entity the caller holds no seat on reads as empty (row-level security), never as an error: zero figures and empty lists.

## `packages/ledger/src/dashboard.ts`, exported from `@poly/ledger`

```ts
/** asOf minus one calendar month, clamped to the month's last day: 2026-03-31 -> 2026-02-28, 2024-03-31 -> 2024-02-29, 2026-01-15 -> 2025-12-15. */
export function monthBefore(asOf: string): string;

export interface NetWorthAt { asOf: string; value: Decimal }
export interface NetWorth {
  now: NetWorthAt;            // posted entries dated on or before asOf
  monthAgo: NetWorthAt;       // the same read at monthBefore(asOf)
  change: Decimal;            // now.value - monthAgo.value
  /** change / |monthAgo.value| * 100, rounded half away from zero to 2 places ("1.25", "-3.40", "0.00"); null when monthAgo.value is 0. */
  changePercent: string | null;
}
export async function netWorth(tx: Tx, entityId: string, asOf: string): Promise<NetWorth>;

export type SeriesRange = '1m' | '1y';
export interface SeriesPoint { date: string; value: Decimal }
/**
 * Ascending by date, each point the same figure as netWorth(..., date).now.value.
 * '1m': every day from monthBefore(asOf) to asOf, both ends included.
 * '1y': 13 points, asOf stepped back 0..12 calendar months with monthBefore's clamp applied once per step from asOf (asOf minus k months, clamped).
 * Any other range throws LedgerInputError('bad_range').
 */
export async function netWorthSeries(tx: Tx, entityId: string, asOf: string, range: SeriesRange): Promise<SeriesPoint[]>;

export interface SheetGroup {
  accountId: string;          // a direct child of the Assets or Liabilities root (system_key 'assets' / 'liabilities')
  number: string;
  name: string;
  natureClass: NatureClass | null;
  /** The subtree's sum. Assets: debit positive. Liabilities: owed positive (the credit balance negated). */
  book: Decimal;
}
export interface BalanceSheet {
  assets: SheetGroup[];       // every direct child, zero ones included, in number order
  liabilities: SheetGroup[];
  assetTotal: Decimal;        // sum over every asset-class line (root included)
  liabilityTotal: Decimal;    // owed positive
}
/** Invariant pinned by the tests: netWorth(tx, e, d).now.value === assetTotal - liabilityTotal for the same d. */
export async function balanceSheet(tx: Tx, entityId: string, asOf: string): Promise<BalanceSheet>;

export interface NatureAccount { custodialId: string; name: string; institution: string; accountType: AccountType; book: Decimal }
export interface NatureGroup { nature: NatureClass; book: Decimal; accounts: NatureAccount[] }
/**
 * Always four groups, in NATURE_CLASSES order (cash, fixed_income, marketable, alternative).
 * A custodial account (tax authorities excluded) is listed in every group where it holds a ledger account of that nature, whatever the balance;
 * its `book` there is the sum of those ledger accounts only. Order inside a group: custodial created_at, then id (custodialSummary's order).
 * Group `book` is the sum of its listed accounts. A credit card holds no nature-classed account and is in no group (its owed amount is in
 * balanceSheet().liabilities). No market value, no price field.
 */
export async function accountsByNature(tx: Tx, entityId: string, asOf: string): Promise<NatureGroup[]>;
```

## `packages/posting/src/recent.ts`, exported from `@poly/posting`

```ts
export interface RecentItem {
  kind: 'imported' | 'manual';
  /** The Transactions focus key: rawTransactionId for imported (`/transactions?posted=<id>`), entryId for manual (`/transactions?entry=<id>`). */
  id: string;
  entryId: string;
  journalNumber: string;
  postedDate: string;
  /** Imported: the cleaned payee (payeeOf). Manual: the entry's description. */
  text: string;
  /** The account name of the row's one manager line; 'Split' when it has more than one; null when it has none (a transfer, or a manual row). */
  category: string | null;
  /** Imported: the row's amount as Transactions shows it. Manual: signedAmount when not null, else amount. */
  signedAmount: Decimal;
}
/**
 * The first `limit` rows of Transactions' posted list (reviewList().posted), in its order (newest posted date first), projected to RecentItem.
 * No actor field of any kind. limit is an integer 1..50 (default 10); any other value throws a TypeError before a statement is sent.
 */
export async function recentActivity(tx: Tx, entityId: string, limit?: number): Promise<RecentItem[]>;
```

## Test oracles

- netWorth: the db test posts known entries and compares against `sum(base_amount)` over asset and liability lines by direct SQL in the test.
- recentActivity: compared item by item against the projection of `reviewList(tx, e).posted` for the same entity, as manager and as viewer.
- No new migration. A read that needs an index to meet criterion 10 stops the loop (lead's plan, item 5).
