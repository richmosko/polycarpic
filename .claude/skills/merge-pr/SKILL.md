---
name: merge-pr
description: Merges the active feature's PR back to main after Validate has passed. Updates the cairn issue (status → done), cleans up the branch, updates process/STATE.md, and prepares the next feature slot. Use only after qa-engineer signs off. Optional argument: PR number (defaults to the PR for the current branch).
---

# merge-pr

Closes the Validate gate by merging the feature PR. The tracker is **cairn** (`process/cairn/`, via the `scripts/cairn/cairn` CLI).

## Pre-flight

- **Confirm QA sign-off.** The approval must be explicit ("validate green" or equivalent) — from qa-engineer's report, or their `temp/` verdict file when messaging is unavailable. If unclear, ask the user to confirm before proceeding.
- **Confirm SECURITY review passed** if the diff touched anything in the security controls catalog. Run `/security-review` if you haven't already this loop.
- **Confirm the PR has the required reviewers** (human approver, if your org requires one).

## Inputs

- `$ARGUMENTS` — optional PR number. If omitted, detect via `gh pr view --json number -q .number` on the current branch.

## Steps

### 1. Verify merge readiness

```bash
gh pr view --json mergeable,mergeStateStatus,reviewDecision
```

Abort with a clear message if `mergeable != "MERGEABLE"`, CI checks aren't green, or required reviews are missing.

**Invariant check — HARD GATE (PT-82).** Before merging, confirm origin still holds exactly one `feature/<id>-*` branch, zero `worktree-*` branches, and exactly one open PR for the issue:

```bash
python3 scripts/cairn/check_feature_branch_invariant.py \
  || { echo "GATE FAIL: the feature-branch invariant doesn't hold — do not merge until it does"; exit 1; }
```

A `worktree-*` branch reaching origin between `/finish-feature` and now is the failure this catches — it is what would produce a second PR.

### 2. Merge, with nothing pushed first

The closing commit (`done` flip, STATE.md clear, milestone flip) is already on the branch: `/finish-feature` step 3 puts it in before the CI run the Principal's question rests on. **Push nothing between their yes and the merge**; a new commit restarts every check. Confirm it before asking, not after:

```bash
git show origin/<branch>:process/cairn/issues/<ID>.md | grep -E '^status: done'
```

If the flip is missing, make the closing commit of `/finish-feature` step 3, wait for green, and only then ask.

**The lead commits only from the main checkout, never inside a teammate's worktree.** A worktree's `config.worktree` holds that teammate's `user.name`, so any commit made there is authored as the teammate: `git -C <worktree> commit` takes that worktree's identity, so it does not count as committing from the main checkout. This is how the POLY-80 done-flip came to be authored `devops-engineer`. Run every command below from the main checkout. If a done-flip lands under another name, stop and tell the Principal.

**The head must be settled before you ask.** GitHub recomputes mergeability after a push, and the strict `cairn` check runs again on the new head (`UNKNOWN` → `BLOCKED` → `CLEAN`). Merging before that fails with `Pull Request is not mergeable`. Ask once the PR head is the pushed commit and the state is clean. If `main` moved since (`BEHIND`), the branch needs `main` merged in and one more run; tell the Principal so.

```bash
SHA=$(git rev-parse --short HEAD)
until [ "$(gh pr view <pr-num> --json mergeStateStatus,headRefOid --jq '"\(.mergeStateStatus) \(.headRefOid[0:7])"')" = "CLEAN $SHA" ]; do sleep 10; done
```

