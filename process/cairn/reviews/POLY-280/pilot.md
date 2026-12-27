# POLY-280: the skills-flow pilot against the baseline

Measured 2026-12-27 (UTC) by the lead, who also ran every pilot loop. Baseline: `process/cairn/reviews/POLY-275/baseline.md`.

## What ran

Three pilot runs with `/work-issue`: one session, no teammate, a fresh read-only reviewer where the risk script asked for one. The second run split into two pull requests. POLY-291 was not a pilot issue but ran in the same flow and is listed for its numbers.

Sources: `gh pr view <n> --json createdAt,mergedAt,commits`, `gh run list --branch <head> --workflow ci.yml`, `cairn loop-stats <ID>`, and the pilot record on each issue. "To PR" runs from the first commit to the PR opening. The table counts differently from the pilot record comments on the issues, which were written at each merge: CI runs here include cancelled runs and every run on the branch; commits include merge commits; "asked" includes the merge word and box actions.

| Run | Issue | PR | Risk answer | Commits | To PR (min) | CI runs (red, cancelled) | Cost | Asked of the Principal |
|---|---|---|---|---|---|---|---|---|
| 1 | POLY-255 box memory caps | #287 | high (box) | 10 | 47 | 2 (0, 1) | $9.79 | 3: box size, merge, `install.sh` |
| 2a | POLY-263 screen follow-ups | #288 | reviewed | 6 | 64 from the shared start | 2 (0, 1) | $5.60 | 0 |
| 2b | POLY-259 treatments fit the entity | #289 | high (ledger, migration) | 22 | 38 of work before the hold, about 40 after the decision | 3 (1, 1) | $26.12 | 2: option A, B or C; merge |
| 3 | POLY-251 pool refuses hidden commands | #291 | high (auth) | 10 | 18 | 3 (1, 1) | $10.79 | 1: merge |
| other | POLY-291 reviewer model | #290 | high (`.claude/`) | 6 | 8 | 2 (0, 1) | not attributed ($0.73 recorded) | 2: the rule, merge |

POLY-259 waited about 11 hours 45 minutes for the Principal's choice; that wait is not work and is left out. POLY-257, the third issue of the second group, did not run: it needs the Principal's names per entity type.

## Beside the baseline

| | Commits | To PR (min) | CI runs | Cost |
|---|---|---|---|---|
| Baseline Light, median | 14 | 28 to 91 | 4 | $6.98 |
| Baseline Standard, median | 33 | 43 | 3 | $24.10 |
| Baseline Full, median | 94 | 695 | 5 | $105.29 |
| Pilot, POLY-263 (Light in size) | 6 | 64 | 2 | $5.60 |
| Pilot, POLY-259 (Standard in size, with a migration and a definer function) | 22 | about 78 | 3 | $26.12 |
| Pilot, POLY-255 and POLY-251 (security or box surface, small in size) | 10 | 18 to 47 | 2 to 3 | about $10 each |

Read with care:

- Three runs, all on one day, and no pilot issue was the size of a baseline Full loop (a new surface, new pages, several roles' work). The pilot says nothing about Full loops.
- POLY-255 and POLY-251 would have been Full by surface under the roster rules. Against that tier they cost about a tenth. Against their size they compare with Standard: less than half the cost; POLY-251 took less than half the time to a PR (18 minutes against 43), POLY-255 about the same (47).
- POLY-259 cost what a Standard roster loop costs. The saving there was in commits and coordination, not dollars.
- Cost is attributed by the issue that was active, and the lead's share is not always attributed (the same limit the baseline states). POLY-291's figure is plainly too low.
- Coordination issues: the pilot filed no sub-issue. The baseline's roster loops made 70% of all done issues sub-issues.

## Review findings

| Run | Reviewer reads | Blocking | Notes (fixed, kept) | Planted faults caught |
|---|---|---|---|---|
| POLY-255 | 1 | 1, fixed: INFRA claimed a status signal that exists for `auth` only; caps also changed after the only read, so a high change merged with values the reviewer had not read | 6 | all |
| POLY-263 | 2 | 0 | see `reviews/POLY-263/review.md` | all |
| POLY-259 | 3 (one before the function, two after) | 0 | 11 rows in `reviews/POLY-259/review.md` | 10 of 10, after one equivalent plant was replaced and one survivor got a new test |
| POLY-251 | 2, on Fable | 0 | 8 (4, 4) | 13 of 13; three were faults the reviewer said the first tests would let through |
| POLY-291 | 2, on Fable | 1, fixed | 7 (7, 0) | 7 of 7 |

The baseline has no like-for-like figure: roster loops did not count review findings per loop, so this table has no baseline side. The reviewer's most useful output was naming faults the tests would not catch; each became a test and a plant. In a roster loop that work is split between qa-engineer, architect and seceng.

## Faults found after merge

None known. The oldest pilot merge is under a day old, and only POLY-255 has been read on staging (healthy at 2026-12-26 08:37Z). Staging has not been read since; migration 0068 (POLY-259) and the pool change (POLY-251) are not confirmed there.

## What went wrong

| What | Where | Cost | What became of it |
|---|---|---|---|
| `pnpm pre-pr` ran after the review, and met the page-read guard (SECURITY C-97) | POLY-259 | a split into two PRs, about 25 minutes, and a decision for the Principal | Gotchas line: pre-pr before the review |
| A pinned list of definer functions that no local run covered | POLY-259 | one red CI run | The Gotchas line on migrations existed and was missed. The skill's rule makes a second miss a script; the lead wrote "a third miss" instead and did not make one |
| A test in another file sent a text the change now refuses | POLY-251 | one red CI run | New Gotchas line |
| First function design needed a privilege the role has never held | POLY-259 | a rework before the commit | Built with no new privilege; recorded in DECISIONS |

Both red CI runs of the pilot have one cause: before the pull request the lead ran the changed module's database tests, not the whole database suite. On this machine that suite is left to CI. This is the rule's second miss and is owed a check.

## What the pilot did not test

- A Full-size loop, a design-first page, or work for two or more specialists at once.
- A second opinion from a different role. No seceng agent read any pilot change; the reviewer was one fresh read-only agent of the same model family as the author.
- A person looking at a screen (POLY-263's proofs are page tests at 1280 and 390).
- A base session on a model other than Fable. Every pilot session ran on Fable, so the rule that puts a `high` review on Fable changed nothing yet.
- The domain skills (POLY-282): the pilot read the agent files' domain sections instead.

## Recommendation and decision

The lead recommended converting in part: the single-session flow for Light, Standard and narrow security or box fixes, the roster kept for Full-size loops until one had been piloted.

The Principal chose to convert fully (2026-12-27), with two conditions agreed: POLY-292 (the whole database suite before a pull request, by a script) and POLY-293 (a second, security-briefed reviewer for a high change on the auth, tenancy, ledger, migrations, secrets or imports surface; until it lands, a `seceng` agent's read). Recorded in `process/DECISIONS.md`.

Order of the conversion: POLY-292, POLY-293, POLY-281, POLY-283, then POLY-284, POLY-285 and POLY-286; POLY-282 as gaps show.

