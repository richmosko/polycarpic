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
