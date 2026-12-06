---
kind: review
issue: POLY-64
sub-issue: POLY-64b
author: architect
base: 7f58c05f
---
# POLY-64 architecture build review (architect)

**Verdict: PASS. Every ruled point is built as ruled, and all six acceptance criteria are met. There are no blocking deviations. Four advisories are below; none blocks the merge.**

What I read at 7f58c05f:
- migrations 0037 and 0038;
- `packages/db/src/{context,schedule}.ts`;
- `packages/import/src/*`;
- `packages/secrets/src/{types,aad}.ts`;
- `packages/config/src/{log,registry}.ts` and `log.schema.json`;
- `apps/worker/src/jobs/{import-poll,index}.ts`;
- the two route files, `recipient.ts`, `main.ts`, `schemas.ts` and `rate-limit.ts`;
- the import rows of `layers.json` and `permission-matrix.json`, and `gate-check.sql`.

Test files were read only to check what they cover. No container was run. qa's battery is green at this sha, per the lead.

## Ruled points

| Ruled point | Result | Evidence |
|---|---|---|
| §0 F1, the marker's scope columns, their CHECKs and readers | as ruled | 0037 `tx_identity_job_scope_check`, `_job_connection_check`, `_import_poll_check`; 0038 `app.job_entity_id()` and `app.job_connection_id()`, invoker, EXECUTE `poly_worker` and `poly_authz` (RC5) |
| §0 F2: K14 and RC11 revokes; K35; K36; K34 key | as ruled | 0038 §5: `poly_worker` loses SELECT on entity, membership, notification, audit_event, the nine invitation columns and entity_type, and the six policies are `TO poly_app`. `visible_entities` and `owner_count` revoked. `has_role` adds `job_entity_id() IS NULL OR $1 = job_entity_id()`. Every worker policy's qual calls `job_entity_id()`. `current_user_id` unchanged; no `job_scope` |
| §0 D2, `job_grant` keyed on `connection_id` | as ruled | 0037 `job_grant` PK `connection_id` |
| §0 D3, K19 without the stamp term | as ruled | 0038 `job_targets`: `import_poll` only, `link_health='ok'`, user row exists, manager or owner membership |
| K20, NO ACTION, named FK | as ruled | 0037 `provider_connection_linked_by_user_id_fkey` NO ACTION (RC7) |
| §1.1, the five tables plus `job_grant` | as ruled | columns, CHECKs, composite FKs, `UNIQUE (entity_id, dedup_hash)`, payload a separate table with PK `raw_transaction_id`; tables born FORCE RLS |
| §1.2 `enter_job`, four arguments, order of checks | as ruled | 0038: three-argument form dropped; exact-call text; checks in ruled order; grant checked before `job_targets`; texts as in K's table |
| §1.2 `job_schedule` | as ruled | seven columns in order, exact-call text, K2 list, unrevoked grants, joined to `job_targets` (K3) |
| §1.2 `mint_job_grant` (K33, RC13) | as ruled | kind `'session'`, `xmin` is this transaction, linker is `current_user_id`, manager, input shapes, then `step_up_fresh` (`step_up_required`); `jobs` set inside; EXECUTE `poly_app`; `poly_authz` holds `step_up_fresh` |
| §1.2 web policies (K15, RC1, RC2, RC13) | as ruled | `linked_by_user_id` DEFAULT `current_user_id()` and not in poly_app's INSERT grant; sealed columns not in its SELECT; INSERT check uses `recent_auth_ok()`; payload SELECT manager and up; no UPDATE on `provider_connection` |
| §1.2 worker policies (K13, RC3) | as ruled | `TO poly_worker`, scope plus `has_role(entity_id,'manager')`; `provider_account` INSERT and UPDATE grants leave out `custodial_account_id` and `tracked`; payload scoped through its parent row |
| §1.2 audit and posted-freeze triggers | as ruled | `provider_connection_50_audit` and `provider_account_50_audit` (on a change of the mapping only), ENABLE ALWAYS; `raw_transaction_90_frozen` and `_91_no_truncate` |
| §1.2 matrix | as ruled | probes for read-raw-payload (on `raw_transaction_payload`), upload-csv-ofx, link-connection; unlink and relink gated by `requires` (K16) |
| §2 `packages/secrets`, purpose in the AAD (K5) | as ruled | `Binding.purpose`, format byte `0x02`, `BindingInvalid('purpose')` |
| §3 `packages/import` layering | as ruled | imports `@poly/db` and `@poly/secrets` only (`layers.json` allows exactly those); type-only `Opener`; no `secrets/open` |
| §3 adapter and fake seam | as ruled | `ImportAdapter` as in ARCH §2.3, credential typed `Sealed \| null`; the fake has three fixed accounts, is deterministic, has a twin day for the ordinal, and never calls `use` |
| §3 hash (K25) | as ruled | `hash.ts`: `'v1'`, `provider_account_id`, then the txn id or (date, canonical amount, normalized payee, ordinal); u16 length prefix; no payload input |
| §3 ingest, and item 5 (one payload row per inserted raw row) | as ruled | `ingest.ts`: `ON CONFLICT (entity_id, dedup_hash) DO NOTHING RETURNING id`; inserted counts the RETURNING rows; payload written only for those; batch closed `done` |
| §3 link (K7, RC1) and item 7 | as ruled | no `actorUserId`; `randomBytes(32)`, zeroed in `finally`; `LinkRefused` only on that INSERT's exact RLS text or the entity FK; `MappingTargetNotFound` only on `provider_account_custodial_fk` |
| §4 `withSystem`, `@poly/db/schedule`, `layers.json` | as ruled | `context.ts`: a 32-byte `Uint8Array` or `TypeError('withSystem: a job grant is required')`; `schedule.ts` confined to `import-poll.ts`; reserved literals `job_schedule` → `schedule.ts`, `mint_job_grant` → `link.ts` (RC4) |
| §5 worker job, RC8, K6, item 7 log | as ruled | two openers, grant opener kept in the module; `withSystem` runs inside `use`; failed batch written under the same grant inside the callback; `err: e` logged; every 3 600 000 ms; registered in `jobs/index.ts` |
| §6 routes, RC12, item 7 | as ruled | link: body, limit, early 403, `LinkRefused` → 404, `LinkUnavailable` → 503, else rethrown (500). map: body, limit, non-uuid → 404, `ProviderAccountNotFound` or `MappingTargetNotFound` → 404, else 500. Strict bodies |
| Item 6, `recipient.ts` | as ruled | `parseRecipient` is pure; `recipientState()` calls `loadConfig('web', process.env)` on first use, cached, any throw → `invalid`; `main.ts` writes the start line; registry row as RC10a |
| Item 7, the `errOf` lift | as ruled | `log.ts` `liftedCode`: only when the own code is undefined; follows causes at most 3 levels, only through Errors; reads `cause` and `code` in one `try`; lifts `^[0-9A-Z]{5}$` only |

