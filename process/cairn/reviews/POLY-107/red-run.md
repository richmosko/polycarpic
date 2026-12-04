# POLY-107 red run (qa-engineer)

## Slice 1: tests/db/ledger-tables.test.ts (tables and balance)

Run on the branch tip with no build: `pnpm vitest run -c tests/db/vitest.config.ts tests/db/ledger-tables.test.ts --exclude '.claude/**'`.
Result: 18 failed of 18, every one by `42P01 relation "public.<table>" does not exist` (or the catalog query returning no rows). The fixture itself
(migrate, tenancy seed, withSession) runs clean up to the missing tables. Mutants for the cases that pass at once are recorded below once the build lands.

## Slice 2: tests/db/ledger-append-only.test.ts

No build: 23 of 24 red by 42P01 (missing tables); 1 fixture check green (the tombstone statement is accepted by the entity checks).

## Mutant plan (run once the builder's tables exist; each result is recorded here with the run's own summary line)

Each pin that passes at once on the build is shown red against its mutant, applied to the migrated test database, never to the source tree.

| Pin | Mutant |
|---|---|
| balanced, multi-statement positive | balance constraint triggers made NOT DEFERRABLE |
| zero-line entry refused | `journal_entry_20_lines` dropped |
| per-entry sum (+10/-5, +5/-10) | sum per transaction instead of per entry |
| one line refused | the count >= 2 test removed |
| NaN refused by the CHECK | the NaN CHECK dropped |
| UPDATE/DELETE as owner: refusal, not zero rows | statement-level append-only trigger dropped |
| replica mode refused | triggers set to ENABLE (origin) |
| TRUNCATE by owner/superuser | BEFORE TRUNCATE trigger dropped |
| purge: live entity refused | row trigger's tombstone test removed or negated |
| purge: owner refused on a tombstone | role test removed |
| grant pins | a widened grant (poly_worker SELECT, poly_purge UPDATE) |

## Slice 3: tests/db/ledger-rules.test.ts (forced actor, role before lock X8, composite keys, open-entry guard)

No build: 20 of 20 red by 42P01 (missing tables). Marker kind: the tree writes `session` for a signed-in user (0015, 0017 dropped `web`); the actor tests accept `session` and refuse `signup`, `auth`, `system:<job>`.
Mutants to run on the build: role check after the counter UPDATE (viewer-holds-lock case, has_role-stub case); DEFAULT/coalesce actor; trigger reading app.actor; journal_line_10_open_entry dropped; xmin compared; single FK on account_id; single FK on entry_id; MATCH SIMPLE on the self-references.

## Pinned test edited: tests/db/matrix.test.ts (as-was against as-now)

| | As was | As now |
|---|---|---|
| active-row pin | `ACTIVE_AFTER_POLY_62`, six ids | `ACTIVE_AFTER_POLY_107`, eight ids: the six plus `post-split-group-correct` (journal_entry and journal_line land) and `journal-counter-read` (the new R9 row) |
| everything else in the file | unchanged: probes required for every active row, reverse coverage, the unlisted list (the counter is not added to it), `read-books` not naming `public.account` | unchanged |

Direction: a tightening (two more ids pinned, nothing exempted). The lead's text said "6 to 7"; the counter row is active too once its table exists, so eight. Mutant: either row's probe set to null, or the counter row missing, turns it red. tests/db/ledger-matrix.test.ts probes the two rows as four actors on its own fixture and carries a canary (a USING (true) SELECT policy on the counter turns the outsider red).

## Pin edits, as-was against as-now (values from security-conditions.md "Pin changes" @ d9e2ceb7; commit cdab3559)

Each pin keeps its rule; only its inventory grows by the ruled objects. "Still bites" is shown at the build run, one wrong grant per pin, in the results section below.

