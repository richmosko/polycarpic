# POLY-277, POLY-278, POLY-279: review of the pilot's skills

Reviewer: a fresh `Plan` agent briefed from `.claude/skills/risk-review/assets/reviewer-brief.md`. It read `2041aa708..e993c6f0f`, surface `gate`. It ran only `risk.py --paths` and read-only git.

## Blocking, all fixed in `2962d8307`

The cause was one design choice: `risk.py` listed the risky paths and answered `low` for everything else. It now answers `low` only for a short list (docs, tracker files, page markup and styles), `high` for the listed paths, and `reviewed` for everything on neither list.

| Finding | Fix | Proof |
|---|---|---|
| Auth and tenancy code outside the listed folders was low (`routes/settings/**`, `lib/auth/**`, `lib/api/**`, worker CLI, entry points) | Those folders are high; any other route or library code is `reviewed` | `test_each_high_path_is_high_and_names_its_surface`, `test_each_path_on_no_list_is_reviewed_never_low` |
| The tests that prove the guards were low | `tests/` is high, as are the hook tests beside the web source | same tests; plant "a path on no list is low" |
| Hook bodies, CI helpers and dependency config were low | `scripts/`, `tools/`, `.githooks/`, lock files, `Dockerfile` and `.npmrc` anywhere, root build config are high | same tests; plant "package.json and Dockerfile names are not high" |

## Notes

| Note | Outcome |
|---|---|
| Instructions that steer the gate were low (`CLAUDE.md`, `.claude/roles`, `.claude/agents`, other skills) | Fixed: all of `.claude/`, `CLAUDE.md`, `process/WORKFLOW.md`, `process/TRACKER.md` and `tests/workflow/` are `gate` |
| Two rules matched nothing in the tree | Fixed: `test_every_high_rule_names_something_in_the_tree`; three rules for files that do not exist yet are listed with reasons |
| `./x`, upper case and bare folder names were low | Fixed: lower-cased compare, a bare folder name matches, `.` segments are unreadable and high |
| A path that is not UTF-8 ended in a traceback | Fixed: bytes are carried through; any exception answers `high`, exit 2. The test skips on macOS, whose file system refuses such a name; it runs in CI |
| Nothing tied the answer to the pull request's head; on `main` it printed `low` | Fixed: `--expect-head`, required at the merge step; a checkout with no change read answers `high` |
| Untracked files were read relative to the caller's folder | Fixed: every git read runs from the repository root |
| `--no-renames` flags and the uncommitted-edit read had no isolating test | Fixed: a test each; the flag that proved redundant was removed |
| `plant_fault.py`: any red run counted as a catch | Fixed: `--must-match` is required, or `--any-failure` said out loud. All 38 rows in `plants.json` and both POLY-279 rows carry `must_match` |
| `--no-baseline` rule unstated | Fixed in the testing skill: for a control only |
| Only two signals restored; no timeout | Fixed: SIGHUP added, `--timeout` (default 30 minutes). SIGKILL cannot be handled; the Gotcha to read `git status` after a plant run stays |
| Bytecode of a fault could outlive it under `python3 -I` | Fixed: the plant is dated two seconds later and the original's time is put back |
| Untested refusals in `plant_fault.py`; a failed restore exited 1 | Fixed: a test each; every unproven case exits 2 |
| That a reviewer ran is prose only | Partly: a `reviewed` merge now needs `review.md` and `cairn gate --head <reviewed sha>`. A check that refuses the merge without them belongs to POLY-281 |

## Not checked by the reviewer

No tests were run by it; whether a project agent file named `Plan` shadows the built-in type (any file under `.claude/` is now high); branch protection on GitHub; the checklists other than `box.md`.

## Second read

The fixes changed the gate again, so a second fresh reviewer read `e993c6f0f..<head>`. Its result is appended below.
