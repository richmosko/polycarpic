# POLY-109 — pins changed in the build: do they still guard what they did?

Read at 16737fbc against the merge base 66309df. Reading only; nothing was run. One line per pin: as was / now / still guards.

**Verdict: every changed pin still guards what it did, and the build matches the ruling and addenda 1–6.** I found no departure (section E).

## A. Pins §13 predicted

| Pin | As was | Now | Still guards |
|---|---|---|---|
| `apps/worker/src/jobs/jobs.test.ts` (intervals) | exact job → interval map | plus `ledger.verify` at 7 × 86 400 000 ms | yes: the map is still exact |
| `jobs.test.ts` (drain) | no chain kind | a `ledger_chain_break` row sends one mail to the owner, naming the entity and the number | yes: new coverage |
| `packages/db/sql/definers.json` | the exact definer allowlist | plus `chain_entry`, `journal_line_chain_guard` (poly_journal, no EXECUTE), `verify_targets`, `verify_chain` (poly_verify, EXECUTE poly_worker only) | yes: the gap check still runs both ways |
| `infra/postgres/gate-check.sql` | exact definer rows; migrator holds the owner and seven | the same four definer rows added; eight, with `poly_verify` | yes: exact arrays |
| `tests/db/gate-check-membership.test.ts` | one mutant per membership | plus: migrator loses `poly_verify`; worker made a member of `poly_verify` | yes, stronger: the verifier's reach is pinned, not only its verdict |
| `tests/db/pgtap/01_roles.sql` | 13 roles; NOLOGIN eight; migrator holds owner + 7; definer regex and lists of seven; default ACL on 8 | 14; nine; owner + 8; `verify` in the regex and every list; default ACL on 9 | yes: exact, `poly_verify` in every list (section C of the first read, closed) |
| `tests/db/pgtap/03_role_hygiene.sql` | 14 roles; seven C-10 roles own no relation | 15; eight, with `poly_verify` | yes (closes the gap I raised) |
| `tests/db/pgtap/04_tenancy.sql` | 35 TRUNCATE refuse triggers | 36 (`journal_chain_91_no_truncate`) | yes |
| `tests/db/pgtap/11_poly_app_grants.sql` | poly_app's exact table and column grants | plus `journal_chain SELECT` | yes: exact lists; SELECT only, as §2 item 1 rules |
| `tests/db/pgtap/15_ledger_chain.sql` (new) | — | columns, no defaults, `entry_id` PK, `(entity_id, journal_number)` unique, FORCE RLS, owner, head NOT NULL, five triggers ENABLE ALWAYS, `_50_chain` deferred, no backfill residue (H7) | new; it pins addendum 6(a) and H3/H7/H8 at the catalog |
| `tests/db/ledger-append-only.test.ts` | TRUNCATE refused on four tables; purge counts and grants over four tables | `journal_chain` added to each; the purge deletes the chain first | yes: the exact count arrays gain a fifth column |
| `tests/db/ledger-migration.test.ts` | the 0036 REVOKE mutant runs to head | it stops at 0041, because 0042 grants and revokes the same entity columns and would hide the fault | yes: the mutant still meets the migration it tests; without `through` it would pass vacuously |
| `tests/db/ledger-numbering.test.ts` | definer → table map | plus `chain_entry: ['journal_entry']` | yes |
| `tests/db/matrix.test.ts` | the active-row list | plus `journal-chain-read` | yes |
| `tests/db/posting-schema.test.ts` | poly_journal's exact policies and grants | plus `journal_chain` insert/select policies; counter `UPDATE(head_hash, head_number, last_number)` | yes: exact, matching §2 items 1–2 |
| `tests/db/posting-gates-db.test.ts` | the import gates refuse | plus: a refused entry leaves no chain row and no head move | yes |
| `tests/db/ledger-chain.test.ts` (6(a) case) | — | a second row for one entry is refused by `journal_chain_pkey`; a taken number by `journal_chain_entity_number_key`; both 23505, with a positive case | new; it asserts SQLSTATE and the name, as 6(a) rules |
| `tests/db/ledger-chain-verify.test.ts` (status fixture) | live entities without a founder | with a founder (`entity_founder_tombstone_check`) | yes: fixture only |
| `tests/infra/backup/ledger-check.test.ts` | `20 ledger triggers armed` | `56` | yes |
| `tests/infra/backup/drill.test.ts` | DR12 SKIP, exit 3; the tripwire on an empty `journal_chain` | DR12 PASS on both instances; real breaks with the exact ASCII line; dump-only break; always-ok restored `verify_chain`; unreadable copy; verifier file missing; F8 kept | yes, stronger: a pass needs the repo verifier to run |
| `tests/infra/backup/global-setup.ts` | append-only off plus an empty chain table | append-only off plus two real breaks, undone and re-armed in `finally` | yes |
| `tests/infra/baseline.ts`, `env-wiring.test.ts`, compose fixtures, `gen_compose.py` | exact `env_file` lists | worker gains `<project>-alert.env` | yes: lists still exact |
| `tests/infra/lint.test.ts` | exact-list fail rows; object-form pass row | five new fail rows; pass row carries the alert file | yes |
| `tests/infra/ops/test_status.py` | 9 RED; slots query only when `roles.sql` is unusable | 11 RED; slots or ledger query; `GREEN_PROD` plus `LEDGER_OK` | yes: still refuses any revokes query |
| `tests/infra/provision/box.ts`, `host.test.ts`, `test_provision.py`, `test_deploy_guard.py`, `tests/config/check-config.test.ts` | existing cases | additions only (`--alert-email`, alert files root-owned, the other env files byte for byte, `not_set` and `invalid`) | yes |
| `tests/ci/db-areas.test.ts`, `packages/ledger/src/index.test.ts` | exact lists | plus `ledger-chain`; plus `head` | yes |

