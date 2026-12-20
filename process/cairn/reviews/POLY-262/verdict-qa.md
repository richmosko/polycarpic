# POLY-262 QA verdict (qa-engineer)

Build 759bdcf5f; ruling K1 to K16 @ da646413d; tests @ the sha of this file. Evidence: `plants.md`, `ci-triage.md`, and the criteria lines on each issue file.

| Axis | Result | Evidence |
|---|---|---|
| Picker tree from ids (K3, K4, K15) | pass | picker-tree.test.ts, 26 cases; plants U7 to U10 red |
| Search, names only (K5, K13) | pass | picker-tree.test.ts, picker-tree.spec.ts search; plant U11 red |
| Keyboard and screen reader (K6) | pass | picker-tree.spec.ts "by keyboard alone", desktop and phone, CI run 50665214784 |
| Touch (POLY-241) | not yet run | picker-tree.spec.ts "by touch at 390", added at this sha |
| Truncation (K7) | pass | picker-tree.spec.ts at both widths; category-picker.ssr.test.ts |
| Placement (K12, K16) | pass at 1280; 390 not yet run | picker-tree.spec.ts width check (CI run 1); the K16 footer and edge assertion is new at this sha |
| Chart indent (K1) | pass in unit; e2e not yet run | view.test.ts (plant U6 red); five-top-levels.spec.ts geometry is new at this sha |
| Debit-first, display only (K8, K9) | pass | register.test.ts, debit-first.static.test.ts, journal-form.spec.ts at 1280 and 390; plants U1 to U3 red |
| Viewer chart (K10, K14) | pass | view.test.ts; plants U4 and U5 red |
| Reads disclose nothing new (K11) | pass | picker-reads.test.ts 9 of 9 green on 8bf31b235; plant D1 red (2 of 9), plant D2 red (1 of 9) |
| Scroll cue | fixed at 759bdcf5f; CI run 50667133176 in flight | chart-templates.spec.ts:288, red in CI run 50665214784 |
| Old pins | 7 of 7 moved | ci-triage.md |

Criteria: 23 of 28 ticked. Five stay open:
- POLY-239 #2 (the number keeps one left edge) waits for CI on its new e2e.
- POLY-241 #2 (touch) waits for CI on its new e2e.
- POLY-241 #3 (choose a parent from its name) waits for CI on its new e2e.
- POLY-240 #2: its "steps match the Chart of accounts" clause conflicts with the approved drawing (24/16px in the picker, 42/12px on the chart) and needs the lead's word.
- POLY-262 #2 closes when the other four do.

**Verdict: pass on the axes run; not final** until CI run 2 and the run of this sha are green.
