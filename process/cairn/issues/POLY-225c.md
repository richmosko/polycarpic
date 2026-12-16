---
id: POLY-225c
title: Header search: the security conditions and review
status: in-progress
milestone: POLY-M2d
parent: POLY-225
blocked_by: []
assignee: seceng
paths: [docs/SECURITY/**, process/cairn/reviews/POLY-225/**, process/cairn/issues/POLY-225.md]
labels: [search]
priority: P2
pr: null
created: 2026-12-16
updated: 2026-12-16
---

What search must never show, written against the pushed ruling, and the check of the built sha.

## Acceptance criteria
- [x] The conditions are on the pushed ruling sha, each with the test that proves it. (`process/cairn/reviews/POLY-225/security.md` on ruling fb96861f5, taken into ruling c5a0a87f5 and Addendum 1; measurements `measure/seceng.md`, `measure/seceng-sc6.md`)
- [x] The built sha is reviewed, each condition shown red on its planted fault. (298c854be and the delta to add9cd80b: SC1–SC8 pass; planted faults P1–P5 and F1–F18 in `process/cairn/reviews/POLY-225/validation.md`; C-97 in `docs/SECURITY/index.html`)