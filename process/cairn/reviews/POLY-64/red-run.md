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
