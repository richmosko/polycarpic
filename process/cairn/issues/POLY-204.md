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

### @team-lead — 2026-12-09

From the architect's POLY-194 build review (2026-12-09, `process/cairn/reviews/POLY-194/arch-build-review.md` advisory 1): `canUnlink` is true on a linked connection only. If the user who asked for an unlink loses their role before the worker runs, the revoke stalls; an owner can restart it by asking again through the API (the repeat is audited), but the page shows Unlinking with no control. This issue adds the page path: an owner sees a way to ask again on a connection that has been unlinking longer than the re-read window, with ux-designer's wording.
