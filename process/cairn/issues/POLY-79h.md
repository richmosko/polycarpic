---
id: POLY-79h
title: Tooling: test guard and ingest
status: done
milestone: POLY-D
parent: POLY-79
blocked_by: []
assignee: devops-engineer
paths: [.claude/hooks/**, scripts/cairn/loop_stats.py, scripts/cairn/ingest_ci_runs.py, scripts/cairn/run_tests.py, scripts/cairn/tests/test_run_tests_skip_report.py, .claude/skills/**, .claude/agents/**, process/WORKFLOW.md, scripts/print-pdf.mjs, scripts/export-pdf.sh, process/cairn/issues/POLY-79h.md]
stage: execute
estimate.cost_usd: "13.00"
estimate.gate_cycles: 2
actual.cost_usd: "5.3628"
actual.tokens: 34995248
actual.gate_cycles: 6
actual.wall_clock: 77
ratio: "0.41"
labels: [tooling, bloat]
priority: P2
pr: null
created: 2026-12-02
updated: 2026-12-02
---

The test-run guard's allow-list, CI timings ingest, per-runner comparison, the load-sensitive test, and the skill and brief text.

## Acceptance criteria

- [ ] The test-run guard passes exactly the discover start dirs CI runs, checks every invocation on a line, and refuses more than one start dir.
- [ ] /finish-feature ingests the branch's CI test-run artifacts into the metrics file.
- [ ] loop-stats compares suite time per runner.
- [ ] The watchdog attribution test passes under load.
- [ ] merge-pr and finish-feature say the lead commits only from the main checkout; briefs say the git name is the role name.

## Comments

### @team-lead — 2026-12-02

Added 2026-12-02: the PDF exporter still leaves its Chrome profile behind. The lead removed 35 `print-pdf-<pid>-<ms>` folders from /private/tmp, the newest dated 2026-12-02 00:41 and four more from 2026-12-01, so the cleanup in `scripts/print-pdf.mjs` does not run on every exit (the inventory read it as fixed from the code). Likely case, not measured: the process is stopped by a signal (`export-pdf.sh` ends with "Terminated: 15"). Criterion: an export that is terminated leaves no `print-pdf-*` folder, shown by a test that fails today.
