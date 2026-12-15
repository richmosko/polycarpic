# POLY-63 — QA verdict

**The verdict covers `981d966c`** (8bd527e4 plus docs, tracker, the export pin 8e3c4e89 and its fix). The whole CI `lint` and `unit` commands, run locally on it: lint all green (auth 12, layers 1305, eslint clean, migrations, freshness, typecheck 20/20, audit, tests/ci 8 + 1328, tests/infra 739 + 3 skipped); unit turbo 19/19 tasks, 2609 passed, 0 failed, tests/config 108 + 15 skipped. compose-policy fails locally only for unset POLY_* env vars and passes in CI's lint job. CI run 49472808453 is green apart from deploy-real; criteria 10 and 12 are ticked from it.

**Verdict: pass on `8bd527e4`.** Every criterion my runs prove is green and was shown red first. Criterion 10 (2 s on CI hardware) and criterion 12 (standing guards) are CI's to prove; both stay unticked until the PR's run.

## Runs on 8bd527e4 (pushed, tree clean, container slot held alone)

| Suite | Result |
|---|---|
| tests/db/dashboard-reads.test.ts | 15/15 |
| tests/db/dashboard-sheet.test.ts | 30/30 |
| tests/db/dashboard-recent.test.ts | 23/23 |
| tests/db/dashboard-page.test.ts | 8/8 (on b8229264; unchanged since) |
| tests/db/dashboard-timing.test.ts | 2/2 (on b8229264; unchanged since) |
| apps/web/src/lib/dashboard (view, compose) | 67/67 |
| apps/web/tests/e2e/dashboard.spec.ts | 26/26 |
| whole e2e suite | 467/467 in 380 s; CI e2e cap 15 min |

Mac timing (criterion 10, a reading only): Persona 1, 650 rows, median 61 ms, max 62 ms against 2000 ms.

## Criteria and their tests

| # | Criterion | Tests |
|---|---|---|
| 1 | parent shows its own accounts only | dashboard.spec (Dash Home) |
| 2 | net worth at book | dashboard-reads, dashboard.spec |
| 3 | change and the 1m/1y series | dashboard-reads, dashboard-sheet, view.test, dashboard.spec |
| 4 | accounts by nature class, credit cards fifth | dashboard-sheet, compose.test, dashboard.spec |
| 5 | summary from the same read | dashboard-sheet, compose.test, view.test, dashboard.spec |
| 6 | recent activity | dashboard-recent, view.test, dashboard.spec |
| 7 | tax and allocation empty cards | dashboard.spec |
| 8 | seed-less states | dashboard.spec (four role/state cases) |
| 9 | viewer parity and the seat rule | dashboard-page, the seat cases of every db file, dashboard.spec |
| 10 | under 2 s on Persona 1 | dashboard-timing — CI |
| 11 | More → Refresh | dashboard.spec |
| 12 | standing guards | CI |

## Red shown

- db and unit files: red before each build (reads seam, compose and view seams; see the loop's message trail).
- e2e: 22/25 red on the b730bdf1 page tree; the 3 absence checks red under planted faults (canManage forced true; the user's name drawn).
- RLS: both outsider cases red with RLS off on journal_line, journal_entry, ledger_account.
- D1: 5 view.test cases red on the unpadded seriesPaths (f5f532f5). D2: the e2e case red with the 48f90dac class reverted. Empty-card words: 4 e2e cases red on the page before 41d2f370.
- Shell checks moved to /reports: red with a More menu planted on /reports.

## seceng F1 — planted entity-filter drops, one at a time

The members of w also hold seats on X (tests/db/helpers/dashboard.ts), so RLS admits both and only the read's own filter keeps X out. Each plant ran the file that covers the read; the source was restored after each and `git status` was clean.

| Plant | Filter dropped | Red over the file | F1 cases red |
|---|---|---|---|
| P1 | netWorth classSums `l.entity_id` | 6/15 | 2 |
| P2 | firstPostingDate `e.entity_id` | 2/15 | 1 |
| P3 | netWorthSeries `l.entity_id` | 4/30 | 1 |
| P4 | balanceSheet line sum `l.entity_id` alone | 0/30 | 0 — equivalent |
| P4b | balanceSheet root `r.entity_id` and group join `a.entity_id` | 6/30 | 1 |
| P5 | accountGroups `a.entity_id` | 3/30 | 1 |
| P6 | liabilityAccounts root `r.entity_id` alone | 0/30 | 0 — equivalent |
| P6b | liabilityAccounts root and row join `a.entity_id` | 4/30 | 2 |
| P7 | recentActivity raw rows `r.entity_id` | 14/23 | 2 |
| P8 | recentHandEntries `LIVE(entityId)` entity term | 11/23 | 2 |
| e2e | Dash Home under P5 | red: Full's Primary Checking listed | — |

**Equivalent mutants (no test can see them, and none needs to):**

- **P4.** The line sum `s` is joined to the account tree by `s.account_id = g.id`, and the tree `g` is built only from w's own roots and children (`r.entity_id` and `k.entity_id` filters). Ledger account ids are unique, so an X line can never join a w account. Dropping the line filter changes no output.
- **P6.** Dropping the root filter lets X's `credit_cards` root and its children into `t`, but the row join `a.entity_id = ${entityId} AND a.id = t.id` drops every X id again. Dropping both (P6b) leaks, and F1 goes red.

**Test tightened (8f258852).** P4b at first left F1 green: X's groups came through with zero book (the line filter still held), so no X figure or name appeared. F1 now also refuses every ledger account id of X, and P4b turns it red.

## seceng F2

The e2e seed arms the hand-entry guards for every post except the one securities opening line (341e7229).

## Whole-suite finding

The first whole-suite run (97998efd) had 3 shell failures. shell.spec and shell-phone.spec asserted no More actions control on /dashboard, which passes Refresh by design (DESIGN §5.2 #book-more-open). Those checks moved to /reports (8bd527e4), which passes no actions. The second run was 467/467.
