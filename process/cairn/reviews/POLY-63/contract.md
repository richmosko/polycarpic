# POLY-63 read contract (qa-engineer, agreed with backend-lead)

**The contract is `reads-seam.md` in this folder (backend-lead's seam), from 9c877cbf as amended in that file since; each amendment is
pinned here by the test that covers it (netWorth's `firstPostingDate` @ e34fa86a).** The tests are written against its names
and shapes: `netWorth`, `netWorthSeries`, `balanceSheet`, `accountGroups` in `@poly/ledger` (`packages/ledger/src/dashboard.ts`), and
`recentActivity`, `RECENT_DEFAULT`, `RECENT_MAX` in `@poly/posting` (`packages/posting/src/recent.ts`). A change to either file goes through
qa and backend-lead and is a commit here.

## Pins qa adds (each one is a test)

1. **Amount places.** Every ledger read returns `-?\d+\.\d{4}`. `recentActivity().amount` is the one exception: 2 places (`-?\d+\.\d{2}`),
   as Transactions shows it; an imported row's equals the `amount` of the same row in `reviewList().posted`.
2. **Bad limit.** `recentActivity` refuses a limit that is not an integer in 1..`RECENT_MAX` (0, 51, 1.5, NaN) with `LedgerInputError`
   code `bad_limit`, before any statement is sent. `undefined` means `RECENT_DEFAULT`.
3. **Bad range.** `netWorthSeries` refuses any range but `'1m'` / `'1y'` with `LedgerInputError` code `bad_range`.
4. **Month clamp.** asOf minus one month: 2026-03-31 -> 2026-02-28, 2024-03-31 -> 2024-02-29, 2026-01-15 -> 2025-12-15, 2026-12-31 -> 2026-11-30.
   The `1y` series steps back k months from `asOf` and clamps each step on its own (2026-03-31 gives 2025-03-31, 2025-04-30, ... 2026-02-28).
5. **Oracle for net worth.** The db test compares `netWorth().current.netWorth` with `sum(base_amount)` over asset and liability lines
   dated on or before asOf, read by direct SQL in the test, and with the sum of `balanceSheet()` groups (assets minus liabilities).
6. **Oracle for recent activity.** Item by item against `reviewList(tx, e).posted` for the same entity, as manager and as viewer.
   DESIGN §5.2 @ 984664e8 rules what is listed: a manual row with no line on a custodial ledger account is dropped BEFORE the limit cut; a
   manual row with one custodial line has `amount` = that line, signed; a manual row with two or more (a hand transfer) is one row with
   `amount` null and `total` = the sum moved. Imported rows keep `total` null. The keys of each row are the nine of `RecentRow` plus `total`; no key carries an actor.
7. **Seat.** Every read on an entity the caller holds no seat on returns zeros and empty lists (four zero groups from `accountGroups`, empty
   `assets` and `liabilities` from `balanceSheet` because RLS hides the chart, all-zero `netWorth` and series, `[]` from `recentActivity`) and never throws.
8. **No migration.** A read that needs an index to meet the 2-second criterion stops the loop (lead's plan, item 5).
9. **Credit cards group: `liabilityAccounts`** (the lead's pick of one source; DESIGN §5.2 @ be1c0a3d). Row:
   `{ accountId, custodialId: string | null, name, institution: string | null, accountType: AccountType | null, owed: Decimal }`.
   Every leaf account under Credit cards (2100), hand-added ones too (custodialId, institution and accountType null; name its own); a card at
   0.0000 included; `owed` positive (the page shows it negative); order owed descending, then name, then accountId. Its owed sum equals
   `balanceSheet()`'s `credit_cards` group at the same date; no other liability is listed.
