---
name: start-feature
description: Kicks off a feature — creates a feature branch, claims a cairn issue (status → in-progress), posts the feature plan, spawns the Implement team, and updates process/STATE.md. Use at the start of each Implement→Validate loop. Takes a cairn issue ID (e.g. PT-14) or a title substring; if omitted, lists candidates from the tracker and asks the user which to start.
---

# start-feature

Bootstraps one feature = one Implement→Validate loop = one PR. Features are the innermost work unit; they live inside milestones (`process/cairn/milestones/`), which live inside majors (`process/cairn/majors/`). Session Cycles group the features you attempt in one working session — a heuristic, not a tracker layer.

The tracker is **cairn** — files under `process/cairn/`, worked via the `scripts/cairn/cairn` CLI (spec: [`process/TRACKER.md`](../../../process/TRACKER.md)). There is no issue cap, no budget check, and no promotion tier — those were Linear-era scar tissue.

## Inputs

- `$ARGUMENTS` — optional:
  - **cairn issue ID** (matches `[A-Z]{2,5}-\d+`, e.g. `PT-14`) → use that issue directly
  - **Title substring** → search the tracker for it
  - **empty** → list candidates and ask the user to pick

## Steps

### 0. Pre-flight

Run `python3 scripts/cairn/check_lead_not_in_worktree.py` before anything else. A non-zero exit means the lead's own cwd is a linked worktree, not the main checkout (POLY-5) — stop this skill, print the script's message verbatim, and do not spawn any teammate until the fix it names has been applied.

### 1. Resolve the feature

If `$ARGUMENTS` is an issue ID:

```bash
scripts/cairn/cairn show <ID>
```

Otherwise list candidates (statuses that can start: `backlog`, `todo`, `in-progress` for resume):

```bash
scripts/cairn/cairn ls --status todo
scripts/cairn/cairn ls --status backlog
```

