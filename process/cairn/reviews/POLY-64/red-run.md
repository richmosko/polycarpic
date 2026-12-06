# POLY-64c red run

Each area is recorded when its red commit lands. "Red" names the reason; a test red for any other reason is a defect in the test.

## Seam (6a0559b1)
`packages/import/tests/types/seam.test.ts`: 2 red. Reason: `@poly/db/schedule`, `src/{hash,fake,ingest,link,adapter}.ts` do not exist; `withSystem` takes three arguments; `Binding` has no `purpose`.

## Existing-test moves (3fe01451)
`tests/db/pgtap/04_tenancy.sql` (:38, :84-85) and `tests/db/tenancy.test.ts:426`: red against the current database (poly_worker still holds owner_count, visible_entities and the five tables' SELECT). Not run in a container yet (needs the slot).

## (a) packages/secrets purpose, K5
Run: `pnpm --dir packages/secrets exec vitest run`: 13 failed, 185 passed.
- `src/aad.test.ts` 8 red: golden is 107 bytes with leading 0x02 and the purpose first (golden computed outside the implementation); five purpose refusals (`''`, `Credential`, `grant`, `X`, `job_grant `) and a missing purpose each expect `BindingInvalid` text `the credential binding is invalid: purpose`. They fail because `encodeAad` has no purpose check and writes 0x01.
- `src/opener.test.ts` 3 red: the K5 swap (credential blob refused under the grant purpose and the reverse, each opens under its own); the `job_grant` case in "each AAD field alone"; `purpose: 'X'` in the invalid-binding loop.
- `src/seal.test.ts` 1 red: `purpose: 'X'` refused with no HPKE call.
- `tests/types/surface.test.ts` 1 red: `Binding` has no `purpose`, so the literal is rejected and the `@ts-expect-error` for a missing purpose is unused.
Green and unchanged: kat, keyring, import-effects, structure, surface, module-graph.

## (b) thin slice: tests/db/import-tables.test.ts (27 tests)
Run: `pnpm exec vitest run -c tests/db/vitest.config.ts tests/db/import-tables.test.ts`: the suite fails in `beforeAll` (`42P01 relation "public.provider_connection" does not exist`), so all 27 tests are skipped. Red because 0037 does not exist. The assertions themselves are unproven until the tables exist; they are checked against the build at the thin-slice green, and a wrong test is fixed by qa.

## Unit reds, no database
- `packages/db/src/with-system-grant.test.ts`: 9 red of 9 (K9). Reason: `withSystem` has the three-argument signature, so a 32-byte grant lands in the `fn` slot (`fn is not a function`) and no refusal exists. The 7 refusal cases assert TypeError text `withSystem: a job grant is required` and that no query was sent.
- `marked-of.test.ts` and `rollback-failure.test.ts`: edited by one argument each (the grant). They stay green on the old signature and on the new one, because their assertions do not read the grant; that is arity only, no assertion weakened.
- (c) `packages/import/src/hash.test.ts` and `fake.test.ts`: both suites red on `Cannot find module './hash.ts'` and `'./fake.ts'`. hash goldens (7 vectors) were computed by a standalone script over K25's stated encoding and compared to the file by a script. ingest and link behaviour (inserted/duplicate counts, grant zeroing) need a database and are pinned in tests/db (import-poll, import-link), not as unit tests with a stubbed transaction.
## (f) layers fixtures
`pnpm exec vitest run tests/layers/lint.test.ts --exclude '.claude/**'`: 11 red of 394. Red: 36-reserved-literal/fail-mint-job-grant-in-{worker,web,context} (`mint_job_grant` is not a reserved literal yet: RC4); 38-db-schedule/fail-job-schedule-literal-in-{the-poll,jobs-ts}; 38-db-schedule/fail-{other-worker-job,jobs-index,tenancy,web}-imports-it and fail-worker-main-dynamic (no `@poly/db/schedule` confinement yet); 38-db-schedule/pass-import-poll-imports-it (the subpath is not allowed for the worker yet). Green today and required to stay green: pass-mint-job-grant-in-link, pass-job-schedule-literal-in-schedule-ts.

## (e) tests/db/import-link.test.ts (PATCH half)
Not run in a container (no slot yet; the file seeds a connection and accounts through the 0037 tables, so it is red on the missing tables the same way the slice is, and then on the missing route). Written and type-checked only. The POST half and the refusal statuses for viewer, non-member, unknown ids and a cross-entity custodial account are held for the ruling's texts (listed at the foot of the file).

## (d) apps/worker/src/jobs/import-poll.test.ts
`pnpm --dir apps/worker exec vitest run src/jobs/import-poll.test.ts`: 12 red of 12. Reason: `buildJobs` returns no job named `import_poll` (`expected undefined to be defined`; every run case then fails on `undefined.run`). The stubs stand for the schedule read, withSystem, the opener and ingest; the db run of the same poll is tests/db/import-poll.test.ts (written after the slice is green).

## RC10 and the POST half (e)
- `packages/config/src/credential-public-key.test.ts`: 2 red of 7 (`pnpm --dir packages/config exec vitest run src/credential-public-key.test.ts`). Red: the registry row does not exist (`expected undefined to be defined`) and web refuses the good file as an unregistered name. The other 5 pass today because an unregistered name is refused everywhere: they are regression pins that stay green once the row is `['web']`, and the web positive is what isolates them.
- `apps/web/src/lib/server/recipient.test.ts`: red on `Cannot find module './recipient.ts'`. The function name `parseRecipient` and its result shape are qa's pin (RC10 names the file and the reasons only).
- `tests/db/import-link-post.test.ts`: not run in a container; red on the missing tables then the missing route. ASSUMPTION flagged to the lead: web reads CREDENTIAL_PUBLIC_KEY_FILE through @poly/config at module load, so each key state sets the variable and loads a fresh web-api helper.
- `tests/db/helpers/web-api.ts` gains the two routes. `infra/ci/changes.mjs`: `packages/secrets` joins the tenancy paths and the db filter (the link test imports `@poly/secrets/open`); tests/ci green (1316 of 1317; the one failure, pre-pr-gitleaks, passes alone).

## (b) proper: enter-job, grants, policies, pgTAP 14, matrix, moves (commits 279ca3be, e7479f60, f4f8e3c0, then this tip)
- Not run in a container: they need migration 0038 (four-argument enter_job, job_grant, scope columns, worker policies). Written against the ruling, conditions and RC1 to RC13; red on the missing function and tables once run. Type-checked by reading only (no tsc config for tests/).
- `tests/db/import-enter-job.test.ts`, `import-grants.test.ts`, `import-policies.test.ts`, `tests/db/pgtap/14_import.sql` (K34, shown red on three planted policies inside the file), helpers `tests/db/helpers/job.ts`.
- Matrix: read-raw-payload (payload table), upload-csv-ofx, link-connection probes; `fresh` probe flag (a step-up session) added to the harness; unlink-connection and relink-token wait on app.unlink_connection / app.relink_connection (K16). tenancy.test.ts seeds one connection, account, batch, raw row and payload in E.
- Existing tests moved: 07_identity_marker :70 and the marker-reader list (job_entity_id, job_connection_id join, twenty-five), 01_roles :110, helpers/marker.ts (grant arg), identity-marker.test.ts and wrappers.test.ts (import_poll, real entity/connection/grant), plus tests/db/auth-new-user-step.test.ts:193-202 (withSystem there; NOT in the ruling list, found by grep).
- Open for the red run: tests/db/import-poll.test.ts (db-level poll), rate-limit.test.ts pin, K19 deletion-stamp clause, whether tx_identity.job_entity_id has an FK (the identity-marker/wrappers fixtures create E first either way).

## Web bundle scan (C-30, seceng b9278883): tests/ci/audit-exemption.test.ts
- Real-build case: red on `control: the server output holds seal()`s own text` (the web build does not import @poly/secrets yet, so the control marker is absent; the open-path and client checks pass vacuously until it does).
- Shown red on a plant: the new case `the open-path scan fails when a server file imports @poly/secrets/open` builds a copy with that import; the open-path texts appear in build/server and the control is true (1 passed, 24 s). Remove the import and the real-build case is the guard.

## import-poll db test and rate-limit pin
- `apps/web/src/lib/server/rate-limit.test.ts`: 1 red of 8 (LimitedAction lacks link and map; the bucket case passes at runtime on any string, so the type is read from source).
- `tests/db/import-poll.test.ts`: not run in a container (needs 0038 and the built ingest); written against ruling section 3 and K25/K26. Assumes: one payload row per raw row, imported rows are drafts, ingest(tx, opener, target, range) returns {inserted, duplicate, batchId}.

## Correction (qa-64): pgTAP 07 did not execute in the earlier run
- My earlier note that 07_identity_marker was green was wrong: an apostrophe in my added R8 comment left a string literal open, psql stopped at :145, and the file ran none of its assertions. The runner (tests/db/pgtap.test.ts) did fail it (`expect(r.err).toBe("")`), so it was red, not green; I misreported it. Fixed in dc064643.
- Guard added in tests/db/pgtap.test.ts: a file whose source calls finish() must print `1..N`, and N must equal the ok and not-ok lines printed, so a script that stops early without an stderr line cannot pass on the lines it did print. Files without finish() (08, 09, 10, 11, 12) keep the existing checks (stderr empty, no not ok, at least one ok).

- Seam: the two schedule negatives (ScheduleRow has no linkedByUserId, no grantHash) are not re-homed at type level: db/schedule is confined to import-poll.ts, and a relative-path import to get round that rule is what it forbids. The runtime pins are tests/db/import-enter-job.test.ts (job_schedule returns exactly the seven columns) and apps/worker/src/jobs/import-poll.test.ts (no grant_hash in the logged text).
- pgTAP on origin 7010e74c plus these commits: 15 files, 751 ok and 14 not ok; the 14 are 02 (2), 04 (1), 07 (1, row 10), 10 (1), 11 (8), each tied to a row of temp/poly-64-moving-tests-2.md.

## Addendum 1 item 7: the 404 narrowing (tests/db/import-fault-500.test.ts, helpers/web-log.ts, web-api.ts catch)
- Red on origin d60deda9 build: link fault (poly_authz INSERT on app.job_grant revoked, has_table_privilege shown false first) answers 404 not_found where 500 is ruled; map fault (poly_app UPDATE (tracked) revoked, has_column_privilege shown false) answers 404 where 500 is ruled. Both fail at the status assertion, after the fault-fired check.
- Not yet exercised on a green build: the one-web.error-line key check, the grant/hash log scan (positive control planted, grant recorded through a wrapper on node:crypto randomBytes), the viewer/unknown-entity/foreign-custodial twins.
- Harness: web-api.ts now answers a thrown route error through the real handleError (Kit does this; handle alone did not), and web-log.ts captures the real logger output via vi.mock of createLogger in the test file.
- After the second-batch pins (627ed6d3): pgTAP 15 files, 766 ok, 0 not ok; full tests/db 101 files, 2868 passed, 1 skipped.
- Bundle scan after the .map filter (aaad3c86): the planted-import case (a server file importing @poly/secrets/open) still shows the scan red, and the real-build case is green; tests/ci/audit-exemption.test.ts 9 of 9 on a fresh web build. The planted case runs through the same filter, so this is its re-show.

## Item 7 amendment: the logger lifts a SQLSTATE from cause; the worker line (security-review.md @ 3dd4959d)
- packages/config/src/log.test.ts, new describe "a SQLSTATE is lifted from cause": on origin f4a813d2 the three lift cases are red (wrapper with a 42501 cause; depth 3 lifted; positive control 23505); the negatives (4 deep, ECONNREFUSED, plain-object cause, rejected own code, cycle, throwing getters) pass today as guards against a lift that is too wide, and are the ones to watch once the builder lifts.
- tests/db/import-fault-500.test.ts: expectLifted (own code undefined, cause code 42501, err exactly {type:"Error", code:"42501"}, no dropped), via helpers/web-api.ts lastThrown(). Run against origin: pending the slot.
- tests/db/import-poll.test.ts: the real importPoll with the real logger on a grant revoked between the schedule read and the entry; one import_poll.target line, err {type, code 42501}, no dropped, no error_name/sqlstate, no grant or hash (planted control). Run against origin: pending the slot. The unit test apps/worker/src/jobs/import-poll.test.ts "K11: what the poll logs" asserts the old errFields output through a stub logger; the build that deletes errFields changes it.
- Run on origin d248d0e9 + these commits: import-fault-500 both cases stop at the status (404 where 500 is ruled), after the fault-fired checks. import-poll new case: the fault-fired checks pass (direct refusal 42501; grant revoked inside the opener; failed >= 1), then stops at "exactly one import_poll.target line for the target": the real lines carry only job and entity_id with dropped:3, so connection_id (not in log.schema.json), error_name and sqlstate are all dropped; the planted-grant control is later in the test and was not reached. FINDING: log.schema.json has no connection_id field, so the ruled line (job, entity_id, connection_id, err) needs the schema to declare it.
- apps/worker import-poll.test.ts "K11: what the poll logs" rewritten to err: e (red on errFields: the keys are error_name, sqlstate).

## connection_id in the closed log schema (security-review.md @ 78d2b95e)
- Two pins moved add-only (log.test.ts key list, log-seceng.test.ts parity sample) and now fail on today schema (they pass once the builder adds the field); new connection_id cases: the lower-case uuid positive control is red, the three drops (canary, upper-case, suffix) pass today and guard the pattern and maxLength; the worker line key list is exact in tests/db/import-poll.test.ts (red at the earlier stop).

## B1, B2 and criterion 1 (security-review.md @ 0721b030; architect advisory 3cd36de8)
- B1 (import-enter-job.test.ts, 11 mint cases) and B2 (import-policies.test.ts, 42501 + message) ran green on the build (79 passed with import-poll); no refusal was red, so none is a builder defect. The fault each catches is the check named in its title, removed from app.mint_job_grant (0038:246-276) or app.refuse_posted_raw.
- Criterion 1 join test (import-poll.test.ts): green on the build; shown red once with a planted wrong mapping (superuser UPDATE of the first account to the second's custodial account before the join): "the first account's rows resolve to its custodial account: expected false to be true". Plant reverted.
- tests/ci audit-exemption: the planted-import case now rides on the server-only build (no extra web build); its assertion is the same (open-path markers found in the server output, seal() control true). tests/ci whole, three runs: the gitleaks "leading v" test took 5110 ms (fail), 5376 ms (fail), 4677 ms (pass); 5000 ms is its timeout.

## K34: entity_type_select is not an exception (architect finding, lead 2026-12)
- tests/db/pgtap/14_import.sql: the NOT IN list drops entity_type_select (tx_identity_own is the only exception). Green on the build (the policy is TO poly_app, RC11). Shown red by a planted ALTER POLICY entity_type_select ... TO poly_worker: the pin reports entity_type:entity_type_select; back on poly_app it is green again. pgTAP whole: 15 files, 769 ok, 0 not ok (14: 8 -> 11).
