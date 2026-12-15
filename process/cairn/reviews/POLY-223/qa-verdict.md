# POLY-223 qa verdict (qa-engineer)

**Verdict: pass.** SC7, the drill restore over a chain holding both versions, is proven in CI: the tip b575a0fb is green in run 49485343472, and the plant 00c149f2 turns exactly the 4 predicted drill rows red in run 49488332160.

## Runs

| Run | sha | Over | Result |
|---|---|---|---|
| tests/db, every file once | a4403504 (+ export-page re-pin, 67b09bf5) | 213 files, 4956 tests | 4954 passed, 1 skipped, 1 failed (export-page total missed the link table, §7 row 6; re-pinned, 11/11). 9.4 min locally; CI runs it in 3 shards capped at 15 min each |
| CI lint commands, whole | 67b09bf5 | eslint, layers (12), migrations check, dist freshness, typecheck (20 tasks), tests/ci (56 files, 1328 tests) | green |
| CI unit commands, whole | 67b09bf5 | turbo test (19 tasks; web 106 files, 1083 tests), tests/config (5 files, 123 tests) | green; web's first pass hit a vite deps-cache ENOTEMPTY rename (machine), green on rerun |
| A3.3 cost guard (10 rounds) | red 6dd9f339 / green a4403504 | combine-reads | red: 3068 rows for 29 ancestors; green on UNION + DISTINCT ON |
| combine.spec.ts #select-cap | 2ec5709d | 2 cases | 2/2 (gate green) |
| Badge on first row; trail IDs whole | red 61e5aad8 / green 2de93c08 | 4 cases | red 3 of 4 (the ID break did not occur at 390 before the fix); green 4/4 |
| Dock pin (DESIGN 2de93c08) | red 374ffc99 / green 58f5057a | 2 cases | red at both widths: "ticking a row moves no row"; green |
| combine.spec.ts whole | f67fe0b6 | 18 cases × 1280 and 390 | 36/36 |

## Records

- Re-pin table: `planted-faults.md` § "Old pins moved by 0058", each pin to its ruling line; architect checked it @ 470962a2, adding the SC5 position pin (a4403504) and confirming poly_purge's grants.
- Plant table: `planted-faults.md` SC1–SC14, each red on its plant and green in the battery at a4403504. SC11 is the plant built into its own case. SC7 is recorded under "Drill plants" (runs 49485343472 and 49488332160).

## Acceptance criteria

Criteria 1–5 are ticked on POLY-223.md, each with the files that prove it. Criterion 6 is ticked: verifier and export locally, the restore in CI (drill.test.ts, runs 49485343472 and 49488332160).

## Bubble-ups

- The backup job ran 18.2 min of its 20-minute cap on the green tip, and the plant run was cut off by that cap just after vitest's summary. That was within 20% of the cap; devops raised the cap to 25 minutes in 51f52afe.
