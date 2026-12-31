---
id: POLY-314
title: Design skill: look and feel, design before build
status: done
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: [workflow]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/317
created: 2026-12-30
updated: 2026-12-30
---

Part of POLY-282. The frontend skill holds build rules only (popovers, timers, load data, browser tests). Nothing in the skills flow carries the design work the ux-designer role did: the design-first order, the design system in `docs/DESIGN/`, how a screen is drawn so it can be built, and the check of a built screen against its drawing. The Principal asked on 2026-12-30 for look and feel to be defined and held well, as its own skill.

The skill is written from the ux-designer's recorded lessons (`.claude/agent-memory/ux-designer/`), the role file's domain sections and the lead's design-first note. A skill carries rules and recorded mistakes, not taste: the look itself stays design work on DESIGN, judged by the Principal on the screens.

## Acceptance criteria
- [x] `.claude/skills/design/SKILL.md` exists with a trigger description, a Gotchas section, at most 80 lines, and only rules with a recorded failure behind them (each cites an issue whose record holds it). — tests/workflow/test_poly314_design_skill.py: test_it_is_named_for_its_folder_and_says_when_to_use_it, test_it_is_short_and_has_gotchas, test_every_rule_cites_an_issue_that_is_in_the_tracker; the records were read by hand, twice (review.md)
- [x] The design-first order is a rule of the skill: a new or reshaped user-facing page is drawn as a styled screen and shown to the Principal before it is built. — tests/workflow/test_poly314_design_skill.py: test_design_comes_before_the_build_and_the_principal_sees_it
- [x] The capture recipes (thumbnails, phone width, dark mode) are a reference file the skill points to, and every file the skill names exists. — tests/workflow/test_poly314_design_skill.py: test_every_file_the_skill_and_its_reference_name_exists
- [x] The edit guard's path map asks for the skill on `docs/DESIGN/` and on the app's screen files, with a test. — tests/workflow/test_skill_hooks.py: test_the_design_folder_and_a_screen_file_need_design; tests/workflow/test_poly314_design_skill.py: test_every_path_the_guard_maps_to_it_matches_a_file
- [x] Its first use on a real screen issue is named as owed to POLY-282. — process/cairn/issues/POLY-282.md: team-lead comment of 2026-12-31; process/STATE.md: the Next line

## Comments

### @team-lead — 2026-12-30

Plan. Skills loaded: work-issue, testing.

Premise checked against the tree: `.claude/skills/frontend/SKILL.md` is 44 lines of build rules and names no token, no styled screen and no design-first order; no skill has `docs/DESIGN/` in the guard's map; the ux-designer's 16 lesson files are in `.claude/agent-memory/ux-designer/`.

Criteria and proof (one new file, `tests/workflow/test_poly314_design_skill.py`, on the pattern of POLY-311's):
1. Name, "Use when" description, Gotchas, at most 80 lines, every rule line cites an issue the tracker holds: the tests of those names. Each citation is checked by hand against the issue's record before it is written; a lesson whose record does not hold the failure is left out and listed here.
2. Design-first is a rule: a test that the skill names `docs/DESIGN/styled-screens/` and the Principal seeing the screen before the build.
3. `references/captures.md` holds the capture recipes; the named-file test covers the skill and the reference.
4. Guard map: `design` on `docs/DESIGN/**`, `apps/web/src/**/*.svelte` and `apps/web/src/**/*.css`; a case in `tests/workflow/test_skill_hooks.py`, and a mapped-path test.
5. STATE's Next line and a comment on POLY-282.

Expected risk: high (gate: `.claude/` and `tests/workflow/`). One reviewer on Fable, then the Principal's word.

Decisions:
- A screen file needs `design` as well as `frontend`. Default would have been `docs/DESIGN/` only; the Principal wants the look held, and a colour or spacing change is made in a `.svelte` or `.css` file. A `.ts` file under `apps/web/src` needs `frontend` only.
- The capture commands go in a reference file, not the skill: they are recipes, long, and read only when a shot is taken.
- Rules that were about the roster (who to message, which branch a designer pushes to) are left out; the lesson behind them is kept only where it still applies to one session.
- No design doc changes: the skill points to DESIGN, it does not restate it.

Estimate: 75 minutes, about $20.

### @team-lead — 2026-12-30

PR opened: https://github.com/richmosko/polycarpic/pull/317. Closes when it merges.
