# POLY-198 review

Risk script: `high`, surfaces tenancy, migrations, ledger, gate, and a path under `docs/SECURITY/`. Two reviewers, each a `Plan` agent started with `model: "fable"`, neither shown the other's answer. The security reviewer was briefed only from `.claude/skills/security-read/assets/security-brief.md`. Neither ran a test.

## Reviewed shas

- general: `2bb79105c`
- security: `2bb79105c`
- blocking open: none

## General reviewer

Three reads: `0bdd5dfd4..779a67dbb`, `..9d28d0bd3`, `..2bb79105c`.

| Finding | Outcome |
|---|---|
| BLOCKING. A viewer received every member's user id from the members route and the `/entities` page data | Fixed in `9d28d0bd3`: the members read nulls the id on every row but the caller's own unless the caller is a manager or owner; tested in `tests/db/entities-api.test.ts`; planted |
| NOTE. Stale comments in `gl/register.ts` and `posting/src/selected.ts` | Fixed |
| NOTE. The S3 test asserted a row count on the viewer's entity | Fixed: exact rows |
| NOTE. No locked-viewer test of the members read | Fixed: `tests/db/per-entity-lock.test.ts` checks a locked viewer, manager and owner |
| NOTE. The e2e address check is a pattern on three handles | Left; on POLY-304 |
| NOTE. The id rule on the read with no entity had no test | Fixed in `52b5b312a`: one statement serves both callers, so the route's test and plant cover both |
| NOTE. `UngroupDialog.svelte:71` and `CorrectImportDialog.svelte:60` keep an unreachable `'a manager'` | Left; on POLY-304 |
| NOTE. The viewer ungroup spec checks the name in the page data only; the `(?!a manager)` pattern passes on a former member | Left; on POLY-304. The name itself is held by `tests/db/posting-list.test.ts`, shown red by the plant "Posted: every poster reads as former" |

## Security reviewer

Three reads of the same ranges, against SECURITY 1.83.0. C-15, C-01, C-95 and C-96 found kept; no accepted risk touched; no new grant, policy or definer.

| Finding | Outcome |
|---|---|
| BLOCKING. SECURITY C-92 still said a viewer reads the correction trail with the actor hidden | Fixed in `9d28d0bd3` |
| NOTE. A viewer got co-members' user ids; the ruling's "no user id" covered the poster readers only | Fixed with the general reviewer's blocking finding |
| NOTE. Stale D54 comment | Fixed |
| NOTE. Migration 0069 holds CREATE on schema `app` for `poly_authz` between two statements, as 0029 does | Nothing owed: same form as the earlier definer migrations |
| NOTE. The page-data branch of the id rule had no test | Fixed in `52b5b312a` |
| NOTE. C-15 did not name the nulled id or its test | Fixed in `52b5b312a` |
| NOTE. "The poster is named" in two specs passes when any owner or manager name is in the page data | Left; on POLY-304. Hiding the name is the safe side |

## Not checked by either reviewer

No test was run by a reviewer. Unread: `migrate.ts`, the migration snapshot JSON, `openapi.json`, the Svelte handling of a null id beyond the diff, the condition behind `skipIf(gate.skip)` on the lock test, ARCH wording beyond the changed words.

## Author's notes

- Order: the members tests were committed red first (`7d30785c5`). The three poster readers' tests were rewritten after the reader code, not before.
- Four viewer e2e tests in specs not run locally still asserted the earlier rule; CI showed them on `779a67dbb` and they were rewritten in `2bb79105c`.
- A `step_up_required` refusal turned one unrelated test red three times across local runs (`entities-api`, `connections-list-route`), a different test each time, each green when run again. Cause not found.
- Planted faults: 11 of 11 caught on `52b5b312a` (`plants.json`).
