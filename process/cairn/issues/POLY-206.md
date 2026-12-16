---
id: POLY-206
title: General Ledger screens
status: done
milestone: POLY-M2a
parent: null
blocked_by: [POLY-65]
assignee: null
labels: []
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/246
created: 2026-12-09
updated: 2026-12-15
---

Split from POLY-65 (Principal, 2026-12-10). The General Ledger page beyond what POLY-65 built: balances and register links on the Chart of accounts tab, the account register page, the Balance sheet map tab, the Journal entries tab and the Journal ID entry popover. Read-only for all roles. Source: ARCH §2.4; DESIGN `styled-screens/general-ledger.html` and `account-register.html`; POLY-65's comment of 2026-10-02. Tier: Standard (seceng as the one reviewer), reads behind guards already built. Confirmed by the Principal, 2026-12-15.

## Acceptance criteria

- [x] The Chart of accounts tab shows each account's balance, and each account links to its register. The `ChartTree` read from POLY-65 gains the balance; it is not replaced. — tests/db/gl-totals.test.ts: at 2026-03-31: assets, liabilities, posted equity, RE and NI are the worked figures, and A = L + E + RE + NI; apps/web/tests/e2e/gl.spec.ts: criteria › a chart account name links to its register, which shows its balance and a "General Ledger" breadcrumb back to the chart
- [x] The account register lists the lines on one account in date order with a running balance, each linking to its full entry with any correction trail, and a breadcrumb back. — tests/db/gl-totals.test.ts: Petty cash at 2026-03-31: M6, M5', M4, M2, M1 with balances 1758.51, 1788.51, 1718.51, 718.51, 1000.00; apps/web/tests/e2e/gl.spec.ts: the register › Petty cash (an asset, overdrawn): six rows W26, G26', H, U25, W25, O, header -830.00; gl.spec.ts: the register › the Journal ID links to the Journal entries tab with focus and #je-; gl.spec.ts: criteria › a chart account name links to its register … breadcrumb back to the chart
- [x] The Balance sheet map and Journal entries tabs replace POLY-65's "Not available yet" placeholders, per DESIGN. — apps/web/tests/e2e/gl.spec.ts: an entity with nothing posted (Register Empty Trust) › the chart shows the nothing-posted note, Journal entries the empty state, the map its empty state; gl.spec.ts: G12 › the balance sheet map labels the canary tile as text and holds no img; gl.spec.ts: G12 › the Journal entries row shows the bidi description literally
- [x] The entry popover shows a posted entry's category and tax treatment (moved here from POLY-65's criteria, 2026-12-10). — apps/web/tests/e2e/gl.spec.ts: criteria › the Transactions popover of W26 names each leg's category and its tax treatment (Wages · Ordinary income); tests/db/gl-routes.test.ts: Q-S1: a viewer reads the tax treatment on every trail leg, the crossed-out ones included
- [x] A non-member, an unknown entity and a locked seat get the same 404 on every new route. — tests/db/gl-routes.test.ts: %s: every refused case answers 404 {"code":"not_found"}, application/json, no-store, byte-identical (chart, register, list, entry); tests/db/gl-reads-gate.test.ts: G1 (a locked seat, a non-member and an unknown entity each throw LedgerRefused, on all four reads)

## Comments

### @team-lead — 2026-12-10

From POLY-210 (ruling §7 and build review B2, 2026-12-10): the Balance sheet's equity section shows two computed lines beside posted equity: Retained earnings (income less expenses before the calendar year) and Net income (the year to date). No closing entry is posted (DECISIONS 2026-12-10; ARCH §2.4, §3.2). POLY-210 ruled it and did not build it; it is built with this issue's Balance sheet.

### @team-lead — 2026-12-12

From POLY-211 (2026-12-12): the reserved account names "Retained earnings" and "Net income", the Journal ID popover on imported rows, and the "Open in General Ledger" link from the popover belong to this issue.

