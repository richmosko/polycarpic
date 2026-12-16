---
id: POLY-236
title: Lead context diet
status: done
milestone: POLY-D
parent: null
blocked_by: []
assignee: devops-engineer
paths: [.claude/agents/**, .claude/roles/**, .claude/hooks/**, .claude/skills/**, CLAUDE.md, README.md, process/WORKFLOW.md, process/DECISIONS.md, process/STATE.md, tests/workflow/**, scripts/cairn/**, process/cairn/issues/POLY-236.md, process/cairn/reviews/POLY-236/**]
labels: [tooling]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/250
created: 2026-12-16
updated: 2026-12-16
---

The lead runs on the most expensive model and takes many small steps; each one re-reads the whole conversation. Asked for by the Principal on 2026-12-16.

## Measured (session of 2026-12-15 19:08Z to 2026-12-16 17:37Z; list prices)

- The lead cost about $130: $61 re-reading (1,340 steps at 230k tokens on average), $48 new text, $21 output. Over 15 and 16 December the lead was $239 of $842, 28%.
- What fills the context (estimate): the lead's own output 32%, output of 485 commands 31%, teammates' messages 12%, 72 screenshots 6%, idle notices 6%, the rest 13%.
- Steps set off by teammates' messages: about $69. Steps set off by idle notices alone: about $22.
- The recaps in idle notices are already short: median 107 characters on 16 December, 7 of 360 over 500. Their number costs, not their length.
- Not the machine: the laptop's later sessions average 215k to 239k and compact near 367k, as here. On Claude Code 2.1.332 and 2.1.333 compaction came at 430k to 872k.

## Parts

1. **Fewer interruptions.** Teammates settle details with each other and message the lead only for done, blocked, or a decision.
2. **A helper for routine work.** A Sonnet teammate watches CI, updates the tracker, cleans up and reads logs, and answers in one line. ux-designer checks screenshots. The lead keeps merges, staging and everything that needs the Principal's word.
3. **Drop duplicate idle notices.** A `UserPromptSubmit` hook on the lead's side blocks a delivery made only of routine idle notices from teammates that have just reported. Trial first: the docs do not say that the hook runs on teammate notices, or that a blocked one avoids the step.

## Acceptance criteria

- [x] The trial's answers are recorded here: does the hook run on a teammate's idle notice, and does a block avoid the lead's step?
- [x] One report per turn (replaces the hook, the Principal 2026-12-16): the three Reporting bullets of `process/cairn/reviews/POLY-236/ruling.md` §1 open every agent file, no tracked instruction still says the opposite, and tests pin both. Proved by `tests/workflow/test_poly236_report_rule_text.py` (`ReportingSectionTests`, `OldRuleIsGoneTests`).
- [x] The agent files, the lead's role file and WORKFLOW state when a teammate messages the lead; a test pins the text. Proved by the same file (`ReportingSectionTests`, `LeadTextTests`).
- [x] The helper's role, its model and what it may not do are in WORKFLOW. Proved by the same file (`LoopHelperTests`).
- [ ] The next full loop is measured against this one: lead's steps, dollars and share, and idle-only steps. — deferred to POLY-225

## Comments

### @team-lead — 2026-12-16

Hook trial, 2026-12-16, Claude Code 2.1.347/348, one tmux teammate:
- A `UserPromptSubmit` hook on the lead's side does NOT run on teammate traffic. Loaded and proven on the Principal's own message at 17:46:18Z; the teammate's direct message and its idle notice that followed left nothing in its log. So part 3 cannot be built this way, and criterion 2 falls. The trial settings file is deleted.
- An idle notice carries the teammate's closing text whole: eight lines, about 1,000 characters, arrived complete with no `SendMessage`.

Proposal in place of part 3, for the Principal: one delivery per turn. A teammate's report to the lead IS its closing text (8 lines, 1,200 characters); `SendMessage` to the lead only for something needed while the turn goes on. It would replace the 500-character closing rule of 2026-12-14. Teammates still message each other as now.

### @team-lead — 2026-12-16

The Principal, 2026-12-16: approved. One report per turn replaces the 500-character closing rule, and all three changes are built here. The ruling is process/cairn/reviews/POLY-236/ruling.md.

Audit of the team's memories (91 files in `.claude/agent-memory`, untracked), asked for by the Principal: one note told its owner the opposite, seceng's `feedback_one-line-close.md` ("after a SendMessage, end the turn with one short line"). Removed with its index line; a copy is in `temp/memory-removed/` until this merges. The other notes that name the lead agree with the new rule. The lead's own note on closing text is rewritten.

### @team-lead — 2026-12-16

CI green on a3db8642d; the Principal, 2026-12-16: "merge it". Merging via PR #250. Closing.