## Built but covered by no ruling (all accepted)

- **TRUNCATE refused on every import table** (0038 §8): `job_grant`, `provider_connection`, `provider_account`, `import_batch` and `raw_transaction_payload`, ENABLE ALWAYS. This follows ARCH §3.3's append-only posture. The ARCH pass records it.
- **Two extra `raw_transaction` CHECKs:** `amount <> 'NaN'` and `isfinite(posted_date)`. They are sound.
- **`ingest` reads only `tracked` provider accounts.** That is the meaning of `tracked` in ARCH §3.1. The ARCH pass states it.
- **`log.schema.json` gains `connection_id`.** It is needed for K11's poll line, and its pattern is a uuid.
- **The web routes log `info` lines** `connection.linked` and `provider_account.mapped`, with `entity_id` only.
- **`mapAccount` takes an optional fourth argument, `entityId`,** so the route's entity bounds the UPDATE. The seam's three-argument call still compiles.

## Advisories (none blocks the merge)

1. **The credential is always `null` in `ingest`.** `fetchTransactions(null, …)` is called, and `adapterFor` refuses every provider but `fake` (`ingest.ts`). That is correct for this loop. POLY-77 must read `provider_connection`'s sealed columns under the worker's SELECT policy and pass them on. Carry this to POLY-77.
2. **Deleting a connection is refused once it has raw rows.** `raw_transaction_account_fk`, `raw_transaction_batch_fk` and `import_batch_connection_fk` are NO ACTION, while `provider_account` and `job_grant` cascade. POLY-194's unlink must decide what happens to imported rows: keep them and stop the connection, or remove them. Carry this to POLY-194.
3. **ARCH §2.3's hash text names `provider` as the first input.** The build, following ruling §3, uses `'v1'` and `provider_account_id`, which is a per-connection uuid and already scopes the provider. ARCH changes to match in the ARCH pass after green; the build stays.
4. **No single test checks C1's second sentence end to end.** That sentence says that after mapping, the fake's rows resolve to their custodial account. The mapping FK (`import-tables.test.ts` :132) and the poll's rows (`import-poll.test.ts` :57) are each pinned, but no test joins `raw_transaction` → `provider_account` → `custodial_account` after a PATCH. qa may add one assertion. It is not a correctness gap: the join is structural.

## Acceptance criteria (POLY-64.md @ 5930fa06)

| # | Criterion | Result |
|---|---|---|
| C1 | A raw row reaches its custodial account only through provider_account's nullable mapping | met. FKs `raw_transaction_account_fk` → `provider_account`, and `provider_account_custodial_fk` (nullable). Advisory 4 |
| C2 | The worker's import poll is idempotent through `withSystem` | met. `import-poll.ts`; second-run test `import-poll.test.ts` :71 |
| C3 | An opener bound to the connection; the fake opens nothing | met. `createOpener` in the worker only; `ingest` and the adapter take the type-only `Opener`; the fake never calls `use` |
| C4 | Structural de-dup, counted on import_batch | met. `UNIQUE (entity_id, dedup_hash)`, `ON CONFLICT … DO NOTHING`, counts from RETURNING; hash computed by import |
| C5 | Job grants minted at link, hashed, sealed and checked; scope | met. `mint_job_grant`, `enter_job` checks, K13/K34 policies, K14/K35/K36 |
| C6 | C-60's 0-rows half; viewers never read the payload | met. `job_targets`' membership term and the per-statement `has_role`; payload SELECT manager and up |

## After green (architect)

The ARCH pass covers:
- §2.2: the db row's `withSystem(job, target, grant, fn)`;
- §2.3: the hash encoding (advisory 3), the fake, and `tracked`;
- §3.1: the import tables, `job_grant`, the payload table, `CREDENTIAL_PUBLIC_KEY_FILE`, and TRUNCATE refusal;
- §3.3: the marker's scope, the four-argument `enter_job`, `job_schedule`, `mint_job_grant`, K14/K35/K36 and K34;
- §6.3: purpose in the AAD.
