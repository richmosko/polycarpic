# POLY-171 ruling — operator reset of a second step

Seam: the ops verb hands one email to the app's existing `runUserResetMfa`; the owner's notice is one row in `app.mail_outbox`, written by `app.reset_second_step` inside the reset's own transaction and delivered later by the worker's existing `mail.drain`. seceng's conditions (`process/cairn/reviews/POLY-171/seceng-conditions.md`) are part of this ruling; where a condition adds a check, an argument or a test, it binds as if written here.

## R1 — the verb (`infra/ops/commands/cli.py`)

1. Shape: `polycarpic-ops cli [--staging] user reset-mfa <email>`. Exactly three words after `cli`; no other flag (`--bootstrap` or anything else → the unknown-command refusal).
2. Checked before anything runs, in this order, reusing `user invite`'s code paths (one shared helper, not a copy): the refused list, the word count, the email (the same length, ASCII and `EMAIL` checks), `web` and `postgres` running, both images pinned by digest, the saved compose render. Each refusal keeps its current message and code (2 for a usage refusal or a bad email, 1 for a box state).
3. Runs `docker compose … --profile operator run --rm -T --pull never --no-deps operator user reset-mfa <email>`, the same argv prefix and the same `POLY_APP_IMAGE`/`POLY_POSTGRES_IMAGE` pins as `user invite`, and returns the app's exit code unchanged: 0 reset, 2 no such user, 1 anything else (including more than one user matching, 21000).
4. `REFUSED` keeps the other four: `membership remove-owner`, `entity set-founder`, `secrets rotate`, `secrets init`. The unknown-command message becomes `refused: unknown cli command; available: user invite, user reset-mfa`; `HELP` names both.

## R2 — the owner's notice

