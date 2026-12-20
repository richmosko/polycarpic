# POLY-243 — QA verdict

qa-engineer. **Verdict: green, with the notes below.** Measured on CI run 50600326886 at 4657237f9 (every job success), and locally on the
Validate commit for the two new files.

| Axis | Result | Evidence |
|---|---|---|
| db battery | 6,251 tests: 6,250 passed, 1 skipped (the skip predates this loop; it was in run 50597100106 too) | CI 50600326886 db (1)-(3) |
| e2e | 663 chromium passed over 4 shards + 3 rate-limit passed; 0 failed, 0 flaky | CI 50600326886 |
| unit, lint, cairn, image, backup 1-5, provision, deploy-real | success | CI 50600326886 |
| Plants | each red on its own message (plants.md § Plants against the build) | migration 37/37, guards 38/38, catalog 19/19 |
| New: e2e five-top-levels.spec.ts | 3/3 passed locally | Expenses row, its roll-up total, no Add account |
| New: db chart-reshape-reads.test.ts (K9) | 3/3 passed locally; red 2/3 with the reads.ts K9 predicate reverted | paths from the group in 5 readers, the Expenses total |
| tests/ci | 1,355/1,355 (the DB_AREAS entry for the new db file) | local |

Suite time: the slowest db shard was 613 s, and the shard jobs ran 455–664 s, against `timeout-minutes: 15` (900 s). That is 74% of the cap, which is outside the 20% warning band.

## Acceptance criteria

All five are ticked in POLY-243.md, each with its proving tests.

## Not checked, or checked by someone else

- The new e2e spec was not shown red on a fault. Its mutations (Expenses as a group row, a total that is not the sum, an Add button) were not planted.
- "On every screen" (criterion 4) is proven at the data level: per-account sums are unchanged across 0067, and every screen reads from those sums. No screen was compared before and after the migration in a browser.
- "Drawings" (criterion 5) were checked by the design check (designer-243, with POLY-258 and POLY-259 filed), not by a test.
- Staging has not been read for the shapes 0067 refuses. backend-243 wrote the pre-deploy reads (`preflight.sql` at bbd076cfc), and the lead runs them before deploy. If staging holds such a row, 0067 rolls back whole and the deploy is blocked.
- The two new files have not run in CI yet. The next run on the Validate sha covers them.
