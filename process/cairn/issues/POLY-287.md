---
id: POLY-287
title: install.sh: review follow-ups
status: done
milestone: POLY-D
parent: null
blocked_by: []
assignee: team-lead
labels: [infra, security]
priority: P3
pr: https://github.com/richmosko/polycarpic/pull/311
created: 2026-12-25
updated: 2026-12-28
---

Two notes from the trial review of POLY-269's build commit (`process/cairn/reviews/POLY-279/trial.md`). Both fail closed today: the worst outcome is a refusal on the box.

## Acceptance criteria
- [x] A hash tool that prints 64 hex characters and exits non-zero stops the run before any ssh, with a test that fails without the check (ruling 2 of `process/cairn/reviews/POLY-269/ruling.md`). — tests/infra/ops/test_install_box_check.py: test_a_hash_tool_that_prints_the_right_hash_and_exits_non_zero_stops_before_any_ssh
- [x] An `install_box.py` killed by a signal reaches the operator with the same exit code as before POLY-269 (128+N), with a test (ruling 11). — tests/infra/ops/test_install_box_check.py: test_an_installer_killed_by_a_signal_reaches_the_operator_as_128_plus_the_signal (through the test's fake ssh and sudo; not measured over real ssh)

## Comments

### @team-lead — 2026-12-28

Plan (work-issue, one session). Started on the Principal's word, 2026-12-29: "keep going with POLY-287".

Premise checked against the tree: `git_hash` in `infra/ops/install.sh` ends its pipe with `| sha256_stdin || true`, and `sha256_stdin` ends in `cut`, so the hash tool's status is lost twice. The session-2 checker ends in `sys.exit(subprocess.run(...).returncode)`, and a signalled child's returncode is -N, which the shell reports as 256-N.

Criteria and their tests, both in `tests/infra/ops/test_install_box_check.py`:
1. Hash tool prints 64 hex and exits non-zero: `test_a_hash_tool_that_prints_the_right_hash_and_exits_non_zero_stops_before_any_ssh`.
2. Signalled installer is 128+N: `test_an_installer_killed_by_a_signal_reaches_the_operator_as_128_plus_the_signal` (SIGTERM and SIGKILL).

Files: `infra/ops/install.sh`, that test file, this issue, STATE.
Expected risk: `high` (box). One fresh `Plan` reviewer on `model: "fable"` with the box checklist; no security reviewer unless the script's answer names one. The merge needs the Principal's word.

Decisions taken:
- `sha256_stdin` prints nothing when the tool exits non-zero, so the existing 64-hex check refuses with the existing line and exit 1. No new message or exit code.
- The checker maps a negative returncode to 128+N in its own text; `install_box.py` is unchanged (ruling 8).
- No doc edit: INFRA does not state either behaviour. Checked at step 5.
- The box: `install.sh` runs on this machine. Nothing on the box needs this change; the next ordinary install picks it up. No box action is planned in this loop.

Estimate: 60 minutes, $15.

### @team-lead — 2026-12-28

First read (reviewer-287, 9583e1071) and reread (4e7792cab): no blocking; three notes, two fixed, one left (real sudo and sshd are unproven for the signal code). PR opened: https://github.com/richmosko/polycarpic/pull/311. Closes when it merges.
