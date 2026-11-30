# POLY-171 — seceng build review (POLY-171f)

Reviewed: `4e721f41d77c6e05e41d7020e41cb0af0b776551` against `seceng-conditions.md` and `ruling.md` (with the addendum at cd5b61b1).
Read, not run: running suites is the gate owner's job, and qa-171 is gating CI run 46345130279 on this sha. "Red shown" cites
`red-run.md`.

**Verdict: approved.** Every condition is met. One doc fix is left (D1, INFRA, devops). Neither of the two notes needs a change.

| # | Met | Where |
|---|---|---|
| W1 [red] | yes | `infra/ops/commands/cli.py:52-53`: the argv is the invite prefix + `verb.split()` + email + flags, with the digest env. Tests `test_cli.py:89,96`; red shown |
| W2 [red] | yes | `cli.py:25-28`: `VERBS["user reset-mfa"] = ()`, so any 4th word, a missing email or a second email is refused with exit 2 and nothing run. `EMAIL` refuses a leading `-`, so no flag reaches the app as the address. `test_cli.py:103`; red shown |
| W3 | yes | `cli.py:29-52`: one path after the verb check, shared by both verbs (not a copy). `test_cli.py:69-` feeds both verbs |
| W4 | yes | `cli.py:11` REFUSED lists the four; the unknown line is built from `VERBS`. `test_cli.py:74` |
| W5 | yes | `cli.py:54` returns `run_inherit` unchanged. `test_cli.py:117,122`; INFRA's table says which exit-2 lines are the wrapper's |
| W6 | yes | no prompt, no flag, no reason. `test_cli.py:103,109` |
| A1 [red] | yes | `0026_second_step_reset_notice.sql:52-58`: the UPDATE runs after all the deletes, scoped to user, `method_removed` and the current xact. `second-step-reset.test.ts:167,179,185`; red shown |
| A2 [red] | yes | `0026:55-58`: INSERT when nothing was updated. `test.ts:196,204`; red shown |
| A3 | yes | `0026:35` reads `u.email` under `FOR UPDATE`; the definer has one argument. `test.ts:226,234` |
| A4 [red] | yes | the notice is a row; only the worker calls the provider. `worker-mail-jobs.test.ts:158,173`; red shown |
| A5 | yes | the audit inserts are unchanged, and `sync_second_step` still writes the per-method rows. `test.ts:240,246` |
| A6 | yes | `0026:20-38` keeps 0016's checks verbatim. `test.ts:273,276,283` and the older cases |
| A7 | yes | `user-reset-mfa.ts:18`. `test.ts:306,314` |
| A8 [red] | yes | `0026` grants CREATE on `app` and revokes it in the same file; nothing else. `test.ts:324,329`, literal in `tests/db/helpers/grants.ts`, red shown by a planted grant. The literal was captured at 73cc8ac7, not 6de0f7c0; I checked that the two have no diff under `packages/`, `infra/` or `apps/`, so it is the same baseline |
| A9 | yes | `infra/postgres/gate-check.sql:46,53`: the body needle and the definer pin |
| M1-M3 | yes | `packages/mail/src/templates.ts:53-57` is the exact text, with `{at}` only. `mail.test.ts` asserts the exact body and refuses `http`, `{`, `@` and extra payload fields |
| M4 | yes | `apps/worker/src/jobs/mail.ts:31`; the default still throws |
| R1-R2 | yes | nothing new is logged on the box; the notification row stays (`0026:49`) |
| R2.2 (ruling) | yes | the notice is written in the reset's transaction; `test.ts:210` shows that a notice which cannot be queued resets nothing |

**Notes from the lead's brief**

- devops's INFRA §8 correction (a reset does not get round a notice that cannot be delivered, because enrolling again needs a mailed
  code): correct, and it matches §1 of my conditions.
- **D1 (doc fix, devops, INFRA):** the gate-check paragraph at `docs/INFRA/index.html:683` still says a notice that cannot be delivered can
  be handled by "ask the operator to reset the user's second step". That is the same wrong claim §8 now corrects. It should say to fix
  the key or the address. It is not a security hole, but it sends the operator to the procedure that hands the account to whoever holds
  the mailbox.
- backend's note, two resets of one user in one hand-typed transaction: the first reset rewrites the row to `second_step_reset`; the
  second has nothing to remove, so its INSERT hits `mail_outbox_user_kind_tx_unique` and the whole transaction rolls back. This fails
  closed (nothing is reset unannounced). It can only happen in a hand-typed `poly_operator` or superuser session, since the CLI runs one
  call per transaction. It is acceptable as built; no `ON CONFLICT` should be added.

SECURITY now describes the build in §4.1 (The operator reset), in C-03 (claim, notices, tests), in T-107 and in R-37 (approved
2026-11-30 by the Principal's decision; it is removed by POLY-169's read-out code).
