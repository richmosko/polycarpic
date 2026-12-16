# POLY-206 inventory — General Ledger screens (backend-lead, 2026-12-15)

Base: `feature/poly-206-general-ledger-screens` @ 9de200fca. Read-only survey; no product code, no tests, no runs.
Short names: GL = `docs/DESIGN/styled-screens/general-ledger.html`, REG = `account-register.html`, CONTRA = `contra-accounts.html`,
chart.ts / reads.ts / manual-reads.ts = `packages/ledger/src/…`, list.ts / checks.ts = `packages/posting/src/…`.

## Headline

- **No grant, no definer, no RLS change.** Every read below runs as the caller (poly_app) under the SELECT policies that exist:
  `ledger_account_select`, `journal_entry_select`, `journal_line_select` use `visible_entities()` (packages/db/migrations/0034_ledger_rules.sql:24-33),
  `journal_entry_original_select` (0058_combine_imported.sql:30). `visible_entities()` and `has_role()` already drop a locked seat
  (0043_per_entity_lock.sql:82, :91). SECURITY §4.2.1 already lists "Read … balances, posted entries" for viewer/manager/owner (docs/SECURITY/index.html:516) and the chart for every member (:520).
- **No migration needed for correctness.** One optional index migration (journal_entry by date) is proposed only if qa's seeded measurement says so (§3.6). If it lands it takes the next number after POLY-212's (§5).
- Tier stays Standard on my reading. The one role-rule change is the trail's tax treatment to a viewer (§2, C13); it reveals nothing a viewer cannot already read from the chart (§2), so I expect seceng to rule it without a tier change — seceng decides.

## 1. Drawn states → route → data source

