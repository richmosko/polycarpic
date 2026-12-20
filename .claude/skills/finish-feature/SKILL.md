---
name: finish-feature
description: Closes a feature — commits, pushes, opens a PR linked to the active cairn issue, closes the issue on the branch before CI runs (status → done, pr → URL), and prepares the Validate handoff and the merge question. Use when the implementation is complete, tests are green, and the feature is ready to merge. No arguments needed; reads feature state from process/STATE.md and the issue file.
---

# finish-feature

Wraps one Implement→Validate loop (one feature) and queues it for merge. The tracker is **cairn** (`process/cairn/`, via the `scripts/cairn/cairn` CLI).

## Pre-flight checks

Run these in parallel; abort with a clear message if any fails:

```bash
# 1. We're on a feature branch
git rev-parse --abbrev-ref HEAD | grep -q '^feature/' || echo "ERROR: not on a feature branch"

# 2. Tests are green — HARD GATE (PT-24: the old npm/yarn/pytest||echo chain never
#    ran the suite and never blocked). The cairn Python suite runs through the
#    PT-93 parallel runner (file-level, default 8 workers, same pass/skip counts
#    as `--serial` — process/cairn/reviews/PT-93/timings.md); the
#    board.js JS suite (PT-22) chains when Node is present. Do NOT reintroduce an
#    `npm test`-first chain — a stray package.json would silently become THE gate
#    and skip Python. This is the finish-feature gate, so it is a FULL run
#    (PT-94 C9: gate owner only, once) — never narrow it with `-p`.
#    POLY-8: token-chart-logic.test.js's two layerchart-package tests skip
#    (node's own `t.skip(...)`, named) rather than throw ENOENT when
#    scripts/cairn/dashboard/node_modules is absent — same posture as the
#    svelte-check step below. No install happens in this gate (network in
#    a gate is its own new failure mode); a local install must run before
#    those two checks are exercised for real.
#    POLY-184 A4: the Python suite is skipped ONLY when `pnpm pre-pr` ran it green on this very
#    commit and tree with a clean working tree (the record pre-pr leaves in the git dir, read by
#    scripts/cairn/pre_pr_record.py; it compares the exact command string below). Any doubt and the
#    suite runs as before. The CI `cairn` job runs it again on the PR either way. The JS suite,
#    svelte-check and the dist/ check below are never skipped.
if python3 scripts/cairn/pre_pr_record.py check --command "python3 scripts/cairn/run_tests.py --gate finish"; then
  echo "cairn suite skipped: pre-pr green on $(git rev-parse --short=12 HEAD)"
else
  python3 scripts/cairn/run_tests.py --gate finish \
    || { echo "GATE FAIL: cairn Python suite is red — do not proceed"; exit 1; }
fi
if command -v node >/dev/null 2>&1 && ls scripts/cairn/tests/js/*.test.js >/dev/null 2>&1; then
  node --test "scripts/cairn/tests/js/**/*.test.js" \
    || { echo "GATE FAIL: board.js JS suite is red — do not proceed"; exit 1; }
else
  echo "NOTE: board.js JS suite skipped (Node absent or no *.test.js files) — Python suite is the hard gate."
fi

# 2b. Dashboard type-checks — HARD GATE (PT-104: the dashboard-api.ts /
#     token-chart-logic.ts wire-type duplicate survived three loops
#     (PT-88, PT-101, PT-102) undetected because nothing ran svelte-check
#     until now; a gate that cannot pass is not a gate, so every error it
#     finds is in scope, not just the one this loop introduced).
if [ -d scripts/cairn/dashboard/node_modules ]; then
  ( cd scripts/cairn/dashboard && node ./node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.app.json ) \
    || { echo "GATE FAIL: dashboard svelte-check is red — do not proceed"; exit 1; }
else
  echo "NOTE: dashboard svelte-check skipped (scripts/cairn/dashboard/node_modules absent) — a local install must run this before merge."
fi

# 3. Dashboard dist/ is not stale relative to its committed source — HARD GATE
#    (PT-58: committed dist/ used to rely on PR discipline alone; this makes it
#    checked. Git-aware, not mtime — mtimes lie after a clone/checkout. Only
#    fires when the feature branch actually touched the dashboard; a doc-only
#    or non-dashboard PR reports fresh untouched.)
python3 scripts/cairn/check_dist_freshness.py \
  || { echo "GATE FAIL: scripts/cairn/dashboard/dist/ is stale or has uncommitted source changes — rebuild/commit dist/ before proceeding"; exit 1; }

# 4. No uncommitted changes beyond the tracker's own status edits
git status --porcelain
```

