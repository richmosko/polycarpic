# POLY-108 red run (qa-engineer, 108f)

## (d) U5 lint: `tests/layers/journal-sql.test.ts`
Run: `npx vitest run tests/layers/journal-sql.test.ts --exclude '.claude/**'` on c7635d98 + this file: 14 failed, 10 passed.
- Red, for the right reason (rule `poly/journal-sql-in-ledger` is not registered, so no report): the 13 refused cases (sql tag, plain, template, concatenated, `"journal_entry"`, `entity_journal_counter`, tenancy, worker, 2 x `.svelte`, `.mjs`, `.js`, `.cjs`) and the plugin/`layers.json` pin.
- Green today, by design: the 9 allowed cases (positive cases; they only mean something once the rule exists) and the "rule off" mutant row (it holds once the rule reports; with the rule absent it is trivially true).
- Wording gaps (rule id asserted only, no message): the rule's message text is not ruled. A column such as `journal_entry_id` and a `-- comment` inside a template are asserted as not reported.

## (b) ledger unit: `packages/ledger/src/custodial.test.ts`
Red: the import of `./custodial.ts` fails (module absent), 0 tests collected.
Gaps not asserted: the label text of a type group; `Totals.net` when there is no card.

## (a) db slice 1: `tests/db/custodial-tables.test.ts` (27), `custodial-seed.test.ts` (13)
Run: `npx vitest run -c tests/db/vitest.config.ts <both files> --exclude '.claude/**'` on the tip with this commit: 40 failed, 0 passed (a worktree needs `pnpm install` first, or the migrate step cannot find `@poly/config`).
Every failure is the absence of the build, none a harness fault:
- 42P01 `relation "public.custodial_account" does not exist`: every table, grant, RLS, mask, delete and truncate case (27 in the tables file, via psql or poly_app).
- 42703 `column ... nature_class does not exist` (the entity-nature index, the asset check, and the chart reads) and chart count 0 instead of 15 (created entity, fixture entities, replica-mode entity, sign-up Person).
- 42883 `function app.seed_chart() does not exist` (the direct-call case expects 42501; the definer pins read empty sets).
Two harness faults found and fixed on the first run (entity inserts as superuser need `tax_classification` and `founding_owner_user_id`); the rerun reds are the ones above.
Texts that are Postgres's own, not ruled: 23505 for `ledger_account_entity_nature_key` (`duplicate key value violates unique constraint "ledger_account_entity_nature_key"`) and 23514 for `ledger_account_nature_asset_check` (`new row for relation "ledger_account" violates check constraint "ledger_account_nature_asset_check"`); both follow from the ruled names.

