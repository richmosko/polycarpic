---
id: POLY-224e
title: Sandbox 2: probe fix and breaks
status: in-progress
milestone: POLY-D
parent: POLY-224
blocked_by: []
assignee: devops-engineer
paths: [scripts/**, tests/**, infra/ops/**, packages/import/**, packages/parse/**, apps/parser/**, apps/web/playwright.config.ts, apps/web/tests/e2e/**, .claude/agents/**, .claude/skills/**, .claude/roles/**, .claude/hooks/**, .githooks/**, .github/workflows/**, infra/ci/**, .gitignore, package.json, docs/SECURITY/**, docs/INFRA/**, process/WORKFLOW.md, process/cairn/reviews/POLY-224/**, process/cairn/issues/**, tools/pdf/**, docs/INFRA/**]
labels: []
priority: null
pr: null
created: 2026-12-22
updated: 2026-12-24
---

Fix `probe.py` to qa's red test. Read the pnpm store-lock failure and T7; fix or name an exception for each break listed in the parent's 2026-12-20 comment and `process/cairn/reviews/POLY-268/sandbox-test-breaks.md`.