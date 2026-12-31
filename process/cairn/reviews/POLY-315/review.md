# POLY-315 review

Risk script: `high`, surface gate (`.claude/`, `tests/workflow/`); `tests/infra/restore-log-print.test.ts` answers `reviewed`. One reviewer, a `Plan` agent started with `model: "fable"`. It ran nothing: it read the diff, the tests' code, the guard's code and the cited records by term.

## Reviewed shas

- general: `35d8681a2`
- blocking open: none

## General reviewer

Four reads: `4f7176463..4253c26b3` (none blocking, nine notes), `4253c26b3..4889fb96a` (one blocking, four notes), `4889fb96a..05d44e1f4` (none), `05d44e1f4..35d8681a2` (none).

| Finding | Outcome |
|---|---|
| NOTE 1. "Read anywhere but scratch_wait" held only for a read spelled with the log's name or one of five commands on a `"$SC"` line | Fixed in `4889fb96a`: every line naming the scratch server's files must be one of seven known lines; the reviewer's two plants are caught |
| NOTE 2. The comment filter hid a call on a line with an earlier `#` (`$#`) | Fixed in `4889fb96a`; plant caught |
| NOTE 3. Only `infra/` was scanned | Fixed in `4889fb96a`: `bin` and `scripts` too. Skill scripts and git hooks are not scanned, and the comment says so |
| NOTE 4. CI runs the test only when the `image` or `ci` filter is true, which leaves out `infra/ops/`, `infra/hetzner/` and `infra/operator/` | Left: none of the three holds restore or drill shell, and the test runs on every change to the files it reads |
| NOTE 5. The dump-path test isolated no reachable fault; several assertions had no plant; one plant's name said "moves" and deleted | Test removed; plants added for the moved print (a true move, in `05d44e1f4`) and `|| true`; the plant renamed. No plant for the count floors, the 80-line cap or the missing-log case: direct assertions |
| NOTE 6. "Before any load" is not true of the base path | Fixed in `4889fb96a`: "before any statement", with the base path explained in the header |
| NOTE 7. "`build.yml` runs no `pnpm install`" was false as written | Fixed in `4889fb96a`: the jobs that call `infra/ci/image.sh` |
| NOTE 8. The three Dockerfiles under `tests/` were not mapped | Taken in `4889fb96a`: `**/Dockerfile`; the description says a test image's included |
| NOTE 9. `tools.Dockerfile` was not existence-checked; a prose rule needs no citation; "in the tracker" means the file exists | (a) fixed in `4889fb96a`. (b), (c) left: no test tells a rule from prose, and the record check is by hand |
| BLOCKING (second read). The known-lines needle refused less than the pattern it replaced: `cat /tmp/*.log` after the restore passed | Planted first: survived. Fixed in `05d44e1f4`: any `docker exec` or `docker cp` line naming `/tmp/` is a hit; caught |
| NOTE (second read). Three paths in the guard test's passing list do not exist | Left: they test the globs' outer bound, and the guard reads the path only |
| NOTE (second read). A `#` inside a string still hides a later call on that line | Left: contrived, and the call count is pinned at two |

The lesson of the blocking finding is a Gotchas line in `testing` (`35d8681a2`).

Citations: 19 issues, each record line read by the author; the reviewer checked terms, not sentences. Lessons left out because the record does not hold the failure: the per-item `docker exec` cause of POLY-109's cap, the secrets sweep by content, POLY-223's first late run, the runbook placeholder (POLY-106), POLY-143's gitleaks hit, an unpinned action. Already in `verify` and not repeated: the operator tool and `install.sh`.

Found while writing the test, noted on POLY-245 and not fixed here: a NUL byte in the scratch log makes `grep` print none of its lines; the level filter is not anchored to the log prefix.

Plants: 41 of 41 caught on `05d44e1f4` (`plants.json`); `35d8681a2` adds one line of skill text.

`pnpm pre-pr`: on this Mac one step fails on every head of this branch, "The running Compose is the pinned one" (installed 5.8.1, pin 5.7.1); the 19 other steps pass. Each push went out as its own command after reading that.

Not checked by the reviewer: any test or plant run, CI. The guard is inert until the settings lines of POLY-310 exist.
