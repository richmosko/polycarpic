---
id: POLY-269
title: install.sh: box checks what it receives
status: in-progress
milestone: POLY-D
parent: null
blocked_by: []
assignee: devops-engineer
labels: []
priority: P1
pr: null
created: 2026-12-22
updated: 2026-12-24
---

From POLY-224 stage 2 (seceng, `process/cairn/reviews/POLY-224/stage2-breaks.md`, section install.sh). `infra/ops/install.sh` runs on the laptop, writes `install_box.py` and `bundle.tar` to a temp folder and ships them over ssh; the box runs `install_box.py` as root with no content check. A process that can write the temp folder during the ssh window gets root on the box. POLY-224 added a guard that refuses a sandbox-writable temp folder; this issue removes the trust in the folder.

## Acceptance criteria

- [ ] `install.sh` passes the SHA-256 of git's output for `install_box.py` and for the bundle (the bundle's paths have no single tree id), taken from git for one commit and not from the temp files, in the ssh command.
- [ ] The box hashes what it receives before it runs or unpacks anything and refuses a mismatch; a test swaps each file and reads the refusal.
- [ ] seceng reviews the exact sha.
- [ ] Until this lands, `install.sh` runs only on the Principal's go-ahead: with the shell sandbox off (DECISIONS 2026-12-25), any process run as him on the Mac can swap the two files in the temp folder during the ssh window, and a separate terminal does not prevent it.

## Comments

### @team-lead — 2026-12-24

Feature started. Branch: `feature/poly-269-install-box-checks`.
