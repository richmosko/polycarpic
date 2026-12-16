# POLY-215 planted faults (qa-engineer)

Each row: the fault planted, the test that must go red, the result on the plant and on the fix. A plant is an edit to the built file in qa's worktree, run against the one file filtered to the case, then `git checkout -- <file>`; none is committed. "On the fix" is the full db battery on the verdict sha. Plants run 2026-12-15 23:38–23:45Z at b1c74284, which has the same build as 79cc6463 (nothing under packages/, apps/web/src or infra/ changed between them). Each plant was run against its whole test file, then `git checkout`. "On the fix" is the full db battery at 79cc6463, where every file named below was green. The last 12-file run, at b1c74284, was 217/217.

Paired guards (two checks that refuse the same row) each get a row that isolates one: the plant removes one guard, and the case reaches it with the other guard out of the way or absent.

## Security conditions (seceng-conditions.md @ f48c8a16) and the ruling's guards

| # | Fault planted (0059 unless named) | Test (file › case) | On the plant | On the fix |
|---|---|---|---|---|
| S1a | `_50_audit_account_upd` WHEN without the `contra` clause (OF widened only) | contra-audit › raw `SET contra = true` writes exactly one `account.contra_changed` | red: 3 of 9 (contra-only SET, and back, editAccount contra-only) | green at 79cc6463 (full battery) |
| S1b | `audit_account_change` back to one row per statement (first matching branch) | contra-audit › raw `SET name, contra` writes `account.contra_changed` and `account.renamed` | red: 2 of 9 (name + contra, inactive + contra). A first plant that chained only inactive → contra was red on 1 (inactive + contra) | green at 79cc6463 (full battery) |
| S2 | poly_owner's EXECUTE grant left in place (the closing REVOKE removed) | contra-catalog › S2 EXECUTE false for poly_app, poly_owner, poly_worker, poly_govern, PUBLIC | red: 2 of 21 (poly_owner cannot EXECUTE; proacl owner only) | green at 79cc6463 (full battery) |
| S3/A12 | R8 moved into the poly_app branch (after P5) | contra-guard › A12 raw poly_app INSERT of a custodial contra sub-account → R8 text, not 42501 | red: 1 of 37. Plant used: R8 skipped for poly_app (`AND NOT v_app`), which has the same effect for poly_app as moving R8 after P5 | green at 79cc6463 (full battery) |
| S3/C1 | C1 without `OLD.custodial_account_id IS NOT NULL` | contra-change › C1 raw poly_app `SET contra = true` on a custodial sub-account | red: 1 of 22 | green at 79cc6463 (full battery) |
| S4a | `ledger_account_side_check` dropped (isolates the CHECK from R2: `_46` disabled in the case, so only the CHECK can refuse) | contra-guard › S4 superuser `SET contra = true` with `_46` disabled; `SET normal_side = 'credit'` | red: 2 of 37 (both S4 ledger rows) | green at 79cc6463 (full battery) |
| S4b | `chart_template_account_side_check` dropped | contra-guard › S4 template asset, plain, credit | red: 1 of 37 | green at 79cc6463 (full battery) |
| R2 | shape guard R2 back to the class-only side (isolates R2 from the CHECK: the case is a contra INSERT, which the CHECK admits) | contra-guard › A1 contra INSERT per class, poly_app and superuser | red: 27 of 37 (every contra INSERT row) | green at 79cc6463 (full battery) |
| S5 | poly_app granted UPDATE on `normal_side` | contra-change › A6 UPDATE list exactly `[contra, inactive_at, name]`; `SET normal_side = 'debit'` → 42501 | red: 2 of 22 | green at 79cc6463 (full battery) |
| S6a | shape guard's parent read without `FOR SHARE` | contra-race › S6(a) flip first, child INSERT second → R7 | red: 2 of 4 (both orders) | green at 79cc6463 (full battery) |
| S6b | C4 without the counter `FOR UPDATE` | contra-race › S6(b) line first, flip second → C4 | red: 1 of 4 | green at 79cc6463 (full battery) |
| S6c | `postOpeningBalance` signs from the pre-lock read | contra-race › S6(c) opening waits on the flip, line is the credit | red: 1 of 4. Plant: the lines signed from `pre.normalSide` | green at 79cc6463 (full battery) |
| S7 | a fourth BEFORE UPDATE trigger on `ledger_account` (built into the case, rolled back) | contra-catalog › S7 trigger set | red: 1 of 21. Plant: a fourth BEFORE UPDATE trigger `_47_qa` added in 0059 | green at 79cc6463 (full battery) |
| S8 | `contra` without NOT NULL on `ledger_account`; then on `chart_template_account` | contra-guard › S8 asset, credit, contra NULL → 23502 (both tables) | red on each plant: 1 of 37 (ledger_account), 1 of 37 (chart_template_account) | green at 79cc6463 (full battery) |
| S9 | the route's account read without the entity filter | contra-routes › S9 PATCH another entity's account → 404, its contra and audit unchanged | red: 2 of 22 (the 404 matrix row for another entity's account, and the manager of both entities) | green at 79cc6463 (full battery) |
| S10 | C4's line read without reversal entries | contra-change › S10 lone reversal line → C4 | red: 1 of 22 | green at 79cc6463 (full battery) |
| S10b | C3 counting active sub-accounts only | contra-change › S10 inactive child → C3 | red: 1 of 22 | green at 79cc6463 (full battery) |
| S11 | an extra key on the `account.edited` log line | contra-routes › log keys exactly `[entity_id, outcome]` | red: 1 of 22 (plant: `name` added to the log line) | green at 79cc6463 (full battery) |
| S12 | `ledger_account_46_contra@60` retagged `@61` in restore-lib.sh, so a restore at record 60 skips it (plant 4c322ea2 on green parent 86caa57f) | drill-sc7 › S12 (standing @60 mirror of A2.5); drill-trigger-list › A2.2 tags; contra-catalog › restore-lib row | red in CI run [49682241547](https://github.com/richmosko/polycarpic/actions/runs/49682241547): the 3 predicted, plus 3 unpredicted (below) | green in CI run [49679998281](https://github.com/richmosko/polycarpic/actions/runs/49679998281) on 86caa57f; revert e7ffdf1a, tree equal to 86caa57f |
| R7 | R7 removed | contra-guard › A11 plain child under a contra parent → R7 text | red: 1 of 37 | green at 79cc6463 (full battery) |
| C2 | C2 removed | contra-change › C2 flip of a child under a contra parent | red: 2 of 22 (raw C2 text; route contra_parent) | green at 79cc6463 (full battery) |
| C5 | C5 sets `normal_side` from the class only | contra-change › S5/A5 flip reads `normal_side = 'credit'` | red: 5 of 22. The CHECK refuses the flip that C5 leaves on the class side | green at 79cc6463 (full battery) |
| E1 | `editAccount` sends a request on an unchanged name (NFC + trim compare dropped) | contra-audit › Addendum 2 5(d) no audit, no `write_seq` bump | red: 1 of 9. Plant: editAccount always writes the name. The fault is at the ledger function; the web "no request" half is e2e | green at 79cc6463 (full battery) |

**S12's CI plant, the reds nobody predicted (run 49682241547).** drill.test.ts › the happy run (backup (2)), and ledger-check.test.ts › "the seeded source passes on the base" and "the same database on the dump instance" (backup (4)). The cause is the same in all three: they expect `${TRIGGER_COUNT} of ${TRIGGER_COUNT} ledger triggers armed`, and `TRIGGER_COUNT` counts every list entry (148). At record 60 the @61 entry is not required, so DR9 reported 147 of 147. These are three more detectors of the same fault: a seeded stack at the head must arm the whole list. They were not in the prediction because the prediction counted only the tests that name the trigger or the tag.

S13 is the lead's staging read before the merge; it has no plant. S12 ran in CI as POLY-223 did: a plant commit on a green parent, then its revert.

## E2e cases changed after their first red (run on bbcc5d81, 2026-12-15)

Fixtures and selectors only. No expected text changed; every expected string is still the ruling's or the spec table's.

| Case(s) | Change | Reason |
|---|---|---|
| contra.spec: badge/chart, #add-asset-on, #edit-unused, viewer (every case using `SEL.row`) | a chart row is found by its accessible name (`<number> <name>…`), no longer by a cell whose exact text is the name | the badge sits in the name's cell, so an exact text match on the name found no row (build as drawn) |
| contra.spec › #add-equity-off/on | the "held at" radio step removed | Add account under 3000 Equity asks no held-at question (as drawn) |
| contra.spec › #picker-je, #je-contra-equity/income, #je-contra-asset, #je-gloss | New journal entry opened from Transactions' page button | on /general-ledger it is a row's menu item, which presets line 1. The lead kept them there (2026-12-15) and added one case, "#je-contra-asset from /general-ledger", that opens it from the row menu (c52a808f). That case has not run yet |
| chart.spec › Rename an account | menu item Edit, dialog "Edit account", button Save | ruling §5 replaces Rename with Edit |
| contra-fixtures.ts (before the first full run) | added `toasts`, `loan`, `custodialNumber`; Truck depreciation given a number | rows added by Addendum 2, reported at a4c039da |
