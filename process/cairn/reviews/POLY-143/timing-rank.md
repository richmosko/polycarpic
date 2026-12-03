# POLY-143 timing rank (qa-143, read-only, no new runs)

Source: CI run 47042341681 (workflow_dispatch on feature/poly-79-tracker-worktree-tooling, 2026-12-03 05:24 UTC; the latest run on any branch where db, e2e and unit all ran: the PR runs after it skipped them by path filter). Parsed from `gh run view 47042341681 --log`. Job wall: deploy-real 12:42, image 11:58, db 9:35, e2e chromium-1 9:15, lint 8:28, provision 5:06, e2e chromium-2 3:25, e2e rate-limit 1:17, unit 1:07. Per-file times are each file's wall time inside 3 parallel workers (they add up to more than the run).

**Ten biggest costs and the cut (all seconds are ESTIMATES; item ids from my inventory; N1 to N3 are new, not in the inventory; I have not seen devops's ids)**
1. Sign-in slot waits in e2e: 12 tests of 60 to 72 s = 810 s of test time (chromium-1 666 s of its 821 s; chromium-2 144 s). Cut by Q9: about -600 s on chromium-1 (8.7 min of its 10 min cap), about -130 s on chromium-2; the job then ends near the db job (9:35).
2. `tests/db/gate-check.test.ts`: 150 s, 293 tests (about 0.5 s each: `it.each(plants)` clones a database, runs the gate script, and uses the per-call psql `must`). New N1: batch plants per clone or reuse one clone; about -80 to -100 s of worker time, -30 s of wall.
3. `tests/db/web-server-limits.test.ts`: 67.7 s in the SERIAL group (adds straight to wall); one test is 60 s ("slow headers near 10 s, slow body near 30 s, hung handler near 60 s"). New N2: shorter deadlines through test-only config; about -45 s wall (needs a seceng look at the deadline config, as for Q9).
4. The SERIAL group as a whole: 144 s of the 502 s battery (runner 24.7, web-server-limits 67.7, web-server 20.4, web-server-start 12.4, ops-hardening 6.3, template-clone 5.0, three gate-check/pgtap files 7.9). Second cluster (criterion 4) or removal from serial: up to -100 s wall (estimate).
5. `provider-deadline.test.ts` 37.9 s plus `provider-callback` 48.4 s, `provider-linking` 22.7, `provider-routes` 21.9: Q13 fake clock; about -25 s file time, -8 s wall.
6. `offers.test.ts` 55.2 s (82 tests), `offers-signup` 25.5, `role-raise-refusal` 47.1 (96 tests), `step-up-reauth` 32.4, `auth-hash-busy` 33.5: not in the inventory (N3). No cause read; first step is a per-test profile. Unknown saving.
7. `second-step-lock.test.ts` 32.0 s plus `second-step-lock-band` 16.0 s: Q12; about -20 s file time (-7 s wall).
8. `auth-signup-invite.test.ts` 31.0 s: Q10; the issue's own figure is -3 s.
9. `operator-invite.test.ts` 23.3 s: Q11 (worker `must`, one fewer child process); about -8 s file time.
10. Unit job: `tests/config/check-config.test.ts` 13.6 s and `apps/web/src/ops/zone.test.ts` 10.4 s (Q19, real 150 to 600 ms timeouts): about -8 s together; unit job is only 67 s wall, so low value.

Not in this ranking: lint 8:28, image 11:58, deploy-real 12:42, provision 5:06 are devops's jobs; image is the longest job and not shown here.

## 1. db battery by file (run 47042341681, job `db`, step total 501.7 s, 77 files, 2307 tests, 1 skipped)

Sum of file times 1159 s over 3 workers; serial group 144 s runs after the parallel group. Top 30 (seconds, tests, file); rest in `temp/logs/db.txt` (my worktree, gitignored).

| # | s | tests | file |
|---|---|---|---|
| 1 | 150.3 | 293 | tests/db/gate-check.test.ts |
| 2 | 67.7 | 3 | tests/db/web-server-limits.test.ts (serial) |
| 3 | 55.2 | 82 | tests/db/offers.test.ts |
| 4 | 48.4 | 68 | tests/db/provider-callback.test.ts |
| 5 | 47.1 | 96 | tests/db/role-raise-refusal.test.ts |
| 6 | 37.9 | 6 | tests/db/provider-deadline.test.ts |
| 7 | 33.5 | 39 | tests/db/auth-hash-busy.test.ts |
| 8 | 32.4 | 37 | tests/db/step-up-reauth.test.ts |
| 9 | 32.0 | 23 | tests/db/second-step-lock.test.ts |
| 10 | 31.0 | 28 | tests/db/auth-signup-invite.test.ts |
| 11 | 25.5 | 36 | tests/db/offers-signup.test.ts |
| 12 | 24.7 | 44 | tests/db/runner.test.ts (serial) |
| 13 | 24.0 | 28 | tests/db/auth-mail-flows.test.ts |
| 14 | 23.3 | 28 | tests/db/operator-invite.test.ts |
| 15 | 22.7 | 33 | tests/db/provider-linking.test.ts |
| 16 | 22.1 | 26 | tests/db/auth-method-hold.test.ts |
| 17 | 21.9 | 34 | tests/db/provider-routes.test.ts |
| 18 | 21.1 | 25 | tests/db/owner-transition.test.ts |
| 19 | 20.4 | 34 | tests/db/web-server.test.ts (serial) |
| 20 | 17.7 | 42 | tests/db/tenancy.test.ts |
| 21 | 16.8 | 56 | tests/db/pgtap.test.ts |
| 22 | 16.4 | 89 | tests/db/auth-route-policy.test.ts |
| 23 | 16.0 | 19 | tests/db/second-step-lock-band.test.ts |
| 24 | 14.0 | 25 | tests/db/entity-members.test.ts |
| 25 | 13.3 | 58 | tests/db/checks.test.ts |
| 26 | 13.0 | 22 | tests/db/sign-in-record.test.ts |
| 27 | 12.5 | 25 | tests/db/founder.test.ts |
| 28 | 12.4 | 11 | tests/db/web-server-start.test.ts (serial) |
| 29 | 12.0 | 31 | tests/db/ops-status.test.ts |
| 30 | 11.8 | 40 | tests/db/sign-in-controls-pins.test.ts |

Slowest single db tests (ms printed only for tests over about 2.8 s): 60.0 s web-server-limits hung-handler; 12.3 s, 10.6 s, 10.6 s provider-deadline (three); 11.5 s auth-service-main-style health outage test (db down / up); 8.2 s operator-invite advisory-lock case; 7.7 s web-server-limits 512 sockets; 7.4 s signup concurrency; 5.9 s and 5.7 s second-step-lock nine-lock sequences (two paths).

Cross-check, other records: `process/cairn/metrics/test-runs.jsonl` (main checkout) has `ci:db` job times of 453 to 547 s on the same branch the same morning (runs 47034065607, 47036272927, 47038275945, 47040253488); it holds job totals only, no per-file times. It was not needed for the file ranking.

## 2. Browser suite (same run; legs: chromium-1 129 tests 8.7 min, chromium-2 129 tests 2.9 min, rate-limit 3 tests 45.5 s)

Cap is 10 min per step: chromium-1 sits 1.3 min under it. Sum of printed test times: chromium-1 821 s, chromium-2 246 s, rate-limit 2 s.

Spec totals (seconds, tests), chromium-1: safe-next 141 (4), second-step-held 140 (3), second-step-held-page 137 (15), second-step-reauth 133 (3), second-step-misc 70 (9), second-step-locked 69 (4), offers 32 (10), auth-busy 27 (11), entities 21 (21), account-menu 13 (12), then under 10 s each.
chromium-2: viewer-gate 81 (9), sign-in-passkey 78 (9), shell-phone 16, shell 15, setup-dialog-states 14, shell-geometry 12, providers 12, rest under 10 s.

20 slowest tests (s, leg, spec, title start):
72.0 c2 sign-in-passkey B2 no passkey / cancelled prompt · 72.0 c2 viewer-gate AC 1 and AC 6 · 72.0 c1 safe-next "same with LF and CR" · 72.0 c1 second-step-held spec 4 backup code once · 66.0 c1 safe-next "a plain next still lands" · 66.0 c1 second-step-held-page locked view passkey failure (B6) · 66.0 c1 second-step-locked lock600 · 66.0 c1 second-step-held spec 5 Kay · 66.0 c1 second-step-misc spec 8 · 66.0 c1 second-step-reauth R3.5 closing · 66.0 c1 second-step-reauth T10 by passkey (Kit) · 60.0 c1 second-step-held-page Kay compared with Tess (R7) · 9.1 c1 offers held press · 7.9 c1 offers R8.14 · 4.6 c1 second-step C5 spec 1 · 4.4 c1 auth-busy sign-in busy note · 4.4 c1 auth-busy send-code busy · 4.3 c1 auth-busy Confirm-it's-you busy · 4.2 c2 setup-dialog-states 503 AUTH_BUSY · 4.1 c1 auth-busy sign-up busy note.
The step is a cliff, not a curve: 12 tests at 60 to 72 s (multiples of the limiter's 60 s reopening plus a few seconds), then nothing over 9.1 s. Those 12 are exactly the tests that take a `slot()` after the bucket is full.

## 3. Sign-in slot waits per spec

No copy of `.auth/slot-waits.jsonl` exists to read: CI does not upload it; the one in the main checkout (`apps/web/tests/e2e/.auth/slot-waits.jsonl`) is 0 bytes (last e2e run there was Nov 21); no worktree holds one. The 11-30 figure (722 s of waits in a 152-test run, 455 s on `/sign-in/email`) is in the issue only. Proxy from this run: the 12 tests at 60 to 72 s above; the waiting part is about 55 to 70 s of each, so about 750 s across both legs (chromium-1: safe-next 2, second-step-held 3, second-step-held-page 2, second-step-locked 1, second-step-misc 1, second-step-reauth 2 (these are the 10 on chromium-1: 666 s test time); chromium-2: viewer-gate 1, sign-in-passkey 1 (144 s)). It is a proxy: the wait is inside the test time, per-spec attribution inside a test is not printed.

## 4. Unit job (job wall 1:07; 97 test files in the log, 1702 tests, file times sum 64 s)

13.6 tests/config/check-config.test.ts (46) · 10.4 apps/web src/ops/zone.test.ts (24) · 5.3 src/ops/server.test.ts (36) · 4.8 src/ops/console.test.ts (26) · 4.0 src/dist-enumeration.test.ts (18) · 3.8 src/common-password-start.test.ts (15) · 3.5 apps/auth src/seam.test.ts (7) · 3.1 packages/auth src/hash-limit.test.ts (18) · 2.3 src/jobs/jobs.test.ts (27) · 2.2 src/log-seceng.test.ts (25) · 1.8 src/common-password.test.ts (35) · 1.2 src/boundaries.test.ts (12). Everything else under 0.8 s. (Paths with `src/` are per package; the log line has no package name, so I did not assign each to a package.)

## Could not read / caveats
- One run only (the task said the latest full one); no same-day control, so the file times are not a stable ranking for the middle of the table (the issue's own rule asks for at least three runs).
- Per-file times are wall time under contention; the db job's `tests` line sums to 1159 s against a 502 s run.
- The metrics branch file has no per-file records; I read none of its per-file data (there is none) and did not read `process/cairn/metrics` beyond the `ci:db` rows.
- Per-test times inside gate-check, offers, role-raise-refusal are not printed (only tests over about 2.8 s are), so rows 2, 6 above are file-level only; I read gate-check's structure, not the other files'.
- lint, image, deploy-real, provision: job wall only, no breakdown (devops's).
- All "estimate" values are my arithmetic, not a measurement.
