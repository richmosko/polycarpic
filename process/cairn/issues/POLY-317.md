---
id: POLY-317
title: Cost test writes the live receiver's state
status: backlog
milestone: POLY-S
parent: null
blocked_by: []
assignee: null
labels: []
priority: null
pr: null
created: 2026-12-31
updated: 2026-12-31
---

`scripts/cairn/tests/test_poly281_single_session_cost.py` starts the real `scripts/cairn/otel_receiver.py` with `--repo-root` set to a temporary folder. The receiver takes its pid file and its sessions folder from the main checkout whatever `--repo-root` says (`otel_receiver.py`, the comment above `main_checkout_root`), so each run of the file overwrites `process/cairn/metrics/.receiver.pid` with the test receiver's pid and `.sessions/.transcripts-dir` with a temporary path.

Seen on 2026-12-31 during POLY-283: the file run alone changed both; a full local run then fails the real-state guard in `test_otel_receiver.py` and `test_otel_receiver_watchdog_attribution.py`, and `--status` reports the live receiver as not running while it still holds its port. CI has no live receiver, so it stays green there.

Not checked: whether the live receiver reads `.transcripts-dir` again after its start, so whether token records were attributed wrongly since POLY-281 merged.

## Acceptance criteria

- [ ] The test starts a copy of the receiver whose state folder is its own, as the other receiver tests do.
- [ ] Running the file alone leaves the main checkout's `.receiver.pid` and `.sessions/` byte for byte as they were, shown by a test.
- [ ] The question above is answered on this issue.
