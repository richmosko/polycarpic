# POLY-79 — gate-1 ruling: tracker, guard and local-server tooling

Owner: architect (POLY-79b). Base: `01153013`. All items below are decided by the Principal. Security conditions are seceng-79's. The draft and the three security reads are hand-off files, not tracked; this file is the record.

## 0. What these guards are

`guard-commit` (pre-commit), the new `pre-push` hook and `guard-push` are **carelessness guards**:
- `--no-verify` skips both hooks.
- The author name is forgeable.
- `guard-push` takes its scope from issue files the audited agent can edit.
- All agents push with one deploy key and run as one OS user, so per-agent attribution cannot be made to hold.

The controls that hold against a hostile actor are branch protection, the strict `cairn` check, gitleaks over every commit, and review. SECURITY does not rely on these guards. Every rule below is judged against a careless actor.

**Git name rule (applies to Q2, Q4, the hook).** A teammate's git `user.name` is its **role name exactly**, the `name:` field of `.claude/agents/<role>.md`. It is set with `git config --worktree`. A suffix such as `-79` lives only in the mailbox name.

**Linked-worktree test (shared by Q1, Q4, the hook).** A path is in a linked worktree iff `git rev-parse --git-dir` ≠ `git rev-parse --git-common-dir`, run with `cwd` set to that path. For cairn writes, the path tested is the **data dir**, never the process cwd. The helper is `is_linked_worktree(path)` in `scripts/cairn/cairnlib/worktree.py`, together with the `--git-dir`/`--git-common-dir` discriminator it uses. `cairnlib` is the self-contained engine (POLY-58), so nothing in `cairnlib` imports a top-level script. Top-level scripts (`worktree_root.py`, `run_tests.py`, the hook) import from `cairnlib`, and `worktree_root.py` keeps re-exporting its existing names for its current callers. Nobody writes a second copy.

**Refusal tests.** Every refusal test asserts the exit code **and** the path or name in stderr. Each is shown red against the code at `01153013` before the build, and each refusal has a positive case beside it.

## Q1. Issue-ID allocation across worktrees — 79g (`lint.py`, `store.py`, `cli.py`)

