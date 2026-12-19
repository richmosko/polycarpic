# POLY-196 qa verdict

**Pass.** All four acceptance criteria are met. CI run 50425465543 passed every job on e587d362f. The commits after it change only tests and review records: the SC7 isolating case and the plant record.

## Acceptance criteria

| Criterion | Result | Proving test | Where it ran |
|---|---|---|---|
| The sandbox container has no secret file, no network and no database socket; it runs read-only as a non-root user. | pass | `tests/infra/image/parser-sandbox.test.ts`: P1 P2 (no secret file, no secret-shaped key), P3 and P4 P5 P6 (no network), P7 (no Postgres socket), P8 P14 (read-only), P9 P13 P15 (non-root, no capability) | image test 34/34 at a311ec5bd (160m); CI image job at e587d362f |
| Malformed and oversized inputs are refused at the writer, with a counted, visible failure. | pass | `packages/import/src/writer.test.ts`: "every row is checked: three bad rows of five are counted, the first named by index and field, never by value"; the browser case `apps/web/tests/e2e/connections-failure-cases.ts` shows the reason and the count on the card | units on the Mac at e587d362f; browser on chromium (connections.spec.ts 29 pass at 88d462663); CI e2e at e587d362f |
| Every row is validated by the worker's writer before any database write. | pass | `tests/db/import-writer.test.ts`: "N rows then a pause: zero INSERT attempts while paused; then a refusal frame: zero ever, and the code is the refusal's" (SC8) | tests/db battery at f9c5f618d; CI db shards at e587d362f |
| Memory use of the added container is measured and recorded (guess 100 to 200 MB). | pass | `tests/infra/image/parser-sandbox.test.ts`: "8 MiB answers, the server lives, and the peaks are recorded" (and 1 MiB, 4 MiB); the figures are in `memory.md` | memory gate 10 of 10 at a311ec5bd (160m): peak at most 101.8 MiB, spare at least 58.2 MiB, pids.peak 13, swap 0 |

## Runs

| Run | Sha | Result |
|---|---|---|
| Unit and lint CI commands on the Mac (turbo test and typecheck, ESLint, layers, tests/ci, tests/infra, cross-package suite) | e587d362f | all pass. The compose-policy lint passes only with CI's two image and address env vars set; the Compose steps were not run |
| Whole tests/db battery, web built | f9c5f618d | 277/279 files, 6,136 pass, 2 fail, 3 skip; 762 s against the 900 s cap (within 20%) |
| Battery failures | f9c5f618d | both are POLY-244's `dashboard-hand-book.test.ts` precondition "no statistics yet": autoanalyze ran during its long load under the full battery. It passes 3/3 alone. Not POLY-196; the lead files it |
| Battery skips | f9c5f618d | `search-unanalyzed` 2, `web-server-limits` 1 |
| Earlier battery | dfd4bab8f | 279/279 files, 6,140 pass, 1 skip; one process exit 70 from the in-process parser (the unreaped bug, fixed at b4ca6fc53) |
| Image test | a311ec5bd (160m) | 34/34 |
| "Health check beside" requests, 20 runs; 300-request soak with a health loop | 563c25928 | 0 red of 20; 300/300, server still running |
| Memory gate at 160m, one health check held running | a311ec5bd | 10 of 10 pass |
| Browser, chromium | 88d462663 | connections.spec.ts 29 pass (the failure wording cases included) |
| CI | e587d362f | run 50425465543 green in every job |

## Plants

`plants.md` holds three rounds. Each row gives the fault, the test, the sha and the assertion that went red. Every condition, SC1 to SC13, has at least one plant red on the built tree. The SC7 connection deadline has its own isolating case.

## What only CI proves

- **SC12, the OOM-score check.** The server reads `/proc/<child>/oom_score_adj` only where it exists. A Mac has none, so the check is skipped there and the parser unit tests pass without it. The Linux runner and the image test prove it. Its plant is red in the image test (563c25928).
- **The SC7 isolating case on Linux.** It needs the relay to pause on a frame boundary. Measured on macOS only. On Linux the pause may fall mid-frame, which ends in a destroy, so the case may prove nothing there; it cannot fail falsely.
- The backup and drill container tests were not run on this machine.

## Weak tests known

- `apps/web/src/lib/connections/failure-reason.test.ts`: `RECORDABLE` is a hand-copied list of the 15 codes, not derived from `IMPORT_FAILURE_CODES`. A new code added to `packages/import/src/failure.ts` without a group leaves this test green. The fix is to derive the list (`IMPORT_FAILURE_CODES` minus `unrecorded`), if the layer rules allow web to read it. Otherwise the test is sound: one sentence per code, no code shown, the six groups, the count only for row refusals, and the server-log line by role.
- The flat-peak band is 10 MiB. Ten clean runs measured up to 6.8 MiB; the buffering plant measured 15.6 MiB or more.
- The memory gate reads the container's peak and the server's own peak. The child's and the health check's shares are not read apart; one health process was measured once at about 29 MiB.
- seceng's finding: an unknown refusal code in mid-stream is refused as `row_shape`, not `answer_invalid`. The batch still fails with a fixed code.

## Review of backend's edits to older fixtures

- fa51570c9, 2fd200517, 6bb8dc495 and c5b21c81a touch existing tests in feed-catalog, grants, import-tables, server-schema, import-poll, config loader and log, fake, the persona tests and `packages/import/tests/types/seam.ts`.
- Each removed assertion has a like-for-like replacement: the journal tag moves from 0065 to 0066, `fetchTransactions` becomes `fetchTransactionInput` read through `rowsOf`, and the same empty and non-empty checks remain.
- No assertion was dropped or loosened.

## qa's own product-code edit

`apps/worker/src/jobs/import-poll.ts`: `NO_PARSER.exchange` became `async function*` (it still throws `parser_unavailable` before any frame), with a one-line `eslint-disable-next-line require-yield` comment. It was a type error under the transport's generator type, found in CI lint at a428599a0 and fixed at e587d362f. No behaviour changed: the worker's units pass, and so do the "no socket configured" cases.
