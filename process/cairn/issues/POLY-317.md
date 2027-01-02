---
id: POLY-317
title: Cost test writes the live receiver's state
status: done
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/326
created: 2026-12-31
updated: 2027-01-01
---

`scripts/cairn/tests/test_poly281_single_session_cost.py` starts the real `scripts/cairn/otel_receiver.py` with `--repo-root` set to a temporary folder. The receiver takes its pid file and its sessions folder from the main checkout whatever `--repo-root` says (`otel_receiver.py`, the comment above `main_checkout_root`), so each run of the file overwrites `process/cairn/metrics/.receiver.pid` with the test receiver's pid and `.sessions/.transcripts-dir` with a temporary path.

Seen on 2026-12-31 during POLY-283: the file run alone changed both; a full local run then fails the real-state guard in `test_otel_receiver.py` and `test_otel_receiver_watchdog_attribution.py`, and `--status` reports the live receiver as not running while it still holds its port. CI has no live receiver, so it stays green there.

Not checked: whether the live receiver reads `.transcripts-dir` again after its start, so whether token records were attributed wrongly since POLY-281 merged.

## Acceptance criteria

- [x] The test starts a copy of the receiver whose state folder is its own, as the other receiver tests do. — scripts/cairn/tests/test_poly281_single_session_cost.py: test_its_pid_file_and_sessions_folder_are_under_its_own_root
- [x] Running the file alone leaves the main checkout's `.receiver.pid` and `.sessions/` as they were, within what the shared guard tolerates (`helpers.diagnose_real_state`: a live receiver's heartbeat and last-flush files, a file added to `.sessions/`, a pid file rewritten to a live pid), shown by a test; and the test receiver's own pid file and sessions folder are shown to be under its temporary root. — scripts/cairn/tests/test_poly281_single_session_cost.py: setUpModule/tearDownModule (the real-state guard; red in e399fa209), test_its_pid_file_and_sessions_folder_are_under_its_own_root
- [x] The question above is answered on this issue. — the comment of 2027-01-02 on this issue

## Comments

### @team-lead — 2027-01-01

Plan.

Premise checked: `LiveReceiver.start` in `scripts/cairn/tests/test_poly281_single_session_cost.py` starts the real script with `--repo-root` and no `--pidfile`. `otel_receiver.py` takes the pid file from `--pidfile` or the main checkout, and the sessions folder from the pid file's folder (`_sessions_dir`), so the test's receiver writes the real `.receiver.pid`, `.transcripts-dir`, `.engine-fingerprint` and `.nudge-capable`. `test_milestone_windows_cache.py` starts the same script with `--pidfile` in its own folder and does not.

Criteria and proof:
1. Own state folder: `--pidfile` under the test's temporary root. Proof: the guard of 2 is green.
2. Real state untouched: the whole-module guard the other receiver test files carry (`helpers.snapshot_real_state` at `setUpModule`, `assert_real_state_untouched` at `tearDownModule`), added to this file. Red first: committed alone, it trips on today's code. A plant removes `--pidfile` again.
3. The question: answered from the code, on this issue.

Files: the one test file; the review folder.
Expected risk: high (gate: a cairn test).
Decision: no change to `otel_receiver.py`. Its rule that state follows the main checkout whatever `--repo-root` says is deliberate (the comment above `repo_root` in `main`); the test has to say where its state goes.
Estimate: 40 minutes, about $8.

### @team-lead — 2027-01-01

The question in the body, answered from the code (`scripts/cairn/otel_receiver.py` on this branch):

No token record was attributed wrongly. `.transcripts-dir` is written in two places (`serve()` at start, and the watchdog when it recreates an absent registry) and read nowhere: `grep TRANSCRIPTS_DIR_MARKER_NAME scripts/cairn` finds the constant, two writes and comments. The running receiver attributes from the `transcripts_dir` it was started with, held in memory. The constant's own comment says the marker is kept only for other tooling.

What the overwrite did change, beyond the pid file: `.engine-fingerprint`. `--status` and `--ensure-running` compare the files on disk with that marker, so after a run of the test file the live receiver's staleness answer was the test receiver's: computed from the same source files at a later moment. On a branch that edits the engine this reads `engine: current` for a live receiver still running the old code. Seen on 2027-01-02: the guard named `.engine-fingerprint` and `.transcripts-dir` as changed.

No planted fault was run for this change: the fault is "the test writes the live receiver's state", and planting it writes that state. The red commit (`the guard alone, on the old start line`) is the evidence that the guard trips.

### @team-lead — 2027-01-01

PR opened: https://github.com/richmosko/polycarpic/pull/326. Closes when it merges. Review: three reads, no blocking finding, nothing open at 01cc34b77e44.
