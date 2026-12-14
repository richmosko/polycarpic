# POLY-219 — qa gate run (Validate)

PR #226, head bff3b518; code tip a21a930f (everything after it is docs and tracker). Every run below held the one container slot alone
(`docker ps` empty before and after). No run was repeated for this record.

## Runs

| What | Sha | Result | Time (cap) |
|---|---|---|---|
| Every `tests/db` file, first full run | 8f2bf942 | 9 failed in 4 earlier-loop files, 4753 passed, 1 skipped | 537 s |
| The 4 red files alone, after the fixes (fixture rows 19–20) | e2986fb6 | 77 passed | 12 s |
| Every `tests/db` file, second full run | e2986fb6 | 198 files; 4762 passed, 1 skipped (not this loop's) | 491 s single process (CI: three shards, 15 min each) |
| Whole e2e suite | 8f2bf942 | 425 passed | 5.8 min (15 min) |
| Whole e2e suite, after the I6 toast fix | a21a930f | 425 passed | 5.8 min (15 min) |
| `pnpm --filter web test` (`.svelte-kit` moved aside) | a21a930f | 105 files, 1048 passed | — |
| `tests/layers` | a21a930f | 18 files, 1305 passed | — |
| The six new db files + posting-list + drill-trigger-list | 581c862c | 8 files, 101 passed (102 at fcad79dc, with the R1 re-correction row) | 14–15 s |
| `tests/ci/db-areas.test.ts` (the six new files in `tenancy`) | 8f2bf942 | 105 passed | — |

New db files' cost: routes 1.3 s, guards 0.7 s, reads 0.4 s, correct-import 0.4 s, catalog 0.1 s, migration < 0.1 s. Slowest: the
byte-identical 404 case 379 ms, the chain-verify case 337 ms. The e2e spec grew from 11 to 18 cases (the three 9 s toast waits are the cost).

## Red before green

- Red stage ended at 28adc908 (db, unit, e2e, migration, reads, route reds before the build).
- Planted faults: `planted-faults.md`. Every security row (T1–T15, SC rows) is red on its own fault with its exact text or row; two guard pairs
  (T9: the two import checks; SC2: the two `draft_stamp` branches) have no single-guard red and are accepted by seceng with named pins
  (`security-build-review.md` §SC2, drill-trigger-list for T9). SC7's own button guard was not reached by the first SC7 cases (a test gap,
  fixed at 7dca18e0 and shown red).
- The Principal's walk findings 1–4, design check F1, F7, F8 and the alert-toast pin A4 were each shown red on the unfixed tip before the fix.
- Fixtures changed after a red: 20 rows in `qa-fixture-changes.md`, each with its reason; none was changed to fit builder output.

## The PR body's Test plan, against these records

| Claim | Verdict |
|---|---|
| Every `tests/db` file @ e2986fb6: 198 files, 4762 passed, 1 skipped; first full run 9 reds in 4 older files (8 catalog counts, one refusal now met by the new guard first) | matches |
| Whole e2e @ a21a930f: 425 passed (5.8 min) | matches |
| Web unit 1048/1048 and `tests/layers` 1305/1305 @ a21a930f | matches; svelte-check and lint are not in my records |
| `pnpm pre-pr` @ e2986fb6 and its I6 fix | not in my records (the lead's run) |
| Planted faults: 18 db and ledger faults each red on its own test; two guard pairs accepted by seceng with named pins; walk findings, F1, F7, F8 and the alert-toast timeout each red first | matches (`planted-faults.md`; seceng's SC2 and T9 rulings in `security-build-review.md`) |
| Reviews: seceng, architect, design check | not mine; the review files exist at the cited shas |
| The Principal's walk, twice | not in my records |
| Acceptance criteria 9/9 (7 with proving tests, 2 process criteria against their records) | matches: 7 ticked by qa at 8f2bf942 with their tests, 2 by the lead at dacb7095 |
| CI on this PR; staging read after merge | open, as the body says |

No claim in the Test plan disagrees with my records.

## Verdict

Validate green at code tip a21a930f, subject to CI on PR #226.
