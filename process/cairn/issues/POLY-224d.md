---
id: POLY-224d
title: Sandbox 2: probe test and validate
status: in-progress
milestone: POLY-D
parent: POLY-224
blocked_by: []
assignee: qa-engineer
paths: [scripts/**, tests/**, infra/ops/**, packages/import/**, packages/parse/**, apps/parser/**, .claude/agents/**, .claude/skills/**, .claude/roles/**, .claude/hooks/**, .githooks/**, .github/workflows/**, infra/ci/**, .gitignore, package.json, docs/SECURITY/**, docs/INFRA/**, process/WORKFLOW.md, process/cairn/reviews/POLY-224/**, process/cairn/issues/**, tools/pdf/**, docs/INFRA/**]
labels: []
priority: null
pr: null
created: 2026-12-22
updated: 2026-12-24
---

Red test of `scripts/sandbox/probe.py`'s live path (the L8 crash: `cmd_ok()` takes no `timeout`), then validate: the parent's seven waiting criteria ticked against the probe runs and the three suites.