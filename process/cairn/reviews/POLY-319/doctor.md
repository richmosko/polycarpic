# POLY-319: context at session start, against the POLY-275 baseline

Measured 2027-01-01 on `c4fef4a03` (branch `feature/poly-319-roster-cleanup`), Claude Code 2.1.358, by reading the files. Baseline: `process/cairn/reviews/POLY-275/doctor.md`, 2026-12-26 on `843a36216`. Token figures are estimates: characters / 4.

## Loaded at the start of every lead session

| Component | Baseline chars | Now chars | Est. tokens now |
|---|---|---|---|
| `CLAUDE.md` | 12,399 | 7,861 | 1,970 |
| `.claude/roles/team-lead.md` (printed by the SessionStart hook) | 15,086 | 7,204 | 1,800 |
| `process/STATE.md` up to Releases (printed by the SessionStart hook) | 3,138 | 2,198 | 550 |
| Lead memory index `MEMORY.md` | 7,324 | 4,477 | 1,120 |
| Listing of project agents and skills (names and descriptions) | 15,447 (11 agents, 24 skills) | 13,135 (10 agents, 27 skills) | 3,280 |
| Listing of about 30 skills from four plugin bundles never used here | about 9,000 | about 9,000, not re-measured | 2,250 |
| **Total** | **about 62,400** | **about 43,900** | **about 11,000** |

The start load is down by about 18,500 characters (about 4,600 est. tokens, 30%). The plugin bundles are the largest part left that nothing uses; removing them is the Principal's.

Per agent at spawn: the baseline's role files were 12,765 to 19,830 characters each. The nine backup files are now 377 to 579 characters and are not spawned; `mcp-broker.md` is 5,758. A reviewer is the built-in `Plan` type and loads no project agent file.

## Not re-taken

This is a file measurement, not the full `/doctor` walk. Use counts per tool and per skill, hook timings and denial counts were not scanned again: the window would mix roster sessions with one-session ones. The listing figure was counted here as name plus description per file; the baseline does not say how its figure was counted, so that row compares loosely.
