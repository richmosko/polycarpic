# POLY-79 — architecture review

## POLY-79h at 284e7e0f and 991f38c1

Verdict: **accept 284e7e0f. Accept 991f38c1 once F1 is fixed** (one line in the code and three test expectations).

| Axis | Result | Evidence |
|---|---|---|
| Q5 allow-list | Matches the ruling | `_test_run_shared.py` `is_unsanctioned_full_run`: the line is split at chain breaks and every runner is judged; exactly one start dir; exact match after normalising; `..` and absolute paths refused. `find_runner_invocation` and `is_full_suite_run` are unchanged for `test_run_record` and `loop_stats`. |
| Exporter cleanup | Accept | `print-pdf.mjs`: `mkdtempSync` (mode 0700) replaces the predictable `/tmp` path; the profile is removed only after Chrome exits; SIGTERM and SIGINT trigger the cleanup. |
| Skill and WORKFLOW text | Matches Q4 item 3 and the name rule | `finish-feature`, `merge-pr`, `WORKFLOW.md` POLY-1 paragraph. |
| Ingest seam | Matches addendum 1 | `ingest_ci_runs.py`: `--branch/--metrics-dir/--gh`, the schema allow-list, the `(session, runner, ts)` dedupe key, refusal under `GITHUB_ACTIONS`, append-only, and the skill step comes before the metrics commit. |
| Per-runner buckets | **F1** | `loop_stats.py` `full_run_stats`, the `buckets.setdefault(...)` line |

**F1: bucket by the literal runner. The addendum is right and the tests are wrong.**
- Q5 now lets a teammate run `unittest discover -s tests/infra/ops` whole, and `test_run_record` records it as `full: true, runner: "unittest"`.
- Folding every non-`ci:` runner into `"local"` puts those product-suite runs in the same bucket as the cairn suite (`runner: "run_tests"`). The result is exactly the cross-suite subtraction the addendum exists to stop.
- Fix: the bucket key is `runner` when it is a non-empty string, else `"local"`. qa's `test_loop_stats_per_runner.py` expectations at the `{"local": …}` assertions become `{"run_tests": …}`.
- Known limit, not fixed: the `unittest` bucket still mixes start dirs, because records do not carry the dir.

**F2 (amended in addendum 1): the scalar `suite_seconds_added` is the `run_tests` bucket's delta.** It is the cairn-suite number the soft cap reads. Defining it as "all non-`ci:` records" has the same mixing fault as F1. It is one line in `full_run_stats`, and one test that a `unittest` record never moves the scalar.

**Notes, no change required:**
- Skipping a download failure whose stderr contains `no valid artifacts` (a run that uploaded nothing, or whose artifacts expired) and exiting 1 on any other failure: **accept.**
  - If `gh` changes that wording, the result is exit 1 with the ledger unchanged. The skill turns that into a visible warning, so it fails loudly, not silently.
  - One cost: the first other failure discards lines already collected from earlier runs. That is acceptable, because the next `/finish-feature` re-ingests them (dedupe holds).
- `_current_branch` (`ingest_ci_runs.py`) parses as `strip() or (None if rc == 0 else None)`. On a failing `git` it returns stdout anyway. That is harmless, because the stdout is empty then, and the skill always passes `--branch`.
- Already true before this loop and not this build's to fix: `gate_of` scans the whole line, so `--gate green` anywhere passes a chained unsanctioned run. A newline separates commands but is not a chain break.
- A positional start dir plus a positional pattern (`discover tests/infra/ops "test*.py"`) is refused as two start dirs. That fails closed; accept.
- Still to land in 79h: the WORKFLOW line "`--no-verify` needs the Principal's word, asked through the lead, each time" (ruling Q2b item 7). It is not in either commit.

## POLY-79f at 694b12b4 (guards, commit hook)

Verdict: **accept once F3 and F4 are fixed.** Both are small, and both are false refusals during a merge, not holes.

| Ruling item | Result | Evidence |
|---|---|---|
| Q2.1 per-commit, split report | Matches | `guards.py` `cmd_guard_push`: stray paths split by `git diff --name-only base head` into "in the net diff" and "still in history" |
| Q2.2 merge commits, both sets | Matches | `_merge_commit_paths` (`--merges --cc --name-only`, author of the merge), fed into `_files_touched_by_author` and `_files_added_by_author`; added = in no parent (`cat-file -e`) |
| Q2.3 own file and siblings | Matches | `_issue_rel_path` and `_sibling_ids`; parent file and archive path not added |
| Q2.4 `--head` | Matches | resolved with `rev-parse --verify <sha>^{commit}`, exit 2 otherwise; merge-base and both logs use the resolved sha; `cli.py` registers the flag |
| Q3.1–2 MERGE_HEAD, accepted parents | Matches | `_accepted_merge_parents`: `--git-path MERGE_HEAD`, every line, a 40–64 hex filter, `for-each-ref --contains … refs/remotes/origin` |
| Q3.3 per-line maximum baseline | **F3** | `_merge_added_authors` is applied only in the `elif parents:` branch of the entry loop |
| Q4.2 done-flip in a linked worktree | **F4** | `_done_flips`, called whenever `linked` is true |
| Shared helper | Matches | `worktree_root.is_linked_worktree`, built on the existing `--git-dir`/`--git-common-dir` discriminator |
| Pre-commit shim | Matches | `.githooks/pre-commit`: `--show-toplevel`'s `cairn.py`, falling back to the copy beside the shim |
| Lettered branches | Matches | `check_feature_branch_invariant.py` `_FEATURE_BRANCH_RE` accepts `<n>[a-z]?` |

**F3: a rename that comes in with a merge skips the merge baseline.** In the entry loop, the `R` branch and the `A`-in-`rename_of` branch come before `elif parents:`. So a file that `main` archived (`issues/X.md` → `archive/issues/X.md`) and also gave new comments is diffed against its source at `HEAD`. Comments by two authors that `main` brought in are then counted as added, and the merge is refused. Ruling Q3 item 3 covers renames through `<parent>:<dst>`. Fix: when `parents` is non-empty, use `_merge_added_authors(root, dst, parents)` for every entry, ahead of the rename branches. Test: a conflicted merge of `main` in which `main` archived an issue carrying two authors' new comments → passes.

**F4: a merge of `main` in a linked worktree is refused whenever `main` carries a new done-flip.** Every merged feature flips its issue to `done` on `main`. `_done_flips` compares the staged file only with `HEAD`, so merging such a `main` from a teammate worktree fails. Ruling Q3's positive case (a conflicted merge of `main` in a linked worktree passes) then fails in practice, and qa's fixture does not carry a flip. Fix: skip a `dst` whose status is already `done` in any accepted merge parent. Test: a merge of `main` carrying a done-flip, in a linked worktree → passes; a done-flip typed into that same merge for an issue that is not `done` in any parent → refused.

**Notes, no change required:**
- `_merge_commit_paths` runs twice per `guard-push` (once for each set). That costs time only.
- `_status_of` takes the first `status:` line in the file, which is always the frontmatter's, so a comment body is never read as the status.
