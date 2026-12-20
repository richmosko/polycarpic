# POLY-187 row 14: elapsed-time assertions under `scripts/cairn/tests/` and `tests/`

Measured 2026-12-20 on the Mac Mini, not a quiet machine (POLY-188's teammates ran vitest at the same time). Python figures came from a wrapper that logged each `assertLess`/`assertGreater*` call; vitest figures from a setup file that logged each `toBeLessThan`/`toBeGreaterThan*` call (both kept out of the tree). Where a file ran twice, the slower figure is used. The changed tests/db files ran again after the change: 80 of 80 passed, the same figures (2124, 303, 2503, 997, 996 ms); the provision H14 cases passed with the counts (10 of 10 with build-retry.test.ts).

**Margin** is bound ÷ measured for a cap on work that should be quick. For a **band** around a designed wait (a timer, a deadline), what a slow runner stretches is the overhead above the wait, so the margin is the slack (bound − wait) ÷ the overhead. **Kept as a criterion** marks a bound that is itself a product or security criterion; widening it would drop what the test proves.

Out of scope: fake clocks (`tests/infra/ops` deploy, restart and budget tests count fake seconds), stored-duration checks (`usable_at = created_at + 24 h`, `expires = now + 24 h ± 60 s`), job `timeout-minutes` checks, and lower bounds ("it did wait"), which a load only makes longer.

## Changed

| Assertion | Was | Measured | Now | Margin now | How proof is kept |
|---|---|---|---|---|---|
| `scripts/cairn/tests/test_milestone_windows_cache.py` cold SIGTERM | < 8 s | 1.11 s (7.2x) | count: ≥ 50 and ≤ 105 git calls after SIGTERM, ≥ 4 at once | count | measured 52 calls, 8 at once; the origin lookups one at a time give 2 at once (plant red). No 10x time bound stays red on the serial parent (10 s) |
| `scripts/cairn/tests/test_serve_in_thread.py:124` shutdown | < 0.1 s | 0.011 s (9x) | < 0.25 s | 23x | the stock 0.5 s poll still fails it (plant red: 0.502 s) |
| `tests/infra/provision/host.test.ts` H14 already synchronised | < 15 s | not measured (provision job) | count: one `timedatectl` look | count | the script looks once a second, so a wait means more looks |
| `tests/infra/provision/host.test.ts` H14 never synchronises | < 25 s, ≥ 3.5 s | not measured | five looks, `after 4s`, ≥ 3.5 s kept | count | the loop stops at POLY_NTP_WAIT; the lower bound still shows it waited |
| `tests/db/provider-deadline.test.ts:114` own 300 ms signal | < 3 s | 303 ms (9.9x) | < 5 s | 16x | half of the 10 s deadline it must not reach |
| `tests/db/operator-invite.test.ts:388` --bootstrap with the key held | < 3 s | 1990 ms (1.5x) | < 20 s | 10x | with no lock_timeout it waits out the holder's 8 s and writes: exit 0, red on `r.code` and the counts |
| `tests/db/role-timeouts.test.ts:69` idle timeout frees B | < 3 s | 1001 ms (3x) | < 11 s, B's lock_timeout 10 s → 30 s | 11x | if A is never ended B times out at 30 s and the query throws |
| `tests/db/ledger-numbering.test.ts:149` deadlock resolved | < 10 s | 1008 ms (9.9x) | < 11 s | 11x | each side's lock_timeout (20 s) is the unbounded case |
| `tests/db/export-caps.test.ts:95` waits about the deadline | < 15 s | 2609 ms (5.7x) | < 26 s | 10x | the holder lets go at 40 s; the lower bound (≥ 1.5 s) shows the fault fired |

## Already 10x or more (no change)

| Assertion | Bound | Measured | Margin |
|---|---|---|---|
| `scripts/cairn/tests/test_server.py:784` | < 2 s | 0.007 s | 285x |
| `scripts/cairn/tests/test_milestone_windows_cache.py:109` warm call | < 0.5 s | 0.002 s | 250x (and a count: no git call) |
| `scripts/cairn/tests/test_milestone_windows_cache.py` SIGTERM after a flush | < 5 s | 0.154 s | 32x |
| `scripts/cairn/tests/test_generated_freshness.py:422` | < 20 s | 1.05 s | 19x |
| `scripts/cairn/tests/test_generated_freshness.py:430` | < 15 s | 0.055 s | 270x |
| `scripts/cairn/tests/test_otel_receiver_self_stop.py:674`, `:1044` | remaining ≥ 1 s of a 10 s grace | elapsed 0.16 s | 56x of the 9 s budget |
| `tests/ci/db-harness.test.ts:91` | < 10 s | 0.30 s | 33x |
| `tests/infra/ops/test_deploy_bundle.py:304` | < 30 s | 0.033 s | 900x |
| `tests/infra/ops/test_status.py:284` | < 15 s | 0.006 s | 2400x |
| `tests/db/busy-routes.test.ts:85`, `:95`, `:105` | < 1 s | 10, 4, 1 ms | 100x or more |
| `tests/db/auth-hash-busy.test.ts:424` | < 1 s | 12 ms | 83x |
| `tests/db/auth-new-user-step.test.ts:262` | < 3.5 s | 46 ms | 76x |
| `tests/db/provider-deadline.test.ts:74` | < 5 s | 36 ms | 139x |
| `tests/db/runner.test.ts:264` | < 10 s | 10 ms | 1000x |
| `tests/db/enter-session-slide.test.ts:165` | < 2 s | 2 ms | 1000x |
| `tests/db/chart-copy-cap.test.ts:45` | < 20 s | 983 ms | 20x |
| `tests/db/account-tree.test.ts:159` | < 200 ms | 10.5 ms | 19x |
| `tests/db/second-step-screens.test.ts:299`, `second-step-reset:186`, `import-sync-request:144`, `sign-in-record:40-41`, `enter-session-slide:41`, `auth-signin-tx:150` | 5 s to 60 s since a stamp | 0 to 92 ms | 50x or more |
| `tests/db/web-server-start.test.ts:182` SIGTERM to exit | < 8 s | 8 ms | 1000x |

## Bands and criteria, kept

| Assertion | Bound | Designed wait | Measured | Slack ÷ overhead | Why kept |
|---|---|---|---|---|---|
| `tests/db/web-server-timers.test.ts:43-50` | [9, 14) s, [28, 36) s, [58, 68) s | 10, 30, 60 s server timers | 10.02, 30.05, 60.00 s | 200x, 110x, 2600x | the upper bound pins the timer's value |
| `tests/db/provider-deadline.test.ts:54-55`, `:102`, `provider-linking.test.ts:288` | ≤ 11 s | 10 s deadline | 10.02 s at most | 47x | the upper bound pins the deadline |
| `tests/db/auth-hash-busy.test.ts:256` | < 2.8 s | the 2 s wait | 2.009 s | 88x | the upper bound pins the wait |
| `tests/db/web-server-start.test.ts:95-96` | [4.5, 30) s | the 5 s zone-check bound | 5.27 s | 90x | the lower bound shows the hold; the upper bounds the start |
| `tests/db/ops-hardening.test.ts:67` | < 10 s | the probe's own timeout | 4.0 s (2.5x) | 1500x over the 4 s wait | seceng S-8 says "within 10 s" |
| `tests/db/dashboard-timing.test.ts:69` | < 2 s | — | 44 ms | 45x | POLY-63 criterion 10 |
| `tests/db/search-timing.test.ts:135` | < 1 s | — | 25 ms | 40x | POLY-225 SC6 |
| `tests/infra/deploy-real/2-rollback.test.ts:103-104` | [120, 360] s | 120 s window + 60 s report | not run (real deploy job) | — | the window and the report are the case under test |
