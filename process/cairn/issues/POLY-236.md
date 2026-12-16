---
id: POLY-236
title: Lead context diet
status: in-progress
milestone: POLY-D
parent: null
blocked_by: []
assignee: devops-engineer
paths: [.claude/agents/**, .claude/roles/**, .claude/hooks/**, .claude/skills/**, process/WORKFLOW.md, process/DECISIONS.md, process/STATE.md, tests/workflow/**, scripts/cairn/**, process/cairn/issues/POLY-236.md]
labels: [tooling]
priority: P2
pr: null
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
- [ ] If both are yes: the hook is in `.claude/hooks/` with tests. Errors, failed turns, a stop without a report, shutdown notices, mixed deliveries and unreadable input always pass. The settings line is the Principal's commit.
- [ ] The agent files, the lead's role file and WORKFLOW state when a teammate messages the lead; a test pins the text.
- [ ] The helper's role, its model and what it may not do are in WORKFLOW.
- [ ] The next full loop is measured against this one: lead's steps, dollars and share, and idle-only steps.

## Comments

### @team-lead — 2026-12-16

Hook trial, 2026-12-16, Claude Code 2.1.347/348, one tmux teammate:
- A `UserPromptSubmit` hook on the lead's side does NOT run on teammate traffic. Loaded and proven on the Principal's own message at 17:46:18Z; the teammate's direct message and its idle notice that followed left nothing in its log. So part 3 cannot be built this way, and criterion 2 falls. The trial settings file is deleted.
- An idle notice carries the teammate's closing text whole: eight lines, about 1,000 characters, arrived complete with no `SendMessage`.

Proposal in place of part 3, for the Principal: one delivery per turn. A teammate's report to the lead IS its closing text (8 lines, 1,200 characters); `SendMessage` to the lead only for something needed while the turn goes on. It would replace the 500-character closing rule of 2026-12-14. Teammates still message each other as now.
