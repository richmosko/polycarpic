---
id: POLY-269
title: install.sh: box checks what it receives
status: done
milestone: POLY-D
parent: null
blocked_by: []
assignee: devops-engineer
labels: []
priority: P1
pr: https://github.com/richmosko/polycarpic/pull/282
created: 2026-12-22
updated: 2026-12-24
---

From POLY-224 stage 2 (seceng, `process/cairn/reviews/POLY-224/stage2-breaks.md`, section install.sh). `infra/ops/install.sh` runs on the laptop, writes `install_box.py` and `bundle.tar` to a temp folder and ships them over ssh; the box runs `install_box.py` as root with no content check. A process that can write the temp folder during the ssh window gets root on the box. POLY-224 added a guard that refuses a sandbox-writable temp folder; this issue removes the trust in the folder.

## Acceptance criteria

- [x] `install.sh` passes the SHA-256 of git's output for `install_box.py` and for the bundle (the bundle's paths have no single tree id), taken from git for one commit and not from the temp files, in the ssh command. (Build 332fb9966. `test_install_box_check.py`: the commands carry git's hashes, and a file swapped before the hash tool reads is refused; CI run 51719832699 on 7e85a76dd, green.)
- [x] The box hashes what it receives before it runs or unpacks anything and refuses a mismatch; a test swaps each file and reads the refusal. (`test_install_box_check.py` swaps each file and reads exit 5 and the refusal line; `tests/infra/provision/ops.test.ts` does it on a real root, with a control per file that lands as root once the comparison is taken out. All four passed in `provision`; CI run 51719832699 on 7e85a76dd, green. The two refusal tests were never seen red on the old `install.sh`; the controls stand in for that.)
- [x] seceng reviews the exact sha. (`process/cairn/reviews/POLY-269/verdict.md` @ 16f4d3317: pass at 7e85a76dd, no open findings.)
- [x] The interim rule ends with this issue: `install.sh` needs the Principal's go-ahead only because it uses the box key, as any ssh to the box does, and WORKFLOW and SECURITY say so. (WORKFLOW.md:403; SECURITY C-99, "Who runs it".)

## Comments

### @team-lead — 2026-12-24

Feature started. Branch: `feature/poly-269-install-box-checks`.

### @team-lead — 2026-12-24

PR opened: https://github.com/richmosko/polycarpic/pull/282. Closes when it merges. Not done in this loop: no install against the live box; the next `install.sh` run on the Principal's go-ahead is the first real use of the check.
