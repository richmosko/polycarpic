# POLY-299 review

Risk script: `high`, surface gate (`.claude/skills/`, `tests/workflow/`). No security surface is named, so one reviewer: a `Plan` agent started with `model: "fable"`, briefed from `risk-review`'s `assets/reviewer-brief.md`, with one sentence added: check each fact the skill states about the repository against the tree.

## Reviewed shas

- general: `c906a7656`
- blocking open: none

## First read: `9a0638846..5369e43d9`

| Finding | Outcome |
|---|---|
| BLOCKING. Three Gotchas lines cited no issue, against criterion 1, and the citation test read one section only | Fixed: every bullet cites an issue, the test reads every bullet and the paragraph heading the numbered list, and a plant removes one Gotchas citation |
| NOTE. "`tsx` is not installed" was false: `packages/db` has it | Fixed: the line says `apps/web` has none |
| NOTE. All five plants matched on the test's title, against the rule this change adds | Fixed: each matches on its assertion's message |
| NOTE. The path pattern missed `apps/web/scripts/openapi.ts` | Fixed for that path. The glob `tests/db/*-routes.test.ts` and the folder `risk-review/references/` stay unread by the test |
| NOTE. The nine places are the journal routes' only | Fixed: the section says so, and how to find another family's mapper |
| NOTE. Two `work-issue` lines cite POLY-295, whose record is on its unmerged branch | Closed: PR #301 merged, the record is at `POLY-295.md` |
| NOTE. Two `work-issue` lines disagreed on pushing after a red `pre-pr` | Fixed: the second names itself the one exception, and how |
| NOTE. Criterion 4 stays open at the merge | Marked deferred to POLY-245 |
| NOTE. The floors (paths, rules), the size budget and the name have no plant | Left: each is a count or a constant beside an assertion that is planted |

## Second read: `5369e43d9..836c5064d`

Blocking finding closed. One new note: the `tsx` line cited POLY-290, which holds no record of it. Fixed: the event is recorded on POLY-299 and the line cites that. Also corrected: an unmapped code is a 500, not "the caller's default".

## Third read: `836c5064d..ee3e5366f`

No blocking finding, nothing new. Both corrections found to match the tree.

## Not checked

The reviewer ran nothing. Whether the skill helps is not known until an issue uses it (criterion 4).

## Evidence

`tests/workflow/test_poly299_backend_skill.py`: 5 tests. `plants.json`: 6 of 6 caught on `ee3e5366f`. `pnpm pre-pr` green on `ee3e5366f`. The tests were written with the text, not before it.

## Fourth read: `ee3e5366f..c906a7656`

The merge of `main` (`47b6bfd46`, PR #301). No blocking finding: the six files it brought equal `main`'s, and the head differs from `main` only in this pull request's files. Not checked: POLY-295's code as code.