| # | Drawn state | Where drawn | Route / load today | Data source today | Status |
|---|---|---|---|---|---|
| 1.1 | Three tabs, hash carries tab, `#je-…` selects Journal entries | GL:60-68 | `/general-ledger` (apps/web/src/routes/general-ledger/+page.svelte:39-47) | — | **Built** (GlTabs.svelte:41-49); `#je-` selection **missing** |
| 1.2 | Chart tree rows, depth, custodial badge | GL:77-107 | page load +page.server.ts:15; `GET …/chart` (api/v1/entities/[id]/chart/+server.ts:9-20) | `chartTree` chart.ts:360-478 | **Built** |
| 1.3 | Balance per row, class totals (Assets $362,744.75 …) | GL:78-107 (`tree-balance`) | same | none: `chartTree` computes `balanceHeld` for a manager only as a set (chart.ts:393-404), no amounts | **Missing** |
| 1.4 | Parent rows roll up children (Cash and cash equivalents = sum of 4 custodians) | GL:80-84 | same | none | **Missing** |
| 1.5 | "Income month to date", "Expenses month to date" | GL:102, GL:104 | same | none | **Missing; needs a decision** (period: Q-P2) |
| 1.6 | Each account links to its register | GL:80-107 (`<a href="account-register.html">`) | none | none | **Missing** |
| 1.7 | Contra row under parent "Less: … ($6,000.00)" with Cr badge | CONTRA:60 (`#tree`) | same as 1.2 | `contra`, `normalSide` on ChartRow (chart-types.ts:44-47) | **Part-built** (flag present, amount missing) |
| 1.8 | Equity: Retained earnings and Net income computed lines | not drawn in GL:100-101 (only Owner's Equity); ruled in ARCH (docs/ARCH/index.html:620), POLY-206 comment 2026-12-10 | — | none | **Missing; drawing owed** (Q-UX1) |
| 1.9 | Register header: breadcrumb "General Ledger › Bank Y checking", entity, Balance, custodial badge | REG:45-66 | none (no `/general-ledger/…` child route) | none | **Missing** |
| 1.10 | Register rows: Journal ID, Date, Description, Status, Debit, Credit, Balance, newest first | REG:71-122 | none | none | **Missing** |
| 1.11 | Register row expands to full entry, actor, Correct entry | REG:77-80, 88-91 | none | entry legs: `entrySummaries` reads.ts:104 (drops custodial legs, :114), `linesFor` manual-reads.ts:233 | **Part-built** (reads exist for other screens) |
| 1.12 | Register "Corrected" row with trail (original, reversal, corrected) | REG:95-107 | none | `entryTrails` manual-reads.ts:261-313 | **Part-built** |
| 1.13 | Actor "Rule, Recurring rent" and "System" | REG:111-126, GL:99, GL:112 | — | `journal_entry.actor_kind` is forced to `user` by trigger (0042_ledger_chain_rules.sql:361); `draft.actor_kind = 'user'` (0039_posting_tables.sql:18) | **Unreachable** — drawn, no data can produce it (Q-UX3) |
| 1.14 | Balance sheet map: two halves, tiles to registers, "Too small to draw" list, "Prototype · under review" | GL:112-140 | placeholder GlTabs.svelte:50-53 | same data as 1.3 | **Missing** (data = 1.3; no new read) |
| 1.15 | Journal entries list: "7 of 214 entries", date range "This month", 6 sorts, Show 25, paging | GL:144-157, 285 | placeholder GlTabs.svelte:57-59 | none for all entries; `manualEntries` (manual-reads.ts:175) is hand entries only, `postedRows` (list.ts:235) is imported rows only | **Missing** |
| 1.16 | Statuses Posted / Corrected / Reversed and "corrects JE-n", "reversal of JE-n", "reversed by JE-n" | GL:167-272 | — | `reverses_entry_id`, `replaces_entry_id`, `journal_entry_original` | **Missing** (columns exist) |
| 1.17 | Entry popover in Journal entries: legs DR/CR with path, Correct entry for a manager | GL:173-179 | — | Transactions has ImportPopover.svelte / ManualPopover.svelte over `PostedRow` / `ManualRow` (checks.ts:152, :191) | **Part-built** (components exist, need an entry-by-id read) |
| 1.18 | Date-range picker open | GL:289-306 | — | — | **Missing** (frontend only; the list read takes `from`/`to`) |
| 1.19 | "Viewers see no Correct entry action" | GL:308 | — | role flag | **Missing** (a `canCorrect` hint on the entry read) |

## 2. Acceptance criteria and comment items

| Item | Source | Verdict | Note |
|---|---|---|---|
| AC1 balances on the chart, links to register; ChartTree gains, not replaced | POLY-206 AC1 | **Build now** | Add `balance`, `total` to ChartRow (§3.1). |
| AC2 register in date order, running balance, full entry with trail, breadcrumb | AC2 | **Build now**; one decision | Row per entry or per line (Q-A2). |
| AC3 map and journal tabs replace placeholders | AC3 | **Build now** | Map draws from ChartTree; journal list is a new read (§3.3). |
| AC4 popover shows category and tax treatment | AC4 | **Build now** | Entry read carries `taxTag` per leg (§3.4). |
| AC5 same 404 for non-member, unknown entity, locked seat on every new route | AC5 | **Build now** | Same pattern as chart/+server.ts:11-17; locked seat falls out of `has_role` (0043:82). Add: unknown/foreign account id and entry id also 404. |
| Two computed equity lines (RE before 1 Jan, NI year to date; no closing entry) | comment 2026-12-10; ARCH:620 | **Build now** (data) / **needs a decision** (drawing) | On ChartTree as `equity.retainedEarnings`, `equity.netIncome` (§3.1). Not drawn (Q-UX1); a negative NI on a treemap has no area (Q-UX2). |
| Reserved names "Retained earnings", "Net income" | comment 2026-12-12 | **Needs a decision** | Nothing refuses them today (grep: only apps/web/src/lib/entities/templates.ts:48 mentions them). Recommend an app-level refusal in `cleanAccountName` callers for equity accounts, case-insensitive; no migration (Q-P3). |
| Journal ID popover on imported rows | comment 2026-12-12 | **Built on Transactions** (ImportPopover.svelte) / **build now** on GL via the entry read | |
| "Open in General Ledger" link from the popover | comment 2026-12-12 | **Build now** (frontend) | Absent today (grep). Target `/general-ledger?entity=…#je-<number>`; needs 1.1's `#je-` selection and the list read's `focus` (§3.3). |
| Viewer sees tax treatment in the trail, crossed-out legs included | comment 2026-12-15 (C13, C6v) | **Build now after seceng's ruling** | Trail lines are `ManualEntryLine` with no `taxTag` (manual-reads.ts:101-115). ImportPopover fills trail tags from the manager-only `accounts` list (ImportPopover.svelte:50, :57; checks.ts:247 "Empty for a viewer"), so a viewer's crossed-out leg on an account not on the live lines shows none. Fix: `taxTag` on `ManualEntryLine` from `ledger_account.tax_tag`. A viewer already reads every account's `taxTag` via ChartTree (chart-types.ts:31; SECURITY:520), so it widens no data class. |
| Contra "Less: …" with the column adding; own side in its register | comments 2026-12-15 (POLY-215) | **Build now** | Display only, from roll-up in debit-positive terms (§4.1). |
| One e2e: Transactions picker on a contra option shows its badge | comment 2026-12-15 (POLY-215 crit. 6) | **Build now** (qa) | No backend work; `contra`/`normalSide` already on PostableAccount (reads.ts:14-17). |
| Picker note 1: list opens inside dialog, no cue that more follows | comment 2026-12-15 (POLY-209) | **Better left filed** | EntryDialog picker, not a GL screen; ux-designer to choose (Q-UX4). Frontend only. |
| Picker note 2: no folding below a few accounts | comment 2026-12-15 (POLY-209) | **Better left filed** | Same; a threshold is a design call (Q-UX4). |

## 3. Proposed reads

All live in `packages/ledger` (journal SQL lint keeps journal tables there, reads.ts:1-2), run on the caller's `withSession`, start with
`app.has_role(entity,'viewer')` and throw `LedgerRefused` (→ 404 `not_found`) otherwise, as chart.ts:361-365. Every query filters `entity_id` besides RLS.
Money is `numeric` summed in SQL and sent as decimal strings, rounded to 2 places only after summing. `asOf` = today UTC, as the Dashboard and
Custodial Accounts use it (apps/web/src/routes/dashboard/+page.server.ts:34; custodial.ts:234 `posting_date <= asOf`), so the three screens agree.

### 3.1 ChartTree gains balances — `GET /api/v1/entities/{id}/chart` (exists) and the page load
- New `chartBalances(tx, entityId, asOf)` in its own module (e.g. `packages/ledger/src/chart-balances.ts`), called once at the end of `chartTree`; keeps the diff to chart.ts to ~3 lines (POLY-212 also edits chartTree, §5).
- `ChartRow` gains `balance` (own lines only, on the account's own normal side) and `total` (own + descendants, on its own side). ChartTree gains `asOf`, `period: { from, to }` and `equity: { retainedEarnings, netIncome }`.
- One query: `sum(l.base_amount)` per account over `journal_line ⋈ journal_entry`, `posting_date <= asOf`; income/expense rows also restricted to the period (Q-P2). RE = −Σ income+expense lines with `posting_date < make_date(year(asOf),1,1)`; NI = −Σ those lines with date in [1 Jan, asOf]. Roll-up done in TS over `parentId` (not over number prefixes — POLY-212 renumbers).
- Who: every member (viewer+), as today. Index: `journal_line_account_idx (entity_id, account_id)` (0033_ledger_tables.sql:86) and `journal_entry` PK. Cost O(lines of the entity) per chart read — same order as `balanceHeld` already runs for a manager (chart.ts:397-403). Strict schema `chartRow`/`chartTree` (apps/web/src/lib/api/schemas.ts:371, :398) gains the fields.
- **Balance sheet map:** no route. It draws from the same ChartTree (assets, liabilities, equity rows + the two computed lines).

### 3.2 Account register — `GET /api/v1/entities/{id}/accounts/{accountId}/register?page&size`
- New dir `apps/web/src/routes/api/v1/entities/[id]/accounts/[accountId]/register/+server.ts` and page `/general-ledger/accounts/[accountId]` (load calls the ledger function directly, like +page.server.ts:15).
- Shape `AccountRegister { account: { id, number, name, path, class, normalSide, contra, inactive, custodial|null }, asOf, balance, rows: RegisterRow[], page, size, total }`;
  `RegisterRow { entryId, journalNumber, postingDate, description, status: 'posted'|'corrected', debit, credit, balance }` (debit/credit = sums of that entry's lines on this account; balance after the row, on the account's own side).
- Rows: live entries only (no reversal, not reversed), as REG draws (JE-209/211 fold into JE-212's trail, REG:95-107). Order newest first: `posting_date DESC, journal_number DESC`. Running balance = window `sum() OVER (ORDER BY posting_date, journal_number)` over the account's **live** lines (recommended, Q-A1); over every line instead, a reversed pair on two dates moves the balance with no visible row (§4.3). Both end at the same figure (check 4.5.5).
- Paging: offset, `size` ∈ {25, 50, 100}, default 25, `page` ≥ 1, `total` = live entry count. Offset is fine because the window runs over the whole account anyway.
- Who: viewer+. 404: malformed ids, unknown/foreign entity, locked seat, and an account id not in the entity (the read finds no row → `LedgerRefused`). Index: `journal_line_account_idx`, then `journal_entry` PK; reversal test via `journal_entry_reverses_entry_id_key` (0033:23).
- The expanded row's full entry comes from §3.4 on demand (no N+1 in the list read).

### 3.3 Journal entries — `GET /api/v1/entities/{id}/journal-entries?from&to&sort&page&size&focus`
- Adds `GET` to the existing `journal-entries/+server.ts` (POST lives there, :15).
- `JournalList { rows: JournalRow[], total, page, size, from, to }`; `JournalRow { entryId, journalNumber, postingDate, description, postedBy (D54: viewer gets {kind:'manager'}, list.ts:213), status: 'posted'|'reversed'|'reversal'|'corrected', amount (sum of debits, GL:308), reverses|replaces|reversedBy: journalNumber|null }`.
- `sort` ∈ date_desc (default) | date_asc | amount_desc | amount_asc | jid_desc | jid_asc, ties by journal number (GL:146). `from`/`to` inclusive dates, both required by the screen (default this month); `focus` = an entry id whose page is returned instead of `page` (for `#je-…` links), anything else ignored as `manualEntries` does (manual-reads.ts:180).
- Every entry is a row, reversals included (GL draws JE-211 and JE-209 as rows, GL:93-111).
- Who: viewer+; 404 rule as above; `from > to`, a bad sort or size → 400 `invalid`.
- Index: `journal_entry_entity_id_journal_number_key (entity_id, journal_number)` (0033:21) serves jid sorts; date and amount sorts read the entity's entries in the range and sort (unmeasured). See 3.6.

### 3.4 One entry — `GET /api/v1/entities/{id}/journal-entries/{entryId}`
- New `journal-entries/[entryId]/+server.ts` (the dir holds `correct/`, `ungroup/`).
- `LedgerEntry { entryId, journalNumber, postingDate, description, postedBy, postedAt, status, source: 'import'|'entry'|'opening'|'adjustment', amount, lines: EntryLeg[], trail: TrailEntry[] (with postedBy per D54), canCorrect }`; `EntryLeg { accountId, number, path, side, amount, memo, taxTag, class, normalSide, contra, custodial: boolean }` — **every** leg, custodial legs included (ARCH:180 "every leg"; `entrySummaries` hides them, reads.ts:114, so it is not reused as is).
- `canCorrect` = manager and the entry is live; the Correct entry write is the existing route, which re-checks.
- Who: viewer+; unknown/foreign entry → 404.
- Reuses `linesFor` and `entryTrails` (manual-reads.ts:233, :261) with `taxTag` added to `ManualEntryLine` (the C13 change, shared with Transactions).

### 3.5 Nothing else
No write, no definer, no new grant, no policy change. The map is ChartTree. The "Open in General Ledger" link is a URL.

### 3.6 Measurement owed before a migration
Ask qa for a seed of 100k journal lines / 40k entries on one entity and `EXPLAIN (ANALYZE, BUFFERS)` of 3.1, 3.2 (largest account) and 3.3 (date_desc and amount_desc over a year). Guard (proposed, architect rules): each under 150 ms on the CI db job. If 3.3 fails it, migration `00NN_journal_entry_date_idx.sql`: `CREATE INDEX journal_entry_entity_date_idx ON public.journal_entry (entity_id, posting_date, journal_number)` — index only, no row touched. (unmeasured)

## 4. How the numbers stay right

### 4.1 Signs
- Stored: `base_amount` debit-positive (reads.ts:111 sign test; dashboard.ts:73-74 negates liabilities).
- Roll up in debit-positive terms over `parentId`; then present each row on **its own** `normalSide` (stored, never from class — chart-types.ts:44): `shown = normalSide = 'debit' ? s : −s`.
- A contra child under a non-contra parent then subtracts from the parent by itself; the screen shows it as "Less: … (x)" where x = the child's total on the **parent's** side, negated (CONTRA:60: Sailboat $45,000, Less ($6,000), Assets $39,000). In its register it reads on its own side ($6,000 Cr). A contra under a contra parent rolls up as a plain child (same side).
- An account against its normal side (overdrawn checking) shows a minus on its own side; nothing is clamped.

### 4.2 Inactive accounts
- `setAccountInactive` refuses a balance-sheet account that holds a balance (chart.ts:305) but a category may go inactive with a balance (chart.ts:463). Totals include **every** account, active or not; ChartTree already returns inactive rows (chart-types.ts:36). Whether a zero inactive row is hidden is display only (Q-UX5).

### 4.3 Dates and the year boundary
- `asOf` = UTC today; hand entries may be dated today+1 (manual.ts:82), imports carry bank dates. A line dated after `asOf` counts nowhere on any side, so both halves stay equal; it appears on the next day's read. Same rule as Dashboard and Custodial Accounts.
- RE: income/expense lines with `posting_date < 1 Jan of year(asOf)`. NI: `1 Jan ≤ posting_date ≤ asOf`. Calendar fiscal year (ARCH:620). On 1 Jan UTC, last year's NI moves into RE with no posting.
- Register: reversal and original may carry different dates (REG:99 Sep 8, REG:102 Sep 9). Hiding both while computing the window over every line makes a visible row between those dates carry the original's amount with no visible cause. Options in Q-A1.

### 4.4 The map adds up
Assets total = Liabilities total + posted Equity total + RE + NI, for one `asOf`, because every balanced entry dated ≤ asOf contributes zero to (A − L − E − I + X). It holds only if (a) every account is counted (inactive, custodial, system, legacy included), (b) one `asOf` on every term, (c) contra signs are taken from `normalSide`.

### 4.5 Checks that would catch a wrong total (for qa's red)
1. Identity: Σ assets − Σ liabilities − Σ equity − RE − NI = 0 at every `asOf` on a seed with contra accounts, inactive categories, a corrected entry, a combined entry and an entry dated today+1.
2. Each parent's `total` = own `balance` + Σ children in debit-positive terms; class root totals = Σ of their rows.
3. Chart's custodial sub-account sums = Custodial Accounts `book` for that custodial account (custodial.ts:240) and Dashboard net worth = A − L at the same `asOf`.
4. Register: the first row's `balance` = that account's ChartTree `balance`; the last row's balance − its own net = 0 (no opening carried from nowhere).
5. Register live-only rows: Σ (debit − credit) over live rows = Σ over all lines (a reversal mirrors its original per account).
6. Year boundary: an income line dated 31 Dec counts in RE on 1 Jan's read and in NI on 31 Dec's.
7. Journal list: amount = Σ debits = Σ credits per entry; `total` = count of entries in range.
8. Contra: "Less" row displayed amount = −(child total on parent's side); parent display = Σ.

## 5. Collisions with POLY-212 (branch `feature/poly-212-account-move-renumber`; today only tracker files differ from main)
- `packages/ledger/src/chart.ts` `chartTree` (POLY-212 will likely add a move/renumber hint; I add one call) and `chart-types.ts` `ChartRow` (both add fields). Mitigation: my balance code in its own module; ChartRow fields appended at the end.
- `apps/web/src/lib/api/schemas.ts` `chartRow` strict object (:371) — both add keys; a merge conflict is textual and easy, a strict schema missing a key is a 500 → whichever merges second runs the chart route tests.
- `apps/web/src/routes/api/v1/entities/[id]/accounts/[accountId]/` — I add `register/`; 212 likely PATCHes `+server.ts` or adds a `move/`. Disjoint files.
- **Number order:** chart rows are ordered by `number COLLATE "C"` as tree order (chart.ts:387). A renumber may break "number order = tree order"; my roll-up and the register link use `parentId` and account **id**, never number prefixes, so a move or renumber changes no total and no URL.
- **Migration number:** 212 has a migration; if mine is needed it is numbered after whichever merges first, and the second PR renumbers before merge.
- A move changes `path` strings in the trail and popover legs (they are read live, not stored): correct by construction.

## 6. Open questions, split, cost

### For the Principal
- **Q-P1** Tax treatment to a viewer in the trail: already answered "show it" (2026-12-14); for the record only.
- **Q-P2** Income and Expenses on the chart: drawn "month to date" (GL:102, :104). Recommend **year to date**, so Income − Expenses on the chart equals the Net income line beside it; month to date would show two different figures for the same idea.
- **Q-P3** Reserved names: recommend refusing "Retained earnings" and "Net income" (case-insensitive, after NFC trim) as a new equity account name or rename, app-level, no migration.

### For ux-designer
- **Q-UX1** Draw the two computed equity lines in the tree and on the map (GL:100-101 shows only Owner's Equity; the sample does not add: Income $2,400 − Expenses $2,281.49 = $118.51 is missing from Equity). Recommend a "computed" marker and no register link on them.
- **Q-UX2** A negative NI or RE, or a negative account, has no treemap area. Recommend: draw only positive tiles, list negatives in the "Too small to draw" line as deductions, and keep the halves' headline totals exact.
- **Q-UX3** "Rule, Recurring rent" and "System" actors (REG:115, :126; GL:99, :112) cannot occur: the trigger forces `actor_kind = 'user'`. Recommend drawing the member's name (manager) / "Manager" (viewer, D54) only.
- **Q-UX4** POLY-209's two picker notes: recommend filing them as one Light issue against the EntryDialog picker, not this loop.
- **Q-UX5** Zero-balance inactive rows: show dimmed (today's tree) or hide. Recommend show dimmed; totals unaffected either way.

### For architect / seceng
- **Q-A1** Register with reversed pairs on different dates. Recommend: the running balance over **live lines only** (original and reversal both left out), which ends at the same figure (check 4.5.5) and never moves without a visible row; the trail shows the history.
- **Q-A2** Register row = one per entry (debit/credit = sums on this account), not one per line; a combined entry has several bank lines on one account (POLY-223) and per-line rows would repeat the entry. Recommend per entry.
- **Q-S1** (seceng) `taxTag` on every trail leg to a viewer, and every leg (custodial legs included) in the GL entry read to a viewer. Recommend allow: both derive from `ledger_account.tax_tag` and journal rows a viewer already reads (SECURITY:516, :520); D54 still hides actor ids.
- **Q-S2** (seceng) the 404 set for register and entry reads includes a foreign/unknown account or entry id under a valid entity; recommend one `not_found` body for all, as S38.

### Split
- **backend-lead:** 3.1 chartBalances + ChartTree fields + schema; 3.2 register function + route; 3.3 list function + GET; 3.4 entry function + route; `taxTag` on ManualEntryLine; reserved-name refusal if Q-P3 is yes; ARCH §2.4 rows.
- **frontend-lead:** tree balances and "Less:" rows, register page with breadcrumb and expansion, map tab (squarified layout client side), journal tab with range/sort/paging, `#je-` selection, entry popover reuse, "Open in General Ledger" link.
- **qa-engineer:** checks 4.5.1-4.5.8 as db/unit tests, the 404 matrix on four routes, the contra-badge e2e, the 100k seed measurement (3.6).

### Cost estimate (backend side; frontend is the larger part)
| Part | Backend | Frontend | Note |
|---|---|---|---|
| Chart balances + computed equity | $6 | $6 | one query + roll-up |
| Account register | $6 | $8 | window + paging |
| Balance sheet map | $0 | $8 | data from ChartTree; layout |
| Journal entries list + entry popover | $8 | $8 | 6 sorts, range, focus |
| Trail taxTag + reserved names | $2 | $1 | |
| **Total** | **~$22** | **~$31** | against the $25 on POLY-206a; one review round assumed |
