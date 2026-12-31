---
id: POLY-284
title: Memory folded into skill gotchas
status: done
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: [workflow, skills]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/319
created: 2026-12-25
updated: 2026-12-31
---

199 memory files in ten stores become Gotchas lines in the skills that should prevent each mistake.

**Effort:** M.

## Acceptance criteria
- [x] Every memory file is placed in a skill, kept as the lead's own note, or deleted with a reason. — process/cairn/reviews/POLY-284/review.md: the table of 192 files, with one table per store beside it and unrecorded.md for the 16 tested lessons
- [x] User and feedback memories are not dropped without the Principal's word. — process/cairn/issues/POLY-284.md: the comment recording the two rulings of 2026-12-31; the files are archived, none deleted
- [x] `work-issue` ends by adding a corrected mistake to the right skill. — tests/workflow/test_poly284_capture_step.py: test_capture_is_the_last_numbered_step, test_a_first_mistake_goes_into_the_skill_that_should_have_prevented_it, test_a_repeated_mistake_becomes_a_check, test_no_step_sends_a_lesson_to_a_memory_file

## Comments

### @team-lead — 2026-12-30

Plan. Skills loaded: work-issue, testing. The block on POLY-282 is lifted by the Principal's word (2026-12-31): its last item is a usage record, not a dependency.

Premise checked against the tree: 192 memory files today, not 199 (sweeps since): the lead's store 43, and seven teammate stores with files (architect 28, backend-lead 19, devops-engineer 3, frontend-lead 14, qa-engineer 31, seceng 39, ux-designer 15); three stores are empty. The stores are local and untracked (`.gitignore`), so what this pull request carries is the skill text; the memory deletions happen on this machine after the merge and are listed in the review record.

Each file gets one of five answers, in a table per store under `process/cairn/reviews/POLY-284/`:
- covered: a skill already states it (file and line);
- placed: a line added to the skill that should have prevented the mistake, citing an issue whose record holds it;
- kept: the lead's own note (how the Principal decides, this machine, the box);
- roster-only: about working as a teammate (messages, worktrees, briefs); no use to one session;
- stale: its referent is gone from the tree.

Criteria and proof:
1. The tables: every file has a row and an answer. A test that the skills still meet their own tests (size, citations) is the existing ones.
2. Nothing typed `user` or `feedback` is deleted on my judgment: those proposed as roster-only or stale go to the Principal as one list, and only what they rule goes.
3. `work-issue` step 8 (Capture) already says this; the test names its sentence.

Method: five readers in parallel, one per large teammate store, each writing its table to `temp/poly-284/`; the lead does the three small stores and its own. The lead reads every drafted line against the record before it goes into a skill.

Expected risk: high (gate: `.claude/skills/`). One reviewer on Fable, then the Principal's word.

Decisions:
- A skill with a line cap keeps its cap: lessons past it go in a `references/` file the skill points to (default: raise the cap).
- A lesson whose record does not hold the failure is not placed; it is listed, and its memory file stays until the Principal rules.
- The agent files are not edited (POLY-283 keeps them as they are).

Estimate: 3 hours, about $60.

### @team-lead — 2026-12-31

Ruling of the Principal, 2026-12-31, in two answers.

1. The 16 lessons with no record: "A". Each is tested against the tree today; one that holds goes into a skill citing what was run, one that cannot be reproduced is dropped with the reason. Result: `process/cairn/reviews/POLY-284/unrecorded.md`.
2. The 137 finished memory files (130 in the teammate stores, 7 in the lead's): "A". They move to a dated archive folder outside the stores, where no session loads them. The 27 roster-only files stay in place until POLY-283 decides the roster's end. The lead's 11 are shortened. The archive is deleted when POLY-283 closes. This answer is the word criterion 2 asks for.

### @team-lead — 2026-12-31

PR opened: https://github.com/richmosko/polycarpic/pull/319. Closes when it merges.
