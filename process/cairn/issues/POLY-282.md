---
id: POLY-282
title: Domain skills from the agent files
status: done
milestone: POLY-S
parent: null
blocked_by: [POLY-280, POLY-292, POLY-293]
assignee: team-lead
labels: [workflow, skills]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/321
created: 2026-12-25
updated: 2026-12-31
---

The domain half of each agent file becomes a skill, written when a pilot or later issue shows the gap, never all at once: architecture, backend, frontend, ui, deploy and verify (staging read-back, `install.sh`), scope-check.

**Effort:** L.

## Acceptance criteria
- [x] Each skill has a trigger description, a Gotchas section, and only rules with a recorded failure behind them. — tests/workflow/test_poly299_backend_skill.py, test_poly306_frontend_skill.py, test_poly311_architecture_skill.py, test_poly314_design_skill.py, test_poly315_infra_skill.py, test_poly307_verify_skill.py: each skill's description, Gotchas and cited-issue tests
- [ ] Each skill is used on at least one real issue before it counts as done. — deferred to POLY-316 for the `frontend` skill alone. Recorded uses: backend POLY-300, architecture POLY-313, infra POLY-315, verify POLY-307, design POLY-301 (process/cairn/reviews/POLY-301/review.md)
- [x] Staging read-back and the e2e run are scripts the verify skill runs. — .claude/skills/verify/scripts/staging_read.py and e2e_run.sh; tests/workflow/test_poly307_verify_skill.py: test_the_staging_read_and_the_browser_run_are_scripts_it_runs

## Comments

### @team-lead — 2026-12-28

First slice is POLY-299: the `backend` skill, from the gaps POLY-290 and POLY-294 recorded. Still to come as gaps show: architecture, frontend, ui, deploy and verify, scope-check.

### @team-lead — 2026-12-30

2026-12-30: the architecture skill (POLY-311) had its first real use on POLY-313, a migration. By the Principal's choice of the same day (option A), the scope-check skill is moved out of this issue to POLY-312, to be written with the release sections at the next milestone opening. Still open here: the "ui" and "deploy" skills the body names were never written as their own skills, and no skill covers the `infra/` files.

### @team-lead — 2026-12-30

POLY-314 adds the `design` skill (the Principal's word, 2026-12-30: look and feel is its own skill, not part of `frontend`). Owed here: its first use on a real screen issue, and a note of whether it changed what was built. The deploy and infra skill is still open.

### @team-lead — 2026-12-30

POLY-315 adds the `infra` skill (deploy and infra as one), first used on the restore-log pin from POLY-245. Left on this issue after it: the `design` skill's first use on a real screen issue, and the check that the browser-test run is a script the verify skill runs (`.claude/skills/verify/scripts/e2e_run.sh` exists).

### @team-lead — 2026-12-31

Closing run, 2026-12-31. The `design` skill had its first real use on POLY-301 (PR #320): five drawings redrawn to the tree picker. It changed what was built: the rule "every state, at both widths" found a picker drawn as a 30 px sliver at 390 in one state, a fault the earlier drawing had; the `cmp` rule settled the thumbnails without a look; the asserted-script rule caught a wrong count. Record: `process/cairn/reviews/POLY-301/review.md`.

Plan for this pull request: the lines that run found (the 390 capture recipe is marked as run, with two additions; the STATE-replace line in `work-issue` is marked enforced by the merge gate after a second slip; one new line on the form of an `rm`), the three criteria ticked, no test added (wording in two skill files). Expected risk: high (skill files), so a reviewer reads it and the Principal decides the merge. Estimate: 30 minutes, about $6.

Not in this issue: the scope-check skill (POLY-312, by the Principal's choice of 2026-12-30). Two findings about the app from POLY-301 are filed as their own issue.

### @team-lead — 2026-12-31

Review, 2026-12-31: criterion 2 stays open for the `frontend` skill alone and is deferred to POLY-316. The plan above said all three criteria would be ticked; the reviewer found that no issue records the frontend skill being loaded (POLY-305 changed a screen file and its record does not name the skill; the session logs hold no load of it either). POLY-316 is a screen change and carries the criterion that pays this. The other five uses are on record: backend POLY-300, architecture POLY-313, infra POLY-315, verify POLY-307, design POLY-301.

### @team-lead — 2026-12-31

PR opened: https://github.com/richmosko/polycarpic/pull/321. Closes when it merges.
