---
id: POLY-288
title: Status shows a memory kill
status: backlog
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: null
labels: []
priority: P2
pr: null
created: 2026-12-26
updated: 2026-12-26
---


## Acceptance criteria

- [ ] 

`polycarpic-ops status` turns RED after an out-of-memory kill for `auth` only (`infra/ops/status/02_app.py`, `_auth_memory`). A kill in `web`, `worker`, `parser` or a Postgres backend leaves the service running and healthy when status reads it, so the screen stays OK. POLY-255 cut the caps of `postgres`, `web` and `worker` with no measurement under load, so those are the services most likely to be killed.

Found by the POLY-255 reviewer. Two things to settle first: staging `web` shows a Docker restart count of 1 minutes after a normal deploy (read 2026-12-26), so a restart count alone would be a false RED; and a container restart starts its cgroup's `oom_kill` count again, while the kernel log keeps every kill.

## Acceptance criteria
- [ ] Status is RED for a project when any long-running service has had a process killed for memory since its deploy, and names the service.
- [ ] A normal deploy leaves status OK (the restart seen on staging `web` is explained or excluded).
- [ ] The production peaks of `postgres`, `web` and `worker`, and each one-shot container's peak, are measured under a stated load and recorded, once production carries real imports.
