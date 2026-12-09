---
id: POLY-202
title: Couple persona
status: backlog
milestone: POLY-M3
parent: null
blocked_by: [POLY-201]
assignee: null
labels: [import]
priority: P2
pr: null
created: 2026-12-08
updated: 2026-12-08
---

Persona 2 of kickoff §2.11: a couple, as two Person entities plus a Household with a joint account. POLY-M3's definition of done ("the couple persona's transfers match; Cash in Transit nets to zero") rests on this data, and nothing was filed to build it. It exercises transfer matching (POLY-71), cross-entity transfer treatment (POLY-111) and the roll-up schema. Source: docs/project_kickoff.md §2.11; process/cairn/milestones/POLY-M3.md.

## Acceptance criteria

- [ ] A couple profile on the mechanism of POLY-201: two Person entities, each with their own accounts and salary, and a Household with a joint account.
- [ ] Transfers appear on both sides: each person's contribution leaves their own account and arrives in the joint account, with the dates offset by the settlement lag a real bank shows, so matching has real work to do.
- [ ] The data includes the hard cases POLY-71 must handle: two transfers of the same amount in one week, a transfer whose other side never arrives (an aged Cash in Transit item), and a transfer between the two people.
- [ ] Same seed and date range give identical rows across all three entities, and the two sides of every transfer agree in amount.
- [ ] Staging can be populated with the couple: the steps to create the three entities and link each are written down and were run once.
