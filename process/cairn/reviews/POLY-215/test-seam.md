# POLY-215 test seam (qa, POLY-215d)

Against ruling.md @ 4292edf9 and seceng-conditions.md @ f48c8a16. Names here are what the tests import or pin; a builder who needs another name tells the lead before the build, not after.

## New test files

| File | Area (DB_AREAS) | Project | Covers |
|---|---|---|---|
| `tests/db/contra-guard.test.ts` | tenancy | parallel | A1, A10, A11, A12 (R8 part), R2 rewritten, R7, S4, S8 |
| `tests/db/contra-change.test.ts` | tenancy | parallel | A3, A4, A5, A6, A12 (C1 part), C0–C5, S5, S10, `editAccount` |
| `tests/db/contra-audit.test.ts` | tenancy | parallel | A13 / S1, `account.created` payload keys |
| `tests/db/contra-catalog.test.ts` | tenancy | parallel | S2, S7, S8 (`attnotnull`), S12, grants (§9 counts) |
| `tests/db/contra-routes.test.ts` | tenancy | parallel | A2 (read side), A8, A14, S9 route, S11, POST/PATCH bodies, `postableAccounts`/`entryAccounts` |
| `tests/db/contra-race.test.ts` | ops | **SERIAL** (waits on `pg_stat_activity`, as `account-inactive-race`) | A9 / S6 a–c |
| `apps/web/src/lib/journal/contra-sentences.test.ts` | — (web unit) | — | A7: 10 contra cells, 2 contra openings, 10 plain cells |
| `apps/web/tests/e2e/contra.spec.ts` + `contra-fixtures.ts` | — (e2e) | — | the 22 built DESIGN states, A2 in the DOM |

Lists qa edits with them: `infra/ci/changes.mjs` and `tests/ci/db-areas.test.ts` (the six db files above), `tests/db/vitest.config.ts` `SERIAL` and `tests/ci/db-harness.test.ts`'s SERIAL pin (`contra-race`), `apps/web/tests/e2e/serve.ts` (seeds `contra-fixtures.ts`). Standing guards of inventory §3 are edited by qa in the same red sha.

## Names the tests call (from the ruling; listed so nobody renames them)

- `@poly/ledger`: `createAccount(tx, e, { parentId, name, taxTag?, contra? })`; `editAccount(tx, e, accountId, { name, contra })` → resolves void, refuses `LedgerInputError` with `.code` in `contra_has_entries | contra_has_children | contra_parent | not_editable` and the name codes of `renameAccount`; `chartTree` row `contra: boolean`, `contraLock: 'parent' | 'entries' | 'children' | null`, `normalSide`; `postableAccounts` row `contra`, `normalSide`; `entryAccounts` row `contra`; `postOpeningBalance` unchanged in shape.
- Routes: `POST /api/v1/entities/{id}/accounts` body `contra?: boolean`; `PATCH …/accounts/{accountId}` body `{ name, contra }` (strict); log event `account.edited`.
- Database objects: §2 names verbatim (`ledger_account_side_check`, `chart_template_account_side_check`, `app.ledger_account_contra()`, `ledger_account_46_contra`, `ledger_account_50_audit_account_upd`, audit kind `account.contra_changed`).
- Web pure functions, `apps/web/src/lib/journal/model.ts`: ruling Addendum 1 point 3, `SentenceAccount = { normalSide, contra }` as a **required** last argument of `effectSentence`, `openingSentence`, `openingTail`. `normalSide(cls)` and `OPENING_SIDES` are no longer exported (§4; Addendum 2 point 9).

## Rows added by the addenda

- Addendum 1 point 2: `contra.spec.ts` "the Edit item appears where Rename did" (1900 Suspense and the custodial 1100-NNN have no Edit; a category has one).
- Addendum 2 point 5(a), (b): `contra.spec.ts` "Edit account: the toasts and the 422 note". These are Playwright cases with `page.route` mocks, not vitest dialog tests: the web unit harness renders through `svelte/server` only, and the bits-ui `Dialog.Portal` renders nothing there (measured on OpeningDialog). The request count for "nothing changed" is read from the page's requests.
- Addendum 2 point 5(c): `contra-routes.test.ts` (422 `contra_parent` writes nothing); 5(d): `contra-audit.test.ts` (a no-op `editAccount` writes no audit row and no `write_seq` bump).
- Addendum 2 point 6: `contra.spec.ts` "Correct an opening entry from Transactions › Posted".
- Addendum 2 point 9: `contra.spec.ts` opening cases read the two read-only lines (`.cl-row`) in order; same harness reason as above.
- Fixture change after the first e2e red (reason: the addenda's new rows): `contra-fixtures.ts` gains `toasts` (six unused assets), `loan` (a plain liability with an opening), `custodialNumber` (a checking account), and `cchild.number`.

## Test helpers (qa's, `tests/db/helpers/account.ts`)

`Ins` gains `contra?: boolean | null`: omitted → the column is not named; `null` → named as NULL (S8). When `side` is omitted the helper's side is the class side flipped when `contra` is true. `createAccount` passes `contra` through. No helper writes `normal_side` by UPDATE.

## Fixture identities

Each spec its own: db files build their own entities through `entityOfType` / `fedWorld` in their own cloned database. e2e: `contra-fixtures.ts` seeds its own owner `Cora Contra` (`contra-owner@e2e.test`) and viewer (`contra-viewer@e2e.test`), its own Business `Contra Co`, seed file `contra.json`, storage states `tests/e2e/.auth/contra-{owner,viewer}.json`. No other spec reads them; `contra.spec.ts` reads no other spec's books.

## Order

Red sha 1: the six db files, the helper change, the standing-guard edits, DB_AREAS/SERIAL. Red sha 2: the sentence table and the e2e spec with its fixtures. Every db red is red until 0059 exists (most fail at the missing column or object); that is expected and they are pushed anyway.
