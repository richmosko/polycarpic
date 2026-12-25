---
id: POLY-269b
title: install.sh checks: tests
status: done
milestone: POLY-D
parent: POLY-269
blocked_by: []
assignee: qa-engineer
paths: [infra/**, scripts/**, tests/**, .github/workflows/**, .gitignore, package.json, docs/SECURITY/**, docs/INFRA/**, process/WORKFLOW.md, .claude/skills/**, process/cairn/reviews/POLY-269/**, process/cairn/issues/**]
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/282
created: 2026-12-24
updated: 2026-12-24
---

qa-engineer's part of POLY-269: the red tests that swap each shipped file and read the refusal, shown red before the build, and the criteria ticked with evidence.

## Acceptance criteria

- [x] Each shipped file is swapped and the refusal read; 16 Python tests were red on the old `install.sh` (10b6a994f, CI run 51717201805) and pass on the build; 23 of 23 planted faults caught (7e85a76dd); the POLY-269 criteria are ticked with evidence, except the review, which is seceng's.