Filter by the title substring if one was given; if `$ARGUMENTS` was empty, present the candidates (todo first — they're queued for this milestone) and ask the user to pick. Read the chosen issue in full with `cairn show <ID>` — the description body carries the acceptance criteria.

### 2. Sanity-check phase

Read `process/STATE.md` → `## Current Phase`. If we're not in `Implement`, ask the user: "We're in <phase>. Confirm starting a feature anyway?" Don't proceed silently.

### 3. Create the branch

```bash
git checkout main
git pull --ff-only
git checkout -b feature/<id-lowercase>-<kebab-slugified-title>
```

Slug rule: lowercase, ASCII, hyphens; max 50 chars total branch length. (`PT-14` → `feature/pt-14-google-oauth`.)

**Push the branch to origin before spawning any teammate** (PT-82): each teammate's `EnterWorktree` pins its worktree to the branch's tip *at entry* (`worktree.baseRef: "head"` resolves against the caller's own HEAD, not the lead's), so origin must already carry the commits a teammate is meant to start from — `git push origin HEAD` right after (no `-u`: it writes the shared `.git/config`) step 4's commit, before step 6.

### 4. Claim the issue

```bash
scripts/cairn/cairn set <ID> status=in-progress
scripts/cairn/cairn comment <ID> --author team-lead --body - <<'EOF'
Feature started. Branch: `feature/<id>-<slug>`.
EOF
```

Commit these two edits right away, by pathspec — `git commit -m "chore(<ID>): feature started" -- process/cairn/issues/<ID>.md process/STATE.md` (STATE after step 8) — so the tracker state change lands on the feature branch before any teammate touches the file. `cairn comment` refuses to append while another author's comment is uncommitted (PT-94 E15), so an uncommitted feature-start comment blocks the architect's gate-1 ruling.

**Sub-issue `paths`.** The push guard matches every file in an assignee's commits against its sub-issue's `paths:`, read from origin's copy, and each refusal is a round-trip. Set them wide when filing, before the first teammate commit: beyond the issue's own list add `tests/**`, `layers.json`, `eslint.config.js`, `apps/*/package.json`, `packages/*/package.json`, `pnpm-lock.yaml`, `package.json`, `pnpm-workspace.yaml`, `.gitignore`, `process/cairn/reviews/<ID>/**`, `.github/workflows/**`, `infra/ci/**`, `scripts/layers/**`, the `docs/<DOC>/**` the ruling will bump, and the parent issue file for whoever ticks the criteria. Write `cairn set <ID> paths=a, b` without brackets. A sub-issue filed mid-loop lists every path its assignee has already pushed. Run `scripts/cairn/cairn check` before pushing any tracker edit.

### 5. Post the feature plan

Drop a markdown block in the conversation with:
- Issue ID + title
- Parent milestone (from the issue's `milestone:` field) and major (via the milestone file's `major:` field)
- Acceptance criteria (from the issue body)
- Proposed approach (high-level — implementation leads detail it later)
- Estimated I→V loop duration

Ask the user: "Confirm this plan? Then we'll spawn the Implement team."

### 6. Spawn the Implement team

After user confirmation:
- "Create an agent team for the Implement phase" — roster comes from the project configuration in `process/WORKFLOW.md` (active implementation leads + `qa-engineer`), plus `loop-helper` with its own sub-issue, paths `process/**` (WORKFLOW → Loop helper).
- Pass the issue ID and acceptance criteria to all teammates via `SendMessage`. Teammates read the issue file directly (`process/cairn/issues/<ID>.md`) — no payload relay needed.
- In a Full-tier loop, spawn `architect` and `seceng` with `model: "fable"` (WORKFLOW → Loop tiers). In every other tier name no model.
- qa-engineer goes first — they write the failing acceptance test.
- Each teammate's `EnterWorktree` is identity, not a per-spawn instruction (PT-82): every `.claude/agents/*.md` carries the shared worktree protocol block, so nothing here needs to remind them. The lead's own tree stays on the feature branch and never enters a worktree.

### 7. Create the anchor task on the shared task list

**Skip this step if the session lacks the Task tools** (`TaskCreate` etc. — session-gated by model; check your own tool set) and coordinate via lead-mediated `SendMessage` dispatch instead — see `process/WORKFLOW.md` → Task-tool availability & the degraded mode.

Following the anchor-task pattern in `process/WORKFLOW.md` → Team coordination:

- One **anchor task** mirroring the cairn issue: title = feature title, description = acceptance criteria verbatim, owner = `qa-engineer` (TDD starts with the failing test).
- Teammates post subtasks underneath via `blockedBy` chains as work flows. Don't pre-populate.

### 8. Update process/STATE.md

Set the `## Active Feature` block:
- Feature: the issue title
- Issue: `<ID>` (cairn)
- Milestone: the issue's milestone
- Branch: `feature/<id>-<slug>`
- Started: today's date (absolute)
- Goal: one sentence
- Status: "In Progress"

## Failure modes

- **Lead's cwd is a linked worktree (step 0 exits non-zero)** — do not proceed; surface the script's message (it names the fix) and wait for the user to restart from the main checkout or `ExitWorktree` before retrying.
- **Branch exists already** — ask the user: switch to it (interrupted feature) or pick a different feature.
- **cairn not set up** (`cairn` errors about a missing `config.yml`) — run `/setup-tracker` first.
- **Uncommitted changes on main** — stop and ask the user to commit or stash. Never auto-stash.
- **Issue has no milestone** — warn; either attach it (`cairn set <ID> milestone=<m>`) with the user's ok, or proceed and flag the orphan in the feature plan.
- **Requested issue not found** — `cairn ls` the likely statuses and report; suggest checking the PRD or creating it (`cairn new "<title>" --status todo --milestone <m>`).
- **Issue already `in-progress` with a different branch** — surface the mismatch; the tracker or the tree is stale, and the user decides which.
