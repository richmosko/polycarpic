---
id: POLY-297
title: Receiver status says not running
status: backlog
milestone: POLY-D
parent: null
blocked_by: []
assignee: null
labels: []
priority: null
pr: null
created: 2026-12-28
updated: 2026-12-28
---

`python3 scripts/cairn/otel_receiver.py --status` prints `running: False` and `engine: unknown (not running)` while a process listens on port 4318, the watchdog beats and lines are flushed to `token-usage.jsonl` (read 2026-12-28: `watchdog: alive`, `last-flush` four minutes old, a listener on 4318). The status reads the pidfile, and the pidfile does not name the process that is listening.

The harm: `--status` is the check `/merge-pr` and `work-issue` use after an engine change (`engine: current`), so a stale engine cannot be seen, and `--stop` may not stop the listener.

**Effort:** S.

## Acceptance criteria
- [ ] `--status` reports a receiver that is listening as running, whoever started it, or says plainly that the listener is not the one in the pidfile.
- [ ] `--stop` followed by `--ensure-running` leaves exactly one listener, and `--status` then prints `engine: current`.
- [ ] A test starts a receiver the way a session start does and reads `--status`.
