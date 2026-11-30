# POLY-171 ruling — operator reset of a second step

Seam: the ops verb hands one email to the app's existing `runUserResetMfa`; the owner's notice is one row in `app.mail_outbox`, written by `app.reset_second_step` inside the reset's own transaction and delivered later by the worker's existing `mail.drain`. seceng's conditions (`process/cairn/reviews/POLY-171/seceng-conditions.md`) are part of this ruling; where a condition adds a check, an argument or a test, it binds as if written here.

## R1 — the verb (`infra/ops/commands/cli.py`)

1. Shape: `polycarpic-ops cli [--staging] user reset-mfa <email>`. Exactly three words after `cli`; no other flag (`--bootstrap` or anything else → the unknown-command refusal).
2. Checked before anything runs, in this order, reusing `user invite`'s code paths (one shared helper, not a copy): the refused list, the word count, the email (the same length, ASCII and `EMAIL` checks), `web` and `postgres` running, both images pinned by digest, the saved compose render. Each refusal keeps its current message and code (2 for a usage refusal or a bad email, 1 for a box state).
3. Runs `docker compose … --profile operator run --rm -T --pull never --no-deps operator user reset-mfa <email>`, the same argv prefix and the same `POLY_APP_IMAGE`/`POLY_POSTGRES_IMAGE` pins as `user invite`, and returns the app's exit code unchanged: 0 reset, 2 no such user, 1 anything else (including more than one user matching, 21000).
4. `REFUSED` keeps the other four: `membership remove-owner`, `entity set-founder`, `secrets rotate`, `secrets init`. The unknown-command message becomes `refused: unknown cli command; available: user invite, user reset-mfa`; `HELP` names both.

## R2 — the owner's notice

