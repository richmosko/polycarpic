# POLY-215 planted faults (qa-engineer)

Each row: the fault planted, the test that must go red, the result on the plant and on the fix. A plant is an edit to the built file in qa's worktree, run against the one file filtered to the case, then `git checkout -- <file>`; none is committed. "On the fix" is the full db battery on the verdict sha. Status: **plan**. The results columns fill in after Addendum 3 settles the four open reds and the battery is green.

Paired guards (two checks that refuse the same row) each get a row that isolates one: the plant removes one guard, and the case reaches it with the other guard out of the way or absent.

## Security conditions (seceng-conditions.md @ f48c8a16) and the ruling's guards

| # | Fault planted (0059 unless named) | Test (file › case) | On the plant | On the fix |
|---|---|---|---|---|
| S1a | `_50_audit_account_upd` WHEN without the `contra` clause (OF widened only) | contra-audit › raw `SET contra = true` writes exactly one `account.contra_changed` | | |
| S1b | `audit_account_change` back to one row per statement (first matching branch) | contra-audit › raw `SET name, contra` writes `account.contra_changed` and `account.renamed` | | |
| S2 | poly_owner's EXECUTE grant left in place (the closing REVOKE removed) | contra-catalog › S2 EXECUTE false for poly_app, poly_owner, poly_worker, poly_govern, PUBLIC | | |
| S3/A12 | R8 moved into the poly_app branch (after P5) | contra-guard › A12 raw poly_app INSERT of a custodial contra sub-account → R8 text, not 42501 | | |
| S3/C1 | C1 without `OLD.custodial_account_id IS NOT NULL` | contra-change › C1 raw poly_app `SET contra = true` on a custodial sub-account | | |
| S4a | `ledger_account_side_check` dropped (isolates the CHECK from R2: `_46` disabled in the case, so only the CHECK can refuse) | contra-guard › S4 superuser `SET contra = true` with `_46` disabled; `SET normal_side = 'credit'` | | |
| S4b | `chart_template_account_side_check` dropped | contra-guard › S4 template asset, plain, credit | | |
| R2 | shape guard R2 back to the class-only side (isolates R2 from the CHECK: the case is a contra INSERT, which the CHECK admits) | contra-guard › A1 contra INSERT per class, poly_app and superuser | | |
| S5 | poly_app granted UPDATE on `normal_side` | contra-change › A6 UPDATE list exactly `[contra, inactive_at, name]`; `SET normal_side = 'debit'` → 42501 | | |
| S6a | shape guard's parent read without `FOR SHARE` | contra-race › S6(a) flip first, child INSERT second → R7 | | |
| S6b | C4 without the counter `FOR UPDATE` | contra-race › S6(b) line first, flip second → C4 | | |
| S6c | `postOpeningBalance` signs from the pre-lock read | contra-race › S6(c) opening waits on the flip, line is the credit | | |
| S7 | a fourth BEFORE UPDATE trigger on `ledger_account` (built into the case, rolled back) | contra-catalog › S7 trigger set | | |
| S8 | `contra` without NOT NULL on `ledger_account`; then on `chart_template_account` | contra-guard › S8 asset, credit, contra NULL → 23502 (both tables) | | |
| S9 | the route's account read without the entity filter | contra-routes › S9 PATCH another entity's account → 404, its contra and audit unchanged | | |
| S10 | C4's line read without reversal entries | contra-change › S10 lone reversal line → C4 | | |
| S10b | C3 counting active sub-accounts only | contra-change › S10 inactive child → C3 | | |
| S11 | an extra key on the `account.edited` log line | contra-routes › log keys exactly `[entity_id, outcome]` | | |
| S12 | `ledger_account_46_contra@60` removed from restore-lib.sh | drill-trigger-list › A2.2 tags; feed-catalog › 148 | | |
| R7 | R7 removed | contra-guard › A11 plain child under a contra parent → R7 text | | |
| C2 | C2 removed | contra-change › C2 flip of a child under a contra parent | | |
| C5 | C5 sets `normal_side` from the class only | contra-change › S5/A5 flip reads `normal_side = 'credit'` | | |
| E1 | `editAccount` sends a request on an unchanged name (NFC + trim compare dropped) | contra-audit › Addendum 2 5(d) no audit, no `write_seq` bump | | |

S13 is the lead's staging read before the merge; it has no plant. A planted run of DR9 (S12) needs CI; the lead picks whether to run it as POLY-223 did (plant commit, CI run, revert).

## E2e cases changed after their first red (run on bbcc5d81, 2026-12-15)

Fixtures and selectors only. No expected text changed; every expected string is still the ruling's or the spec table's.

| Case(s) | Change | Reason |
|---|---|---|
| contra.spec: badge/chart, #add-asset-on, #edit-unused, viewer (every case using `SEL.row`) | a chart row is found by its accessible name (`<number> <name>…`), no longer by a cell whose exact text is the name | the badge sits in the name's cell, so an exact text match on the name found no row (build as drawn) |
| contra.spec › #add-equity-off/on | the "held at" radio step removed | Add account under 3000 Equity asks no held-at question (as drawn) |
| contra.spec › #picker-je, #je-contra-equity/income, #je-contra-asset, #je-gloss | New journal entry opened from Transactions' page button | on /general-ledger it is a row's menu item, which presets line 1. **Open point:** the ruling's table names /general-ledger. The lead decides whether these move to a row menu |
| chart.spec › Rename an account | menu item Edit, dialog "Edit account", button Save | ruling §5 replaces Rename with Edit |
| contra-fixtures.ts (before the first full run) | added `toasts`, `loan`, `custodialNumber`; Truck depreciation given a number | rows added by Addendum 2, reported at a4c039da |
