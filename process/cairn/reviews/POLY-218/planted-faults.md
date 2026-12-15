# POLY-218 planted faults (frontend-lead)

Run on b88839fb with both faults planted in one run (`playwright test journal-entry.spec.ts ungroup.spec.ts --project=chromium`), then restored with `git checkout -- apps/web/src/lib/journal/journal.css`. Result: 2 failed, 29 passed. Each fault turned only its own assert red.

| Fault (in `apps/web/src/lib/journal/journal.css`) | Assert it turned red | Failure |
|---|---|---|
| `.txn .badge-corrected { … border-color: transparent; }` (was `var(--border)`) | `journal-entry.spec.ts`, "the Journal ID popover lists the legs…": `the Corrected badge has a border` | received `1px rgba(0, 0, 0, 0)` against `not /^0px\|rgba\(0, 0, 0, 0\)/` |
| `.txn .nowrap` dropped from the `white-space: nowrap` rule | `ungroup.spec.ts`, "390 px wrap…": `the amount is held on one line by its own rule` (added in this loop) | received `normal`, expected `nowrap` |

With the nowrap rule removed, the old assert `the signed amount is one line` still passed. That confirms the finding: at 390 px the amount happens to fit, so the line count alone cannot catch the fault. The new computed-style assert is the one that pins the rule.

## The plain-words button's label (added after the shots)

Run on 47f0aa10 with the pre-fix state planted (`class="ml-gloss-btn ci-info"` in `EntryLines.svelte`, which gives the button the 24px icon-button size), `playwright test journal-entry.spec.ts --project=chromium`, then restored with `git checkout`. Result: 1 failed, 14 passed. The fault turned only `journal-entry.spec.ts`, "Debit and credit, in plain words…": `the label is one line at desktop` red, with the label on 6 lines where 1 was expected.