1. Allocation (`cairn new`, sub-issue letters, the board's `POST /api/issue`) refuses when the data dir is in a linked worktree. The message tells the agent to hand the draft to the lead. Outside git, allocation is allowed. The refusal lives in the shared allocation path (`store.py`), so the board inherits it. The refusal is a `LinkedWorktreeError` (a `CairnError` subclass), which the board answers with 403 `refused`.
2. A cross-branch duplicate **warning** in `cairn check` and after `cairn new`. For each `refs/remotes/origin/*`, run `git ls-tree --name-only <ref> process/cairn/issues/ process/cairn/archive/issues/`. Warn on a stem present on two refs and absent from `origin/main`, whose `title:` differs. It is never an error, because it would fail one PR on another branch's push.
3. An **error** in `cairn check` for one stem present in both `issues/` and `archive/issues/`, if not already enforced.
4. Git's add/add conflict at merge stays the backstop.

Tests:
- `cairn new` in a linked worktree → refused, no file written.
- `--data-dir <worktree>` from the main checkout → refused.
- The main checkout → allocates.
- Two refs with the same stem and different titles → warning naming both refs; the same title → no warning.
- A stem in both `issues/` and `archive/issues/` → error.

## Q2. `guard-push` — 79f (`guards.py`)

1. **Per-commit rule stays.** Merges are not squashed, so a path added and then reverted is in `main`'s history. The stderr report splits paths into "in the net diff" and "touched, then reverted — still in history". An already-pushed false positive goes to the lead and the Principal; the assignee has no waiver.
2. **Merge commits are judged.** For merge commits in range, add the paths from `git log --merges --cc --name-only`, attributed by the merge's own author. Feed them into **both** the touched set and `_files_added_by_author`.
3. **Own-file allowance.** `process/cairn/issues/<ID>.md`, and each same-parent, same-assignee sibling's own file, are allowed. The parent's issue file and `archive/issues/<ID>.md` are not.
4. **`--head <sha>`.** The range is `merge-base(<main-ref>, <sha>)..<sha>`, with `HEAD` used nowhere when the flag is given. The default stays `HEAD`.
5. **The parent's `paths:` are not unioned** into a sub-issue's. When work moves, the lead runs `cairn set <sub> paths=…` before the push.

Tests:
- An evil merge by the assignee adding an out-of-scope file → exit 1.
- An evil merge adding a non-tracker file under `process/` → refused as a leaked hand-off.
- A conflicted merge of `main` resolved verbatim → passes.
- An add-then-revert → exit 1, listed under "still in history".
- The own file and a sibling's file → pass; the parent's file → exit 1.
- `--head` on a sha other than HEAD, where that sha carries a stray and HEAD is clean → exit 1.

## Q2b. `pre-push` hook — 79i (`.githooks/pre-push`, `hooks_push.py`)

A shim plus a `cairn hook-pre-push` subcommand. Git passes one stdin line per ref: `<local ref> <local sha> <remote ref> <remote sha>`.

1. **Shim.** It resolves `cairn.py` from `git rev-parse --show-toplevel`, the worktree where the hook runs, never from its own location. It passes through, without calling cairn, every remote ref outside `refs/heads/feature/`: tags, deletes (local sha all zeros), `phase/*`, `metrics`. There are two exceptions:
   - A remote ref `refs/heads/worktree-*` → refused.
   - On a `feature/*` push from a linked worktree, a missing `cairn.py` or a missing `hook-pre-push` subcommand → refused with "merge main". In the main checkout, the missing-`cairn.py` case exits 0, as `pre-commit` does.
2. **Non-fast-forward.** For `feature/*`, a remote sha that is not all zeros and is not an ancestor of the local sha (`git merge-base --is-ancestor`) → refused.
3. **Family.** The family id comes from the remote ref (`feature/poly-79-…` → `POLY-79`). Lettered branch names use the one parser in `scripts/cairn/cairnlib/branch.py`, which `check_feature_branch_invariant.py` and the hook both import.
4. **Selection by commit author, not pusher.** Collect the distinct `%an` in `merge-base(origin/main, <local sha>)..<local sha>`.
   - Each author who is the `assignee:` of family issues → one `guard-push --head <local sha>`, against the union of the `paths:` and own files of every family **sub-issue** that author holds. The parent's `paths:` count only when the parent is all the author holds.
   - An author whose email is `*@agents.polycarpic.local` and who holds no family issue → refused: "you hold no issue on feature/<id>".
   - Other authors (the Principal's `richmosko`) select nothing.
   - So the lead's push of a teammate's commits is audited, and the lead's and the Principal's own commits pass.
5. **Scope source.** Read `paths:`, `assignee:` and the siblings from `refs/remotes/origin/<feature-branch>`.
   - Issue present in the working tree, with a matching assignee, but absent from that ref → refused: "run `git fetch origin <branch>` and push again". The exception is a **filing**: a push from the main checkout in which the commit adding that issue file is in `origin/<branch>..<local sha>`, its author is not an agent, and no commit in that range is an agent's.
   - Ref missing, in a linked worktree → refused.
   - Ref missing, in the main checkout → working tree, with a warning.
6. **Identity.**
   - Refuse when `git config --local user.name` (the shared `.git/config`) is set at all.
   - In a linked worktree, refuse when `git config --worktree user.name` is unset, or is not a role stem in `.claude/agents/*.md`.
7. `--no-verify` needs the Principal's word, asked through the lead, each time; the lead does not hold that authority. The protocol text says so (79h).

**`core.hooksPath`.** The shared `.git/config` holds the relative `.githooks`, written by the SessionStart hook, so each worktree runs its own checkout's hooks. Resolving `cairn.py` per worktree (item 1) keeps the hook and the code it calls from one checkout, under either value. `.claude/settings.json` is unchanged. The `pre-commit` shim gets the same resolution (79f).

**Tests (red on the fault unless marked positive):**
- A role-named author touching a stray file → refused.
- The lead (`richmosko`) pushing a teammate's stray commit → refused.
- An agent-email author with no family issue → refused.
- A suffixed or non-role worktree `user.name` → refused.
- A local-scope `user.name` set → refused.
- Issue present locally but absent from the stale remote copy → refused.
- A linked worktree with no remote-tracking ref → refused.
- `paths:` widened in the working tree only → refused.
- A `worktree-*` remote ref, including through `push.default=current` → refused.
- A non-fast-forward push to `feature/*` → refused.
- A pushed sha other than HEAD carrying a stray → refused.
- A linked worktree's hook runs that worktree's `cairn.py` under the absolute `hooksPath`.
- Positive cases: a clean push passes; a `phase/*` push from a tree without the subcommand passes; tag and delete pushes pass.

## Q3. `guard-commit` and merges — 79f (`guards.py`)

1. Find the merge state with `git rev-parse --git-path MERGE_HEAD`. Parse every line (an octopus merge has several) and judge each parent on its own.
2. Accept a parent only if it is **reachable from a remote-tracking ref** (`git for-each-ref --contains <sha> refs/remotes/origin` returns at least one line). Code and docs say "reachable from a remote-tracking ref", never "pushed". An unaccepted parent is ignored, and today's HEAD-only rule applies.
3. Per staged tracker file, the baseline header multiset is the per-line **maximum** over `HEAD:<path>` and each accepted `<parent>:<path>`. For a rename, the `HEAD` copy of the source joins the baseline. Added headers are the staged headers minus the baseline, both as multisets. More than one author → refuse, as today.
   In a linked worktree the rule is stricter: any added header whose author is not the committer's `git config user.name` is refused, even alone. The main checkout keeps the more-than-one-author rule.
4. MERGE_HEAD only. `CHERRY_PICK_HEAD`, `REVERT_HEAD` and `merge --squash` keep the HEAD-only rule.
5. Known limit, unchanged: edits to the **body** of another author's existing comment are not seen.

Tests:
- A foreign header in neither parent → refused, author named.
- MERGE_HEAD forged to a sha reachable from no remote-tracking ref, carrying a foreign header → refused.
- An octopus merge where only an unreachable parent carries the header → refused.
- Positive: a conflicted merge of `main` passes, **in a linked worktree** and in the main checkout.

## Q4. Lead identity and the done-flip — 79g (write path), 79f (`guard-commit`), 79h (skills)

1. Any write of `status: done` refuses when the data dir is in a linked worktree. The refusal is in the shared frontmatter write path, so it covers `cairn set`, `cairn close` (`estimate.py`), `flow.py` and the board's `POST /api/issue/<id>`.
2. `guard-commit` refuses a commit in a linked worktree whose staged diff changes `status:` to `done` in any issue file, unless an accepted merge parent already has that file `done`.
3. `merge-pr` and `finish-feature` state it: the lead commits from the main checkout. `git -C <worktree>` takes that worktree's identity and does not count as the main checkout.

Tests:
- `cairn set status=done` in a linked worktree → refused, file unchanged.
- The same for `cairn close`.
- One test per other entry point that can write `done`.
- `--data-dir <worktree>` from the main checkout → refused.
- A hand-edited `done` committed in a linked worktree → `guard-commit` refuses.
- Positive: the main checkout passes.

## Q5. `test_run_guard` — 79h (`.claude/hooks/_test_run_shared.py`)

A `unittest discover` is allowed only when **every** runner invocation on the line passes all three checks:
- it gives **exactly one** start dir, in any of the forms `-s X`, `-sX`, `--start-directory X`, `--start-directory=X`, or the first positional after `discover`;
- that dir, after stripping a leading `./` and a trailing `/`, equals an entry of the closed list `("tests/infra/ops", "tests/infra/operator")`;
- it has no `..` segment and is not absolute.

Add a new `find_all_runner_invocations`. `find_runner_invocation` stays as it is, because `test_run_record` and `loop_stats` share it. A coupling test fails when the list and `ci.yml`'s `discover -s` lines differ. `TEST_CMD_TOKENS` and `.claude/settings.json` are unchanged.

Tests:
- The five forms with an allowed dir → pass.
- `..` → refused; an absolute path → refused.
- `discover -s tests` → refused; `run_tests.py` → refused.
- Two `-s` → refused; a positional dir plus `-s` → refused.
- An allowed run chained with `&& cd scripts/cairn && python3 -m unittest discover -s tests` → refused. An unquoted newline separates commands the same way `&&`, `||`, `;` and `|` do.
- The coupling test.

## Q6. Mermaid and the two local servers — 79e

In build order:
1. **Request checks, both servers** (`scripts/serve-docs.py`, `scripts/cairn/cairnlib/server.py`):
   - a present `Origin` that is not the server's own loopback origin → 403;
   - a `Host` that is not `127.0.0.1:<bound port>` or `localhost:<bound port>` → 421, on GET as well as POST;
   - a POST without `Content-Type: application/json` → 415.
   Tests per server: foreign `Origin` → 403; `text/plain` → 415; foreign `Host` → 421 on POST and GET (the board's SSE stream included); same-origin → 200. Existing board POST tests that lack the header are fixed (79c).
2. **One dispatch run** (`gh workflow run ci.yml --ref <branch>`), with `test_docs_mermaid_linebreaks.py` printing why it skipped. It runs **before step 4 lands on the branch**.
3. **Vendored Mermaid.**
   - Commit the UMD build pinned to one exact version at `docs/_assets/vendor/mermaid.min.js`, un-ignored for that one file.
   - `vendor-mermaid.sh` downloads the npm tarball for the pinned version and checks it against the committed `MERMAID_INTEGRITY` (npm's `dist.integrity`, sha512 over the tarball) before extracting the bundle. It writes the bundle's own sha256 to the committed `docs/_assets/vendor/mermaid.min.js.sha256`, and a test fails when the committed bundle no longer matches it. It no longer overwrites `mermaid-init.js`.
   - The **current** loader is ported to `window.mermaid`.
   - If step 2 shows Chrome missing on the runner, add an install step to the job.
4. **CSP** on every docs-server response: `Content-Security-Policy: script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; img-src 'self' data:; font-src 'self'; form-action 'self'`. It lands with or after step 3. There is no `default-src`: `style-src` would fall back to it and block the docs' inline styles. No served page carries an inline `<script>` or an `on…=` attribute; the styled screens load theirs from `docs/DESIGN/styled-screens/js/`.
5. **`securityLevel: "strict"`.** No doc uses a `click` directive. If the line-break test shows `<br/>` lost under strict, step 5 is dropped and goes back to the lead.

## Addendum 1 — CI timings ingest, per-runner `suite_seconds_added`, close-cost measurement (79h)

**Ingest: `scripts/cairn/ingest_ci_runs.py`.** Arguments: `--branch <feature-branch>`, `--metrics-dir <dir>` and `--gh <path>`.
- `--branch` defaults to the current branch.
- `--metrics-dir` defaults to the main checkout's `process/cairn/metrics`, through `worktree_root.py`.
- `--gh` defaults to `gh`. A test passes a stub executable here; there is no PATH patching.

Steps:
1. `<gh> run list --branch <b> --workflow ci.yml --json databaseId,status --limit 100`, keeping completed runs only.
2. For each, `<gh> run download <id> --pattern 'ci-test-runs-*' --dir <tmp>`.
3. Read each `ci-test-runs.jsonl`. Accept a line only when `who == "ci"` and `runner` starts with `ci:`. Keep only the schema keys (`ts who gate full runner sha branch seconds jobs files tests skipped ok failures errors session`) and drop every other key.
4. **Dedupe key:** `(session, runner, ts)`. A line whose key is already in `test-runs.jsonl` is skipped, so a re-run of the ingest appends nothing.
5. Append new lines to `<metrics-dir>/test-runs.jsonl`. The `/finish-feature` metrics step adds `ingest_ci_runs.py` before its existing `git -C process/cairn/metrics commit … test-runs.jsonl` line (`finish-feature/SKILL.md:72-73`), so that commit carries the rows.

Exit codes: 0 for ingested or nothing to do; 1 when `gh` fails, with the file unchanged and the skill treating it as a warning. The script refuses to run when `GITHUB_ACTIONS=true`: **CI never writes the repo.** CI's role ends at uploading the artifact (POLY-96 ruling §3).

The test stub reads its argv. For `run list` it prints fixture JSON. For `run download` it copies fixture files into `--dir`. It appends its argv to a log file the test asserts on.

Ingest tests:
- Two runs × two artifacts → four lines appended, and an extra fixture key is dropped.
- Ingest run twice → no duplicates.
- A line with `who != "ci"`, or a runner without `ci:` → rejected and named.
- An in-progress run → not downloaded.
- The stub exits 1 → exit 1, file byte-identical.
- `GITHUB_ACTIONS=true` → refused.
- No file outside `--metrics-dir` changes.

**`loop-stats` per runner** (`loop_stats.full_run_stats`):
- Records are bucketed by the literal `runner` (`run_tests`, `unittest`, `ci:<job>`), and a record with no `runner` goes in `"local"`. Non-`ci:` runners are never merged into one bucket.
- Inside each bucket, today's rule applies unchanged: largest `jobs` group, last minus first, None under two records.
- New key `suite_seconds_added_by_runner: {runner: float|None}`, and `full_suite_runs_by_runner: {runner: int}`.
- The existing scalar `suite_seconds_added` is the **`run_tests` bucket's** delta: the cairn suite, which the soft cap reads. Its only consumer is `loop_stats.py`.
- The text output prints one line per runner, sorted: `suite_seconds_added[ci:unit]: 12.0`.

Tests:
- Two `run_tests` and two `ci:unit` full runs → each bucket's delta; the scalar equals the `run_tests` delta. This is red today, because the scalar mixes them.
- A `unittest` full run between them → its own bucket; the scalar and the `run_tests` bucket are unchanged.
- One local and one CI run → the scalar is None and both buckets are None.
- `ci:unit` and `ci:db` are never diffed against each other.
- A record without `runner` → `"local"`.
- The JSON carries both new keys; the text carries the sorted lines.

**Close-cost under-count: deferred to POLY-143,** where the measured cause is recorded. POLY-79 makes no fix. The measurement method, kept for that issue:
- `cairn close` counts only `token-usage.jsonl` lines with `source == "otel"`, `issue ==` the sub-issue id and `role ==` the assignee, inside its window (`actuals.py:79-84`).
- For POLY-138a, take the window from `git show aaef2ee3:process/cairn/issues/POLY-138a.md`; do the same for POLY-137g at its close commit. Sum `process/cairn/metrics/token-usage.jsonl` otel lines in that window grouped by `(issue, role)`, and compare with the closed figure. The cause is whichever group holds the missing cost: a parent id, `main`, a suffixed role, or `subagent-unattributed`.

## Not verified

- That a clean `git merge` runs `pre-merge-commit` and not `pre-commit`, and that `git -C <worktree> commit` takes that worktree's identity. Both are documented git behaviour; neither was run.
- That `pre-push` runs with the cwd at the worktree root, and that `git pull --rebase origin <branch>` updates `refs/remotes/origin/<branch>`. Documented; not run.
- The `--cc --name-only` output on a real evil merge.
- Why the Mermaid test skips on CI.
- Whether gitleaks flags the bundle, and whether `<br/>` survives strict mode.
- What wrote the absolute `core.hooksPath` seen at the start of the loop. It reads relative now.
- Line and test counts in the draft were estimates.
