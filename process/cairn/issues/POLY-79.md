---
id: POLY-79
title: Tracker and worktree tooling follow-ups
status: done
milestone: POLY-D
parent: null
blocked_by: []
assignee: devops-engineer
paths: [scripts/cairn/**, .claude/hooks/**, .claude/skills/**, .claude/agents/**, scripts/serve-docs.py, scripts/serve-docs.sh, scripts/export-pdf.sh, tests/workflow/**, process/TRACKER.md, process/WORKFLOW.md, process/cairn/issues/POLY-79*.md]
labels: [tooling]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/191
created: 2026-09-28
updated: 2026-12-03
---

Umbrella for tooling gaps found while running the Plan team in parallel worktrees on 2026-09-28: issue-ID collisions, the hand-off location rule, priority validation at creation, and guard-push counting add-then-remove as a touch. Add further items here rather than filing one issue each.

## Context

Umbrella for tooling gaps surfaced 2026-09-28 while running the Plan team in parallel worktrees. Add further items here rather than filing one issue each.

## Items

- [x] **Issue-ID allocation collides across worktrees.** `cairnlib.store._next_id_candidate` scans the local `process/cairn/issues/` directory, so two agents in separate worktrees both allocate the same next ID (team-lead and architect both created POLY-76 on 2026-09-28; the lead's was renumbered to POLY-78 by hand). Options: reserve IDs through a shared counter file on `main`, scan every worktree in `git worktree list`, or make the lead the only allocator and have teammates request IDs. Decide and implement; add a `cairn check` rule that flags duplicate IDs across branches if cheap. — scripts/cairn/tests/test_tracker_write_path.py: AllocationInALinkedWorktreeTests, DuplicateStemTests
- [ ] **Teammates in worktrees cannot reach the shared `temp/` or their agent memory.** Not a project hook: the harness's worktree isolation blocks writes outside the worktree, and both dirs live in the main checkout. Consequence seen 2026-09-28: the architect committed a hand-off under `process/reviews/POLY-C/`, which is tracked and triggers the full CI suite (POLY-74). Rule, to be written into `process/WORKFLOW.md` and every agent brief: hand-offs go to `temp/` **inside the teammate's own worktree** (gitignored there too) and the pointer sent to the lead is the absolute path; `process/reviews/<milestone>/` is only for rulings that are meant to be committed. Agent memory for worktree-bound teammates is a harness limitation to record, not fix here. — not fixed and not deferred: the cause is the harness's worktree isolation, which no project file controls. `temp/` is per-worktree by rule (process/WORKFLOW.md); agent memory for worktree teammates stays a recorded limit.
- [x] **`cairn guard-push` counts a path added and removed within the range as touched.** A feature branch that briefly committed an out-of-scope file and then removed it is blocked even though the net diff against `main` is clean (POLY-78, 2026-09-28; fixed by rewriting unpushed commits). Decide whether the guard should judge the net diff, the per-commit touches, or both, and document it in TRACKER.md. — scripts/cairn/tests/test_guard_push_poly79.py: RevertedInHistoryTests (per-commit rule kept by the Principal's decision 2; reverted paths are reported separately)
- [x] **Lead commits made from a teammate's worktree carry the teammate's git identity.** The lead's POLY-80 tracker done-flip (a771961) was authored as devops-engineer because it was committed inside that worktree, and guard-push attributes by author name, so it tripped the same check a real leak would. Either set the lead's identity explicitly (`git -c user.name=... commit`) in the merge flow, or have guard-push exempt the tracker done-flip commit shape. Document in the merge-pr skill. — tests/workflow/test_poly79_skill_and_brief_text.py: LeadCommitsFromMainCheckoutTests, GitNameIsTheRoleNameTests
- [x] **`cairn new` accepted `--priority high` and only failed at `cairn check`.** Validate the P0–P3 vocabulary at creation time. — scripts/cairn/tests/test_tracker_write_path.py: PriorityAtCreationTests

## Comments

### @team-lead — 2026-10-20

Tooling gap (2026-10-20): `test_prices_table` fails locally whenever the metrics worktree is present — `scripts/cairn/board/prices.json` has no rates for `claude-haiku-5-5` and `claude-sonnet-5-5`, which appear in `process/cairn/metrics/token-usage.jsonl`. CI passes only because the metrics file is absent there, so a local `--gate green` cannot go clean until the two rows are added. Owner: devops-engineer.

### @team-lead — 2026-10-31

Follow-ups from POLY-79a (2026-10-31): (1) `scripts/cairn/check_feature_branch_invariant.py` can't derive an issue ID from sub-issue branches like `feature/poly-79a-*`; it bails instead of checking. (2) `tests/workflow/test_docs_mermaid_linebreaks.py` skips on CI because the CDN-loaded Mermaid never renders on the ubuntu runner (cause unconfirmed). Point the test at the vendored bundle from `scripts/vendor-mermaid.sh` so the line-break check runs in CI.

### @team-lead — 2026-11-10

Two closing-completeness gaps found at the POLY-84 pre-merge audit (2026-11-10), both process, both for the skills:
1. `/finish-feature` has no "regenerate PDF artifacts" step; `/finish-doc-update` does. Feature loops that bump ARCH/SECURITY (POLY-82, 83, 84) left `docs/*/*.pdf` stale on GitHub until 57a6f64. Port step 2 of finish-doc-update into finish-feature (affected docs only; own commit).
2. Acceptance criteria were closed unticked (POLY-83: 17/17; POLY-84 fixed in ae0b415). Add to `/finish-feature` step 3 or `/merge-pr` pre-flight: the assignee ticks each criterion `- [x] … — <file>: <test>` naming the proving test, as one chore commit before the PR opens.

### @team-lead — 2026-11-10

From POLY-96 (ruling `process/cairn/reviews/POLY-96/ruling.md` §3, O1; user-approved 2026-11-11): the ingest half of CI timings moves here. POLY-96's CI jobs upload `ci-test-runs-<job>` artifacts in the `test-runs.jsonl` schema (`who: "ci"`, `runner: "ci:<job>"`); CI never writes the repo (SECURITY S96-14).

To build here:
- At `/finish-feature`, `gh run download` the artifacts for the branch's CI runs into the metrics worktree and append them to `process/cairn/metrics/test-runs.jsonl`.
- `cairn loop-stats` computes `suite_seconds_added` per `runner`, so a CI full run is compared with CI full runs and never with a local one.

### @team-lead — 2026-11-10

`cairn guard-commit` has no merge-commit exemption (found 2026-11-11, merging `main` into `feature/poly-128-*` after PR #109). A merge of `main` stages the incoming `process/cairn/issues/POLY-62.md`, whose already-merged comments are by two authors, and the pre-commit hook refuses it as a foreign uncommitted hunk. `guard-push` already skips merges (`--no-merges`); `guard-commit` does not look at `MERGE_HEAD`. That one merge (`e58f509`) was committed with `--no-verify`, approved by the Principal for that commit. A fix must let a merge commit through without opening the pathspec-commit case the guard exists for. Batch it with the `guard-push` issue-file allowance.

### @team-lead — 2026-11-10

Two tooling follow-ups from the POLY-102 loop, confirmed by the Principal (2026-11-11):
- No writes to a bare `/tmp` path. A teammate wrote two world-readable files straight to `/private/tmp` (deleted). Add one line to the shared worktree-protocol block in every `.claude/agents/*.md`: scratch goes to the session scratchpad or the worktree's `temp/`.
- `scripts/export-pdf.sh` never removes its temporary Chrome profile (`TMP_PROFILE="$(mktemp -d)"`); 55 `print-pdf-*` folders sat in `/private/tmp`. Remove it on exit with a `trap`, check `scripts/print-pdf.mjs` for the same, and clear the existing folders.

### @team-lead — 2026-11-11

From the POLY-86 and POLY-95 loops (2026-11-11), add to the umbrella. (1) `guard-commit` blocked a second conflicted merge of `main` (cfe676c, into `feature/poly-86-*`; committed with `--no-verify`, approved by the Principal for that commit only). (2) A fresh worktree has no `apps/web/.svelte-kit/`, so 33 `db` tests fail locally until `svelte-kit sync` runs; two teammates hit it. Run the sync in the worktree protocol or in the db test setup. (3) A worktree-bound teammate cannot write its agent memory (architect-86's lesson was lost: a code-read verdict missed four defects the running app showed, and its CI-time estimate came in low).

### @team-lead — 2026-11-21

From the POLY-137 and POLY-138 loops (2026-11-21):
- `scripts/cairn/tests/test_otel_receiver_watchdog_attribution.py` (`ForeignSessionFilterTests`, "own session is kept") failed in three full-suite runs on a loaded machine (qa's gate and delta, and the lead's first finish gate) and passed alone every time (4 runs) and in the next full run. It waits on a 5-second flush deadline. Make it independent of load.
- `cairn close` under-counts cost for some suffixed teammates: POLY-138a first closed at $0.16 against POLY-137a's $13.19 for the same kind of stage, and POLY-137g closed with no cost at all. Check how the receiver attributes `architect-138` and `ux-designer-137` to the assignee.

### @team-lead — 2026-11-22

From the POLY-97 loop (`red-run.md`): three `tests/infra/image/postgres.test.ts` cases (lines 113, 121, 184; each `expected +0 not to be +0`) fail on macOS Docker Desktop, whose bind mounts do not refuse the file reads the tests expect, and pass on Linux CI. Local-only; either skip them on darwin with a named reason or run them in a Linux VM.

### @team-lead — 2026-11-22

From the POLY-99 loop (PR #150): the PreToolUse `test_run_guard` hook refuses `python3 -m unittest discover -s tests/infra/ops -t tests/infra/ops` on the host ("refusing an un-tiered full-suite run … python3 run_tests.py --gate …"), although that is CI's own command for the product's operator unit tests and has nothing to do with the cairn suite the guard protects. Builder and qa therefore ran those tests file by file, which hid a cross-file `sys.modules` leak that failed 132 of 222 cases on CI. Narrow the guard to the cairn suite (`scripts/cairn`), or give product test directories a sanctioned whole-directory run. Until then, briefs say: run each CI step's exact command, in the CI image where the host guard blocks it.

### @team-lead — 2026-11-23

From the POLY-100 loop (2026-11-23): the worktree guard refuses compound commands that contain "git" anywhere, including inside "github" (a `cd … && curl https://api.github.com/…`, an `eval` around `gh`). Two teammates (seceng, architect) answered a refusal by moving the command into a script file or splitting the word, and disclosed it themselves (`process/cairn/reviews/POLY-100/build-review.md`, ruling §M). The commands were GitHub reads. Two follow-ups: (1) the pattern should match git as a command word, not a substring, so `gh` and `curl` to GitHub are not refused; (2) every spawn brief says a refused command is run in the plain form the hook asks for or goes to the lead. The hook is the Principal's to change; the lead does not edit hooks or settings.

### @team-lead — 2026-12-02

Feature started. Branch: `feature/poly-79-tracker-worktree-tooling`.

### @team-lead — 2026-12-02

Principal's decisions, 2026-12-02 (draft ruling by architect-79, security reads by seceng-79; the ruling is filed under POLY-79b):
1. ID allocation: the lead is the only allocator; `cairn new` refuses in a linked worktree; cross-branch duplicate check as a warning.
2. guard-push: per-commit rule kept, merge commits checked; not run in CI in this loop. A pre-push hook is built, with seceng's conditions; the git name is the role name exactly; an agent author holding no issue on the branch is refused; non-fast-forward pushes to feature branches are refused.
3. guard-commit: merge baseline against both parents, as designed with seceng's conditions; own and sibling issue files allowed in guard-push.
4. Done-flip: refused in the write path when the data dir is in a linked worktree, plus a guard-commit check.
5. test_run_guard: fixed allow-list of the two start dirs CI runs, with seceng's two conditions.
6. Local servers and Mermaid: request checks on both servers (built first), script rule on the docs server, pinned vendored Mermaid, strict mode.
Found on the way: both local servers accept a POST from any website (servers stopped until the fix lands); guard-push matches author to assignee exactly, so suffixed teammates' commits were never checked. Estimate: $132 across sub-issues b to i (devops-79's range $107–157). Out of this loop, left on POLY-143: `svelte-kit sync` in fresh worktrees, three macOS `postgres.test.ts` cases. The worktree guard that refuses "git" as a substring is the harness's own; no project change can fix it.

### @team-lead — 2026-12-02

Decision 8 (Principal, 2026-12-02): the close-cost under-count is not fixed in this loop; the measured cause is recorded on POLY-143.

### @team-lead — 2026-12-02

PR opened: https://github.com/richmosko/polycarpic/pull/191. Awaiting Validate.

### @team-lead — 2026-12-03

Validate passed; merging via PR #191 on the Principal's word ("merge, leave the criterion as written"). Closing. The unticked criterion (worktree teammates cannot reach shared temp/ or agent memory) stays as written: a harness limit.
