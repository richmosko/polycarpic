# POLY-169 red run (qa-engineer, POLY-169d)

## Slice 1 (migration 0027)

Tests: `e05d0c3d` (everything but the viewer gate) and `b2e0b7b1` (the viewer gate alone, **on hold**: a design question is open, so those
cases may change). Run on the base's product code: only documents and tracker files differ from `90943df5`. No build commit existed.

### Privilege snapshot (R9)

- Captured at `88e894bbbfedd62a519f877929ba0a29b0abdd61` with `pnpm vitest run -c tests/db/vitest.config.ts tests/db/zz-capture
  --disableConsoleIntercept`, a temporary test printing `grantSnapshot` of a freshly migrated clone; deleted after the run. `tests/db/helpers/grants.ts`
  was edited from that output.
- The three roles of POLY-171 A8: no difference from `BASE_GRANTS`. `AUTH_BASE_GRANTS` (`poly_auth`) is new, from the same run.
- Ruled additions, as literals: `RESET_CODE_GRANTS` (`poly_govern` EXECUTE on `app.confirm_reset_code(text)`, and DELETE INSERT SELECT UPDATE
  on `app.reset_code`) and `AUTH_RESET_CODE_GRANTS`. R9 does not list poly_govern's table privileges one by one; the four are what R1, R2 and
  R4 make its definers do. Column-level grants in their place would fail the test.
- The planted-grant [red] on `app.reset_code` cannot be shown failing for its own reason before the table exists (42P01 today). It is shown
  at build green.

### What is red, and why

One full run of `tests/db` (1808 tests): 119 failed. 46 of those were the harness: no web build in a fresh worktree (`ops-status`,
`ops-hardening`, `web-server*`). After `pnpm --filter @poly/web build` those files ran 81 tests: 80 passed, 1 skipped. The other 73 are below.

| Condition | File | Red | Failing line |
|---|---|---|---|
| I2, I5(d), AC 7, I3, I5(e) | `enter-session-slide` | 8 | expiry 604800 s where at most 86401 is wanted; an entry with 23 h 5 m left rewrites the row; a day idle is accepted; the migration leaves 7-day rows |
| I2 (web side) | `session-handle-enter` 2, `auth-refresh` 1, `auth-session` 1 | 4 | the slide goes to 7 days; a session idle 24 h 1 m resolves |
| K5 | `auth-second-step` | 3 | the second row is accepted; no unique constraint; the migration succeeds over duplicates |
| R1, R2, R9, R10 | `second-step-reset` | 12 | the definer returns `true`; `app.reset_code` absent (42P01); snapshot adds nothing |
| R3, R4 | `second-step-challenge` | 14 | the mailed code alone answers `true`; `app.confirm_reset_code` absent (42883) |
| R9 | `auth-service-grants` 1, `pgtap` 2 (both `08_poly_auth_grants`), `pgtap-membership` 1 (the same file, unplanted) | 4 | poly_auth gains nothing |
| R9 pins | `gate-check` | 9 | the body plant passes the gate; the eight definer plants find no `app.confirm_reset_code` |
| R9 table | `matrix` | 1 | `app.reset_code` is not in the unlisted list |
| R1 (return type) | `second-step-lock` 1, `worker-mail-jobs` 2 | 3 | a boolean where eight digits are wanted |
| O4, R5 | `second-step-screens` | 4 | `has_password` and `reset_code_needed` absent |
| R1.6 order | `auth-method-hold` R3.10.4 | 1 | `/second-step/confirm-reset-code` answers 404. **Green only with slice 2** (the route) |
| I1 | `packages/auth/src/options.test.ts` (unit, run alone) | 1 | `expiresIn` 604800. **Green only with slice 2** (`options.ts`) |
| V1, V2, R6 (held) | `second-step-gates` | 4 | `second_step_required()` false for a viewer and for a pending reset; the predicate names two roles |
| V4 (held) | `last-method-guard` | 5 | a viewer's last passkey is deleted; `/two-factor/disable` answers 200; for the app, only the commit-time flag check stops a bare DELETE |
| V2 (held) | `second-step-screens` | 1 | `needs_a_method` false for a viewer |

Pins, green on the base by design: I5(a), (b), (c) at the database; AC 7's daily use to the 30-day cap; R10's double-reset rollback.

### Existing tests changed, for seceng to check none was loosened

| File | Change | Condition |
|---|---|---|
| `enter-session-slide` | rewritten. N1's cases are kept in the new numbers: no write when nothing moves forward, settle at the cap, never wait on the row lock | I2, I3, I5 |
| `session-handle-enter` T1/T2 | 7 days and the 6-day window become 24 hours and the 23-hour window | I2 |
| `auth-session` 7-day idle | becomes 1-day idle, from a real sign-in, no hand-set expiry | I1, AC 7 |
| `auth-session` 30-day cap | the fixture writes `expires_at` before `created_at`, and now asserts the expiry is ahead, so only the cap can refuse | I3 (the clamp would turn it into an expiry test) |
| `auth-refresh` day 6 | slides to at most one day | I2 |
| `helpers/auth-service` `age()`, `helpers/handle` `sessionWithHandle` (30 days or older) | two writes in that order, same reason | I3 |
| `second-step-reset` three cases | `true` becomes eight digits | R1 |
| `second-step-reset` POLY-171 A8 | "no grant changes" becomes "exactly the ruled entries"; the older planted-grant case is kept | R9 |
| `second-step-lock`, `worker-mail-jobs` | `true` becomes the code; `worker-mail-jobs` also asserts the mail does not carry it | R1 |
| `auth-method-hold` R3.10.4, `helpers/mail` `enrol()` | enrolment after a reset sends the read-out code first | R3, R1.6 |
| `options.test` session windows | 7 days and 1 day become 1 day and 1 hour | I1, I2 |
| `gate-check` | one definer and one body needle added | R9 |
| `auth-service-grants`, `pgtap/08` | `confirm_reset_code` added (26 becomes 27) | R9 |
| `matrix` | `app.reset_code` joins the unlisted tables, with its cover | R9 |
| `second-step-screens` columns | nine becomes nine in order, then the two new ones in either order | O4, R5 |
| `second-step-gates` C2 "viewing never forces enrolment" (held) | **removed**; V1's cases replace it with the opposite answer | V1 |

### Choices a ruling did not spell out

Settled by ruling addendum A1: `app.confirm_reset_code` returns boolean; with no marker it refuses 42501 `no user in context`; the route
strips spaces; the definer counts a malformed entry toward the five (`second-step-challenge` R4 tests it, added after the run above;
it fails on the base as the other R4 cases do, `app.confirm_reset_code` absent). A null argument's count is not asserted.
