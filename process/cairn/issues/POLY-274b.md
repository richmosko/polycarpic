---
id: POLY-274b
title: Sandbox off: tests
status: done
milestone: POLY-D
parent: POLY-274
blocked_by: []
assignee: qa-engineer
paths: [scripts/**, tests/**, infra/ci/**, infra/ops/**, .claude/agents/**, .claude/skills/**, .claude/roles/**, .claude/hooks/**, .githooks/**, .github/workflows/**, .gitignore, package.json, docs/SECURITY/**, docs/INFRA/**, docs/ARCH/**, process/WORKFLOW.md, process/cairn/reviews/POLY-274/**, process/cairn/reviews/POLY-224/**, process/cairn/issues/**]
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/281
created: 2026-12-24
updated: 2026-12-24
---

qa-engineer's part of POLY-274: the tests that pinned the shell sandbox as on are removed or inverted, new pins hold the off state, and the criteria are ticked with their evidence.

## Acceptance criteria

- [x] The sandbox-on pins are gone, the off state is pinned, and the POLY-274 criteria are ticked with evidence. (2c963f503, bcfd9bc2b, 9a7def465, c42632939)