1. Where and by whom: a new outbox kind `second_step_reset`, written by `app.reset_second_step` (owner `poly_govern`, which already holds INSERT and UPDATE on `app.mail_outbox`, with policies). The definer's locking SELECT reads `u.id, u.email` (seceng A3). After the deletes, in the same transaction: UPDATE the `method_removed` row that `app.sync_second_step` wrote for this user in this transaction (`user_id = v_user AND kind = 'method_removed' AND tx = pg_current_xact_id()`) to `kind = 'second_step_reset'`, `to_address = v_email`, `payload = {at}`; when no row was updated (no verified method, seceng A2), INSERT that row. Exactly one outbox row per reset (seceng A1). The audit rows `app.sync_second_step` writes stay untouched (seceng A5): only the outbox row is rewritten. A user's own removal is untouched because the UPDATE runs only inside the reset.
2. In the transaction, deliberately: a reset that cannot queue its notice does not happen (fail closed). Delivery is out of the transaction by construction: the worker claims the row later, a failed send leaves it unsent with `attempts` and `last_status` and retries as every notice does, and the reset is already committed (seceng A4).
3. What the operator sees: the success line of seceng A7, and nothing about delivery. A failed send shows as the worker's existing failure handling, like any notice. The identity check (seceng §4), not the mail, is what authorises a reset.
4. The mail: `secondStepResetMail({ at })` in `packages/mail/src/templates.ts`, with seceng M1 to M3 as its content and limits. It uses no method list. The worker's `render` gains the case; an unknown kind still throws (M4).
5. Migration `0026` (hand-written, following 0025's pattern, ends on `poly_owner`): the generated DROP/ADD of `mail_outbox_kind_check` with `second_step_reset` added (`packages/db/src/schema/second-step.ts` and the snapshot to match), and `CREATE OR REPLACE FUNCTION app.reset_second_step(text)` as `poly_govern`, the body of 0016 plus R2.1. Every refusal stays as it is (seceng A6). CREATE OR REPLACE keeps the owner and the ACL. Any `GRANT CREATE ON SCHEMA app TO poly_govern` the file needs is revoked again in the same file. No grant changes (seceng A8).
6. `infra/postgres/gate-check.sql`: `app.reset_second_step(text)` joins `body_chk` with the needle `mail_outbox`, and joins the definer pins (owner `poly_govern`, SECURITY DEFINER, EXECUTE by `poly_operator` only) if it is not already pinned there (seceng A9).

## R3 — tests qa writes first

Every `[red]` item of seceng §2 (W1, W2, A1, A2, A4, A8) is committed and shown red before the build. The rest of seceng §2 (W3 to W6, A3, A5 to A7, A9, M1 to M4) is tested too, in the same commit. Refusals assert the exact stderr line and the exit code, and each guard has its positive case. Placement:
- `tests/infra/ops/test_cli.py`: W1 to W6. Each wrapper refusal asserts `refused:` and that nothing was run; `--staging` targets `polycarpic-staging`.
- `tests/db/second-step-reset.test.ts`: A1 to A3 and A5 to A8. A8 covers the three roles' table, column, routine, schema and membership privileges, as a literal captured on 6de0f7c0 and shown red by a planted grant. Refused resets (P0002, 21000) leave no outbox row. The `runUserResetMfa` case prints A7's line and no address.
- `tests/db/worker-mail-jobs.test.ts`: A4. A failing fake mailer leaves the reset committed and the row unsent with `attempts = 1` and the status. A second drain with a working mailer sends seceng M1's subject to the stored address and marks the row sent.
- `packages/mail/src/mail.test.ts`: M2 to M4. The exact body, no `http` and no `{`.
- `tests/db/auth-method-hold.test.ts`: case R3.10.7 "one method_removed row per transaction" no longer goes through the operator reset, because R2.1 rewrites that row. It keeps the property it guards by removing two of the user's passkeys in one transaction, as `poly_auth` under the user's marker. The TOTP stays, so the last-method guard is not the subject. It expects one `method_removed` row with methods `passkey, passkey`. Its red-if is unchanged. The reset's own one-row rule is A1, in `second-step-reset.test.ts`.
- `tests/db/gate-check.test.ts`: A9. The gate fails on a `reset_second_step` body without `mail_outbox` and passes on the built one.

## R4 — paths (paste into `cairn set <ID> paths=...`)

- POLY-171c (qa-engineer): `process/cairn/issues/POLY-171c.md,tests/infra/ops/test_cli.py,tests/infra/ops/fixtures/**,tests/db/second-step-reset.test.ts,tests/db/worker-mail-jobs.test.ts,tests/db/gate-check.test.ts,tests/db/auth-method-hold.test.ts,tests/db/helpers/**,packages/mail/src/mail.test.ts`
- POLY-171d (devops-engineer): `process/cairn/issues/POLY-171d.md,infra/ops/commands/cli.py,docs/INFRA/**`
- POLY-171e (backend-lead): `process/cairn/issues/POLY-171e.md,packages/db/migrations/0026_*.sql,packages/db/migrations/meta/**,packages/db/src/schema/second-step.ts,packages/mail/src/templates.ts,packages/mail/src/index.ts,apps/worker/src/jobs/mail.ts,apps/worker/src/cli/user-reset-mfa.ts,infra/postgres/gate-check.sql`

No builder needs `layers.json`, the eslint config, `package.json`, `infra/ci/changes.mjs` or `tests/ci/**`. No file is imported across a layer, no new tests/db file is added (every suite above is already in a DB_AREAS area), and `changes.mjs` already routes every changed path. A builder who finds otherwise stops and reports, and the path is added to their issue rather than worked around.

## R5 — docs

- INFRA §7.5 (devops-engineer, POLY-171d): seceng §4's text as given. The refused row lists the four, and the table says which exit-2 line is the wrapper's and which is the app's (seceng W5).
- SECURITY (seceng, POLY-171f): the operator reset, its notice and the procedure where §4.1 and the notices list describe them.
- ARCH (architect, POLY-171b, at the verdict): §3.1c's notice list gains the reset notice; the operator-reset sentence names the notice, queued in the reset's transaction.
- All three state the current design only: no version runs, no change notes, no development status.

## For the Principal (via the lead)

seceng P1 and P2 stand as seceng wrote them. The architect concurs with both recommendations. This loop builds neither stronger option, and nothing in R1 to R4 forecloses them.
