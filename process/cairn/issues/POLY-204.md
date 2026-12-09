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
