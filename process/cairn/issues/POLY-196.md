---
id: POLY-196
title: Import parser sandbox
status: done
milestone: POLY-M2c
parent: null
blocked_by: [POLY-64]
assignee: null
labels: []
priority: P1
pr: https://github.com/richmosko/polycarpic/pull/264
created: 2026-12-06
updated: 2026-12-18
---

Provider responses and uploaded files are parsed in a separate compose service with no network and no secrets that returns plain typed rows; a small writer in the worker validates every row before it touches the database. POLY-145 option e3 (see the 2026-11-13 comment on POLY-64). Blocks POLY-77 and any file parser. Split from POLY-64 on 2026-12-06.

## Acceptance criteria

- [x] The sandbox container has no secret file, no network and no database socket; it runs read-only as a non-root user. — tests/infra/image/parser-sandbox.test.ts: P3: inspect shows no network, read-only root, ALL dropped, no-new-privileges, and the socket dir as the one mount
- [x] Malformed and oversized inputs are refused at the writer, with a counted, visible failure. — packages/import/src/writer.test.ts: every row is checked: three bad rows of five are counted, the first named by index and field, never by value
- [x] Every row is validated by the worker's writer before any database write. — tests/db/import-writer.test.ts: N rows then a pause: zero INSERT attempts while paused; then a refusal frame: zero ever, and the code is the refusal's
- [x] Memory use of the added container is measured and recorded (guess 100 to 200 MB). — tests/infra/image/parser-sandbox.test.ts: 8 MiB answers, the server lives, and the peaks are recorded

## Comments

### @team-lead — 2026-12-18

Feature started. Branch: `feature/poly-196-import-parser-sandbox`. The Principal asked for a summary and execution plan first; no teammate is dispatched until the plan and tier are approved. Also on 2026-12-18 the Principal put POLY-239 to POLY-243 into POLY-M2c, to run as one short loop after POLY-221, POLY-243 first.

### @team-lead — 2026-12-18

The Principal approved the plan and the Full tier on 2026-12-18 with the same grant as POLY-204: the lead makes the loop's decisions and gives an executive review summary before the merge; a risk that needs accepting, and a measured memory above 200 MB, go to the Principal. Scope: (1) a parser service in the compose stack with no network, no secret file, no database socket, read-only, non-root; (2) bytes in, plain typed rows out, with size and time limits; (3) the worker's writer validates every row before any write and refuses malformed or oversized input with a counted, visible failure; (4) today's fake and persona feeds routed through it; (5) the container's memory measured and recorded. The isolation method (a separate service, POLY-145 option e3) was approved on 2026-11-13. Real parsers wait for POLY-77.

### @team-lead — 2026-12-18

PR opened: https://github.com/richmosko/polycarpic/pull/264. Closes when it merges.
Lead decisions under the Principal's grant: socket on a shared directory with the parser on no network; fresh child per request; any refused row fails the batch with a stored code and count; a repeated id within one answer is refused (row_duplicate); cleanBankText also strips line separators, zero-width and tag characters; streamed answer with the worker enforcing every cap (Addendum 3) after a measured out-of-memory kill inside the caps; child lifecycle as one state machine (Addendum 4) after three bookkeeping exits; mem_limit 160m from a measured 101.8 MiB peak; all 13 security conditions accepted, none as a risk. Cost about $94 against $120 to 180.
