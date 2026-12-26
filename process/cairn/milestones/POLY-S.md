---
id: POLY-S
name: Skills-based flow (research)
kind: process
major: POLY-V1
status: in-progress
target_tag: null
ga: false
---

**Purpose:** scope what moving from the agent roster to a skills-based flow would take, and decide by a measured pilot whether to do it. The question the milestone answers is speed of development: elapsed time and cost per issue against today's loops. The Principal asked for it on 2026-12-25.

**Sources:** Anthropic, "Equipping agents for the real world with Agent Skills"; the talk "Don't Build Agents, Build Skills Instead" (Zhang and Murag, read through the AI Engineer talk page, not a transcript); the Principal's notes of 2026-12-23. Neither Anthropic source gives a speed or cost measurement, and neither says when sub-agents remain the right tool. Every speed figure below is this project's own record or the lead's estimate.

**The flow in one paragraph:** one main session works one issue on one branch. Each role's knowledge is a skill folder (`SKILL.md` with a trigger description, references read on demand, scripts that run without entering context). Rules a script can check move to scripts and CI. A second context is used only where it buys something: a reviewer that has not seen the author's reasoning, a search, or noisy output.

**Baseline, from the tracker and loop records:**
- 665 done issues, 467 of them per-role sub-issues; about 42% of done issues are titled as rulings, reviews, verdicts, test sub-issues or follow-ups.
- Light loops $1 to $4 for the builder and about 70 minutes to an open PR; Standard $16 to $30 and 30 to 75 minutes; Full $84 to $187.
- POLY-269 (49 lines of shell and their tests, three teammates): 77 minutes, $13.41, 16 commits, three full CI runs at about 14 minutes each.
- 331 KB of agent, role and workflow text; 199 memory files across ten stores.

**For speed:**
- No spawn, brief, relay, push-slot turn or teardown. These are a fixed cost per loop, so Light and Standard loops gain most.
- Fewer commits and pushes, so fewer CI runs: a role-split loop pushes a ruling, red tests, a build, a verdict, ticks and a closing commit, and CI at about 14 minutes is the floor under every loop.
- One context holds the reasoning, so relay errors and re-explaining go away.
- Skills load on demand; a teammate loads a 16 to 20 KB agent file and the workflow at every spawn.
- Parallel work moves from roles inside one issue to sessions on separate issues with disjoint files.
- Lessons land in the skill that should have prevented the mistake, which replaces ten memory stores and their sweeps.

**Against, or unproven:**
- Independent review is lost by default. In POLY-269 a separate qa context found two surviving faults that the reviewer had passed. A fresh-context reviewer on Full-tier work keeps part of this; self-review on Standard work is weaker than what runs today.
- The test author and the builder become the same context, so "red first" needs a scripted planted-fault proof to mean anything.
- A skill loads on a description match. A skill that does not load is a rule silently skipped, where an agent file is always present. Must-run rules have to be scripts, hooks or CI.
- CI time does not change. The gain is bounded by how many runs a loop saves.
- One context per issue has to hold a whole Full loop; long loops will compact and lose detail.
- Work inside one issue becomes serial.
- The tracker's guards assume teammates (paths per assignee, sub-issues, per-agent cost lines, worktree identity) and need changing or retiring.
- The talk itself calls testing, versioning and dependency handling of skills unsolved.

**Lead's estimate, to be tested by POLY-280:** 40 to 55% less elapsed time on Light and Standard issues (POLY-269 redone in one session with one or two CI runs is about 35 to 50 minutes), and 10 to 30% on Full issues, where review rounds and CI dominate.

**Definition of done:** the pilot (POLY-280) has compared three issues under the new loop with the baseline (POLY-275), and the Principal has decided to convert, convert in part, or stop. If the decision is to convert, the remaining issues here are the work.

**Issues and effort** (S: one session, about $5 to $15. M: one or two sessions, about $20 to $50. L: several sessions, about $60 to $150. Estimates.):

| Issue | Effort | Waits on |
|---|---|---|
| POLY-275 Baseline: time and cost per tier | S | none |
| POLY-276 Review model and tier routing decided | S | none |
| POLY-277 `work-issue` skill | M | 276 |
| POLY-278 `testing` skill and planted-fault script | M | 276 |
| POLY-279 `security-review` skill and reviewer subagent | M | 276 |
| POLY-280 Pilot: three issues, then go or stop | M, plus the three issues' own cost | 275, 277, 278, 279 |
| POLY-281 Tracker and hooks for single-session loops | L | 280 |
| POLY-282 Domain skills from the agent files | L | 280 |
| POLY-283 Roster retired, workflow text trimmed | M | 281, 282 |
| POLY-284 Memory folded into skill gotchas | M | 282 |
| POLY-285 Guardrails: size budgets, skill-use log, trigger checks | M | 283 |
| POLY-286 Doc versioning and PDF rule per PR | S to decide, L to trim | 280 |

**Total:** about $90 to $230 to reach the decision (POLY-275 to POLY-280, without the pilot issues' own cost), and about $185 to $465 more to finish the conversion, without trimming the docs.

**Left out on purpose:** the release map and the V1 scope sections in the Principal's notes. They change what is built, not how, and can run under either flow.
