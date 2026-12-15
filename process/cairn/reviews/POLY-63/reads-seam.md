# POLY-63 reads: proposed seam (backend-lead, for qa-engineer to pin)

Every read takes the caller's `tx` from `withSession` (RLS filters it), opens nothing, returns decimal strings (4 places, `-?\d+\.\d{4}`), never an actor id. `asOf` is `YYYY-MM-DD` (UTC); a malformed date or id throws `LedgerInputError` (`bad_date` / `bad_id`). An entity the caller holds no seat on reads as empty (RLS), never an error.

## `@poly/ledger` — `packages/ledger/src/dashboard.ts`

```ts
export interface NetWorthAt { asOf: string; assets: Decimal; liabilities: Decimal; netWorth: Decimal }
export interface NetWorthPair {
  current: NetWorthAt;
  monthAgo: NetWorthAt;      // asOf minus one calendar month, clamped to month end (2026-03-31 -> 2026-02-28)
  change: Decimal;           // current.netWorth - monthAgo.netWorth
  percent: string | null;    // change / |monthAgo.netWorth| * 100, 2 places, half away from zero ("-3.25"); null when monthAgo.netWorth is 0
  firstPostingDate: string | null; // earliest posting date of a live entry (not a reversal, not reversed), any date, even after asOf; null when none (frontend's ask: DESIGN §5.2 hides the chart)
}
export function netWorth(tx: Tx, entityId: string, asOf: string): Promise<NetWorthPair>;
```
- Lines of posted entries with `posting_date <= asOf` on accounts of class `asset` / `liability`. `assets` = signed sum over asset accounts; `liabilities` = the owed amount, i.e. the liability sum negated (a card owing 100 reads `100.0000`); `netWorth = assets - liabilities` = the plain signed sum over both classes, equal to `balances()` summed over those accounts.

```ts
export type SeriesRange = '1m' | '1y';
export interface SeriesPoint { date: string; netWorth: Decimal }
export function netWorthSeries(tx: Tx, entityId: string, asOf: string, range: SeriesRange): Promise<SeriesPoint[]>;
```
- `1m`: every day from `asOf` minus one month to `asOf`, both included (29 to 32 points). `1y`: `asOf` minus k months for k = 12..0, clamped as above (13 points). Oldest first. Each point equals `netWorth(…, date).current.netWorth`. Days with no entries carry the previous figure; an entity with no entries gives all `0.0000`.

```ts
export interface SheetGroup { accountId: string; number: string; name: string; systemKey: string | null; nature: NatureClass | null; book: Decimal }
export interface BalanceSheet { assets: SheetGroup[]; liabilities: SheetGroup[] }
export function balanceSheet(tx: Tx, entityId: string, asOf: string): Promise<BalanceSheet>;
```
- One group per account directly under the Assets root (`1000`) and the Liabilities root (`2000`), active or inactive, every subtree summed into it, in number order (`COLLATE "C"`), zero groups included. Assets outside custodial accounts (a `createOtherAsset` account such as real estate) are their own group. Liability `book` is the owed amount (negated, as above). Sum of asset groups = `netWorth().current.assets`; likewise liabilities.

```ts
export interface GroupAccount { custodialId: string; name: string; institution: string; accountType: AccountType; book: Decimal }
export interface NatureGroup { nature: NatureClass; book: Decimal; accounts: GroupAccount[] }
export function accountGroups(tx: Tx, entityId: string, asOf: string): Promise<NatureGroup[]>;
```
- Always four groups in `NATURE_CLASSES` order. `book` = `natureTotals()` for that class (every account carrying the class, custodial or not). `accounts`: each custodial (tax authorities and credit cards excluded: no nature) whose ledger account of that class has a non-zero book; a custodial with every nature book zero is listed once, in its first nature in `NATURE_CLASSES` order where it holds an account. A brokerage with cash and marketable books is listed in both groups with each book. Within a group: book descending, then name, then id. No `market`, no price.

```ts
export interface LiabilityAccount { accountId: string; custodialId: string | null; name: string; institution: string | null; accountType: AccountType | null; owed: Decimal }
export function liabilityAccounts(tx: Tx, entityId: string, asOf: string): Promise<LiabilityAccount[]>;
```
- The Credit cards group (DESIGN §5.2; lead's pick): every leaf account under Credit cards (`credit_cards`), cards and hand-added accounts alike, a zero one included. `owed` = its own lines' signed sum negated. A card's row carries its custodial name, institution and type; a hand-added row the ledger account's name and null custodialId, institution and type. Order owed descending, then name, then accountId. The owed amounts sum to `balanceSheet`'s credit_cards group by construction.

## `@poly/posting` — `packages/posting/src/recent.ts`

```ts
export const RECENT_DEFAULT = 10; // the page passes 5 (DESIGN §5.2) export const RECENT_MAX = 50;
export interface RecentRow {
  kind: 'imported' | 'manual';
  id: string;               // rawTransactionId (imported) or entryId (manual): the Transactions link key (?posted= / ?entry=)
  entryId: string;
  postedDate: string;       // the bank date (imported) or posting date (manual)
  journalNumber: string;
  label: string;            // cleaned payee (imported) or the entry's description (manual)
  categories: string[];     // paths of the entry's non-custodial lines, in line order; [] for a transfer
  amount: Decimal | null;   // imported: the bank row's signed amount; manual: its one counted line (custodial or listed), signed (debit positive); null with two or more counted lines (qa's pin c)
  currency: string;
  /** Manual: the entry's total (sum of its debits, 2 places); a hand transfer shows it unsigned. Imported: null. */
  total: string | null;
}
export function recentActivity(tx: Tx, entityId: string, limit?: number): Promise<RecentRow[]>;
```
- Live posted rows only (a replaced original is gone; its live entry stands), union of imported posted rows and live hand entries with at least one counted line — a line on a custodial account or on an account the dashboard lists (`accountGroups` ∪ `liabilityAccounts`, hand-added Credit cards accounts included; one fragment, `RECENT_COUNTED` in ledger `dashboard.ts`, POLY-227) — a hand entry with none is left out (DESIGN §5.2; ledger `recentHandEntries` filters before the cut); a manual row's `amount` is its one counted line and its `categories` leave out its counted lines, newest first by the Posted list's own order (date, journal number as an integer, label, amount — a hand entry's `total` — then id), cut at `limit` (1..`RECENT_MAX`, else `LedgerInputError`-style `bad_limit`). Amounts here are 2 places, as the Transactions list shows them.
