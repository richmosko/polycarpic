---
id: POLY-292
title: DB suite before a PR
status: done
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/294
created: 2026-12-26
updated: 2026-12-26
---

Both of the pilot's red CI runs had one cause: the whole database suite had not run before the pull request (POLY-259, POLY-251). The work-issue Gotchas rule makes a second miss a script.

**Effort:** S.

## Acceptance criteria
- [x] `/work-issue` runs one script before the review for any change under `packages/` or `tests/db`; on a machine where the suite is CI-only it dispatches a CI run on the branch and waits for the db jobs. — tests/workflow/test_poly292_db_gate.py: SkillText.test_work_issue_runs_the_script_before_the_review; CommandLine.test_dispatch_starts_ci_on_the_branch_from_the_merge_base_and_passes_when_green
- [x] The script refuses to pass on a red or missing run for the branch head; a test holds that. — the same file: CommandLine.test_a_red_shard_refuses, test_no_run_for_the_head_refuses, test_a_green_run_on_an_earlier_commit_does_not_count
- [x] The two Gotchas lines it replaces are removed or marked as enforced. — the same file: SkillText.test_the_two_gotchas_lines_name_the_script_that_enforces_them

## Comments

### @team-lead — 2026-12-26

Plan (`/work-issue`). Premise checked: both pilot reds (PR #289 run 1, PR #291 run 1) were `db` shard failures in files the lead had not run; `ci.yml` takes a `workflow_dispatch` with a `base` sha that selects jobs as a pull request would.

Criteria and proof:
1. One script, `.claude/skills/work-issue/scripts/db_gate.py`, named in `/work-issue` step 3 before the review. For a change under `packages/` or `tests/db/` it needs a CI run on the pushed head whose `db` jobs passed; `--dispatch` starts one (`ci.yml` on the branch, `base` = the merge base, so CI selects what a pull request would) and waits. Proof: `tests/workflow/test_poly292_db_gate.py` (pure functions and the command line against a fake `gh` in a fixture repository) and a test holding the skill's sentence.
2. Refuses on red, cancelled, running, missing, or a head that is not pushed. Proof: the same file, one case each.
3. The migration line in `testing` and the "texts of that shape" line are marked as enforced by the script.

Decisions:
- CI, never a local run: CI is the gate, the result is on the sha the review reads, and a local database run on this Mac has failed for machine reasons before. Cost: about 14 minutes of waiting before the review instead of after the pull request opens.
- When CI's own change filter skips the `db` jobs for the range, the script passes and says so: the pull request's run would skip them too.
- Any other answer is a refusal: exit 2, as `risk.py` does.
- Not in scope: `infra/postgres/` and `apps/` changes (CI's filter covers them on the pull request; the issue names two folders).

Expected risk: high (`.claude/`, `tests/workflow/`): a reviewer on Fable and the Principal's merge word. No security surface of the six, so no seceng read.
Estimate: 45 minutes, about $8.

### @team-lead — 2026-12-26

PR opened: https://github.com/richmosko/polycarpic/pull/294. Closes when it merges. Two reviewer reads on Fable: two blocking findings, fixed; 26 planted faults caught (`reviews/POLY-292/`).
