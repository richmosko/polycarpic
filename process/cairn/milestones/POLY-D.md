---
id: POLY-D
name: Workflow Tooling
kind: process
major: POLY-V1
status: in-progress
target_tag: null
ga: false
---

**Purpose:** the standing home for workflow and tracker tooling work found after `POLY-A` (Bootstrap & Tooling) closed: cairn, the hooks, the docs server, CI plumbing. It stays open through Implement so that tooling fixes never sit in a product milestone and never hold up one's close (Principal, 2026-11-09).

**Definition of done:** closes with the `POLY-V1` major, or earlier if the Principal retires it; every issue in it is done or moved by then.

**Issues:** POLY-79 (tracker and worktree tooling follow-ups, the umbrella; add items there rather than filing one issue each), POLY-131 (layer lint follow-ups), POLY-143 (CI and test-time follow-ups; the picomatch audit exemption's test fails after 2026-12-17). Filed at the close of POLY-M2 (2026-12-15), both ahead of the next product milestone: POLY-229 (split the CI backup job; its cap is 25 minutes until then) and POLY-230 (the receiver caches milestone windows; the tests' shutdown wait is 30 s until then).
