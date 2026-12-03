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

## POLY-79g at 01c7a917 (tracker write path)

Verdict: **accept.** One minor finding (F5), which does not block.

| Ruling item | Result | Evidence |
|---|---|---|
| Q1.1 allocation refused by data-dir location | Matches | `store.refuse_in_linked_worktree`, called at the top of `allocate_and_create_issue`, the one path for `cairn new`, sub-issue letters and the board's `POST /api/issue` |
| Q1.2 cross-branch warning | Matches | `store.cross_branch_duplicate_warnings` (two or more refs, not on `origin/main`, titles differ) from `cmd_check`; `allocation_collision_warnings` after `cmd_new` |
| Q1.3 live-and-archived stem error | Matches | `lint.check_repo` |
| Q4.1 done-flip refused in the shared write path | Matches | `records.apply_patch` raises when `status: done` targets a file in a linked worktree. Every status writer goes through it: `cli.py` `set`, `estimate.py` `close` (which also refuses up front, exit 2), and `server.py` (both endpoints answer 403). `flow.py:459` reads history and writes nothing, so it needs no guard; the checklist toggle (`cli.py` `write_record`) never touches `status:` |
| Q4 data dir, not cwd | Matches | `apply_patch` tests `path.parent`; `close` tests `data_dir` |
| Priority at creation | Matches | `cmd_new` refuses a priority outside `PRIORITIES` (P0–P3) before allocating |

**The live-and-archived-stem error reaches the right places.** It is raised in `check_repo`, so it shows in `cairn check` (CI) and the board's `check` payload. It does not block allocation, `close`, or any write. A real tree cannot hold both copies: archiving is a move, and a half-done move is exactly what the error should surface. With both present, `find_record_path` could resolve one id to two files. The 6 `test_estimation` failures come from fixtures that hold a state the tracker cannot produce, so the fixtures change and the rule stays.

**F5 (minor, does not block): the board answers a worktree allocation refusal with 409 `allocation_failed`.** `server.py` `_create_issue` routes it through the plain-`CairnError` fallback, whose comment calls it transient and retryable. It is neither. Map it to 403 `refused`, as the done-flip refusal already is: give the refusal its own `CairnError` subclass and catch it first. The board normally runs from the main checkout, so this is rarely reached.

**Notes:**
- `origin_issue_stems` makes one `ls-tree` call per remote-tracking ref on every `cairn check`, plus one `git show` per candidate duplicate. That is cheap at today's few dozen refs, and it grows with stale refs that are never pruned (unmeasured).
- Two branches that both edit an existing branch-only issue's title will warn. That is acceptable for a warning.

## F3–F5 closed: f3f0a513, ed9824eb; tests dfa01128

| Finding | Result | Evidence |
|---|---|---|
| F3 merge baseline skipped for renames | Closed | `guards.py` `cmd_guard_commit`: when there are accepted parents, `_merge_added_authors` runs first for every entry, and a rename's `HEAD` source joins the baseline. Test `test_f3_a_merge_bringing_an_archived_issue_with_two_authors_comments_passes` |
| F4 done-flip refused in a merge of `main` | Closed | `_done_flips(…, parents)` skips a file already `done` in an accepted parent. Tests `test_f4_a_merge_of_main_carrying_a_done_flip_passes_in_a_linked_worktree` and `…_typed_into_that_merge_…_is_refused` |
| F5 board 409 for a worktree refusal | Closed | `store.LinkedWorktreeError(CairnError)`; `server.py` `_create_issue` catches it before the plain `CairnError` fallback and answers 403 `refused` |

**Seceng's tightening, accepted.** In a linked worktree, any added comment header whose author is not the committer's `git config user.name` is refused, even when it is the only author. This depends on the git-name rule: `--author` on `cairn comment` must equal the role name.
- Header authors across the tracker today are role names, apart from 3 historical suffixed ones (`qa-100`, `qa-engineer-97`, `devops-engineer-97`). Those are committed already, so they are never counted again.
- An unset `user.name` refuses every added header in a worktree, which fails closed.
- The main checkout keeps the more-than-one-author rule, so the lead's sweeps are unchanged.
- Tests: `test_a_teammate_adding_its_own_comment_in_its_worktree_passes`, `test_one_foreign_author_is_refused_in_a_linked_worktree_and_named`, and `test_the_main_checkout_keeps_the_more_than_one_author_rule`.

## POLY-79i at f78a5b25 (pre-push hook), with 9557b2e2 (helper move) and cca21205

Verdict: **accept.** One minor finding (F6), which fails closed and does not block.

| Ruling item (Q2b) | Result | Evidence |
|---|---|---|
| 1 Shim | Matches | `.githooks/pre-push`: `cairn.py` from `--show-toplevel`; non-`feature/` refs and deletions pass; `worktree-*` refused; a missing `cairn.py`, or `invalid choice` for the subcommand, refuses in a linked worktree and passes in the main checkout |
| 2 Non-fast-forward | Matches | `hooks_push._judge_ref`: `merge-base --is-ancestor <remote> <local>` |
| 3 Family | Matches | `cairnlib.branch.FEATURE_BRANCH_RE` and `family_id`; family = the id and its children |
| 4 Selection by author | Matches, **F6** | `_authors` (merge-base..sha, `%an`/`%ae`); an agent email holding no issue is refused; others pass |
| 5 Scope source | Matches | `_tree_issues` on `refs/remotes/origin/<branch>`, materialised with `config.yml` into a temp data dir; `guard-push` takes `scope_rel_dir` for the own-file allowance; present-locally-absent-remotely refused; no ref → refused when linked, warning in the main checkout |
| 6 Identity | Matches | `_check_identity`: `--local user.name` refused; worktree `user.name` must be a role stem |
| `cairnlib` self-contained | Holds for this loop | `cairnlib/worktree.py` and `cairnlib/branch.py` import only the standard library. This branch adds no import of a top-level script to `cairnlib`. Already true before the loop and outside its scope: `estimate.py` lazily imports `backfill_tokens`, `otel_receiver` and `loop_stats` |

