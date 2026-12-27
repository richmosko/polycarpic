---
id: POLY-286
title: Doc versioning and PDF rule per PR
status: backlog
milestone: POLY-S
parent: null
blocked_by: [POLY-280, POLY-292, POLY-293]
assignee: null
labels: [workflow, skills]
priority: P2
pr: null
created: 2026-12-25
updated: 2026-12-26
---

Today a doc version bump and a PDF render ride most PRs; each costs a render run, a commit and a restart of CI. Decide whether a doc changes only when a boundary, invariant or control changes, and whether PDFs render at milestone close. Trimming the docs themselves is a separate, larger piece (L) and is filed only if the decision calls for it.

**Effort:** S.

## Acceptance criteria
- [ ] DECISIONS records the versioning rule and when PDFs render.
- [ ] WORKFLOW and the finish skills follow the rule.
- [ ] If the docs are to be trimmed, one issue per doc is filed, SECURITY first.
