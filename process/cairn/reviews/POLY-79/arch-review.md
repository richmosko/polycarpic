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
- Still to land in 79h: the WORKFLOW line "`--no-verify` needs the lead's word" (ruling Q2b item 7). It is not in either commit.
