---
id: POLY-274
title: Sandbox off: repo matches
status: done
milestone: POLY-D
parent: null
blocked_by: []
assignee: seceng
labels: []
priority: P1
pr: https://github.com/richmosko/polycarpic/pull/281
created: 2026-12-24
updated: 2026-12-24
---

The Principal switched the shell sandbox off on 2026-12-25 with a local settings file (`.claude/settings.local.json`, `sandbox.enabled: false`), after POLY-224 stage 2 merged (PR #280). His reason: too many steps had to be done by hand (pulls touching `.claude/skills`, worktree removal, metrics commits, SSH to staging, the box install), and he often drives the session from a phone where none of them can be run. The repository still describes the sandbox as on. This issue makes it match.

Kept, because each works with the sandbox off and has its own use: doc PDFs rendered in CI and `scripts/pdf-fetch.sh`; the `::error` annotations for the Python suites; the test gates that skip only inside a sandboxed shell; `install.sh`'s temp-folder guard; the worktree identity hook; Colima's narrowed shared folders.

## Acceptance criteria

- [x] `process/DECISIONS.md` records the decision, its reason in the Principal's words, and what is kept. (DECISIONS 2026-12-25, 519aae69d.)
- [x] The `sandbox` block is gone from `.claude/settings.json` (the Principal's commit), and no test or script requires it; the local settings file is then no longer needed. (dfcb95d3d; pinned by `tests/workflow/test_poly274_sandbox_off.py`. The local file is deleted after the merge, in the order of seceng's verdict.)
- [x] SECURITY C-99 and its accepted and open limits state the current position: no shell sandbox; what a teammate's shell can write; what stands in its place (the Write-tool refusal, the identity hook, review). No history text. The PDF is rendered by CI. (SECURITY 1.77.1, c9dbee580; PDF 62a3a6d0a from `pdf` run 51704920850; seceng's verdict at 4cdac94c7.)
- [x] `process/WORKFLOW.md`, the agent files and the skills no longer tell anyone that a step needs the Principal because of the sandbox; the steps that need him for another reason (settings commits, `ssh-add`, merges, `install.sh` until POLY-269) stay. (b8677c987, 57798a320; the text scans in `test_poly274_sandbox_off.py`.)
- [x] `scripts/sandbox/probe.py` and its tests either describe the off state or are removed; nothing in CI fails or skips because the sandbox is off. (Both scripts removed at b8677c987, their tests at 2c963f503 and bcfd9bc2b; CI run 51708513657: `cairn` ran 2522 with 4 skips, none about the sandbox.)
- [x] POLY-271 and POLY-273 are closed as not needed, with any part that still matters moved to an open issue; POLY-267 and POLY-270 are re-read for the same. (40cb1a094: all four cancelled; POLY-273's N6 item moved to POLY-266, which already held its timing test; that test is fixed at c42632939.)
- [x] Full CI is green and seceng reviews the exact sha. (Run 51708513657 on c42632939, every job green; seceng's verdict and delta, `process/cairn/reviews/POLY-274/verdict-dfcb95d3d.md` @ 4cdac94c7, asks for the PR's own CI run to be green as well.)

## Comments

### @team-lead — 2026-12-24

Feature started. Branch: `feature/poly-274-sandbox-off`.

### @team-lead — 2026-12-24

PR opened: https://github.com/richmosko/polycarpic/pull/281. Closes when it merges. The timing test recorded on POLY-266 (`test_milestone_windows_cache`) is fixed here at c42632939.
