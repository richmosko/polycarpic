---
id: POLY-196
title: Import parser sandbox
status: backlog
milestone: POLY-M2c
parent: null
blocked_by: [POLY-64]
assignee: null
labels: []
priority: null
pr: null
created: 2026-12-06
updated: 2026-12-14
---

Provider responses and uploaded files are parsed in a separate compose service with no network and no secrets that returns plain typed rows; a small writer in the worker validates every row before it touches the database. POLY-145 option e3 (see the 2026-11-13 comment on POLY-64). Blocks POLY-77 and any file parser. Split from POLY-64 on 2026-12-06.

## Acceptance criteria

- [ ] The sandbox container has no secret file, no network and no database socket; it runs read-only as a non-root user.
- [ ] Malformed and oversized inputs are refused at the writer, with a counted, visible failure.
- [ ] Every row is validated by the worker's writer before any database write.
- [ ] Memory use of the added container is measured and recorded (guess 100 to 200 MB).
