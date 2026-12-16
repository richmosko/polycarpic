# POLY-226 test seam (qa-226)

The names the red tests are written against. Drawn truth: DESIGN 5.2, `styled-screens/dashboard.html#book` and `#rows`.
A builder who needs a name changed says so once, to qa-226, before building on it; qa re-issues this file whole.

## The read: `packages/ledger/src/dashboard.ts`, exported from `@poly/ledger`

### `rowSeries(tx, entityId, asOf, range: SeriesRange): Promise<RowSeries[]>`

`RowSeries { key: string; points: { date: string; book: Decimal }[] }`

- One entry per row that carries a sparkline: every **cash-nature** row `accountGroups` lists (key = `custodialId`; book = that custodial's
  cash-nature ledger balance), and every `liabilityAccounts` row (key = ledger `accountId`; book = owed, the same sign as `owed`: a card
  owing 12 reads `12.0000`). A hand-added card account is a card row and gets a series.
- No entry for a fixed_income, marketable or alternative row, even for a brokerage that also has a cash row (that cash row gets one).
- Dates: exactly `netWorthSeries`' dates for the range (`1m` a day, `1y` a month), oldest first, but a row's points start at the first such
  date on or after its account's first posted line: no leading zeros. An account with no posted line has `points: []`.
- Each point: the signed sum of the account's lines dated on or before that date, 4 places (owed: negated).
- One query per kind for all rows, never one per row. Runs on the caller's `withSession` transaction; a person without a seat reads `[]`.
- Bad id / date / range: `LedgerInputError` `bad_id` / `bad_date` / `bad_range`, as `netWorthSeries`.

### `lastFed(tx, entityId): Promise<FeedState[]>`

`FeedState { custodialId: string; lastFedAt: string | null; attention: boolean }`

- A custodial is listed only when its current feed version (`custodial_feed_current`, `ends_on IS NULL`) carries a `connection_id`.
  An account added by hand, or kept by hand (no range, or a range with no connection, or an ended range), is absent.
- `lastFedAt`: `max(finished_at)` of `import_batch` rows on that connection with `status = 'done'`, as `Date#toISOString()`
  (`2026-12-13T22:10:00.000Z`); `null` when the connection has none ("Not fed yet"). A later `failed` or `running` batch never moves it.
- `attention`: the connection's `link_health <> 'ok'`, or its latest batch by `started_at` has `status = 'failed'`.
- A person without a seat reads `[]`. Bad id: `LedgerInputError` `bad_id`.

## The page: `apps/web/src/lib/dashboard`

- `AccountRowView` gains
  - `spark: { '1m': SparkPoint[]; '1y': SparkPoint[] } | null`, `SparkPoint { date: string; book: string }`. `null`: no slot (investment
    rows). `[]` or one point: the slot is kept, nothing drawn.
  - `fed: { at: string | null; stale: boolean; attention: boolean; text: string; title: string | null } | null`. `null`: no line (no feed).
    `text = fedText(at, now)` and `title = fedTitle(at, attention)` (`null` when `at` is null), made in `accountCard` on the server. `at: null`:
    "Not fed yet". The page data carries no `now` (re-issued after CI on #254: a clock in the data made two loads differ).
- `accountCard(groups, cards, sheet, series, feeds, now)` with `series: { '1m': RowSeries[]; '1y': RowSeries[] }`, `feeds: FeedState[]`,
  `now: Date`. Pure. `stale = attention || (at !== null && now - at > 3 days)` (exactly 3 days is not stale): "Not fed yet" is stale only with attention.
- `view.ts`:
  - `fedText(at: string | null, now: Date): string`: `Not fed yet`; under a minute `Fed just now`; then `Fed 1 minute ago` / `Fed N minutes ago`,
    `Fed 1 hour ago` / `Fed N hours ago`, `Fed 1 day ago` / `Fed N days ago`, each floored.
  - `fedTitle(at: string, attention: boolean): string`: `Last fed Dec 13, 2026, 22:10 UTC`, plus
    `. Its connection needs attention: Custodial Accounts › Connections.` when `attention`.
  - `sparkLabel(points: SparkPoint[], kind: 'balance' | 'owed', first: string, last: string): string`:
    `Balance, Nov 14 to Dec 14: from $15,820.00 to $17,634.75` (first and last are the hero range's dates; the year shows on both when they differ).
  - `sparkPoints(points: SparkPoint[], width: number, height: number): string`: the polyline `points` attribute, x spread evenly over the
    width, y scaled to the series' own min and max inside a 2px inset (as drawn: 2.0 top, 22.0 bottom at 24), a flat series at mid-height;
    fewer than two points: `''`.
- `/dashboard` (`+page.server.ts`) adds both reads inside the existing `withSession` call; `dash.accounts` carries the rows above.

## The DOM (e2e)

`.account-row`; `.spark-slot` on a row with `spark !== null`; inside it `svg.spark[role=img]` with the label above, absent with fewer than
two points; `.fed time[datetime]` with the exact moment and the title above; a stale feed adds `.fed.is-stale` and the `triangle-alert`
icon. At 390px wide the slot sits on its own line, the row's full width, 24px tall; names wrap, never cut.
