---
id: POLY-272
title: PDF render: mermaid 12, audit, fonts
status: backlog
milestone: POLY-D
parent: null
blocked_by: []
assignee: devops-engineer
labels: []
priority: P3
pr: null
created: 2026-12-24
updated: 2026-12-24
---

From POLY-224 stage 2 (seceng, `process/cairn/reviews/POLY-224/ruling.md` Addenda 19 and 20; `review-8c3d7c124.md` F2). The doc PDFs render in CI from `tools/pdf` (`.github/workflows/pdf.yml`).

## Acceptance criteria

- [ ] The pages' vendored mermaid (`scripts/vendor-mermaid.sh`) and `tools/pdf` move to mermaid 12.x together; the test that keeps the two versions equal still holds; screen rendering and the docs mermaid tests are rechecked. This clears the low KaTeX advisory GHSA-238p-pmpm-9mq7 carried by 11.17.2.
- [ ] An audit step covers the `tools/pdf` lockfile, as the workspace lockfile is covered.
- [ ] The PDF render uses the same fonts on the CI runner as on screen (fonts pinned in the repository or installed at a pinned version), so page counts and layout do not depend on the runner image.
- [ ] seceng reviews the exact sha.
