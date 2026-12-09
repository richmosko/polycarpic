---
id: POLY-204
title: Sync now and import schedule
status: backlog
milestone: POLY-M2
parent: null
blocked_by: [POLY-194]
assignee: null
labels: []
priority: null
pr: null
created: 2026-12-09
updated: 2026-12-09
---

Split from POLY-194 at its inventory (2026-12-09, `process/cairn/reviews/POLY-194/inventory.md` §4, part C): the Sync now control and the per-entity import schedule. POLY-194 ships the connections page, the connect dialog, unlink and the request channel the worker reads; this issue adds the `sync` request kind, `entity_import_settings`, the schedule's floors and the worker's due filter. The screens are drawn in POLY-194 (`docs/DESIGN/styled-screens/connections.html`). Until this lands the poll keeps its fixed hourly interval.

## Acceptance criteria

- [ ] Sync now runs one poll for one connection and shows its batch result.
- [ ] The import schedule is set per entity and the worker follows it.
- [ ] A viewer sees no sync or schedule control.

## Comments

### @team-lead — 2026-12-09

From POLY-194's design and ruling (2026-12-09), for this issue's ruling to settle: (1) the design puts the schedule control in Settings, one per entity (the Principal's earlier request for "all the option selections for batch scheduled imports" in Settings), with a one-line summary and link on the Connections page; (2) the option sets differ: the design draws Every 2 hours / Every 6 hours / Daily / Off, the architect proposed Every 6 hours (default) / Every 12 hours / Daily / Off, leaving out 2 hours so the provider limit keeps room for Sync now. ARCH's floor is 2 hours.
