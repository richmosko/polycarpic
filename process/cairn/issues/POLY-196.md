---
id: POLY-196
title: Import parser sandbox
status: in-progress
milestone: POLY-M2c
parent: null
blocked_by: [POLY-64]
assignee: null
labels: []
priority: P1
pr: null
created: 2026-12-06
updated: 2026-12-18
---

Provider responses and uploaded files are parsed in a separate compose service with no network and no secrets that returns plain typed rows; a small writer in the worker validates every row before it touches the database. POLY-145 option e3 (see the 2026-11-13 comment on POLY-64). Blocks POLY-77 and any file parser. Split from POLY-64 on 2026-12-06.

## Acceptance criteria

- [ ] The sandbox container has no secret file, no network and no database socket; it runs read-only as a non-root user.
- [ ] Malformed and oversized inputs are refused at the writer, with a counted, visible failure.
- [ ] Every row is validated by the worker's writer before any database write.
- [ ] Memory use of the added container is measured and recorded (guess 100 to 200 MB).

## Comments

### @team-lead — 2026-12-18

Feature started. Branch: `feature/poly-196-import-parser-sandbox`. The Principal asked for a summary and execution plan first; no teammate is dispatched until the plan and tier are approved. Also on 2026-12-18 the Principal put POLY-239 to POLY-243 into POLY-M2c, to run as one short loop after POLY-221, POLY-243 first.

### @team-lead — 2026-12-18

The Principal approved the plan and the Full tier on 2026-12-18 with the same grant as POLY-204: the lead makes the loop's decisions and gives an executive review summary before the merge; a risk that needs accepting, and a measured memory above 200 MB, go to the Principal. Scope: (1) a parser service in the compose stack with no network, no secret file, no database socket, read-only, non-root; (2) bytes in, plain typed rows out, with size and time limits; (3) the worker's writer validates every row before any write and refuses malformed or oversized input with a counted, visible failure; (4) today's fake and persona feeds routed through it; (5) the container's memory measured and recorded. The isolation method (a separate service, POLY-145 option e3) was approved on 2026-11-13. Real parsers wait for POLY-77.
