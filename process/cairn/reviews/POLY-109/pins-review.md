# POLY-109 — pins changed in the build: do they still guard what they did?

Read at 0854fb05 against the merge base 66309df. Reading only; nothing was run. One line per pin: as was / now / still guards.

## A. Pins §13 predicted, changed

| Pin | As was | Now | Still guards |
|---|---|---|---|
| `apps/worker/src/jobs/jobs.test.ts` (intervals) | exact job → interval map, five jobs | the same map plus `ledger.verify` at 7 × 86 400 000 ms | yes: the map is still exact, so a missing or wrong interval fails |
| `apps/worker/src/jobs/jobs.test.ts` (drain) | the drain's kinds, no chain kind | adds a `ledger_chain_break` row: one mail to the owner, entity named, number shown, no arm call | yes: new coverage; existing drain cases unchanged |
| `packages/db/sql/definers.json` | the exact definer allowlist | plus `chain_entry` and `journal_line_chain_guard` (poly_journal, no EXECUTE) and `verify_targets` and `verify_chain(p_entity uuid)` (poly_verify, EXECUTE poly_worker only) | yes: the gap check still runs both ways (an unlisted definer and a listed function the catalog lacks both fail) |
| `infra/postgres/gate-check.sql` (definers) | exact owner/grantee rows | the same four rows added | yes |
| `infra/postgres/gate-check.sql` (membership) | poly_migrator holds exactly the owner and seven definer-owner roles | exactly eight, with `poly_verify` | yes: still an exact array |
| `tests/db/posting-gates-db.test.ts` | the import gates refuse a wrong amount | plus: a refused entry leaves no chain row and does not move the head; the good entry adds one link | yes: existing cases unchanged; the new case has its positive control |
| `tests/infra/backup/ledger-check.test.ts` | `20 ledger triggers armed` in both texts | `56` in both | yes: still an exact count, matching the schema-qualified `LEDGER_TRIGGERS` |
| `tests/infra/backup/drill.test.ts` (happy run) | DR12 SKIP, exit 3 `DRILL INCOMPLETE: not checked: DR12` | DR12 PASS on both instances with an exact counts-only line; exit 0 `DRILL PASSED` | yes, stronger: a pass now needs the verifier to run |
| `drill.test.ts` (tripwire tests) | an empty `journal_chain` makes DR12 FAIL ("verifier not in this drill") | removed; replaced by real breaks: hash_mismatch and head_mismatch with the exact ASCII line, a dump-only break, a restored `verify_chain` that always says ok, an unreadable copy, the verifier file missing | yes: the tripwire guarded "a chain exists but nothing checks it"; the new cases check it, and the always-ok case pins that DR12 runs repo SQL, not the restored function |
| `drill.test.ts` (F8 for DR12) | a SKIP while `journal_chain` exists is a failure | unchanged in intent, with the chain now real | yes |
| `tests/infra/backup/global-setup.ts` | source fault: append-only disabled plus an empty `journal_chain` | append-only disabled plus two real chain breaks (seed-A entry 2 reworded, seed-B head replaced), undone in `finally`, with every trigger re-armed `ENABLE ALWAYS` | yes |
| `tests/infra/backup/ledger-seed.ts` | the purge end state deletes lines, entries, counter, accounts | deletes `journal_chain` first, as ARCH §3.4 orders; `chainFault` helper | yes |
| `tests/infra/baseline.ts`, `env-wiring.test.ts`, the compose fixtures, `gen_compose.py` | exact `env_file` lists per service | the worker's list gains `<project>-alert.env`; other services unchanged | yes: lists still exact |
| `tests/infra/lint.test.ts` (ENV_FAIL / ENV_PASS) | exact-list fail rows; the object-form pass row | five new fail rows (missing, `required: false`, the other project's file, on auth, on web); the pass row carries the alert file | yes: the pass row still tests the object form without `required` |
| `tests/infra/ops/test_status.py` | the RED count is 9; when `roles.sql` is unusable, only the slots query runs | RED count 11 (one ledger line per project); slots or ledger query allowed | yes: it still refuses any revokes query; the loosening is exactly the new item, which does not read `roles.sql` |
| `test_status.py` (`GREEN_PROD`) | six OK items | plus `LEDGER_OK` | yes |
| `tests/infra/provision/box.ts` (`HOST_ARGS`) | the edge flags | plus `--alert-email` | yes: H19 still fails without the edge flags; H10 needs the new one |
| `test_provision.py`, `test_deploy_guard.py`, `host.test.ts`, `tests/config/check-config.test.ts` | the existing cases | additions only (alert file written root-owned, non-address refused, `not_set` and `invalid` texts) | yes |
| `tests/ci/db-areas.test.ts` | the tenancy area's file list | plus `ledger-chain` | yes |
| `packages/ledger/src/index.test.ts` | exact exports | plus `head` | yes |

## B. The four pins §13 did not predict

| Pin | As was | Now | Still guards |
|---|---|---|---|
| `packages/config/src/loader.test.ts` | the release fixture gives auth and worker the Resend key and `MAIL_FROM` | it also gives the worker `OPERATOR_ALERT_EMAIL`; no assertion changed | yes: "good config loads" is unchanged; the missing and invalid cases live in `tests/config/check-config.test.ts` (`not_set`, `invalid`) |
| `packages/config/src/log.test.ts` | the declared log fields, exact; the no-free-text filter | plus `live`, `ok`, `broken`, `unreadable`; filter unchanged | yes: the schema types them as bounded integers (0–1 000 000), so none can carry text |
| `packages/config/src/log-seceng.test.ts` | one schema-valid sample per key | plus an integer sample for each new key | yes |
| `tests/layers/mail-137.test.ts` | `jobs.ts` importable only from `purge.ts` and `mail.ts`; seven reserved definer names confined to it | plus `ledger-verify.ts`; plus `verify_targets` and `verify_chain` | yes: still exact lists |

## C. Pins that should have changed and did not (finding)

Unchanged since 66309df, each reads a count or a list that `poly_verify`, `journal_chain` or 0042's worker grants change. By reading, these should be **red** in the container runs:

| Pin | Reads | Should be | Expected |
|---|---|---|---|
| `tests/db/pgtap/01_roles.sql` | 13 poly_* roles besides backup; the NOLOGIN list of eight; poly_migrator holds exactly the owner plus seven | 14; nine with `poly_verify`; plus eight | red ×3 |
| `tests/db/pgtap/03_role_hygiene.sql:30` | 14 poly_* roles | 15 | red |
| `tests/db/pgtap/04_tenancy.sql:68` | 35 `BEFORE TRUNCATE` refuse triggers | 36 (`journal_chain_91_no_truncate`) | red |
| `tests/db/second-step-reset.test.ts` R9 and A8, through `helpers/grants.ts` `BASE_GRANTS` | poly_worker's exact privileges | plus `poly_worker routine app.verify_targets() [EXECUTE]` and `app.verify_chain(uuid) [EXECUTE]` | red: R9's diff shows two additions; A8's filter does not exclude them |

Coverage gap, not red: `03_role_hygiene.sql` lists the C-10 definer-owner roles by name (owns no relation; no schema CREATE) and `01_roles.sql` names them in its membership regex. `poly_verify` is in none of these. `ledger-chain-grants.test.ts` pins its CREATE and membership through the snapshot. Nothing pins that `poly_verify` owns no relation. Fix: add `poly_verify` to each list in the same commit as the counts.
