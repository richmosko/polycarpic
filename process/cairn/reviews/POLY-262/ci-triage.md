# POLY-262 CI triage: run 50665214784 on 80dea37cf (qa-engineer)

Read with `gh run view 50665214784 --log-failed`. 8 failing tests: db (2) 1, db (3) 2, e2e chromium-1 3, chromium-3 1, chromium-4 1. The new files passed in that run: picker-reads (9), picker-tree.spec (7), journal-form.spec (3).

| # | Test | Cause | Class |
|---|---|---|---|
| 1 | db `manual-entry-reads.test.ts` › entryAccounts has the exact keys | the key list lacks `parentId` (§3) | old read shape |
| 2 | db `posting-list.test.ts` › a row with no rule: every field | `PAGE_KEYS` lacks `accountParents` (K11) | old read shape |
| 3 | db `posting-list.test.ts` › postable accounts reach a manager and not a viewer | the expected rows lack `parentId` | old read shape |
| 4 | e2e `accounts.spec.ts:262` › Under lists the places | reads `1000 Assets` from the row text; a row names no number now | old pin on the numbers |
| 5 | e2e `bank-categories.spec.ts:31` › the table lists each bank category | expects the closed field to hold `7255` | old pin on the numbers |
| 6 | e2e `linked-entries.spec.ts:79` › Adjust balance opens with the account named | expects `3200 Reconciliation adjustments` in the closed field | old pin on the numbers |
| 7 | e2e `transactions.spec.ts:80` › Save draft keeps an unbalanced change | chooses `/^1900 Suspense/`; no row has that name | old pin on the numbers |
| 8 | e2e `chart-templates.spec.ts:288` › POLY-235 at 1280: the scroll cue | the list scrolls (`scrollHeight > clientHeight` true) but `combo-list--more-below` is not set | fault in the build |

Counts: old read shape 3, old pin on the numbers 4, fault in the build 1, flake 0.

Row 8: `measure()` in `CategoryPicker.svelte` reruns only when `order.length` changes. A plausible cause, not yet confirmed: the fit effect after it changes the list's height once rows open, so the list starts to scroll after the measure ran, and the cue waits for the first scroll.

Fixes, rows 1 to 7: tests only. Each pin now reads the name, and asserts the number is absent from the closed field. Under's number search asserts the number shows in `pk-number`. Row 8 goes to the lead as a build fault; its proving test is unchanged. SQL fixtures were checked for a comment inside a statement: none in picker-reads or journal-form.
