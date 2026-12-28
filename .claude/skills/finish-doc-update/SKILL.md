---
name: finish-doc-update
description: Closes a doc-only update — commits the doc edits, pushes the `phase/*` branch, and opens a PR. Mirrors /finish-feature but lighter: no tracker issue update, no QA handshake. After this, run /merge-pr (or merge via GitHub UI) to land the changes on main.
---

# finish-doc-update

Wraps a doc-update branch into a PR. Does not auto-merge — that's `/merge-pr`'s job.

## Pre-flight

Run in parallel:
- `git rev-parse --abbrev-ref HEAD` — confirm we're on a `phase/*` branch. **Bail** if on `main` or a `feature/*` branch.
- `git diff --quiet HEAD` + `git status --porcelain` — confirm there are uncommitted changes to wrap. If clean and nothing to commit since branch creation, **bail** with a clear message ("nothing to commit on this branch — abandon it via `git checkout main && git branch -D <branch>` or make edits first").

## Steps

### 1. Stage and commit

- Run `git status` and `git diff` to see what's changing.
- Group changes into logical commits if there are multiple. One commit per logical change (e.g. "PRD: add Non-Goals" and "PRD: refine success metrics" are separate commits, not one).
- **Commit message format:** `docs(<phase>): <subject>` — e.g.:
  - `docs(research): add Non-Goals section to PRD`
  - `docs(plan): clarify data-flow diagram in ARCH`
  - `docs(meta): fix Mermaid arrow in WORKFLOW`
- HEREDOC body for non-trivial changes; one-liner subject is fine for simple edits.

Add the standard Claude trailer per global git instructions:
```
Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
```

### 2. No PDF step

Doc PDFs are rendered on request and never committed. `docs/*/*.pdf` is ignored by git; `/export-doc` makes one when the Principal asks to read or share a doc (DECISIONS 2026-12-28, POLY-286).

A pull request edits a design doc only when it changes a boundary, an invariant, a control or an accepted risk, or when the doc would otherwise state something false after the merge. Such an edit bumps the doc's minor version and its Last updated date in the same commit.

### 3. Push and open PR

If the branch edits any tracker file, run `scripts/cairn/cairn check` first (it prints `ok`).

```bash
git push origin HEAD
```

No `-u`: it writes the shared `.git/config`. Then `gh pr create --head <branch>` (the branch you just pushed, so it needs no upstream) with:
- **Title:** matches the most recent *source* commit's subject (or summarize if multiple commits)
- **Body:** include
  - A `## Summary` section (2–3 bullets — what changed and why)
  - A line: `**Type:** doc-only update (no tracker issue, no QA validation required)`
  - The standard Claude footer

Use a HEREDOC for the body.

### 4. Hand off

Report to the team-lead (a teammate does this in its closing text): "Doc update opened as PR <url>. Ready for review and `/merge-pr` (or human merge via GitHub UI)."

The team-lead reviews the diff, confirms it reads correctly, and either:
- Runs `/merge-pr` to merge on the user's behalf
- Tells the user to review and merge via the GitHub UI

**There's no QA / Validate phase for doc-only PRs.** The lead's read of the diff is the only gate beyond GitHub's own branch-protection rules.

## After-merge follow-up

If the merged change was tied to a phase transition (e.g. "PRD v1 approved → move to Plan"), the lead should still:
- Update `process/STATE.md` → Current Phase
- Add an entry to `process/DECISIONS.md` for the phase-gate approval

These updates may need their own subsequent `/start-doc-update` cycle since the merge of *this* PR doesn't automatically trigger them.

## Failure modes

- **Not on a `phase/*` branch**: bail; suggest `/start-doc-update` first to create the branch.
- **No uncommitted changes**: bail; nothing to commit. Either make edits or abandon the branch.
- **`gh pr create` fails**: surface the error verbatim (auth, branch-protection mismatch, etc.). Don't pretend success.
- **Branch protection rejects the push** (rare on the initial push, common if main was force-changed): surface the error and advise the user to rebase or pull.