1. Where and by whom: a new outbox kind `second_step_reset`, written by `app.reset_second_step` (owner `poly_govern`, which already holds INSERT and UPDATE on `app.mail_outbox` with policies). In the reset's transaction, after the deletes: UPDATE the `method_removed` row that `app.sync_second_step` wrote for this user in this transaction (`tx = pg_current_xact_id()`) to `kind = 'second_step_reset'`, keeping its `methods` and `at`; when there is no such row (the user had no verified method), INSERT one with `methods: []`. Result: exactly one outbox row per reset, never a separate "you removed a method" mail, whose text would wrongly tell the owner they did it.
2. In the transaction, deliberately: a reset that cannot queue its notice does not happen (fail closed). "The mail cannot be sent" means delivery, which is out of the transaction by construction: the worker claims the row later, and a failed send leaves the row unsent with `attempts` and `last_status` and retries as every notice does. The reset is committed by then.
3. What the operator sees: on exit 0 the app prints `second step reset; the user must enrol again; a notice to the account's address is queued`. The CLI does not wait for delivery; a failed send shows in the worker's `mail.failed` log line like any notice. The identity check of seceng's procedure, not the mail, is what authorises the reset.
4. Template `secondStepResetMail({ methods, at })` in `packages/mail/src/templates.ts`. Subject: `The second step on your polycarpic account was reset by your operator`. Text: `Your operator reset the second step for signing in to your polycarpic account on {utc(at)}{removed list, when non-empty}. You were signed out everywhere, and you will set up a new second step the next time you sign in.\n\nIf you did not ask your operator for this, tell them now.` The worker's `render` gains the case; an unknown kind still throws.
5. Migration `0026` (hand-written, 0025's pattern, ends on `poly_owner`): the generated DROP/ADD of `mail_outbox_kind_check` with `second_step_reset` added (schema `packages/db/src/schema/second-step.ts` and the snapshot to match), and `CREATE OR REPLACE FUNCTION app.reset_second_step(text)` as `poly_govern`, the body of 0016 plus R2.1. CREATE OR REPLACE keeps the owner and the ACL, so the migration grants nothing to `poly_operator` or anyone else; any `GRANT CREATE ON SCHEMA app TO poly_govern` it needs is revoked again in the same file. No grant change, as the criterion requires.

## R3 — tests qa writes first (★ = shown red on the fault before the build)

`tests/infra/ops/test_cli.py`
- ★ `reset-mfa` with a valid email on a running, pinned box runs exactly the R1.3 argv with both image pins, and returns the app's 0, 2 and 1 each unchanged (three cases).
- ★ Each of the four still-refused verbs exits 2 with `refused: cli <verb> is not enabled in polycarpic-ops: it needs its own security review first`; `reset-mfa` no longer gives that line.
- Each pre-check, for `reset-mfa`, asserts its exact message and code and that nothing was run: bad email (2), extra word or any flag (2, unknown-command message naming both verbs), `web` or `postgres` not running (1), an image not pinned (1), no saved render (1). Positive case: the valid run above.
- `--staging` targets `polycarpic-staging`.

`tests/db/second-step-reset.test.ts` (in DB_AREAS `auth` already)
- ★ A reset of a user with a TOTP and a passkey leaves exactly one outbox row for that user from that transaction: kind `second_step_reset`, `to_address` the user's email, `methods` both, and no `method_removed` row.
- ★ A reset of a user with no verified method also leaves one `second_step_reset` row, `methods: []`.
- ★ A refused reset (no such user, P0002; two users matching, 21000) leaves no outbox row and changes nothing (positive pair: the two cases above).
- ★ `poly_operator`'s grants are a pinned literal: its table, column, routine, schema and role-membership privileges read from the catalog equal the set read on main before this loop (qa captures it there and pins it).
- A user's own method removal still queues `method_removed` (the UPDATE is confined to the reset).

`tests/db/worker-mail-jobs.test.ts` (in DB_AREAS `auth` already) and `packages/mail/src/mail.test.ts`
- ★ After a committed reset, a drain with a failing fake mailer leaves the reset in place (no factors, no sessions), the row unsent with `attempts = 1` and the status recorded; a second drain with a working mailer sends the R2.4 subject to the user's address and marks it sent.
- The template renders with and without methods; no token, link or secret appears in it.

In `tests/db/second-step-reset.test.ts`, the `runUserResetMfa` case: exit 0 prints the R2.3 line.

## R4 — paths (paste into `cairn set <ID> paths=...`)

- POLY-171c (qa-engineer): `process/cairn/issues/POLY-171c.md,tests/infra/ops/test_cli.py,tests/infra/ops/fixtures/**,tests/db/second-step-reset.test.ts,tests/db/worker-mail-jobs.test.ts,packages/mail/src/mail.test.ts`
- POLY-171d (devops-engineer): `process/cairn/issues/POLY-171d.md,infra/ops/commands/cli.py,docs/INFRA/**`
- POLY-171e (backend-lead): `process/cairn/issues/POLY-171e.md,packages/db/migrations/0026_*.sql,packages/db/migrations/meta/**,packages/db/src/schema/second-step.ts,packages/mail/src/templates.ts,packages/mail/src/index.ts,apps/worker/src/jobs/mail.ts,apps/worker/src/cli/user-reset-mfa.ts`

No builder needs `layers.json`, eslint config, `package.json`, `infra/ci/changes.mjs` or `tests/ci/**`: no new file is imported across a layer, no new tests/db file is added (the reset suite is already in the `auth` area), and every changed path is already routed by `changes.mjs`. A builder who finds otherwise stops and reports; the path is added to their issue, not worked around.

## R5 — docs

- INFRA §7.5 (devops-engineer, POLY-171d): `user reset-mfa` gets its own row (what it does, the identity check as seceng reviewed it, the R2.3 line, exit codes); the refused row lists the four.
- SECURITY (seceng, POLY-171f): the operator reset and its notice where §4.1 and the notices list describe them; the identity-check procedure as reviewed.
- ARCH (architect, POLY-171b, at the verdict): §3.1c's notice list gains the reset notice; the operator-reset sentence of the second-step invariants names the notice and that it is queued in the reset's transaction.
- Current state only in all three: no version runs, no change notes, no development status.
