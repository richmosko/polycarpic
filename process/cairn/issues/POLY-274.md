---
id: POLY-274
title: Sandbox off: repo matches
status: in-progress
milestone: POLY-D
parent: null
blocked_by: []
assignee: seceng
labels: []
priority: P1
pr: null
created: 2026-12-24
updated: 2026-12-24
---

The Principal switched the shell sandbox off on 2026-12-25 with a local settings file (`.claude/settings.local.json`, `sandbox.enabled: false`), after POLY-224 stage 2 merged (PR #280). His reason: too many steps had to be done by hand (pulls touching `.claude/skills`, worktree removal, metrics commits, SSH to staging, the box install), and he often drives the session from a phone where none of them can be run. The repository still describes the sandbox as on. This issue makes it match.

Kept, because each works with the sandbox off and has its own use: doc PDFs rendered in CI and `scripts/pdf-fetch.sh`; the `::error` annotations for the Python suites; the test gates that skip only inside a sandboxed shell; `install.sh`'s temp-folder guard; the worktree identity hook; Colima's narrowed shared folders.

## Acceptance criteria

- [ ] `process/DECISIONS.md` records the decision, its reason in the Principal's words, and what is kept.
- [ ] The `sandbox` block is gone from `.claude/settings.json` (the Principal's commit), and no test or script requires it; the local settings file is then no longer needed.
- [ ] SECURITY C-99 and its accepted and open limits state the current position: no shell sandbox; what a teammate's shell can write; what stands in its place (the Write-tool refusal, the identity hook, review). No history text. The PDF is rendered by CI.
- [ ] `process/WORKFLOW.md`, the agent files and the skills no longer tell anyone that a step needs the Principal because of the sandbox; the steps that need him for another reason (settings commits, `ssh-add`, merges, `install.sh` until POLY-269) stay.
- [ ] `scripts/sandbox/probe.py` and its tests either describe the off state or are removed; nothing in CI fails or skips because the sandbox is off.
- [ ] POLY-271 and POLY-273 are closed as not needed, with any part that still matters moved to an open issue; POLY-267 and POLY-270 are re-read for the same.
- [ ] Full CI is green and seceng reviews the exact sha.

## Comments

### @team-lead — 2026-12-24

Feature started. Branch: `feature/poly-274-sandbox-off`.
