---
id: POLY-208
title: Rule auto-post
status: backlog
milestone: POLY-1.0
parent: null
blocked_by: [POLY-65]
assignee: null
labels: []
priority: P3
pr: null
created: 2026-12-09
updated: 2026-12-09
---

Split from POLY-65 (Principal, 2026-12-10). PRD §5: a per-rule auto-post opt-in counts as confirmation (also POLY-65's comment of 2026-11-08). POLY-191 built rules with no auto-post (its decision D27). Relates to POLY-197 (rules management page).

## Acceptance criteria

- [ ] A manager can mark a rule to post matching transactions without confirmation; the default is off.
- [ ] An auto-posted entry records the rule as its actor and passes every check a confirmed post passes.
- [ ] seceng rules on the opt-in before the build (a bank-supplied payee then drives a post with no click).