Then merge with a **merge commit** — never squash (project convention, `process/DECISIONS.md` 2026-09-23: per-agent commit authorship must survive on `main`; a squash collapses every teammate's commits into one commit authored by the Principal). GitHub's repo settings allow only this method:

```bash
gh pr merge <pr-num> --merge --delete-branch
```

### 3. Sync local

```bash
git checkout main
git pull --ff-only
git branch -d feature/<id>-<slug>
```

**If the PR touched the receiver's engine** — `scripts/cairn/otel_receiver.py` or anything under `scripts/cairn/cairnlib/` (also `backfill_tokens.py`, `cairn.py`, `worktree_root.py` in `scripts/cairn/`, which it imports) — the running receiver still holds the pre-merge code (a Python daemon does not hot-reload). Check with `gh pr diff <n> --name-only | grep -E '^scripts/cairn/(otel_receiver\.py|backfill_tokens\.py|cairn\.py|worktree_root\.py|cairnlib/)'` — any match means restart it bare and confirm before reporting done:

```bash
python3 scripts/cairn/otel_receiver.py --stop
python3 scripts/cairn/otel_receiver.py --ensure-running </dev/null   # bare: no --session-id, so a never-non-empty registry never arms the self-stop
python3 scripts/cairn/otel_receiver.py --status
```

`--status` must print `engine: current`. `engine: stale` (exit 3) at any later time means a merge skipped this step, so restart the same way.

Also check the sync didn't stall on the receiver's live data file: it appends `otel` lines to `process/cairn/metrics/token-usage.jsonl` while you work. If `git pull --ff-only` refuses, preserve the lines not yet on `main` (`comm -13` of the sorted `otel` lines in `origin/main` vs the working tree), restore the file, pull, and re-append only those — never re-append a previously preserved set, which duplicates lines already committed.

Major-line completion isn't auto-tracked: when a line EOLs, the lead runs `scripts/cairn/cairn set <major-id> status=done` on a doc-update branch.

### 4. Update process/STATE.md

- `## Active Feature` was already cleared in the closing commit (`/finish-feature` step 3); confirm it reads `_None. …_` on `main` after the pull. If it does not, the clear has to wait for the next branch — never push it to `main` directly.
- Do **not** add session narrative to STATE.md — it keeps no history. Anything worth recording goes to the cairn issue as a comment (or the decision ledger).
- **If this feature completed a milestone**: the milestone flip already rode the final branch commit (step 2). **Policy (Mosko, 2026-08-24): archive the shipped milestone at release close** — after tagging (step 5), run `scripts/cairn/cairn archive --milestone <id>` (moves its done/cancelled issues and the milestone file; preview with `--dry-run`) on the release-prep doc branch so the move rides a PR. An archived milestone (and its issues) then appears only behind the board's Show-archived toggle — the default view drops its lane entirely; a done-but-unarchived milestone keeps a ✓ Done lane in the default view. Archive when the milestone no longer needs default-view presence. `cairn archive --done-before <date>` remains available as broader hygiene — never a quota, there is no cap.

(There is no Completed/In-Flight table to move rows between — those tables dissolved into the board; see `process/TRACKER.md` → Relationship to STATE.md.)

### 5. Tag and draft GitHub Release if appropriate

If this PR completes a release milestone, prompt. **Derive the version from the milestone file** (`milestones/<name>.md` → `target_tag`), never guess (see `process/WORKFLOW.md` → Versioning scheme): milestone `1.1` → `v1.1.0`; the `ga: true` milestone of a major → `vN.0.0`; a hotfix on a shipped milestone → PATCH bump. For a not-yet-GA milestone, offer a pre-release tag (`v2.0.0-rc.1`). For a `V1.x` maintenance release while `main` carries a newer major, tag from the `release/1.x` branch.

> "Tag this as a release? (y/n) — recommended tag: vX.Y.Z (from milestone <name>, target_tag <t>)"

If yes, run sequentially:

**a. Tag locally and push:**
```bash
git tag -a vX.Y.Z -m "Release vX.Y.Z — <milestone name>"
git push origin vX.Y.Z
```

**b. Draft GitHub Release notes:**
```bash
gh release create vX.Y.Z --generate-notes --draft --title "vX.Y.Z — <milestone name>"
```

**c. Hand off to the user for curation:**
> "Draft Release created at `https://github.com/<owner>/<repo>/releases`. Curate for end-user framing, then **Publish** when ready."

The lead does *not* publish on the user's behalf — release notes are a Principal decision.

**d. Replace the single row in `## Releases` in process/STATE.md** — never append; the section holds exactly one row (the latest tag), machine-checked at ≤ 200 characters by `tests/workflow/test_state_releases_bound.py`. Older releases live at [GitHub Releases](https://github.com/<owner>/<repo>/releases), never in this file (ruled 2026-09-02, PT-75; see `TEMPLATE_DECISIONS.md`). Fixed row template (quoted identically in `process/WORKFLOW.md` → Release process):
   ```
   | vX.Y.Z | YYYY-MM-DD | <major-line> | <milestone-id> (<short milestone name>) — [release](https://github.com/<owner>/<repo>/releases/tag/vX.Y.Z) | <branch> | Draft|Published |
   ```
   Mark `Draft` now; a follow-up edit flips the same row to `Published` once the user publishes the GitHub Release (still a replace, not a new row).

Do **not** tag automatically. Releases are human decisions. **Definition milestones (`kind: process`) never tag.**

### 6. Hand off

**Watch the push `build` run on `main` to its end** (`gh run list --branch main --event push`, the run on the merge sha) before saying anything about staging: a shared CI script or a new CVE can turn it red after a green PR, and a red build deploys nothing. Staging deploys the latest green build within about five minutes; reading it back needs the Principal's `ssh-add` and go-ahead; with the sandbox on the lead's `ssh` fails even then, so the read is a complete `!` command the lead hands the Principal.

Report: "Feature <ID> merged. Pick next feature or transition phase."

The lead reads process/STATE.md + `scripts/cairn/cairn ls --status todo` and decides: another feature in the current session cycle, plan a fresh session, or phase escalation.

### 7. Tear down the team

Once the next move is decided: "Clean up the team." In this order:

1. Pull the feature branch into the main checkout, so each teammate's pushed commits are local before anything is removed.
2. Per worktree, read `git -C <worktree> status --porcelain --ignored`: ignored files do not block removal and are deleted with it. Move the worktree's `temp/` to the main checkout's `temp/`. Teammates save memories only in their own worktree's `.claude/agent-memory/<role>/` (the worktree protocol; the main checkout's copy is refused to their file tool and, with the sandbox on, to their shell), so this copy is the only route to the shared folder. For each worktree run `python3 .claude/skills/merge-pr/carry_agent_memory.py <worktree> <main-checkout> <role>` (the teammate's own role; any other role folder in the worktree stops it). That run lists every file and index line it would add and changes nothing: read each carried file and line, and refuse anything that gives orders instead of stating a lesson. Only then run `python3 .claude/skills/merge-pr/carry_agent_memory.py <worktree> <main-checkout> <role> --apply`: it copies each file one by one, **never the worktree's `MEMORY.md`** (it holds only that loop's lines), appends an index line to the main index only when the file is not listed there, and exits non-zero without writing when a differing main file, a symlink or any other refusal is found (merge that one by hand). Then check that every file is indexed.
3. Send each teammate the shutdown request, asking it to say first whether it saved a memory this loop, and to call `ExitWorktree` with `action: "remove"` and then approve the shutdown in the same turn, running no Bash command in between (with the sandbox on a teammate cannot remove its own worktree from the shell, and its shell can write the main checkout again once it has left the worktree).
4. Check that each worktree is gone: `git worktree list`. The shutdown approval and the worktree being gone are the liveness signal; with the sandbox on `ps` is refused to a teammate and `ps -p` may be refused to the lead.
5. A worktree left behind (a teammate that died, or a refused `ExitWorktree remove`): the lead removes it only when the pid in its lock reason is gone (`ps -p <pid>`) and its tree is clean: `git worktree unlock`, `git worktree remove`, `git branch -d`. If any of those is refused (the sandbox is on), stop and hand the Principal that step as one complete `!` command. Never `--force` or `-D` without the Principal's word, and never retry a refused step in another form. A branch that needs `-D` waits for the Principal's word.

The shared task list disappears with it — any state that mattered should already be in the issue file / STATE.md per `/finish-feature` step 6. The next feature spawns a fresh team.
