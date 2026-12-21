# POLY-265 architect review of build 8c48a00b4

Read against `cause.md` (key and the lead's three conditions) and the plan comment on `POLY-265.md`. Ran `python3 scripts/cairn/run_tests.py -p 'test_loopkey*'`: 23 tests, OK. Privacy pin and the walk-app option are seceng's and are not reviewed here.

| # | point | verdict |
|---|---|---|
| 1 | attribution key | **F1 (blocking)**, F2, F3 |
| 2 | old records, rule per figure | F4 |
| 3 | pool and self-stop grace | pass, with one recommendation |
| 4 | modularity, TRACKER | F5, F6 |

## 1. The attribution key

**F1, blocking: the open-loop set is read from the lead's checkout, where a second loop's issue is not open.** `otel_receiver._loop_keying` (`scripts/cairn/otel_receiver.py` line 630) calls `open_loop_ids(branch_repo_root / "process" / "cairn")`, which reads the issue files in the lead's main checkout working tree (`cairnlib/loopkey.py` lines 43-58). `/start-feature` sets `status: in-progress` by a commit on the feature branch (`a2ac773d8`); main carries the old status (`git show origin/main:process/cairn/issues/POLY-265.md` reads `status: backlog`). With loops A and B running and the lead's checkout on `feature/A`, B's issue reads `todo`/`backlog` in that tree, so every B teammate fails condition (1) and falls back to the flush branch, which is A. That is the 2026-12-20 fault for the loop the lead is not standing on, now labelled `fallback` rather than fixed. The receiver test does not reach it: `ReceiverTwoOverlappingLoopsTests.setUp` (`tests/test_loopkey.py` lines ~325-340) seeds POLY-901 and POLY-902 both in-progress in one commit on main and then branches.
Second effect, same seam: `POLY-224` is `in-review` on main today (merged with stage 2 named), so it counts as an open loop in every tree. Right now the open set is {POLY-224, POLY-265}, and every lead row of this loop goes to `lead-shared`; `lead-single` is unreachable while any parked in-review issue exists.
Fix (one form): an issue is an open loop when a ref `refs/heads/feature/<id-lower>-*` or `refs/remotes/origin/feature/<id-lower>-*` exists and the issue file at that ref's tip has status in-progress or in-review (`git for-each-ref` once per flush, `git show <ref>:process/cairn/issues/<ID>.md` per branch). That takes status from the branch that owns it and drops an in-review issue with no live branch. Test: the two loops' in-progress commits on two separate branches, the checkout on one, and an in-review issue on main with no branch; expected rows: both loops `agent-suffix`, the lead `lead-shared` with `loops: 2`.

**F2: name shapes the tests do not pin.** `_SUFFIX_RE` (`loopkey.py` line 29) gives the right answer for each, by reading, but no row holds it: `implementation-lead-265b` (a sub-issue letter) -> no match -> fallback; `qa-engineer-231-2` -> stem `qa-engineer-231` not in roster -> fallback; `qa-engineer-0231` -> `POLY-231` (the `int()`). qa adds these three rows to `LoopIssueFromAgentNameTests`, expected values as above.

**F3: a session reused across loops.** `agent_name_cache` is per `session.id` (`otel_receiver.py` line 557), so a teammate re-messaged for a second loop keeps its first suffix: its tokens go to the first loop while that one is open, else fallback. The WORKFLOW paragraph (line 263) says how a name is formed but not that a teammate is never carried into another loop. Add that sentence; the pinned-text test follows it.

Pass, by reading: closed then reopened (status is read at every flush, so rows follow the status at that flush); a record at the instant of a status change (credited by the status at the next flush, at most one interval later, per condition 1 as the lead worded it); the lead's rows on a shared line in no loop's total (`actuals.py` line 85 drops `lead-shared` from `token_actuals`; `lead_shared_actuals` reports them; tested). Backfill: `backfill_tokens.py` is unchanged and still resolves teammates through the lead's branch timeline; `close` and `loop-stats` read only `source: otel`, so it does not feed a loop figure. See F6 for saying so.

## 2. Old records

Behaviour unchanged for rows without `loop_key`: they pass the same filters and count as `legacy`; the `lead-shared` exclusion touches only keyed rows. Pass on behaviour.

**F4: the rule line counts rows, not the figure.** `token_actuals` returns `rules` as row counts (`actuals.py` line 97) and `format_scorecard` prints `rules: agent-suffix=n, legacy=m` (`loop_stats.py` lines 867-869). Rows differ in size by orders of magnitude, so "40 agent-suffix rows, 3 legacy rows" does not say how much of the cost came from which rule. Carry tokens per rule (and cost per rule where priced) beside the count, and print the per-agent token figures' rule too, or state on the card that `rules` covers the cost line only.

## 3. The pool and the self-stop grace

Pool: 4 is a sound pick from run 50695547521 (4.48 s against 4.44 s at 8, inside the spread). Pass.

Grace: the 10 s `INSIDE_WINDOW_GRACE` does not depend on the pool. The self-stop tests run a fake engine in a throwaway root of a few commits (`helpers.copy_engine`), so their flush's milestone lookup is on that root, never on this repo's history; the 4.5 s cold figure the new comment cites (`tests/test_otel_receiver_self_stop.py` lines 117-118) does not apply to them. The production default (`DEFAULT_GRACE_PERIOD_SECONDS = 10.0`, `otel_receiver.py` line 230) is the wait for the exporter's last batch, also not the pool.

Recommendation (one): keep 10 s as the test's wall budget, drop the POLY-265 sentence from the comment, and turn the `remaining >= 1.0` time assertion (test line ~675) into an ordering check: the in-window `--status` reads running **and** the self-stop log line is not yet written when it returns (the log line already carries a `registry drained at` timestamp to compare). The 2x margin on a runner seen 17x slower is then no longer a gate; elapsed stays in the failure message only.

## 4. Modularity and the tracker spec

The key is its own module (`cairnlib/loopkey.py`) with its own test file; `cairn.py` is not touched. Pass. `measure_pool.py` is a measuring tool, not a module; keeping it is fine.

**F5: `lead-shared` shows as an issue bar on the dashboard.** `_token_bucket_kind` (`cairnlib/tokens.py` lines 146-156) returns `issue` for anything not `main` or `milestone:`, so `/api/tokens` ranks `lead-shared` with real issues. Give it its own kind (or `main`'s muted treatment) and a test row.

**F6: `process/TRACKER.md` describes token records and is not updated.** It says attribution is branch-first (line 92) and the schema is 12 keys (line 78). State the suffix key, the open-loop source (as fixed under F1), the `loop_key`/`loops` fields, the `lead-shared` line, that backfill rows are not keyed, and that the key is prospective only for `otel` rows (line 114's rule).

## Owners

F1, F3 text, F4, F5, F6: implementation-lead-265. F1 test, F2 rows, F5 test: qa-engineer-265.

## Re-check of ca62c3e42 (diff `8c48a00b4..ca62c3e42`, findings F1-F6 only)

This pass covers **ca62c3e42**. Ran `python3 scripts/cairn/run_tests.py -p 'test_loopkey*'`: 32 tests, OK. I did not review the self-stop order check or seceng's F1/F2.

| finding | verdict |
|---|---|
| F1 | **open (blocking), narrowed to R1** |
| F2 | pass: `test_name_shapes_from_real_spawns` pins all three shapes |
| F3 | pass: WORKFLOW line 263 says a new loop gets a new spawn |
| F4 | pass: `rule_tokens` and `rule_cost_usd` per rule; the card says the line covers the cost figure only |
| F5 | pass: `lead-shared` takes `main`'s kind (`tokens.py` line 152); `LeadSharedBucketKindTests` |
| F6 | pass: TRACKER line 94 states the key, the open-loop source, the fields, the lead line, backfill unkeyed, prospective only |

**F1, the part that holds.** `open_loop_ids` (`cairnlib/loopkey.py` lines 71-109) reads the status from the tip of each `feature/<id>-*` ref, local or `origin/`, never from the lead's checkout. qa's `ReceiverLoopsOnSeparateBranchesTests` (842c71691) would go red under the old read: with the checkout on POLY-902's branch the tree reads POLY-901 backlog and POLY-905/906 in-review, so `qa-engineer-901` would fall back to POLY-902, `qa-engineer-905` would be credited to POLY-905, and the lead row would carry `loops: 3`. Each of the four tests asserts against one of those. Pass on this part.

**R1, blocking: a merged branch that was never pruned still counts as live.** `refs/remotes/origin/feature/*` keeps a branch that GitHub has deleted until someone runs `git fetch --prune`. This repo has 17 such refs today and origin has 1 (`git ls-remote --heads origin 'feature/*'` lists only `feature/poly-265-*`). `refs/remotes/origin/feature/poly-224-sandbox-for-teammate-shells` points to a tip that is already in `origin/main` (`git merge-base --is-ancestor` exits 0), and that tip reads `status: in-review`. Run against this repo now, `open_loop_ids(Path('process/cairn'), 'POLY')` returns `['POLY-224', 'POLY-265']`, so with one loop running every lead row goes to `lead-shared` with `loops: 2`. That is the second half of the original F1, coming back through a stale ref. It will recur for every loop whose merged tip reads in-review. The tests miss it because POLY-905 models a parked issue with no ref at all; POLY-224's real shape is a ref whose tip is merged.
Fix (one form): skip any ref whose tip is an ancestor of `refs/remotes/origin/main` (else `refs/heads/main`); `git merge-base --is-ancestor <ref> <main>` costs one call per ref. A merged branch is closed whatever its tip's status says, and a local branch nobody deleted is covered by the same check. Test (qa): give POLY-905 a `refs/remotes/origin/feature/poly-905-*` ref at a commit on `main` with in-review status. The four existing assertions stay the same, with the lead row still at `loops: 2`.

Owners: R1 code, implementation-lead-265; R1 test, qa-engineer-265.

## Re-check of 8ed8b9c95 (diff `ca62c3e42..8ed8b9c95`, R1 only)

This pass covers **8ed8b9c95**. **R1: pass; F1 is closed.**

- Skip: `_merged_into_main` (`cairnlib/loopkey.py` lines 61-64) runs `git merge-base --is-ancestor <ref> main` and the same against `origin/main`, both on local refs. No fetch and no prune. The skip runs before the tip's status is read (line 112), so a merged tip is closed whatever its status says.
- Tests: with the skip removed in a scratch copy (`if False and ...`), `test_loopkey*` fails 4 of 39. Each of the two branch-shape classes fails `..._branch_is_merged_is_not_an_open_loop` (POLY-905, an origin-only ref at a main commit) and `..._shared_across_the_two_live_loops_only` (the lead row reads more than `loops: 2` once POLY-905 and the local `feature/poly-906-merged-not-deleted` count). With the skip restored: 39 of 39 OK.
- A loop with only its start commit is not an ancestor of main, so it still counts. `feature/poly-902-second-loop` and `feature/poly-901-first-loop` each carry one start commit, and their `agent-suffix` assertions pass.
- On this repo now: `open_loop_ids(Path('process/cairn'), 'POLY')` returns `['POLY-265']` in 0.09 s. The stale POLY-224 ref is skipped.

Two notes, neither blocking. First, the tests do not tell the `main` base from the `origin/main` base: both fixtures point at the same seed commit. Second, this diff drops per-rule cost from the scorecard text (`loop_stats.py` line 873); the line now gives row counts and tokens. F4 asked for tokens, with cost only where priced, so F4 still passes, and `rule_cost_usd` stays on the card.
