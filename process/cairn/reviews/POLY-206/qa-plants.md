# POLY-206 — planted faults on the General Ledger reads (qa-206, 2026-12-16)

Tree: the build at 8fd3878fd…66cc13158 with qa's reds. Each plant was a local edit to built code, applied by script, run, and reverted with `git checkout`. None was committed. The tree was clean after each run.
Files: tests/db/gl-reads-gate.test.ts (gate), gl-routes.test.ts (routes), gl-totals.test.ts (totals). Plan: the lead's list (seceng G1–G11 and G13, §4.5, Q-A1, Income − Expenses, the two register rules).
Final plain run of the three files: 106/106 green (after the G10 clock fix below).

| Plant | Fault planted | Test that must go red | Red |
|---|---|---|---|
| G1 | `gate()` removed from journalEntries | gate: journalEntries locked/non-member/unknown → LedgerRefused | yes |
| G2 | register account lookup without `entity_id` (CTE and select) | routes: register 404 matrix (B's account answered 200) | yes |
| G2 | answerLedgerRead answers 403 for LedgerRefused | routes: 404 matrix on register, list and entry; 400-after-gate | yes |
| G3 | `entity_id` dropped from the journal list query | gate: "A's list names none of B" | yes |
| G3 | `entity_id` dropped from the ledgerEntry lookup | gate: B's entry under A → LedgerRefused | yes |
| G4 | postedByOf ignores the viewer | routes: viewer bodies carry {kind:'manager'} only | yes |
| G5 | chart netIncome differs for a manager | routes: chart new fields equal across roles | yes |
| G6 | `actorId` on each trail entry of ledgerEntry | routes: exact keys (500) and the viewer G4 case (500) | yes |
| G7 | `UPDATE ledger_account SET name = name … AND false` in ledgerEntry | routes: no write by the four reads | yes |
| G8 | sizeOf takes any integer | routes: size 10, size 100000 on list and register (500, not 400) | yes |
| G8 | `sql.raw(sort)` in journalEntries | routes: sql.raw source scan | yes |
| G9 | one `SELECT 1` per account in chartBalances | gate: statement count constant (51 vs 31) | yes |
| G10 | `limit('ledger_read')` removed from the register route | routes: register 121st call → 429 | yes |
| G11 | list route logs `url.search` | routes: no query value, no `dropped`, no extra key | yes |
| G13 | `equity.accountId` added | totals: equity holds two money strings only; routes: chart 200 (500) | yes |
| §4.5.1 | inactive accounts' lines left out of the aggregate | totals: worked figures (NI), Income − Expenses with an inactive category, period pin | yes |
| §4.5.2 | children counted twice in totals | totals: roll-up per row, Sailboat figures | yes |
| §4.5.3 | chart reads `posting_date < asOf` | totals: Custodial Accounts / Dashboard agreement at 2025-12-31 | yes (after the fix below) |
| §4.5.4 | register running balance off by 1.00 | totals: first/last row checks on five accounts | yes |
| §4.5.5 | only the reversal hidden, its original kept | totals: Σ live rows = Σ all lines | yes |
| §4.5.6 | year start one day early | totals: worked figures at 2026-01-01 | yes |
| §4.5.7 | list amount sums both sides | totals: amount = Σ debits = Σ credits | yes |
| §4.5.8 | rows shown on the class's side (chart and register) | totals: contra row, contra register, roll-up | yes |
| Q-A1 | reversed pair hidden whatever the reversal's date | totals: asOf 2026-03-15 (X live) | yes |
| Income − Expenses | rows read the month, NI the year | totals: Income − Expenses = NI on glBooks; period pin | yes |
| Year restart | no `PARTITION BY` year in the running balance | totals: Groceries at 2026-01-31 | yes (on the lastOfYear build; see below) |
| Cross-year pair | `yearly` false in registerEntries | totals: Groceries at 2026-01-31 (pair hidden) | yes (on the lastOfYear build) |
| G12 (e2e) | `{@html p.text}` in the chart row name (CategoriesView) and `{@html t.label}` in the map tile and small list (MapTab), local build | gl.spec.ts: G12 chart/register case and G12 map case (the canary text missing, parsed as an img) | yes |
| G12 (scan) | `el.innerHTML = label` in MapTab.svelte | gl-text.qa.test.ts: no HTML sink in lib/gl, routes/general-ledger, lib/journal | yes |

## Findings

- **§4.5.3 stayed green on its plant.** At 2026-03-31 no line is dated on asOf, so a chart that reads `< asOf` agrees with the other two screens. The worked figures at 2025-12-31 did go red on the same plant. Fix: the agreement test also runs at 2025-12-31, which is I1's own date on checking: book 2400.00, net worth 48400.00. Run 2026-12-16: unplanted, gl-totals is 45/45 green. With the plant, the 2025-12-31 agreement case goes red: the chart reads 0 against Custodial Accounts' 2400.00.
- **Year restart and cross-year pair: first reading masked.** The first runs came before the lastOfYear build, while those tests were already red on `lastOfYear: false`. So both plants were run again on 45abb9972, where each was the only red: Groceries at 2026-01-31. That makes two extra invocations in the same slot.
- The year-restart plant leaves Wages green by construction: its only row is in 2025, so the balance is the same with or without a restart. Groceries carries the rule.
- **G10 test fault (fixed):** the first plain run had one red: the chart's 121st call answered 200, because the limiter's one-minute wall-clock window rolled over during the loop. The test now holds `Date` (vi fake timers, Date only) for its 121 calls, with no 122nd call. A second plain run was then 106/106.
- G12 (seceng M1), 2026-12-16 at a84113834: gl.spec.ts against gl-fixtures.ts. The canary account name `<img src=x onerror=alert(1)>` is checked on the chart row, the canary's own register, the map tile or its too-small list, and a Transactions popover. Hostile description text is checked on the register row and the Journal entries row. Each case asserts the literal text, no `img`, and no dialog. On the plant, the chart case and the map case went red and the other cases kept their plain results.
- The database refuses bidi controls (U+061C, U+200E/F, U+202A–E, U+2066–9) and C0/C1 controls in `journal_entry.description` and `journal_line.memo` at every writer (0039's `*_text_check`, a CHECK that replica mode does not bypass). So the stored hostile text is mixed-direction Hebrew and Arabic with markup (`<b>`, `<i>`), planted at insert as a 'manual' entry. The legs draw no memo, so the memo is not a G12 surface on these screens.
- The §3.6 register figure (O1) is backend's re-measure at d0e2530ba: 98/99 ms, under the 150 ms guard.
