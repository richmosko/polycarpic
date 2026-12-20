---
id: POLY-259
title: Tax treatments offered across entity types
status: backlog
milestone: null
parent: null
blocked_by: []
assignee: null
labels: []
priority: null
pr: null
created: 2026-12-19
updated: 2026-12-19
---


## Acceptance criteria

- [ ] 

## Comments

### @team-lead — 2026-12-19

Found at the POLY-243 design check (2026-12-20), same on main. Under a Trust's investment expense group the Add account treatment list offers Corporation treatments such as Advertising and Amortization. Cause: `tagsFor` offers every treatment in the group's tax-tag list, whatever the entity type. Shots: frontend-243's temp/poly-243-built (shot 05).
