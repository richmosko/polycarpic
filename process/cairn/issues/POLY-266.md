---
id: POLY-266
title: CI and test follow-ups 4
status: backlog
milestone: POLY-D
parent: null
blocked_by: []
assignee: devops-engineer
labels: [ci, tooling]
priority: P3
pr: null
created: 2026-12-20
updated: 2026-12-20
---

Items left filed when POLY-187 was cut on 2026-12-20. Evidence and row numbers: `process/cairn/reviews/POLY-187/inventory.md`. None blocks a feature.

## To build
- [ ] Row 5: harness containers carry labels (marker, owner pid and start time, checkout path); `startServer()` removes labelled orphans; a container ends when its owner dies; a one-line `pnpm` script removes labelled orphans; CI unaffected. Large; Standard tier.
- [ ] Row 40: a test in `tests/db` fails when a trigger or definer function is added without each standing list changing (devops-engineer's recommendation; the architect decides the form).
- [ ] Row 41: one shared entity-create fixture for the roughly 50 test files that seed one by hand. Run it alone; it collides with any loop in `tests/`.
- [ ] Row 1: the sign-up test seeds run through the `sql.ts` worker with one owner and entity per describe block.
- [ ] Row 51: `scripts/setup-dev-machine.sh` installs the pinned Compose (5.7.1) and the shellcheck version CI's runner image carries (0.9.0; Homebrew's newest is 0.12). Found in POLY-187: Docker searches the `cliPluginsExtraDirs` directory ahead of `~/.docker/cli-plugins`, so a pinned plugin placed in the user's folder loses to Homebrew's; and the shellcheck checksum needs a download that auto mode refused to a teammate, so the Principal fetches it or allows it.

## Watch, build on a second sighting
Rows 3, 9, 17, 22, 28, 29, 33, 36, 37, 38, 39, 44, 46, 48, 50 and 53 of the inventory: each was seen once or waits on something outside the repo.

## Comments

### @team-lead — 2026-12-20

Two more, seen on POLY-268 (2026-12-21):
- (Fixed by POLY-274, `c42632939`: the test miscounted overlapping lookups.) `scripts/cairn/tests/test_milestone_windows_cache.py`, `test_sigterm_with_no_prior_flush_runs_its_git_lookups_side_by_side`, went red once on a shared runner (CI run 50711652397, job `cairn`): "3 not greater than or equal to 4 ... at most 3 git lookup(s) ran at once over 52 calls (2.28s)". It asserts how many lookups overlap in time. The change under test touched none of it; the job was rerun.
- `deploy-real` took 12.5 of its 15 minutes on that run; nine recent runs took 11.5 to 13.1 (qa-engineer's reading).
- Printed test output in CI is not wrapped in `::stop-commands::<token>`, so a test that prints a line starting `::error` or another workflow command is read by the runner (POLY-224 review, N6; moved here from POLY-273).