### @team-lead — 2026-12-15

From POLY-218's inventory (C13, C6v), for this loop's ruling: a viewer sees tax treatment in an entry's trail, crossed-out legs included. The Principal answered "show it" on 2026-12-14. It changes what the trail read returns to a viewer, a read's role rule, so seceng rules it here; it did not fit a Light loop.

### @team-lead — 2026-12-15

From POLY-215 (the Principal's pick, 2026-12-15): in balances, a contra account shows under its parent as a deduction, "Less: Accumulated depreciation ($5,000)", so the column adds; in its own register its balance reads on its own side ($5,000 Cr). Passed over: positive with only the badge; a minus sign everywhere. Display only, no stored change.

### @team-lead — 2026-12-15

From POLY-215: its criterion 6 is deferred here. The balances and the register show a contra account under its parent as "Less: …" with the correct sign (the Principal's display pick is above; the `#tree` state in `docs/DESIGN/styled-screens/contra-accounts.html` is the drawing). Also owed here: one e2e case that opens a Transactions picker (Change category or Correct entry) on a contra option and sees its badge; POLY-215 proves that badge at the data level only.

### @team-lead — 2026-12-15

From POLY-209 (the lead's look at the built grouped picker, accepted there by the designer), two improvements to weigh with the General Ledger screens:
1. In New journal entry on desktop the list stays inside the dialog and opens above, and then shows three group headers with no sign that more follow. Options: draw the list outside the dialog's clipping box, or add a cue that the list scrolls; the foot text ("Not listed: …") also takes four lines of that room.
2. When a picker holds only a handful of accounts, the fold costs more than it saves: the second line of the entry that follows `before_opening` offers one account, behind "Assets and Liabilities: 1 account, show" and then its group. Option: no folding below a small number of accounts.

### @team-lead — 2026-12-15

Feature started on the Principal's POLY-M2a grant (2026-12-15). Branch: `feature/poly-206-general-ledger-screens`. Tier Standard, seceng as the one reviewer. First step: the inventory of the drawn screens against the tree.

### @team-lead — 2026-12-15

Lead's plan, first part (Standard tier; inventory.md @ e3f9a26a0). Decided here:
- No migration, grant, definer or policy change. If the build turns out to need one, stop and tell the lead. An index migration only if qa's measurement (§3.6) fails.
- Q-A1: the register's running balance counts live entries only. Condition: its end figure equals the chart's balance at every `asOf`, including when a reversal is dated after `asOf` and its original is not. The inventory's check 4.5.5 does not cover that case; qa adds it.
- Q-A2: one register row per entry.
- Q-UX3: draw only the member's name (manager) or "Manager" (viewer); "Rule" and "System" go from the drawings.
- Q-UX4: the two picker notes stay out of this loop; filed as their own issue after both loops merge.
- Q-UX5: inactive rows show dimmed, zero or not.
- Roll-ups and links go by parent id and account id, never by number (POLY-212 renumbers).

NOT decided, both the Principal's: Q-P2 (Income and Expenses on the chart: month to date as drawn, or year to date) and Q-P3 (refusing the names "Retained earnings" and "Net income").

### @team-lead — 2026-12-15

Lead's plan, second part, on seceng-206-read.md @ 7f431dafc:
- seceng's 13 conditions (G1–G13) and both rulings (Q-S1 allowed, Q-S2 one identical 404) are adopted. The tier stays Standard.
- The §3.6 guard, which the lead sets as this loop has no architect: on qa's 100k-line seed each read answers within 150 ms on a quiet machine. It is one recorded measurement, not a timing test in CI. If the journal list misses it, the index migration goes in.
- Order: backend publishes the seam (function names, types, route paths), qa writes the reds against it, then backend builds. The period of Income and Expenses is one named constant in the read, so the Principal's answer on Q-P2 changes one line and its test.

### @team-lead — 2026-12-15

The Principal, 2026-12-16, on Q-P2: year to date. Income and Expenses on the chart of accounts, totals and rows alike, run from 1 January to `asOf`, so Income minus Expenses equals the Net income line; the label reads "year to date". Passed over: month to date, as first drawn, which would show two figures that do not match. Q-P3 (the reserved names) is still open.

### @team-lead — 2026-12-15

Lead's plan, third part (design @ f79263be2, DESIGN 0.55.0), following from the Principal's year-to-date choice:
1. **The register of an income or expense account.** It lists every year's rows. Its running balance starts again at zero on each 1 January, so the header balance and the newest figure match the chart's year-to-date figure. When the current year has no rows, the header reads zero. The other classes run without a restart. The drawing marks each year's start.
2. **Reversed pairs in that register.** A reversed entry and its reversal are hidden only when both are dated on or before `asOf` AND, for an income or expense account, in the same calendar year. A pair that crosses 1 January is shown as two rows, "Reversed" and "Reversal", in their own years: the chart counts each in its own year, so hiding them would make the register disagree with it. `RegisterRow.status` gains `reversed` and `reversal`.
3. **"Open in General Ledger"** is drawn and built in the Posted popover on Transactions, for hand entries and imported rows alike (POLY-211's comment of 2026-12-12). The spec's line that says otherwise goes.
Passed over on point 1: all-time running balances (the register would not agree with the chart); current-year rows only (criterion 2 asks for the account's lines).

### @team-lead — 2026-12-15

Lead's plan, fourth part, from the lead's look at the drawings @ 2638e951f:
1. Every leg of an expanded entry shows its tax treatment (criterion 4), in the register, the Journal entries tab and the popover. The drawings do not show it yet.
2. A reversal reads "Reversal" in the Journal entries tab as in the register, not "Posted".
3. The year line in an income or expense register belongs to the newest row of the older year, so the two are always on one page. `RegisterRow` gains a flag for that row, because a page alone cannot tell. Its text says the year "ended at", since nothing is closed in the books.
4. The text under the balance sheet map says each thing once (sent to ux-designer-206).

### @team-lead — 2026-12-15

**100,000-line measurement and ruling (2026-12-16).** Figures: `process/cairn/reviews/POLY-206/qa-measure.md`. Guard: 150 ms a read.

- Journal entries list: 46 to 48 ms, passes. The index migration is not needed and is dropped.
- Account register: 168 ms, slowest 175. It reads the entries twice and searches them without an index. Fixed in this issue, then measured again.
- Chart of accounts for a manager: 149 ms, slowest 154. The new balances take 47 ms; the rest is two checks from before this issue (does an account hold a balance, is it used anywhere). Left as it is: POLY-212 changes the same file now. To be filed with the ledger follow-ups after both loops merge.

Two read fields added at the frontend's request: `JournalList.allTotal` and `RegisterRow.link`.

### @team-lead — 2026-12-15

PR opened: https://github.com/richmosko/polycarpic/pull/246. QA "validate green" at 75d7a97c0, seceng pass to 6e2ace07f, design check passed. CI runs now.

Follow-ups to file after both loops merge: the chart read's two manager checks (142 to 154 ms on 100,000 lines); a screen reader hears "Contra" but not that the figure is subtracted.

### @team-lead — 2026-12-15

**Q-P3 decided by the Principal (2026-12-16): yes.** "Retained earnings" and "Net income" are refused as names of equity accounts, at Add and at a rename, whatever the case. An account that has such a name already keeps it. Why: the app works out those two lines itself, and an account of the same name beside them would mislead a reader.

Built on POLY-212's branch, not here: this PR is in CI, and POLY-212 changes the same file and gets a full test run after it takes this merge in.

### @team-lead — 2026-12-15

Validate passed; merging via PR #246. CI green on e1fd25a86 (run 49743548954, 14 minutes), the third run: the first two were red on old test pins only (the db file list, then the chart's field list). Closing.
