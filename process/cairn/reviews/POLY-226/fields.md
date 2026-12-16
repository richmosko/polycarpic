# POLY-226 dashboard rows: the field names (backend-226 proposal)

qa-226's cases win where they differ; objections once, by reply.

## The read (`packages/ledger`)

`dashboardRows(tx, entityId, asOf)` → `{ series: RowSeries[]; fed: FedFact[] }`. Two queries in total, whatever the row count; runs in the page's existing `withSession`, so row-level security decides what is read.

- `RowSeries { accountId: string; custodialId: string | null; '1m': SparkPoint[]; '1y': SparkPoint[] }`
  - One per sparkline row: every custodial ledger account with nature class `cash` (checking, savings, a brokerage's cash part), tax authorities left out; and every leaf under Credit cards (cards and hand-added accounts; `custodialId` null for a hand-added one). No investment row.
- `SparkPoint { date: 'YYYY-MM-DD'; balance: Decimal }` (4 places)
  - Dates as `netWorthSeries`: `1m` a point a day from asOf − 1 month to asOf; `1y` asOf − 12 … 0 months. Oldest first.
  - Cash: the signed book balance on that date. Card: what is owed (positive when owing; equals `liabilityAccounts.owed` on asOf).
  - An account whose first posting date falls inside the range starts at the first point on or after that date; an account with no posting on or before asOf has empty arrays. The screen draws nothing under two points.
- `FedFact { custodialId: string; lastFedAt: string | null; attention: boolean; lastSyncFailed: boolean }`
  - Only for a custodial account with an open feed range (`custodial_feed_current.ends_on IS NULL`) that names a connection. No FedFact: no line (added by hand, kept by hand, feed ended).
  - `lastFedAt`: ISO UTC, `finished_at` of the newest `status = 'done'` import batch of that connection; null reads "Not fed yet". A failed batch never sets it.
  - `attention`: that connection's `link_health <> 'ok'`.
  - `lastSyncFailed`: the newest finished batch (`done` or `failed`, by `started_at`) is `failed`.
  - Stale (older than 3 days, or attention, or failed) is computed on screen against the clock; the read carries no clock-derived flag.

## The page (`apps/web/src/routes/dashboard/+page.server.ts`)

`dash.rows = { series, fed }`, raw. frontend-226 maps it onto `AccountRowView` in `compose.ts`; suggested:

- `spark: { '1m': SparkPoint[]; '1y': SparkPoint[] } | null` — null on a row that takes none (investment rows).
- `fed: { at: string | null; attention: boolean; failed: boolean } | null`
- Matched by row key: `custodialId` for nature rows, `accountId` for card rows. A brokerage listed under several groups carries the same `fed` on each.

## Access

A caller with no seat on the entity gets no `dash` (unchanged gate), so neither field. The read needs no new grant: `import_batch`, `provider_connection` (`link_health`) and `custodial_feed_current` are already readable by `poly_app` under `app.visible_entities()`.