## (a2) db slices 2 to 4 and the API, on origin's tip (no build): `npx vitest run -c tests/db/vitest.config.ts <files> --exclude '.claude/**'`
Seven files with `ledger-append-only`: 146 failed, 41 passed, 16 skipped. Every failure is the build's absence; none is a harness fault.
- `custodial-ledger` (22): 21 red: 42P01 `custodial_account` missing, 42703 `nature_class` / `tax_tag` missing, `parentNo` finds no seeded `11` (no seed). The 1 pass, "UPDATE stays exactly (name, parent_id)", is true today and guards the grant against widening.
- `custodial-backfill` (10): 1 red and 9 skipped: the setup step fails `the chain has 0035 and 0036` (no migrations), so no planted-clash case runs. They run when the migrations exist.
- `custodial-service` (40): 33 red, `L.createCustodialAccount is not a function` (and `createOtherAsset`, `natureTotals`, `LedgerRefused`); 7 skipped (the summary block's setup).
- `custodial-api` (49): 48 red: `Cannot find module .../custodial-accounts/+server.ts` (18), no page load (3), the rest the same module. The pass, "GET no session is 401", is the existing hooks gate answering before any route: a positive control, not a build test.
- `custodial-seed`, `custodial-tables`: 13 of 13 and 27 of 27 red, as in (a) (the 26/27 and 9/13 on backend's build are its own run).
- `apps/web/src/lib/api/custodial-contract.test.ts` (4): 4 red (no registry entry, no `openapi.json` path).
- `tests/db/pgtap.test.ts`: `04_tenancy.sql` test 18 (refuse_truncate 26) and `11_poly_app_grants.sql` red; 54 of 56 other files pass.
- `ledger-append-only.test.ts`: the three moved assertions are red (`[2,1,1,2]` received, `[2,1,1,17]` wanted); every other case in the file passes.

## (e) e2e: `apps/web/tests/e2e/custodial-accounts.spec.ts`
Written, not run: it needs the running server (`serve.ts` seeds `cus-owner`, `cus-viewer` and three entities). It is red by construction until the page loader exists: today the page draws none of the drawn figures. The lead runs it with the build; wording is DESIGN's, found by role and text (no test ids).

## Existing tests moved (ruling 9.2, seceng's table), for the build review
- `tests/db/ledger-append-only.test.ts`: lines 192, 193, 200, 259 (`rows(A)` at 192 and `rows(B)` at 193, 200, 259): `[2, 1, 1, 2]` to `[2, 1, 1, 17]`. The table names the `rows(B)` lines; `rows(A)` at 192 is the same shape on the other scratch entity, made through the same seed.
- `tests/db/pgtap/04_tenancy.sql:68`: 25 to 26, title gains the POLY-108 clause.
- `tests/db/pgtap/11_poly_app_grants.sql`: `want_tbl` +`public.custodial_account SELECT`; `want_col` +9 (3 ledger_account INSERT, 5 custodial_account INSERT, 1 custodial_account UPDATE name); the `role_table_grants` array +`public.custodial_account`; and the exclusion list of the `role_column_grants` check +`public.custodial_account` (that check lists tables holding column grants beyond table-level ones; a table-level SELECT shows there too, as for `entity` and `ledger_account`). The last is one more than the table names: seceng to tick.
- `tests/ci/db-areas.test.ts` and `infra/ci/changes.mjs`: the `tenancy` area gains `custodial-tables, -seed, -ledger, -backfill, -service, -api`.
Not touched (seceng rules each in "Build run 1"): pgtap 02 C-13, sign-in-controls-pins, ledger-numbering, matrix reverse coverage, ledger-migration R11 mutant.

## Build run 2 (qa, origin c53073f4 for the full run; 37ea5fe1 for the reruns)
The full `tests/db` run (93 files, 2,657 tests) spanned a two-hour Mac sleep, so its 44 failing files were rerun alone on 37ea5fe1 (the 42 that are not web-server files): 38 of 42 files pass.
- **Web-server files** (`web-server`, `-start`, `-limits`) and `ops-hardening` S-7(b): `apps/web/build/handler.js is missing`. No web build in this worktree; not build results. Not rerun.
- **Backfill: the 9 cases now RUN and pass** (clash `P0001` with n = 1 and n = 2, tombstoned clash, `1000`, backfill equals trigger, M1 cleanup). The 0036 cleanup mutants in `ledger-migration` (4) and the R11 block through 0034 (2) pass: 12 of 12.
- **Untouched and green:** `sign-in-controls-pins` (43), `matrix`, `ledger-matrix`, pgtap 11 and its canaries, pgtap 02 and 04 (`pgtap.test.ts` passes), `ledger-numbering` (19), `ledger-append-only` (42, all four lines at 17).
- **Test defects of mine, found and fixed:**
  - `custodial-backfill` "30 in total" counted the "After" entity another case adds (45): it now counts the two backfilled entities (30) and asserts no other entity but "After" holds a row.
  - `custodial-service` `subs()` read psql's `""` for a null nature: mapped to null.
  - `custodial-api` log capture was vacuous: `vi.mock('@poly/config/log')` did not intercept the route's import, so the "no canary in logs" checks passed on an empty capture. Now mocked by file path as `auth-service-main` does, and the canary case first creates an account and asserts the capture holds a line.
  - A literal U+202E in `custodial-api.test.ts` (check-bidi): written as the escape.
  - `tests/ci/db-filter-imports` `tenancy`: the area's paths gain `apps/web/src/routes/custodial-accounts/` (custodial-api runs the page load); `infra/ci/changes.mjs`.
  - `custodial-contract.test.ts` `deref` rebuilt arrays as objects (frontend's catch): arrays kept, with a case on the helper itself.
- **Build defect, to backend-108:** `custodial-service`, 8 red and 7 skipped (the summary block's setup). Every one is a second sub-account under the same parent: `INSERT ... number '11-001'` fails `23505 ledger_account_entity_id_number_key` (so O7, "next after the highest existing suffix", is not met; `createOtherAsset` makes `1-001` twice the same way; the first create under each parent passes). In `nextChildNumber` (`packages/ledger/src/custodial.ts`) the likely cause (unproven) is `substring(a.number from ${n})` with an untyped parameter: Postgres reads it as the POSIX-pattern form, which returns null, so `top` is null and the next is always `001`. An `::int` on the parameter, or `split_part`, would be the fix. Cases: second checking, checking+savings, " bank y ", user-edited sibling, no-mask sibling, the two-connection create, `subAccountFor` by a viewer, `createOtherAsset`.
- **Other suites:** `packages/ledger` unit (rollUp), `tests/layers`, `tests/ci`, `apps/web/src/lib/api`: all pass except `check-bidi`, red on frontend's `apps/web/src/lib/custodial/schemas.test.ts:37` (literal U+202E and U+2066: write the escapes). `pre-pr-gitleaks` failed once under load and passes alone (16/16).
- **Route and page:** `custodial-api` (49) and the contract cases pass on the real route.

## Build run 3 (qa, origin 43caba17): the custodial db files
`tests/db/custodial-{tables,seed,ledger,backfill,service,api}.test.ts`: 6 of 6 files, 161 of 161 tests pass, none skipped. `custodial-service` is 40 of 40 (backend's `$n::int` numbering fix; my two defects: V seated as a viewer, and the empty-entity case creates its entity outside the session, so the summary cases and the empty-entity case now run). The full gate run comes after the build reviews.

## E2E reds judged (qa, origin 4209d590)
- **custodial-accounts.spec.ts:58 (owner, viewer): my defect.** The pattern built from `−$1,204.00` left the `$` as a regex anchor, so it could never match. Both figures now go through `rx()`, which escapes them. Shown red on a wrong figure (net `$223,440.76`: 2 failed) and green on the right one; with `sign-in-passkey.spec.ts` run alone, 21 of 21 pass.
- **sign-in-passkey.spec.ts:43 (internal): not this branch; an order dependency between two specs.** `client-address.spec.ts` F7 signs in with the seeded `pkint` credential, so the server's counter for it rises above 0; the internal case later loads the same credential into a fresh virtual authenticator with `signCount: 0` (`passkey-fixtures.ts:78`) and the server refuses a counter that goes down ("That passkey wasn't accepted"). F7 then the internal case with `--workers=1` fails every time (1 passed, 1 failed). Full run on this tip: 273 passed, 1 failed, 3 not run behind it. This branch changes none of the two specs, `passkey-fixtures.ts` or `packages/auth` (its `tests/e2e` diff against main is the custodial spec, its fixtures and a `serve.ts` block). The fix belongs to the e2e owner: F7 takes its own seeded passkey, or the internal case does. Not edited by me.