If tests are red, **do not proceed**. Surface the failure and let the user (or QA agent) fix it.

### Commit, pull, and push the metrics branch (POLY-4)

`process/cairn/metrics/` is a nested worktree of the orphan `metrics` branch (never merged — see `process/WORKFLOW.md` → Metrics branch). `test_run_record.py` commits its own `test-runs.jsonl` append after every test run, including the gate run above, but `token-usage.jsonl` (the otel receiver's own flushes) is never committed by any hook — catch it here. When the path is not a worktree, the block says so and what to do (never a silent skip: the numbers since the last sync then exist on this machine only):

```bash
if [ -f process/cairn/metrics/.git ]; then
  # CI timings: append the branch's `ci-test-runs-*` artifacts to test-runs.jsonl (deduped; a gh failure is a warning, never a stop).
  python3 scripts/cairn/ingest_ci_runs.py --branch "$(git branch --show-current)" || echo "warning: CI timings not ingested"
  git -C process/cairn/metrics commit -q -m "metrics: finish-feature sync" -- test-runs.jsonl token-usage.jsonl || true
  # --no-rebase: *.jsonl merge=union resolves any concurrent-append conflict automatically.
  git -C process/cairn/metrics pull -q --no-rebase origin metrics
  git -C process/cairn/metrics push origin metrics
else
  echo "WARNING: process/cairn/metrics is not a worktree of the metrics branch, so no timings or token records were synced and they exist on this machine only." >&2
  echo "  Fix, from the main checkout: python3 scripts/cairn/ensure_metrics_worktree.py   (if it fails, the error is in ~/.cache/polycarpic-ensure-metrics.log once the SessionStart line in process/cairn/reviews/POLY-187/settings-line.md is in place)." >&2
  echo "  The script keeps the old folder (renamed aside to metrics.pre-worktree, never deleted); check its *.jsonl lines reached the branch before the next sync." >&2
fi
```

## Steps

### 1. Stage and commit

- `git status` / `git diff` to see what's changing.
- Group into logical commits — one per logical change. The cairn issue-file edits from this loop (status flips, comments) ride with the feature's commits.
- Commit message format: `<type>(<issue-id>): <subject>` — e.g. `feat(PT-14): add login form`.
- Trailer per global git instructions.
- **Author identity:** commit as the role name set in the worktree protocol (`devops-engineer`, not `devops-79`). The lead commits only from the main checkout: `git -C <worktree> commit` takes that worktree's identity, so it does not count; a commit made inside a teammate's worktree carries that teammate's name.

### 1a. Acceptance criteria ticked, each with its proving test

A closed issue must say which test proves each criterion; an unticked list reads as unverified (POLY-83 closed 17/17 unticked; caught at the POLY-84 pre-merge audit, POLY-79). Before the PR opens, the **assignee** (the teammate who measured green — usually qa-engineer) edits `process/cairn/issues/<ID>.md` so every criterion reads:

```
- [x] <criterion text, unchanged> — <file>: <test or assertion name>
```

One line per criterion, criterion text untouched, one chore commit (`chore(<ID>): acceptance criteria ticked with proving tests`), pushed per the worktree protocol. A criterion that is deliberately deferred stays `- [ ]` with ` — deferred to <ID>` and the reason in a comment; it cannot simply be left blank. The lead verifies `grep -c '^- \[ \]'` is zero (or matches the deferred count) before step 2.

### 1b. Regenerate PDF artifacts for any doc this branch changed

Doc PDFs (`docs/<DOC>/<DOC>.pdf`) are committed so they render inline on GitHub and travel with the PR. Feature loops bump ARCH/SECURITY too (rulings, versions), and until POLY-84 only `/finish-doc-update` regenerated them — three loops left stale PDFs on `main`. Same rule as that skill's step 2:

```bash
git diff --name-only main...HEAD | grep -E '^docs/(_assets/|DESIGN/tokens\.css|[A-Z]+/index\.html)'
```

- Any `docs/_assets/**` or `docs/DESIGN/tokens.css` → all docs (`PRD ARCH SECURITY DESIGN INFRA`); otherwise only the docs whose own `index.html` changed; nothing matched → skip and say so in the PR body.
- Render: `DOCS_PORT=8768 ./scripts/export-pdf.sh <DOC ...>` — the port override keeps the exporter's temp server off 8765 when the user's `/serve-docs` is up (it would otherwise render `main`, not this branch). A trailing `Terminated: 15` line is the script stopping its own server, not an error. If the render fails, surface it; never fabricate a successful render.
- Commit the PDFs alone — `docs(<ID>): regenerate PDF artifacts (<versions>)` — so the binary churn stays out of the source diff.

### 2. Push and open PR

```bash
git push origin HEAD
```

No `-u`: it writes the shared `.git/config`, which the shell sandbox refuses. Then `gh pr create --head <branch>` (the branch you just pushed, so it needs no upstream) with:
- Title: matches the issue title, prefixed with the ID (`feat(PT-14): …`)
- Body:
  - `Tracker: PT-14 — process/cairn/issues/PT-14.md` (there is no auto-close integration; `/merge-pr` flips the status)
  - `## Summary` (2–4 bullets)
  - `## Test plan` (checklist of what QA validated)
  - `## Loop scorecard` — paste the output of `scripts/cairn/cairn loop-stats <ID>` verbatim (PT-94 E16). A row marked `OVER` gets a one-line justification under the table; the caps are soft, the justification is not optional.
  - The standard footer

**Invariant check — HARD GATE (PT-82).** Now that the PR exists, confirm origin holds exactly what this feature is supposed to produce:

```bash
python3 scripts/cairn/check_feature_branch_invariant.py \
  || { echo "GATE FAIL: origin does not hold exactly one feature/<id>-* branch, zero worktree-* branches, and one open PR — a teammate's worktree-* branch may have reached origin"; exit 1; }
```

A pushed `worktree-*` branch is the failure that matters — it is what would produce a second PR for this issue. Do not proceed past a failure; find and delete the stray branch on origin, then re-run.

### 3. The closing commit, before the CI run that counts

The `done` flip goes in with the branch's last commit, before CI runs on it. The Principal is asked to merge only when that head is green, so the merge follows their word at once: a commit pushed after it restarts every check.

As soon as the PR is open (the issue needs its URL), in one commit from the main checkout:

```bash
scripts/cairn/cairn set <ID> status=done pr=<PR-URL>
scripts/cairn/cairn comment <ID> --author team-lead --body - <<'EOF'
PR opened: <PR-URL>. Closes when it merges.
EOF
```

- **STATE.md, same commit:** `## Active Feature` becomes `_None. <ID> (<title>) merged <date> via PR [#n](<url>) — <doc versions>; follow-ups on <IDs>._` plus one `- **Next:** …` line. After the merge `main` is protected, so a clear made then has no branch to ride.
- **If this closes the milestone** (its last open issue: `cairn ls --milestone <m>`), add `scripts/cairn/cairn set <milestone-id> status=done` and the milestone file.
- Run `scripts/cairn/cairn check` (it prints `ok`) before pushing: one bad field fails the PR's `cairn` job and costs a full run. Commit as `chore(<ID>): tracker → done` and push.

### 4. When the flip waits, or comes back

- **Validate or a review is still open:** set `status=in-review` in place of `done`, leave STATE at "In Review" with the PR URL, and make step 3's closing commit together with the last commit that settles it.
- **A fix is needed after the flip** (CI red, or the Principal wants a change): push the fix on top. `done` stays on the branch and reaches `main` only with the merge. Correct the date in STATE in the same push if it changed.
- **The PR is dropped or parked:** set `status=in-progress` again and restore the Active Feature block on the branch.

### 5. Head-match, then the validation handshake

Before the handshake, confirm the verified code is what the PR carries: `scripts/cairn/cairn gate --head <sha qa measured green>` — `PASS` means everything since that sha is docs or tracker (PT-94 C8). qa's build-green run is not repeated; no "re-verify" message is sent.


`SendMessage` to qa-engineer: "Feature <ID> opened as PR <url>. Drive Validate." (If teammate messaging is unavailable, the qa-engineer picks up via the anchor task or a `temp/` note — see the hand-off protocol in `process/WORKFLOW.md`.)

The Validate phase begins. QA + DevOps + Architect review, deploy to staging, and either approve merge (then `/merge-pr`) or send back a fix request.

### 6. Promote durable state before teardown

The shared task list is **session-scoped** — it disappears with the team. Before teardown:

- Anything on the anchor task that captures a **decision** or **lesson** gets promoted:
  - Decisions → `process/DECISIONS.md`
  - Implementation notes future-you wants → `cairn comment <ID> --author <role> --body -` (the issue file is the durable record)
- Ephemeral status pings and WIP markers stay transient — that's the point.

## After-merge follow-up

This skill does **not** auto-merge. Merge is a separate step (`/merge-pr`) gated on QA approval and a human review.
