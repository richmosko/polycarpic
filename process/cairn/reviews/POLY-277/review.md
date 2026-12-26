# POLY-277, POLY-278, POLY-279: review of the pilot's skills

Reviewer: a fresh `Plan` agent briefed from `.claude/skills/risk-review/assets/reviewer-brief.md`. It read `2041aa708..e993c6f0f`, surface `gate`. It ran only `risk.py --paths` and read-only git.

## Blocking, all fixed in `2962d8307`

The cause was one design choice: `risk.py` listed the risky paths and answered `low` for everything else. It now answers `low` only for a short list (docs, tracker files, page markup and styles), `high` for the listed paths, and `reviewed` for everything on neither list.

| Finding | Fix | Proof |
|---|---|---|
| Auth and tenancy code outside the listed folders was low (`routes/settings/**`, `lib/auth/**`, `lib/api/**`, worker CLI, entry points) | Those folders are high; any other route or library code is `reviewed` | `test_each_high_path_is_high_and_names_its_surface`, `test_each_path_on_no_list_is_reviewed_never_low` |
| The tests that prove the guards were low | Tests are `reviewed` (see the second read); the hook tests beside the web source and `tests/workflow/` are high | same tests; plant "a path on no list is low" |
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

A second fresh `Plan` agent read `e993c6f0f..baf555293`. It ran `risk.py --paths` over every tracked file and looked at what still answered `low`.

Blocking, all fixed after `baf555293`:

| Finding | Fix | Proof |
|---|---|---|
| `.svelte` was low, and a Svelte file carries script (the sign-out POST is in one) | Markup is no longer low: `reviewed` | `test_each_path_on_no_list_is_reviewed_never_low`; plant "page markup is low" |
| `apps/web/static/theme.js` was low and loads on every page | Under static only styles and raster images are low | plant "script under static is low" |
| `CLAUDE.md` and `.claude/` were high at the root only | High at any depth | plant "session instructions below the root are not high" |
| `docs/SECURITY/` was low, so an accepted-risk entry could merge unread | `docs/SECURITY/` and `process/DECISIONS.md` are `gate`, high | plant "the SECURITY doc is low" |
| The `reviewed` merge rested on `cairn gate --head`, which follows renames | It rests on `risk.py --base <reviewed sha>` printing `low`; that read has no rename detection | `test_an_uncommitted_move_out_of_a_high_folder_counts_under_its_old_name`, `test_a_committed_move_out_of_a_high_folder_counts_under_its_old_name` |

Notes:

| Note | Outcome |
|---|---|
| The first table overclaimed: tests outside `tests/`, and `Dockerfile.web`, `compose.yaml`, `.env` were `reviewed`, not high | Corrected here. Tests anywhere (`tests/`, `apps/web/tests/`, `*.test.*`, `*.spec.*`) are `reviewed` with surface `tests`, unless they sit in a high folder; they are not on the Principal's list of high paths (DECISIONS 2026-12-25), and a reviewer reads them. `tests/workflow/` stays `gate`. Names starting `Dockerfile`, `docker-compose`, `compose.`, `.env` are high anywhere |
| `--expect-head` is required by prose only, and `--base` is free | Open: a check that refuses a merge belongs to POLY-281 |
| `process/STATE.md` is low and is printed into every session | Left low: every closing commit edits it. Told to the Principal |
| Lower-casing widened the low list (`Docs/x.ts`) | Fixed: the low list is matched as written |
| Two same-size plants could share bytecode and report a false CAUGHT | Fixed: a plant's date comes from its text; `test_bytecode_of_one_fault_is_not_run_for_the_next` |

Its last two notes, both fixed:

| Note | Outcome |
|---|---|
| `--timeout` killed the direct child only; a worker holding the output could keep the fault planted | Fixed: the test command runs in its own process group and the group is killed; `test_the_timeout_stops_a_worker_the_test_command_left_behind` |
| `--must-match ''` or `.` matches any output; a NUL in the test command ended in a traceback with exit 1 | Fixed: a pattern that matches anything is refused; a command that cannot start exits 2 |

A third read was not run: the changes after the second read are the fixes in these tables, each with a test and a plant.

Still low after both reads, by count at the head: `process/cairn/**`, `docs/**` other than SECURITY, ten `.css` files, `README.md`, `process/STATE.md`.

## gitleaks entry

CI's `guard` job found two `generic-api-key` hits in the range: the path rule for the invitation route's folder in `risk.py` (commit `be5a9ea29`, line 37) and the same line in the test's pinned list (commit `3529e8acf`, line 92). Each is a folder name beside the surface name; neither is a secret. Two exact fingerprints were added to `.gitleaksignore` and the pin in `tests/ci/gitleaks-pin.test.ts` updated. A fresh `seceng` agent read both lines and the diff and approved both entries; it did not run the pin test, which CI runs.