## B. Pins §13 did not predict

| Pin | As was | Now | Still guards |
|---|---|---|---|
| `packages/config/src/loader.test.ts` | release fixture: Resend key and `MAIL_FROM` | the worker also gets `OPERATOR_ALERT_EMAIL`; no assertion changed | yes: the missing and invalid cases are in `check-config.test.ts` |
| `packages/config/src/log.test.ts` | exact log fields; no-free-text filter | plus `live`, `ok`, `broken`, `unreadable`; filter unchanged | yes: bounded integers in the schema |
| `packages/config/src/log-seceng.test.ts` | one sample per key | plus the four | yes |
| `tests/layers/mail-137.test.ts` | `jobs.ts` importers; seven reserved names | plus `ledger-verify.ts`; plus `verify_targets`, `verify_chain` | yes: exact |
| `tests/db/pgtap/07_identity_marker.sql` | plpgsql USAGE held by exactly the eight owner roles | nine, with `poly_verify` | yes: exact; its two definers are plpgsql |
| `tests/db/second-step-reset.test.ts` with `helpers/grants.ts` `CHAIN_GRANTS` | the snapshot moves by earlier loops' ruled entries | also by worker EXECUTE on `verify_targets()` and `verify_chain(uuid)`, exactly those two | yes: R9 is still exact and A8 still sees a planted grant; matches §5.3 |
| `packages/tenancy/permission-matrix.json` `journal-chain-read` | no row; reverse coverage failed | the row | yes: action, table, cells, probe and note match addendum 6(b) word for word |
| `tests/db/ledger-matrix.test.ts` | two probes | plus `journal-chain-read`, after one seeded posting | yes: an allowed select now has a row to see, so the probe cannot pass on an empty table |
| `tests/db/tenancy.test.ts` | E held no entry | one posted entry; no assertion changed | yes: fixture only |

## C. Gaps from the first read — closed

`01_roles`, `03_role_hygiene:30`, `04_tenancy:68` and `second-step-reset` R9/A8 are edited at 5c86f816 and 78bf3c7e. `poly_verify` is now in every named definer-owner list, including "owns no relation".

## D. Backup fixtures (16737fbc)

| Pin | As was | Now | Still guards |
|---|---|---|---|
| `tests/infra/backup/ledger-seed.ts` `chainFault` | fixed tables | takes the tables; disables, then re-arms `ENABLE ALWAYS`, every trigger the catalog shows armed | yes: a new trigger cannot be left off by a hand list; L4's exact count of 56 still catches one that stays disarmed |
| `ledger-check.test.ts` (15 fixture reds) | 14 hand-listed triggers re-armed; gap fixtures deleted entries only; the tombstone counter lacked head columns | `chainFault`; chain rows deleted first; the counter plant carries the head | yes: expected texts unchanged |
| `ledger-read.test.ts` D2 | six triggers re-armed by name | `chainFault` | yes: expected text unchanged |
| `drill.test.ts` (dump-only break) | `DRILL FAILED: DR12` | `DRILL FAILED: DR12, DR7` | yes: the expectation was wrong. Deleting a chain row in one restore also changes DR7's row counts, and that is a correct second finding |

## E. Build against the ruling and addenda 1–6

Checked at 16737fbc:
- **6(a):** `entry_id uuid PRIMARY KEY` (Postgres names it `journal_chain_pkey`, which the test asserts); `journal_chain_entity_number_key UNIQUE (entity_id, journal_number)`; the old unique key is gone; pgTAP 02 is not touched.
- **6(b):** the row is word for word.
- **Addendum 4:** `verify-v1.sql` reports `number_gap` at `place`, the first missing number.
- **Addendum 5 and 3(c):** `10_ledger.py` carries the six forms in the ruled priority, with the stale form `%d/%d not verified in %dd (oldest %s)`.
- **Addendum 2:** DR12's FAIL line is `<inst>: <k> of <n> entities break (<code> x<count>, …)`, sorted under `LC_ALL=C` (byte order) and joined by `, `. The worker alone lists `<project>-alert.env`, required.
- **3(a):** `GRANT SELECT (id, email) ON public."user" TO poly_verify`, read only through an owner-membership join.

No departure found.