| Pin | As was | As now | Still bites if |
|---|---|---|---|
| pgTAP 11 `want_tbl` | 7 table-level rows | + `entity_journal_counter`, `journal_line`, `ledger_account` (SELECT) | plant: a table-level UPDATE or INSERT on any of them is `tbl_extra` |
| pgTAP 11 `want_col` | entity, entity_type, invitation, membership, notification columns | + 11 SELECT and 6 INSERT on `journal_entry`, 9 INSERT on `journal_line`, 7 INSERT and 2 UPDATE on `ledger_account` | plants: UPDATE on journal_entry; INSERT (journal_number); INSERT on the counter (sign-in-controls-pins, P2) |
| pgTAP 11 `role_table_grants` / `role_column_grants` arrays | 6 tables; entity_type, invitation | 9 tables; entity_type, invitation, journal_entry | any extra table or column-only table |
| pgTAP 11 function cases | twelve plus POLY-174's nine | unchanged | a grant of EXECUTE to poly_app on a ledger function is `fn_extra` |
| pgTAP 02 `col_allow()` | 11 entries | + 24 (6 journal_entry, 9 journal_line, 7+2 ledger_account), none for poly_worker, none on the counter | a column of the battery not in the list fails C-13 |
| pgTAP 02 `no_truncate_trigger` | no change | no exemption added | a ledger table without its trigger fails (tests 21, 96) |
| pgTAP 04 test 10 | has_role: poly_app, poly_worker | + `has_role=>poly_journal` | owner_count or visible_entities granted to poly_journal still fail |
| pgTAP 04 test 18 | 21 refuse_truncate triggers | 25 (value is seceng's; 22 would be wrong) + a new assertion: the four ledger triggers are ENABLE ALWAYS | a ledger table with another truncate function, or an origin trigger |
| pgTAP 07 test 82 | 22 marker readers | 23, `journal_entry_stamp` added | a second ledger function reading tx_identity |
| tenancy matrix / matrix.test.ts | 6 active ids | 8 (see above) | a probe set back to null |
| definers.json | has_role execute poly_app, poly_worker | + poly_journal; five new definers, execute [] (builder edits; I review as-was against as-now) | an extra grantee |

## packages/tenancy/permission-matrix.json, as-was against as-now (architect, 4a885acf)

As was: `post-split-group-correct` probe null (inactive, tables absent); no row for the counter. As now: that row has two insert probes (journal_entry; journal_line through a CTE that first inserts a ledger_account and an entry), and `journal-counter-read` is added exactly as R9 words it (viewer, manager, owner allow; select probe on the counter). Nothing loosened.
Finding: the journal_line probe's denial for viewer and outsider can come from the ledger_account insert in the same statement (manager+ policy) as much as from journal_line's own policy, so that probe alone does not isolate journal_line's INSERT policy. The cover for it is tests/db/ledger-rules.test.ts (viewer and outsider refused on the entry; composite-key and open-entry cases insert lines directly). Not a loosening; recorded so nobody reads the probe as the sole line-policy test.

## Line-policy cover (lead e9f4e7ab)

tests/db/ledger-rules.test.ts, describe "journal_line's own INSERT policy": a viewer and an outsider insert a line against an account and an entry that already exist in the same transaction (the user is manager while the entry is made, demoted or unseated before the line, then the line is inserted as poly_app), so only journal_line's policy can refuse: 42501 `new row violates row-level security policy for table "journal_line"`; the manager who stays manager passes. Mutant for the build run: journal_line's INSERT policy widened to WITH CHECK (true): both refusals go red; the result for the matrix probe on the same mutant is recorded here once run (expected: the probe stays green, because its denial comes from the account insert).

## Build run against 6918a7e6 (+ fe1c8fce): mutants (qa-107, 2026-12-04)

Quiet-machine runs, one migration copy per mutant (POLY_DB_MIGRATIONS), the named files only. Passed/failed is the run's own summary. Unmutated: ledger files + pin files 312 passed; packages/ledger 16 passed.

| Mutant (what was cut or changed) | Files | Result |
|---|---|---|
| balance triggers not deferred | tables | 6 pass, 12 red |
| journal_entry_20_lines off | tables | 17/1 red (no lines) |
| sum per transaction, not per entry | tables | 17/1 red (net-zero pair) |
| count check removed | tables | 16/2 red |
| statement refuse triggers off | append-only | 30/7 red |
| triggers not ENABLE ALWAYS (entry, line) | append-only | 27/10 red |
| TRUNCATE trigger off, entry / line | append-only | 36/1, 35/2 red |
| purge: tombstone test removed / negated | append-only | 32/5 red each |
| purge: role test removed from row trigger | append-only | first run 37/0 SURVIVED (statement trigger guards); new row-trigger-layer case, then 41/1 red |
| refuse_journal_row made SECURITY DEFINER | append-only | 11/26 red |
| ledger_account delete guard off | append-only | 36/1 red |
| counter +2 allowed / entity_id compare removed / statement trigger not ALWAYS | append-only | 36/1, 36/1, 35/2 red |
| stamp: actor honoured / number honoured / any marker kind / reads app.actor | rules, numbering | 22/1, 17/1, 22/1, 21/2 red |
| stamp: role check after the counter | rules | first run 23/0 SURVIVED (aborts release locks); new "viewer refused at once while a manager holds the counter" case, then 23/1 red |
| stamp: own membership join, not has_role | rules | first run INVALID (poly_journal holds no read of membership, so the joined function failed for everyone: 19 red for the wrong reason); corrected mutant (grant + policy for poly_journal, the join inlined): 23 passed, 1 red, the has_role-stub case, as meant |
| counter +2 / max+1 without lock / entity trigger not ALWAYS | numbering | 9/9, 14/4, 17/1 red |
| posting_date_allowed call removed / has_role grant removed | mirror, rules | 15/1, 5/18 red |
| open-entry trigger off / xmin form | rules | 21/2, 22/1 red |
| mirror trigger dropped | mirror | 8/8 red (all eight refusals) |
| journal_line insert policy true | rules, matrix | 27/2 red |
| poly_app UPDATE on entry / worker SELECT line / app INSERT journal_number | append-only, tables, rules, pgtap, pins | 132/4, 73/1, 76/3 red |
| backfill removed / includes tombstones | migration | 6/1 red each |

Harness faults found by the first build run and fixed (all mine): pid read behind a blocked statement, proconfig text compare, stub parameter names, original.id on a string, rounding case tripping the nonzero check, duplicate account number, concurrent calls sharing one session, psql NULL as empty, C5 on pg_stat_activity (waits now shown by behaviour), C5 on membership DDL (purged_at proof now a table-grant mutant plus two controls).

Mutant validity check (qa-107): the other 37 each alter SQL that loads, and each red list is the assertion meant (counts above are specific: 1 to 10 red, except the semantic ones, 5/18 for the has_role grant cut and 11/26 for the invoker-to-definer change, where every posting or refusal changes by design).

Property test mutants (qa-107): both balance triggers dropped: 0 passed, 1 red (the first generated plan's raw unbalanced attempt commits); balance triggers non-deferred: 0 passed, 1 red. Deadlock case (raw SQL, opposite entity order) passes unmutated (ledger-numbering 19 passed).

## F1, F2 and the key: mutants against the fixed build d907873a (qa-107)

Each is the run's own summary on ledger-rules (pgtap.test for the tx_identity read). Every one is red.

| Mutant | Result |
|---|---|
| F1 step 2 as a lookup (marker-less callers read "is posted") | 36 passed, 5 red (poly_app, poly_owner, superuser, replica rows, controls) |
| F1 step 2 as RETURN NEW | 35 / 6 red |
| F1 step 3 as RETURN NEW (viewer-marked superuser commits) | 38 / 3 red |
| F1 step 4 without the entity scoping (manager of F reads "is posted") | 39 / 2 red |
| F1 trigger left ENABLE (replica commits, catalog pin 'O') | 37 / 4 red |
| F1 step 4 lookup removed (manager of E commits) | 38 / 3 red |
| F1 reads app.tx_identity directly | pgTAP 07 red (the 23-name pin) |
| marker-less poly_worker holding INSERT on journal_line | ledger-rules row and ledger-tables X6 red |
| F2 entity condition removed (23514 for a reversal of F) | 40 / 1 red |
| composite key (b): FK on entry_id alone | 37 / 4 red, case (b) among them (the line commits) |

Case (b) was rewritten after F1: its caller managed E only, so the trigger now refuses first with journal_line's RLS text. The key case uses a caller who owns E and a scratch entity, so only the foreign key can refuse (23503, journal_line_entry_fk); the managed-E-only form is kept as its own case with the RLS text. A 500-line entry now posts and commits at the database (ledger-posting); 501 is refused by the package.

## Replica mode: the four entry triggers ENABLE ALWAYS (qa-107, reds on build 0c19a6dc)

ledger-rules on the current build: 41 passed, 6 red, each red because the bad entry commits (or the number is the caller's):
- catalog pin, four triggers tgenabled 'A': red (they are 'O');
- no user in context in replica mode: commits (wanted 42501 "no user in context");
- with a marker, the stamp still forces the number: stored 9001, not 1;
- one-line entry commits (wanted 23514 "has fewer than two lines");
- unbalanced entry commits (wanted 23514 "is not balanced");
- non-mirror reversal commits (wanted 23514 "does not mirror <original>").

Pin as-was and as-now: `ledger-tables.test.ts`, "the two balance triggers are constraint triggers": tgenabled as-was `'O'` for journal_entry_20_lines and journal_line_20_balanced, as-now `'A'` (the review's replica-mode change makes all four entry triggers ALWAYS). It is red on the current build until the builder's change lands. Mutant for each trigger after the change: the trigger back to ENABLE (origin).

## ENABLE ALWAYS on the four entry triggers: mutants against 98f41622 (qa-107)

Each trigger set back to origin (ENABLE) in a copy of 0034; ledger-rules and ledger-tables. Unmutated: ledger-rules 49 passed.

| Mutant | Result | Red rows |
|---|---|---|
| journal_entry_10_stamp at origin | 62 passed, 3 red | catalog pin; no user in context commits; the stamp does not force the number (9001 stored) |
| journal_entry_20_lines at origin | 63 passed, 4 red | catalog pin; "lines alone" one-line entry commits; ledger-tables pin; the "balanced alone" row (see note) |
| journal_entry_30_mirror at origin | 63 passed, 2 red | catalog pin; non-mirror reversal commits |
| journal_line_20_balanced at origin | 64 passed, 3 red | catalog pin; "balanced alone" unbalanced entry commits; ledger-tables pin |

First run (before the two isolation rows existed): the lines and balanced mutants turned only the catalog pin red, because the two balance triggers run the same check at commit and each covers the other. The two "alone" rows (the other trigger disabled by name in the transaction, as R13's second-layer case does) isolate each; both are green on the build and each is red on its own mutant.

Note: a red isolation row commits, so its DISABLE of the other trigger persists in that file's database and turns the next isolation row red as well. That follows only an already-red row; on the build nothing persists.

## Drill (POLY-107e): build mutants against 8be6325d (qa-107)

Run of record, whole backup suite with CI's command on 8be6325d: Test Files 8 passed (8), Tests 150 passed (150), Duration 606 s (the 437 s of the red run had 39 reds that stopped early). Each mutant edits the build in place, runs the named file, and is reverted by `git checkout`.

| Mutant (in the build) | Result | Cases turned red |
|---|---|---|
| L1 removed from ledger_check | 23 passed, 9 red | oneline, amount (labels L1+L2); the one-line-all-sub-checks case; the five in-file removal cases |
| L2 removed | 23 / 9 red | oneline, amount; all-sub-checks; removal cases |
| L3 removed | 21 / 11 red | gap, behind, nocounter, tombstone; all-sub-checks; removal cases |
| L4 removed | 21 / 11 red | modes D, O, R and dropped; all-sub-checks; removal cases |
| L5 removed | 21 / 11 red | the two L5 FAIL edges, cases 2, 2b, 3; all-sub-checks; removal cases |
| DR9 block forced to SKIP | 1 / 7 red | happy run, F8-DR10 case, source-side fault, chain tripwire, dump not restored, F8 DR9-SKIP, dump-only tables |
| DR12 tripwire removed | 7 / 2 red | source-side fault, chain tripwire |
| F8 catalog tie removed for DR9 | 7 / 1 red | F8 DR9-SKIP |
| F8 catalog tie removed for DR12 | SURVIVED (0 red) | no case forced a DR12 SKIP beside a hash-chain table; added "F8 for DR12" (a DR12 block that always prints SKIP, chain planted in both copies, must end DRILL FAILED: DR12): green on the build, red on this mutant (0 passed, 1 failed) |

The in-file "ledger_check without Lx" cases go red under the same build mutants because they mutate an already mutated copy; they are not counted as the proof, the fault cases are.
D1/D2 reds (ledger-read.test.ts, against 8be6325d): 16 red, 1 green (the F8-DR12 case): every unreadable-read case (L0 tables, L0 counts, L1 to L5, each with and without the lib's set -e) reds because the lib aborts or prints the old part; the real drill with the dump's newest-entry read failing reds; the 1,3,3 duplicate passes L3 today (PASS where FAIL is ruled).

## Drill fix (D1, D2, T1): run of record and mutants on bc6dd813 (qa-107)

Whole backup suite on 2e45fad0 (CI's command): Test Files 9 passed (9), Tests 167 passed (167), Duration 685 s (8 files 150 tests 606 s before; +ledger-read, +the new cases). T1 (`ledger-exists.test.ts`, 4 tests) ran alone on the build afterwards: 4 passed, 57 s. Test-side repairs behind the first run's 8 reds: the L0-tables case passed its failing text inside a single-quoted bash string (quotes lost, the shim never fired, so that case had been red on the old build for the wrong reason); the failing text now travels in the environment and every shim case asserts the shim fired. The six ledger-check mutants were re-anchored (L1 to L5 on the assembly loop, L5 on the dump only on the `[ "$inst" = base ] && [ "$U5" = 0 ]` gate). In the first T1 draft the real-drill case failed on DR7's `pg_class` read instead of the catalog read; the text is now `c.relname in ('journal_entry'`.

| Mutant (in the build) | Result | Named cases red |
|---|---|---|
| L1 removed | 23 passed, 9 red | oneline, amount; all-sub-checks; removal cases |
| L2 removed | 23 / 9 red | oneline, amount; all-sub-checks |
| L3 removed | 21 / 11 red | gap, behind, nocounter, tombstone; all-sub-checks |
| L4 removed | 21 / 11 red | modes D, O, R, dropped; all-sub-checks |
| L5 removed | 21 / 11 red | L5 FAIL edges, cases 2, 2b, 3; all-sub-checks |
| L5 on the dump only | 12 / 20 red | the base PASS text, the dump PASS text, every L5 case |
| the old `q` back (no `|| echo '?ERR'`) | 8 / 7 red | the D1 cases under the drill's set -e (L1 to L5, L0) and the real drill |
| D2's distinct count removed | 0 / 1 red | D2: 1,3,3 FAILs L3's gap part |
| `ledger_exists` returns 0 on a read failure | 1 / 3 red | T1: both sourced cases and the real drill (no SKIP DR9); the control stays green |

git status after the mutants: no infra change.
