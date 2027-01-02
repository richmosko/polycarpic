# POLY-321 review

Risk: `reviewed` (tests). One reviewer (Plan agent), two reads. It ran no tests and planted nothing. No blocking finding in either read.

## General reviewer

| Read | Range | Result |
|---|---|---|
| 1 | `6baf8fa2d756..64bd28f27927` | nothing blocking, 4 notes |
| 2 | `64bd28f27927..1bed0afcdc91` | nothing blocking, 1 note |

| Finding | What became of it |
|---|---|
| A second expectation changed (the Journal ID link test reads the second row), and the plan named one | Both are named in the pull request with the reason |
| G25's date from the run's year is pinned by no test: with a fixed 2025 date the Groceries test still passes | Left as it is: harmless |
| Both plants were one mutation run against two files; the plan promised one per entry | Two plants added: the correction's date and the reversal's date, each alone |
| A stale comment: Old hobby "an inactive category with a balance" reads 0.00 from 2027 | Corrected |
| Read 2: G26's own date is pinned by no test or plant (dated a year back, its reversal follows it and the pair hides) | Left as it is: harmless; the correction's date is pinned |

Plants: 4 of 4 caught on `862b7dc3a671` (`plants.json`, `plants-output.txt`); `1bed0afcdc91` adds only the output file.

Not checked by the reviewer: any test or plant run; a run across midnight UTC on 31 December; other fixtures with fixed 2026 dates.

## Reviewed shas

- general: `1bed0afcdc91`
- blocking open: none
