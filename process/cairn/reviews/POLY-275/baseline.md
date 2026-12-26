# POLY-275: baseline for the skills-flow pilot

Measured 2026-12-25 by the lead. Every loop below ran with the agent roster.

## Loops

Sources: `gh pr view <n> --json createdAt,mergedAt,commits` (times and commits; "roles" is the count of distinct commit authors), `gh run list --branch <head> --json name,conclusion` filtered to the `ci` workflow, and `cairn loop-stats <ID>` for cost. "To PR" runs from the first commit to the PR opening. "To merge" also holds the wait for the Principal's word, so it is not a measure of work.

| Tier | Issue | PR | Commits | Roles | To PR (min) | To merge (min) | CI runs (red, cancelled) | Cost |
|---|---|---|---|---|---|---|---|---|
| Light | POLY-187 | #274 | 23 | 3 | 76 | 90 | 4 (1, 1) | $9.41 |
| Light | POLY-256 | #266 | 9 | 3 | 4, then 87 more of commits | 117 | 8 (0, 2) | $6.98 |
| Light | POLY-235 | #252 | 14 | 3 | 28 | 79 | 2 (0, 1) | $1.11 |
| Standard | POLY-268 | #279 | 38 | 4 | 103 | 241 | 4 (0, 2) | $32.13 |
| Standard | POLY-265 | #276 | 33 | 5 | 43 | 52 | 3 (0, 2) | $19.62 |
| Standard | POLY-188 | #273 | 22 | 4 | 28 | 43 | 2 (0, 1) | $24.10 |
| Full | POLY-224 | #280 | 100 or more | 4 | 3214 | 3240 | 12 (1, 6) | $120.93 |
| Full | POLY-243 | #267 | 51 | 7 | 695 | 1166 | 5 (2, 1) | $86.03 |
| Full | POLY-196 | #264 | 94 | 7 | 204 | 323 | 5 (2, 1) | $105.29 |
| not tiered | POLY-269 | #282 | 16 | 4 | 63 | 793 | 5 (0, 2) | $14.44 |
| not tiered | POLY-274 | #281 | 19 | 4 | 67 | 85 | 4 (0, 2) | $17.86 |

Limits of these figures:
- GitHub returns at most 100 commits for a pull request, so POLY-224's count is a floor. POLY-224 also held a multi-day hands-on trial and is not a typical Full loop.
- The Light costs are low partly because the lead's share of a loop is not always attributed to the issue.
- A cancelled CI run is usually one that a later push replaced.

Medians by tier:

| Tier | Commits | To PR (min) | CI runs | Cost |
|---|---|---|---|---|
| Light | 14 | 28 to 91 | 4 | $6.98 |
| Standard | 33 | 43 | 3 | $24.10 |
| Full | 94 | 695 | 5 | $105.29 |

What the pilot is compared on: minutes to an open PR, cost, commits, CI runs, and the Principal's touchpoints, per tier.

## Share of coordination issues

Rule: every `process/cairn/issues/` and `process/cairn/archive/` file whose id is `POLY-<number>` with an optional letter. A sub-issue is an id that ends in a letter. A coordination title is one that matches `rul`, `review`, `verdict`, `security read`, `follow-up`, or ends in `tests`.

| Count | Value |
|---|---|
| Issues | 742 |
| Done | 665 |
| Done sub-issues (one per role per loop) | 467, 70% |
| Done issues with a coordination title | 282, 42% (236 sub-issues, 46 parents) |

## Context baseline

Sizes on disk at `fcc41bf47`: eleven agent files 187 KB, the team-lead role file 15 KB, CLAUDE.md 12 KB, WORKFLOW.md 114 KB, STATE.md 3 KB; 21 skills, 2,346 lines of `SKILL.md`; 43 lead memory files and 156 teammate memory files.

`/doctor` is typed by the Principal and its output is not yet saved here.
