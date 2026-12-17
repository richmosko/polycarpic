# POLY-190 validation (qa-engineer)

**Sha:** f477b7923. **CI:** run 50009344887 (workflow_dispatch on f477b7923), pending at the time of writing; its result is the validate run of record. Local runs on this Mac are below, each with its sha. `tests/infra/backup` (every full drill, DR4 and the ledger-check drill cases) runs in CI only: the backup container stack does not run on this Mac.

## Criteria and their proving tests

"Red" says how each test was shown to fail for its own reason: **parent** = red on the pre-build sha; **plant** = red on a weakened copy of the built code, inside the test itself; **CI** = shown in CI only.

| Criterion | Proving tests | Red shown |
|---|---|---|
| C1 restore point, L5 gone | tests/infra/backup/drill-dr4.test.ts (a) quiet ledger, (c) T 11 min after the last WAL, (d) WAL after the base missing (part 5), (e) a middle segment missing (part 8); drill.test.ts DR4 line; drill-dr9.test.ts and ledger-check.test.ts (L5 removed; 400-day-old entry passes); tests/db/drill-restore-point.test.ts (restore_point reads no ledger table, a planted copy that reads one is red); tests/db/drill-ledger-check.test.ts case (b) | parent (drill-restore-point), plant (case (b) reading), CI (drill cases) |
| C2 tombstone covers journal_line, accounts as information | drill-ledger-check C2 cases | parent, and plant: L3T without journal_line passes the line-only tombstone |
| C3 unlisted trigger reported | drill-ledger-check C3 cases (two scopes, sorted; out-of-scope not reported; one migration fewer skips; no migrations and malformed L4X unreadable) | parent, and plant: the unlisted part removed passes a planted trigger |
| C4 tagged reads fail as their sub-check | drill-ledger-check C4: ten tags in four T2 runs, three T3 malformed L4T answers, T4 L0E/L0J/L0I with stderr; the tag list check; tests/infra/backup/ledger-read.test.ts | parent, and plant: L3C untagged is never picked |
| C5 tests/infra/backup typed and linted | `pnpm lint` (eslint and `tsc -p tests/infra/backup`); ci.yml backup job's two steps | lint and tsc clean locally on f477b7923 |
| C6 poly_app timeouts, bounded lock wait | tests/db/role-timeouts.test.ts, busy-routes.test.ts, tests/layers/busy-routes.test.ts, pgtap/06 (operator settings), export-caps.test.ts (lock holder released inside its own database) | parent |
| C7 imported lines in the account's currency | tests/db/line-currency.test.ts, replaced-definers.test.ts | parent |
| C8 invisible characters in account names | tests/db/account-name-invisible.test.ts (422 bad_name; ZWNJ/ZWJ allowed; stored rows counted); reserved-names.test.ts (bad_name answered before reserved_name) | parent |
| C9 reactivation under an inactive parent | tests/db/account-reactivate.test.ts, account-inactive-race.test.ts; chart-copy.test.ts Addendum 8 (the pre-0063 state planted as a restored row) | parent |
| C10 gate-check: guard triggers present and ALWAYS, one list | tests/db/gate-trigger-list.test.ts, drill-trigger-list.test.ts, gate-check.test.ts (list bound), gate-check-role-setting, pgtap/12 (sign-in triggers at A) | parent |
| C11 RLS policies and guard messages pinned | tests/db/rls-policy-pin.test.ts (with helpers/rls-policies.json), guard-messages-pin.test.ts | plant (RLS off on journal_line, a new table, a weakened message) |
| C12 tombstone during verify; status line | apps/worker/src/jobs/ledger-verify.test.ts (S12 `gone`); tests/infra/ops/test_status.py (10_ledger lines) | parent; test_status 66/66 locally. The built line reads "none verified yet (all under 8d old)"; ruling §5 C12(b) wrote "(each under 8 days old)". The test pins the built text: the architect's verdict says which binds |
| C13 @poly/mail importers | tests/layers/mail-importers.test.ts | plant (mail added to web's allow) |
| C14 replacement needs its reversal | tests/db/replacement-needs-reversal.test.ts (every source refused 23514 with its own text; the reversed twin admitted) | **open:** the file's header names an R1-removed demo, but no case runs it yet |
| C15 backup job time, DR12 dependency | ruling §0 (met before this loop); guard: no backup shard past 7 m 30 s, read from the CI run | CI |

## Ruling §1 case (b): tested at the function level

An empty ledger is proved by `ledger_check` on a real migrated clone with entities, accounts and counters and zero journal entries (drill-ledger-check case (b), both instance lines PASS, "0 entries, 0 lines", "newest entry none"), not by a full drill. A full-drill case would need one more nightly backup in tests/infra/backup's global-setup, at about 33 s per drill, plus the backup itself. That it is the same proof: DR4's restore_point reads no ledger table, and drill-restore-point shows a planted copy that does read one as red, so the drill's DR4 result cannot depend on the ledger being empty.

## The parent red and the plants

On the pre-build lib (3a216ebf4's infra/), all 27 cases of the first drill-ledger-check were red, but for one shared cause: that lib's ledger_check still took L5's `<T>` and printed no DR9 line. So C2, C3 and C4 are each also shown red by one plant on the built lib (the "each criterion shown red by one plant" block). Each plant changes one text in a copy of restore-lib.sh and throws if the text is absent.

## Local runs (this Mac, the container slot granted each time)

| Run | Sha | Result |
|---|---|---|
| gate-check, pgtap, sign-in-controls-pins, reserved-names, chart-copy | 16b58c96a | 446/446 |
| export-caps (C5-clean holder release) + drill-ledger-check | f477b7923 | 29/29 |
| drill-ledger-check alone | f477b7923 | 22/22 in 11.05 s |
| tests/ci db-areas, db-harness, db-filter-imports | f477b7923 | 146/146 |
| tests/infra/ops test_status.py | f477b7923 | 66/66 |

## Suite time added

drill-ledger-check: 11 s in the db project (it was 37.6 s, then 28 s, before its cases ran concurrently). Full-drill cases in tests/infra/backup: drill-dr4's four cases, about 33 s each (CI only). The shard times against the 15-minute cap and the ruling's 7 m 30 s guard are read from run 50009344887.

## What only CI runs

tests/infra/backup in full (drill-dr4 (a), (c), (d), (e); drill, drill-dr9, drill-sc7, ledger-check, ledger-read). On (d), if CI shows a commit after the base in set A's WAL, (d) gets its own WAL; part 5 is not loosened.
