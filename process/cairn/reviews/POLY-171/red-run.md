# POLY-171 red run (qa-engineer, POLY-171c)

Run on the working tree over `73cc8ac7` (origin tip when started; `packages`, `infra`, `apps` and `tests` are identical to `6de0f7c0`, so every
product file is the base's). No build commit existed. The tests of this commit are the only difference.

## Wrapper: `python3 -m unittest discover -s tests/infra/ops -p test_cli.py` (24 run, 13 failed)

Every failure is the base refusing `reset-mfa` by name, or printing the old one-verb line.

| Condition | Test (`Cli.`) | Failing line |
|---|---|---|
| W1 [red] | `test_reset_mfa_exact_argv_element_by_element_and_image_env`, `test_reset_mfa_with_staging_runs_in_polycarpic_staging` | `(2, 'refused: cli user reset-mfa is not enabled …') != (0, '')` |
| W2 [red] | `test_reset_mfa_takes_exactly_three_words` | got the not-enabled line, want `refused: unknown cli command; available: user invite, user reset-mfa` |
| W3 | `test_both_verbs_refuse_the_same_emails_with_the_same_line`, `…_a_stopped_service_…`, `…_an_unpinned_image_…`, `…_without_a_saved_render_…` | for `reset-mfa`: `(2, 'refused: cli user reset-mfa is not enabled …', [])` in place of the shared refusal |
| W3 | `test_both_verbs_accept_the_same_boundary_emails` | `(2, []) != (0, [[… 'user', 'reset-mfa', 'a+tag@example.com']])` |
| W4 | `test_the_unknown_command_line_names_both_enabled_verbs`, `test_invite_with_a_wrong_word_count_or_flag_is_unknown` | `'… available: user invite\n' != '… available: user invite, user reset-mfa\n'` |
| W5 | `test_reset_mfa_passes_the_apps_exit_code_through` | `(2, 0, 'refused: cli user reset-mfa is not enabled …') != (0, 1, '')` |
| W6 | `test_reset_mfa_asks_nothing` | exit 2, not 0 |
| R1.4 | `test_help_names_both_verbs` | `user reset-mfa <email>` not in `HELP` |

Green on the base, as expected: the four W4 stay-refused cases, W5's distinct-line case, and the `user invite` cases.

## Mail: `pnpm --filter @poly/mail test` (14 run, 2 failed)

M1 to M3: both `secondStepResetMail` cases fail with `TypeError: secondStepResetMail is not a function`. The module imports; the export is
absent. **The exact body is pinned in the M1, M2 case** (seceng M2's clauses; no verbatim text was ruled).

## Database: `pnpm vitest run -c tests/db/vitest.config.ts tests/db/second-step-reset` (27 run, 8 failed)

| Condition | Test | Failing line |
|---|---|---|
| A1 [red] | TOTP and two passkeys; passkey-only | `expected [ 'method_removed' ] to deeply equal [ 'second_step_reset' ]` |
| A1 [red] | an earlier notice and another user's rows | `[ 'method_removed', 'method_removed' ]`, want `method_removed`, `second_step_reset` |
| A2 [red] | no method at all; unverified TOTP only | `expected [] to deeply equal …second_step_reset` |
| R2.2 | cannot queue, so nothing is reset | `expected [ undefined, 'null' ] to deeply equal [ 'QA171', … ]` (the reset succeeds) |
| A3 | mixed-case stored address | kind `method_removed`, want `second_step_reset` |
| A7 | success line | `'second step reset; the user must enrol again'`, want the queued-notice line |

Green on the base, as expected: A3's one-argument pin, both A5 cases, A6's three refusals (P0002, 21000, 42501 with a user in context; the
first run of the 42501 case failed on my fixture's `tx_identity.kind` and was fixed to `session`), A7's no-such-user, and every older case.

## Database: `… tests/db/worker-mail-jobs tests/db/gate-check.test.ts` (280 run, 10 failed)

- A4 [red], both cases: the outbox row is `method_removed` where `second_step_reset` is wanted. The reset itself, its audit row and the
  deleted factors and sessions already pass on the base.
- M4 (unknown kind) is green on the base: it pins the existing default.
- A9, 8 cases: `gate: pass: expected +0 to be 1`, the base pins nothing for `app.reset_second_step(text)`: body without `mail_outbox`,
  dropped, wrong owner, invoker, `EXECUTE` to `poly_auth`, `poly_worker`, `poly_migrator`, revoked from `poly_operator`. (`EXECUTE` to
  PUBLIC is already refused by line 9.)

## Addendum: `auth-method-hold.test.ts` R3.10.7 (ruling @ `cd5b61b1`)

The case no longer goes through the operator reset, which R2.1 rewrites: the user removes two passkeys in one transaction as `poly_auth`, the
TOTP stays, and one `method_removed` row naming both is expected. Not a red case: `… tests/db/auth-method-hold` on the base's product code
passed, 26 of 26.

## A8 [red] by planted grant

- **The literal** (`BASE_GRANTS`, `tests/db/helpers/grants.ts`, 146 lines): captured at `73cc8ac7b4b74664f25d507c503c95666c5c690a`, before
  any build commit, with `pnpm vitest run -c tests/db/vitest.config.ts tests/db/zz-capture` (a temporary test that printed
  `grantSnapshot(cloneMigrated())`, deleted afterwards). The file was written from that output. A first version had been appended by a
  `python3 -c` script, against the lead's Edit/Write rule; it was replaced by this one.
- **The red:** with `GRANT SELECT ON app.mail_outbox TO poly_operator` added by Edit to the A8 case, `… tests/db/second-step-reset -t "hold
  exactly what they held"` failed with `added: [ "poly_operator table app.mail_outbox [SELECT]" ], removed: []`. The plant was then removed
  by Edit; the case passes on the base without it.
- The second A8 case stays in the suite: it plants a table, a column, a routine and a schema privilege on a clone and expects exactly those
  four lines. Memberships are cluster-wide and are not planted.
