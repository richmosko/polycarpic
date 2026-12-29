---
id: POLY-307
title: Verify skill: staging read and e2e run as scripts
status: done
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/310
created: 2026-12-28
updated: 2026-12-28
---

Third slice of POLY-282 (domain skills, written as gaps show). POLY-298 read staging by hand over ssh and matched the log's lines by eye; POLY-304 ran browser tests by a command retyped each time. This slice writes the `verify` skill and the two scripts POLY-282 asks for.

POLY-282 stays open for architecture and scope-check.

## Acceptance criteria

- [x] `.claude/skills/verify/SKILL.md` has a trigger description, a Gotchas section, and only rules that cite an issue in the tracker. — tests/workflow/test_poly307_verify_skill.py: VerifySkill (four tests)
- [x] The staging read is a script: one fixed read-only remote command, a verdict on its first line, each verdict tested on a canned answer and shown red by a planted fault. — tests/workflow/test_poly307_verify_skill.py: StagingRead and Main; process/cairn/reviews/POLY-307/plants.json, 17 of 17 caught
- [x] The e2e run is a script the skill names. — .claude/skills/verify/scripts/e2e_run.sh; tests/workflow/test_poly307_verify_skill.py: test_every_file_and_script_it_names_exists. The script itself has no test and was not run in this loop
- [x] The skill is used on a real issue: the staging read is run against the box in this loop, and its answer recorded here. — the plan comment, "First real use, 2026-12-29 03:38Z"

## Comments

### @team-lead — 2026-12-28

Plan (work-issue, one session). Expected risk: `high` (gate: `.claude/` and `tests/workflow/`); one general reviewer, then the Principal's word. The script runs ssh to the box, read-only, with the Principal's key: each run needs their go-ahead.

**Files:** `.claude/skills/verify/SKILL.md`, `scripts/staging_read.py`, `scripts/e2e_run.sh`, `tests/workflow/test_poly307_verify_skill.py`.

**Decisions**
- The remote command is one constant string; the commit is matched on this machine, never sent.
- `healthy` needs the `healthy` line of the commit's own candidate digest, a status that is not RED, and every staging container healthy. Anything unread is `refused`, never a pass.
- The e2e script is a thin wrapper: it keeps the full output in `temp/` and prints the result lines.

**Facts recorded here because the skill cites them**
- Box reads of 2026-12-20 and 2026-12-29: in `deploy.log` only the `candidate` line carries the commit; `verified`, `migrated`, `up` and `healthy` carry the digest.
- Read of 2026-12-25: `docker ps` and the deploy log as `polyops` answer permission denied without `sudo -n`.
- The operator key is loaded with a timer (`ssh-add -t`); it ran out mid-session on 2026-12-10.

**First real use, 2026-12-29 03:38Z** (the Principal's `ssh-add`, their word "ssh-add is valid, start POLY-298"): `staging_read.py --sha 1b729343d` answered `healthy`: STATUS GREEN, 5 staging containers healthy, candidate 03:36:05Z, `healthy` 03:37:51Z, digest 9f4ba58204ed.

**Estimate:** 60 minutes, $15.

### @team-lead — 2026-12-28

First read (reviewer-307, d4dd95afe): two blocking. (1) Five rules cited POLY-303, POLY-268 and POLY-198 for failures those records do not hold. (2) No test called `main()`: `refused`, the exit codes and the `--sha` check were untested, and `not-seen` and `status` had no planted fault.

Fixed: `main` takes its process runner and printer as parameters; five tests cover every exit code, each refusal, and the exact ssh argv; seven planted faults added (15 in all). The five rules now cite this comment, which records what happened:
- 2026-12-29, POLY-303's loop: `db_gate.py --dispatch` started a full run by hand (52416259532). Every real job passed and the run's summary job `app` was red, by design: "only a full dispatch (empty base) or a pull_request run can be green".
- 2026-12-21, after POLY-268 merged (the lead's operator note of that date): the lead told the Principal the deploy alone would exercise the new image-removal code; the operator tool changes only by `install.sh`, which the Principal then ran.
- 2026-12-29, staging `deploy.log`: POLY-303's merge ceb851b, `candidate` 02:36:22Z, `migrated` 02:37:04Z, `healthy` 02:38:08Z.
- 2026-12-28, POLY-198's loop: a `db_gate.py` run started seconds after a push answered "no CI run"; a CI run on the closing head had a hung checkout, the job was cancelled with every test skipped, and `gh run rerun --failed` went green.

### @team-lead — 2026-12-28

Second read (reviewer-307, 739584e40): no blocking. Corrections to the record above: the hand run of 2026-12-29 was dispatched with a base (`DISPATCH_BASE: b2e1a4e2f…`), which is why its summary job could not be green; a dispatch with an empty base can be. The POLY-268 event rests on the lead's own operator note of 2026-12-21, which is not in the tree. Also fixed after the first read's full report: an unread log is `refused`; an earlier commit's answer names the later candidate; F25 is the worker's start race, shared by `web` and `auth`.

### @team-lead — 2026-12-28

PR opened: https://github.com/richmosko/polycarpic/pull/310. Closes when it merges.
