---
id: POLY-273
title: Sandbox: drift checks and managed settings
status: cancelled
milestone: POLY-D
parent: null
blocked_by: []
assignee: seceng
labels: []
priority: P3
pr: null
created: 2026-12-24
updated: 2026-12-24
---

From POLY-224 stage 2 (closing verdict in `process/cairn/reviews/POLY-224/`; DECISIONS 2026-12-25). The sandbox's host list and `strictAllowlist` live in user settings, which any unsandboxed process can change, and the probe sees a change only when someone runs it.

## Acceptance criteria

- [ ] `scripts/sandbox/probe.py` reads Colima's shared-folder list and fails if the home folder is shared.
- [ ] The probe's settings checks run at every session start in this repository and report a failure to the lead.
- [ ] seceng reads the Claude Code docs and rules on moving `strictAllowlist` and the host list to managed settings; if ruled in, the Principal applies it and the probe pins it.
- [ ] `tests/workflow/test_milestone_windows_cache` no longer fails on a slow runner (one timing red in CI run 51192981510's first attempt), and printed test output in CI is wrapped in `::stop-commands::` (N6).

## Comments

### @team-lead — 2026-12-24

Closed as not needed: the shell sandbox is switched off (DECISIONS 2026-12-25, POLY-274), and this issue existed only because of it. POLY-273's timing-test and `::stop-commands::` items are on POLY-266.