**F6 (minor, fails closed): an author holding several family issues is judged against only one.** `held` maps assignee → issue id, and the last id in sort order wins.
- **Siblings under one parent:** equivalent, because `guard-push` unions same-parent, same-assignee siblings.
- **An author who holds the parent and a sub-issue:** that author is judged against the sub-issue's scope only. Today devops-engineer holds `POLY-79` and `POLY-79e/h`. A commit inside the parent's `paths:` but outside the sub-issues' would be refused.
- **Fix, when it bites:** judge against the union of every family issue the author holds.
- No hole: the result is only ever stricter.

**Notes:**
- `_authors` depends on a fresh `origin/main`. After a merge of a newer `main` on a stale ref, `main`'s agent authors fall inside the range and are refused as holding no issue. That fails closed, and `git pull origin main` refreshes the ref.
- The shim passes git's remote name and URL through to the subcommand, which accepts them.

## F6: bee3eb8a, corrected by 5001680c; validation in c8c44303; tests 4214f41a, b39493eb

**bee3eb8a: my acceptance was wrong.** `hooks_push._judge_ref` grouped the family issues by assignee and passed every other held issue as `also_held`, so `guards.cmd_guard_push` unioned their `paths:`. For an author who holds the parent and a sub-issue (devops-engineer: `POLY-79` with `79e` and `79h`), that union took in the parent's whole-loop `paths:`. Every devops commit then passed against the loop's entire scope. That contradicts ruling Q2 item 5, which says a sub-issue's scope never includes its parent's `paths:`. I accepted it without checking the parent case, and I missed it.

**5001680c: accept.** When an author holds sub-issues, only those sub-issues are judged and unioned (`subs = [i for i in ids if parent is not None]`). The parent counts only when it is all the author holds. That matches Q2 item 5 and closes F6 as intended.

**c8c44303, validation: accept.** `also_held` entries now go through the same `validate_path_glob` loop as the primary's and the siblings' `paths:`. A malformed entry exits 2 with its index, not a traceback.

## Filing rule: c8c44303; tests 6fa50750

**Accept.** `hooks_push._is_a_filing` lets an issue file that is absent from origin's copy pass as a filing only when all four of these hold:
1. The push is from the main checkout (`not linked`).
2. A commit in `origin/<branch>..<pushed sha>` adds that file (`--diff-filter=A`).
3. Every adding commit's author email is not an agent's.
4. No commit in that range is an agent's.

Each condition closes a case:
- 1 keeps a teammate's worktree on the strict rule.
- 2 and 3 tie the exception to the lead's own filing commit.
- 4 stops a mixed push from using the working-tree scope to carry agent commits judged against an unpublished issue.

The issue being filed is not in the origin-copy scope, so no author is judged against it. That is safe, because condition 4 means no agent commit is in the range. Fails closed: an agent who committed before the lead filed that agent's sub-issue is refused as holding no issue until the filing is pushed on its own.

## POLY-79e stage 2 at 32dc13e5 (vendored Mermaid, strict mode, CSP)

**Accept.**
- `scripts/vendor-mermaid.sh` downloads the npm tarball for the pinned 11.17.2 and checks its sha512 against the committed `MERMAID_INTEGRITY`, which is npm's `dist.integrity` (computed over the tarball). Only after that check does it extract `package/dist/mermaid.min.js`, so the bundle comes out of a verified archive. The script no longer rewrites the loader.
- `.gitignore` un-ignores exactly that one file.
- `docs/_assets/mermaid-init.js` loads `../_assets/vendor/mermaid.min.js` with `securityLevel: "strict"`, and there is no CDN reference left.
- `serve-docs.py` sends `Content-Security-Policy: script-src 'self'; connect-src 'self'` from the shared header method.
- No doc page has an inline `<script>` or `on…=` handler, so the CSP blocks nothing the docs use.

One gap: nothing re-checks the **committed** bundle against the pin afterwards. A hand edit of `mermaid.min.js` would go unnoticed until the next vendoring run. A cheap test that hashes the committed file and compares it with a committed sha256 would close it; this is optional.

## Styled screens and header: 26e0dd94, eb04a21b; tests `tests/workflow/test_docs_csp_pages.py`

**Accept.**
- 26e0dd94 moves the styled screens' 15 inline scripts and 92 `onclick` attributes into files under `docs/DESIGN/styled-screens/js/`, with one shared `sidebar.js`. A scan of every `docs/**/*.html` now finds no inline `<script>` body, no `on…="` attribute, and no `<iframe>`, `<object>`, `<embed>` or `<base>`. Every off-site URL is an `<a href>`, which is navigation, not a resource load. So `script-src 'self'` breaks nothing that is served, as ruling Q6 requires.
- eb04a21b widens the header to seven directives. `object-src 'none'`, `base-uri 'none'` and `frame-ancestors 'none'` close plugins, a re-pointed relative URL, and the framed comment form posting same-origin. `img-src 'self' data:` and `font-src 'self'` close the CSS channels that could carry data to another host.
- The ruling's Q6 step 4 now quotes the header as served.

Optional, not required by Q6: there is no `default-src` or `style-src`, so a stylesheet from another host would still load if HTML were ever injected. It carries no data out, since images and fonts are closed. There is also no `form-action`, so an injected form could post off-site when clicked. `default-src 'self'; form-action 'self'` would close both, if seceng wants the catch-all.
