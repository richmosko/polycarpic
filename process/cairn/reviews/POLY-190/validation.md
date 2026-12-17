# POLY-190 validation (qa-engineer)

**Sha:** f477b7923. **CI:** run 50009344887 (workflow_dispatch on f477b7923): every job green except `backup (4)`, killed at its 15-minute cap with drill-dr4 silent for 9 minutes (cause under diagnosis by devops-engineer; C1 stays open, and neither test nor fixture is changed until the cause is known). Every other e2e, db and unit job passed, so every row below except C1 cites this run. Local runs on this Mac are below, each with its sha. `tests/infra/backup` (every full drill, DR4 and the ledger-check drill cases) runs in CI only: the backup container stack does not run on this Mac.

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
| C12 tombstone during verify; status line | apps/worker/src/jobs/ledger-verify.test.ts (S12 `gone`); tests/infra/ops/test_status.py (10_ledger lines) | parent; test_status 66/66 locally. The built line "none verified yet (all under 8d old)" binds (the lead's ruling: the status screen cuts at 56 characters; the ruling text is corrected by the architect) |
| C13 @poly/mail importers | tests/layers/mail-importers.test.ts | plant (mail added to web's allow) |
| C14 replacement needs its reversal | tests/db/replacement-needs-reversal.test.ts (every source refused 23514 with its own text; the reversed twin admitted) | hand plant, below |
| C15 backup job time, DR12 dependency | ruling §0 (met before this loop); guard: no backup shard past 7 m 30 s, read from the CI run | CI |

## Ruling §1 case (b): tested at the function level

An empty ledger is proved by `ledger_check` on a real migrated clone with entities, accounts and counters and zero journal entries (drill-ledger-check case (b), both instance lines PASS, "0 entries, 0 lines", "newest entry none"), not by a full drill. A full-drill case would need one more nightly backup in tests/infra/backup's global-setup, at about 33 s per drill, plus the backup itself. That it is the same proof: DR4's restore_point reads no ledger table, and drill-restore-point shows a planted copy that does read one as red, so the drill's DR4 result cannot depend on the ledger being empty.

## The parent red and the plants

On the pre-build lib (3a216ebf4's infra/), all 27 cases of the first drill-ledger-check were red, but for one shared cause: that lib's ledger_check still took L5's `<T>` and printed no DR9 line. So C2, C3 and C4 are each also shown red by one plant on the built lib (the "each criterion shown red by one plant" block). Each plant changes one text in a copy of restore-lib.sh and throws if the text is absent.

## Hand plants (never committed, run on f477b7923's tree)

- **C14, R1 removed.** An untracked copy of replacement-needs-reversal.test.ts whose clone's `app.check_manual_entry` is 0055's latest body with R1's condition made `false AND …` (the copy throws if the R1 text is absent). Command: `pnpm exec vitest run -c tests/db/vitest.config.ts --exclude '.claude/**' tests/db/zz-qa-plant-r1.test.ts`. Result: manual, opening and adjustment red, first error: expected `/^journal entry [0-9a-f-]{36} replaces an entry that is not reversed$/`, received "journal entry … has fewer than two lines" (a later check answered, so R1 alone gave the ruled text); import stays green (repoint_import_drafts). Copy deleted; the real file 7/7.
- **C9 on the page, parent_inactive branch removed** from `makeActive` in apps/web/src/lib/accounts/CategoriesView.svelte. Command: `pnpm --filter @poly/web exec playwright test tests/e2e/accounts.spec.ts -g "POLY-190.*C9"`. Result: red, first error: expected substring "Not made active", received "Not changed.Not changed. Something went wrong on our side. Try again." File restored with `git checkout`.

## Browser cases (apps/web/tests/e2e/accounts.spec.ts, "POLY-190: a hidden character, and making active under an inactive parent")

C8: Add with U+200B (built from its code point) shows the hidden-character text and adds no row. C9: a second tab of the same session makes the parent inactive; Make active in the first tab gets the database's refusal, "Not made active" with the race text, the row stays inactive, and the reopened menu has Make active off with "The account above it is inactive. Make that one active first." 2/2 green locally; run in full by the PR's CI.

## Local runs (this Mac, the container slot granted each time)

| Run | Sha | Result |
|---|---|---|
| gate-check, pgtap, sign-in-controls-pins, reserved-names, chart-copy | 16b58c96a | 446/446 |
| export-caps (C5-clean holder release) + drill-ledger-check | f477b7923 | 29/29 |
| drill-ledger-check alone | f477b7923 | 22/22 in 11.05 s |
| tests/ci db-areas, db-harness, db-filter-imports | f477b7923 | 146/146 |
| tests/infra/ops test_status.py | f477b7923 | 66/66 |

## Suite time added

drill-ledger-check: 11 s in the db project (it was 37.6 s, then 28 s, before its cases ran concurrently). Full-drill cases in tests/infra/backup: drill-dr4's four cases, about 33 s each (CI only). 

Run 50009344887, against each job's 15-minute cap:

| Job | Shard times |
|---|---|
| backup 1 to 5 | 7:40, 7:12, 6:09, killed at 15:00, 6:29 |
| db 1 to 3 | 6:05, 8:02, 6:35 |

The heartbeat fixture costs 11 to 12 s of a 168 to 232 s backup setup. Backup shard 1 (7:40) is over the ruling's 7 m 30 s guard (ruling §0, C15).

**C1 closed by run 50014414929 on 8707aa4dd:** backup (4) passed 36/36, drill-dr4 (a) 24.8 s, (c) 23.9 s, (d) 22.6 s, (e) 23.1 s. The run 50009344887 hang did not recur: each case now stops at 270 s, past the harness's 240 s run limit (d89ad634e), and (c) proves the planted set was chosen by the fake's download log. Backup (4) took 8:27 there, also over the 7 m 30 s guard.

**C15, the lead's decision: met.** The 7:30 guard was passed on slow runners: backup (4)'s 8:27 includes a 265 s setup against about 100 s in the run the ruling measured. The tests take their usual time, the heartbeat fixture adds 11 to 12 s, and every job is inside its 15-minute cap. The run 50009344887 hang (drill-dr4 silent for 9 minutes) stays recorded as **unexplained**: it did not recur once the harness limited each run to 240 s, and no log named its cause.

## Verdict

**Validate: pass** on 8707aa4dd (CI run 50014414929, backup (4)) with run 50009344887 on f477b7923 for every other job. C1 to C15 are each proved by the tests named above, every test shown red for its own reason (parent sha, plant in the test, or a hand plant recorded here). Open, not blocking: the unexplained hang above.

## What only CI runs

tests/infra/backup in full (drill-dr4 (a), (c), (d), (e); drill, drill-dr9, drill-sc7, ledger-check, ledger-read). On (d), if CI shows a commit after the base in set A's WAL, (d) gets its own WAL; part 5 is not loosened.
