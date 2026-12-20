# POLY-262 QA verdict (qa-engineer)

Build 759bdcf5f; ruling K1 to K16 @ da646413d; tests @ the sha of this file. Evidence: `plants.md`, `ci-triage.md`, and the criteria lines on each issue file.

| Axis | Result | Evidence |
|---|---|---|
| Picker tree from ids (K3, K4, K15) | pass | picker-tree.test.ts, 26 cases; plants U7 to U10 red |
| Search, names only (K5, K13) | pass | picker-tree.test.ts, picker-tree.spec.ts search; plant U11 red |
| Keyboard and screen reader (K6) | pass | picker-tree.spec.ts "by keyboard alone", desktop and phone, CI run 50665214784 |
| Touch (POLY-241) | pass | picker-tree.spec.ts "by touch at 390" (local run on da6a329d5 on the lead's grant, 4 of 4 green) |
| Truncation (K7) | pass | picker-tree.spec.ts at both widths; category-picker.ssr.test.ts |
| Placement (K12, K16) | pass | picker-tree.spec.ts width check (CI run 50667133176); the K16 footer and edge assertion at 390 (local run on da6a329d5 on the lead's grant, 4 of 4 green) |
| Chart indent (K1) | pass | view.test.ts (plant U6 red); five-top-levels.spec.ts geometry at 1280 and 390 (local run on da6a329d5 on the lead's grant, 4 of 4 green) |
| Debit-first, display only (K8, K9) | pass | register.test.ts, debit-first.static.test.ts, journal-form.spec.ts at 1280 and 390; plants U1 to U3 red |
| Viewer chart (K10, K14) | pass | view.test.ts; plants U4 and U5 red |
| Reads disclose nothing new (K11) | pass | picker-reads.test.ts 9 of 9 green on 8bf31b235; plant D1 red (2 of 9), plant D2 red (1 of 9) |
| Scroll cue | pass | chart-templates.spec.ts:288: red in CI run 50665214784, green in CI run 50667133176 on 759bdcf5f |
| Old pins | 7 of 7 moved | ci-triage.md |

Criteria: 28 of 28 ticked, each with its proving test. POLY-240 #2 is ticked on the lead's ruling: one step per level in both lists, with the picker's pixel values set by the approved drawing.

Plants: 13 of 13 red (11 unit, 2 database); the scroll cue was a real fault, red then green in CI.

CI run 50667133176 on 759bdcf5f: db, e2e and rate-limit are green. Its one red is the cairn job's `test_print_pdf_cleanup`, a flake outside this loop that the lead files. Not seen in CI: the four tests added at a417f132d, which passed on the lead's grant in a local run.

**Verdict: pass.**
