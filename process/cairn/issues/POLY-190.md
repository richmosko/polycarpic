---
id: POLY-190
title: Restore drill and database rules
status: done
milestone: POLY-M2c
parent: null
blocked_by: []
assignee: null
labels: [infra, ledger, security]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/258
created: 2026-12-04
updated: 2026-12-17
---

Follow-ups from the POLY-107 loop on the restore drill's ledger check (DR9, DR12). Sources: `security-review.md` "Drill review" and "Drill fix review", `security-conditions.md` R15 and R15a.

## Acceptance criteria

The drill (POLY-190):

- [x] C1. DR9 no longer asks for an entry in the last 20 minutes (L5 goes, and D4 with it). DR4 checks the restore point instead: the replayed WAL end is within the archive timeout of T. A drill on a quiet ledger, an empty ledger and an idle server passes; one with recent WAL missing fails. *(tests/infra/backup/drill-dr4 (a), (c), (d), (e), run 50014414929; tests/db/drill-restore-point, drill-ledger-check case (b))*
- [x] C2. D3: the tombstone check also covers `journal_line`, and reports `ledger_account` as information. *(tests/db/drill-ledger-check.test.ts, C2)*
- [x] C3. D5: a trigger on a ledger table that is not on the drill's list is reported. *(tests/db/drill-ledger-check.test.ts, C3)*
- [x] C4. T2 to T4: tests for the other three L3 reads failing, one trigger read failing, the entity and line counts failing, and stderr still carrying the database's own message. The restore-lib queries carry a tag, and the tests match the tag. *(tests/db/drill-ledger-check.test.ts, C4; tests/infra/backup/ledger-read.test.ts)*
- [x] C5. `tests/infra/backup` is type-checked and linted. *(`pnpm lint`; ci.yml backup job)*

Database rules, from POLY-189:

- [x] C6. An abandoned `poly_app` transaction ends by itself and frees the journal counter lock, and a wait for a lock is bounded. The values are ruled, with every other runtime role looked at. *(tests/db/role-timeouts, busy-routes; tests/layers/busy-routes; pgtap/06)*
- [x] C7. An imported entry's lines are in their account's currency, held by the database as for hand entries. *(tests/db/line-currency, replaced-definers)*
- [x] C8. An account name cannot hold U+200B, U+2060, U+FEFF, U+00AD or U+180E, in the route rule and in the database; ZWNJ and ZWJ stay allowed. Stored rows are counted first. *(tests/db/account-name-invisible, reserved-names)*
- [x] C9. Making an account active is refused while the account above it is inactive, in the route and in the database, and the message says to make that one active first. What happens to rows already in that state is ruled. *(tests/db/account-reactivate, chart-copy Addendum 8)*
- [x] C10. The deploy gate-check fails when any ledger guard trigger is missing or not ENABLE ALWAYS, from one list shared with the drill. The `app.sign_in_record` and `app.tx_identity` guards are ENABLE ALWAYS or ruled out with a reason. *(tests/db/gate-trigger-list, drill-trigger-list, gate-check; pgtap/12)*
- [x] C11. Tests pin every row-level-security policy in `public`, and the refusal messages in the source of the guard functions, each shown red on a weakened copy. *(tests/db/rls-policy-pin, guard-messages-pin)*
- [x] C12. An entity tombstoned while the verifier runs is not reported as a break. The ops status line no longer says "verified, none checked yet". *(apps/worker/src/jobs/ledger-verify.test.ts; tests/infra/ops/test_status.py)*
- [x] C13. Only the packages ruled may import `@poly/mail`. *(tests/layers/mail-importers)*

Already met, to be confirmed against the tree in the ruling:

- [x] C14. A replacement entry needs a matching reversal (0054's source CHECK, `check_manual_entry` R1 in 0055, `repoint_import_drafts` in 0057). One test covers every source. *(tests/db/replacement-needs-reversal; R1 hand plant in validation.md)*
- [x] C15. The CI `backup` job's time (POLY-229 split it), and POLY-116's dependency on DR12 (POLY-109 built the verifier). *(ruling §0; runs 50009344887 and 50014414929, the lead's decision on the 7:30 guard in validation.md)*

## Comments

### @team-lead — 2026-12-04

Principal's ruling, 2026-12-04: **move**. R15a's L5 (newest entry within 20 minutes) is dropped from DR9; its purpose (no recent WAL lost) moves to DR4's restore-point check (replayed WAL end within archive_timeout of T). Not decided here: the exact DR4 wording and result texts, which seceng rules when POLY-190 is built. Until then the drill is as merged: a quiet or empty ledger ends `DRILL FAILED: DR9`.

### @team-lead — 2026-12-16

Feature started. Branch: `feature/poly-190-drill-and-db-rules`. Tier Full, $90 to $130, one migration, approved by the Principal 2026-12-17 ("approve, file the later items and start loop 1").

The Principal's answers for the overnight run, 2026-12-17:
- **Grant:** POLY-190, POLY-244 and POLY-202 may be built and merged when reviews, tests and CI are green. A finding that needs a risk accepted leaves that PR open for the Principal, and the next loop goes on. The grant covers no other issue.
- **Reactivation (C9):** refuse and say why. Passed over: reactivating the parents too; leaving it as it is.
- **Staging:** read-only checks while the operator key is loaded.

Loop 2 is POLY-244 (Standard, $25 to $40), loop 3 POLY-202 (Standard, $16 to $30).

### @devops-engineer — 2026-12-17

C15 backup job times, measured as before (whole job, startedAt to completedAt; the limit is 7 min 30 s).
Run 49512516381 (the C15 figure): 6:09 to 6:58; setup (suite time minus test files) 100 to 121 s.
Run 50005917379 (five shards): 8:52, 9:02, 8:43, 6:25, 7:44. Test files per shard 131 to 267 s, as usual; setup 219 to 259 s.
Run 50004405448 (74c518c22, before the heartbeat fixture): setup 204, 232, 163, 235 s. The first nightly set was taken 141 to 210 s after the suite started, so the stack coming up is most of it.
Other branches on 2026-12-16: 171 to 432 s in 49761130422 and 49764067895, 86 to 101 s in 49721074843. So the excess is the runner.
Our part (three heartbeat segments, at least 9 s of fixed waits) is not separable in these logs; global-setup now prints it. Mean setup rose 201 to 237 s between the two POLY-190 runs, inside the spread of one run (163 to 235 s).
The split stays. At 100 s setup the five shards project to under 7 min; on a slow setup no split fits, since one file alone takes up to 260 s.

### @devops-engineer — 2026-12-17

C1: the backup (4) hang of run 50009344887 is NOT explained or solved. It did not recur in run 50012516295 (drill-dr4 drills 16 to 18 s; only the test harness differs between the two under infra, tests and .github).
The two job logs compared: same runner version (2.338.2), image (ubuntu-26.04 20261129.15.1) and provisioner (20261111.635); no line in either for disk full, pull rate limit, docker daemon error, TLS or connection failure, or out of memory. The one difference found is speed, and it does not point to a slow runner for the hung run: stack up took 194 s there against 310 s in the good run, while ledger-check took 114 s against 57 s. No disk or memory figures are in either log.
Now in place for a repeat: each harness run is limited to 240 s and prints its output and last docker calls (d89ad634e); a scratch Postgres that does not come up prints its last server messages (499632edd).

### @team-lead — 2026-12-17

PR opened: https://github.com/richmosko/polycarpic/pull/258. Closes when it merges.
