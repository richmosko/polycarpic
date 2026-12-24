---
id: POLY-224f
title: Sandbox 2: C-99 and accepted risks
status: in-progress
milestone: POLY-D
parent: POLY-224
blocked_by: []
assignee: seceng
paths: [scripts/**, tests/**, .claude/agents/**, .claude/skills/**, .claude/roles/**, .claude/hooks/**, .githooks/**, .github/workflows/**, infra/ci/**, .gitignore, package.json, docs/SECURITY/**, process/WORKFLOW.md, process/cairn/reviews/POLY-224/**, process/cairn/issues/**, tools/pdf/**, docs/INFRA/**]
labels: []
priority: null
pr: null
created: 2026-12-22
updated: 2026-12-24
---

Correct ruling S3 and SECURITY C-99 for the 2026-12-22 finding (project-scope hosts not applied under `strictAllowlist`); rule each new exception; move the accepted limits to accepted risks once the probe passes.