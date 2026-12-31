# POLY-284 review

Risk script: `high`, surface gate (`.claude/skills/`, `tests/workflow/`). One reviewer, a `Plan` agent started with `model: "fable"`. It ran nothing.

## What was done to the files

192 memory files: 149 in seven teammate stores, 43 in the lead's. Each store has a table in this folder; `unrecorded.md` holds the 16 lessons with no record and what was run for each.

| Group | Teammate stores | Lead's store | What happened |
|---|---|---|---|
| Lesson in a skill, covered, stale or dropped | 130 | 7 | moved to a dated archive folder beside the lead's store, which no session loads |
| Roster-only | 18 | 9 | left in place until POLY-283 decides the roster's end |
| Shortened | 0 | 11 | rewritten to what the skills do not hold; the Principal's words kept; the originals are in the archive |
| Kept | 1 | 16 | the lead's own notes, and seceng's `user` note |

The Principal ruled both steps on 2026-12-31 (the issue's comment): test the unrecorded lessons, and archive in place of deleting. The archive is deleted when POLY-283 closes. The stores are local to this machine and outside git, so the move was made on the machine before the merge; it can be undone by moving the files back.

## Sorted PLACE by a reader and not placed

| Store | File | Reason |
|---|---|---|
| backend-lead | feedback_role_lock_timeout_second_meaning | The record (POLY-190's build review) states the rule as built and its red on a plant, not a failure that happened. The reader marked it weak. The code and its test hold the rule. |
| seceng | feedback_exec-tree-not-ppid-zero | Both faults are planted in `apps/parser/src/residue.test.ts`: a test holds the rule, and the reader marked the line low value. The figures in the note are in no record. |
| seceng | feedback_verify-pins-without-containers, the cited-sha half | It guards a rebase that moved a cited sha. This loop merges and never rebases. The pin half was tested and placed (`unrecorded.md`). |
| architect | feedback_status-lives-on-the-branch (POLY-265) | The same lesson came from the qa store; one line was placed, in `testing` Gotchas. |

Notes inside files that were otherwise covered or placed, in no record and in no skill, dropped on purpose: a migration body extracted by line range; `<> CASE` needs parentheses in plpgsql; `spawnSync` ignores a vitest timeout; closing `browser.newContext` contexts; `dblclick()` passing vacuously; `gh run view --log` empty during a rerun; an apostrophe in a single-quoted test title; single backslashes lost in a template string; `handle` never seeing `/__data.json`; a pop-over's font inside a mono header; a partial push carrying the commits under it; BSD `sed -i`; the designer's label and radio-name notes.

## General reviewer
Three reads: `bcf5f2513..3af6b7d2c` (one blocking, six notes), `3af6b7d2c..aae974e3e` (none blocking), `3af6b7d2c..0e550ffdc` (none blocking).

| Finding | Outcome |
|---|---|
| BLOCKING. Three rows answered PLACE with no line in any skill, and this file, which every table points to, was not in the tree | Fixed in `aae974e3e`: the section above gives a reason per file. The reviewer closed it on the reread |
| NOTE. The architect row for trace-every-opener named `frontend`; the line is in `architecture` | Fixed in `aae974e3e` |
| NOTE. The stores were moved before the merge, against the plan on the issue | Disclosed above: the move is local, outside git, and can be undone |
| NOTE. The assertion on "each mistake you had to correct" had no plant | Plant added in `aae974e3e`: caught |
| NOTE. The memory check read step 8 only | Fixed in `0e550ffdc`: it reads the whole skill; a plant puts a memory sentence in step 7: caught |
| NOTE. `testing` line 36 could be read as leave to write off a surviving tenancy plant | Fixed in `0e550ffdc`: the survivor is still named under the survivor rule |
| NOTE. The eleven lines from the unrecorded lessons cite POLY-284 itself, so the citation test passes on any line citing the issue that adds it | Left: the Principal's ruling 1 asked for a line that holds when run to cite what was run. The test checks that a record exists, not what it says; that is by hand |

Not checked by the reviewer: the archive folder and the stores (untracked), and the two claims that code and tests hold the unplaced rules.

## Plant run on `0e550ffdc`

```
CAUGHT    capture: the first-time rule sends the lesson nowhere
CAUGHT    capture: a repeat stays prose
CAUGHT    capture: the step sends a lesson to a memory file
CAUGHT    capture: a step is added after it
CAUGHT    capture: the step no longer says what is captured
CAUGHT    capture: an earlier step sends a lesson to memory
6 of 6 caught
```

## Reviewed shas

- general: `0e550ffdc`
- blocking open: none
