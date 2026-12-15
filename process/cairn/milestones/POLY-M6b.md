---
id: POLY-M6b
name: Auth & Scanning Gates
kind: product
major: POLY-V1
status: planned
target_tag: null
ga: false
---

**Cut from POLY-M6 on 2026-12-15** (`process/DECISIONS.md`). Can run beside POLY-M6 and POLY-M6a. The filing rule on POLY-M6 applies here.

**Definition of done:** the auth gates for a second person are in (the operator's second-step reset with the owner's email, the per-email sign-in limit, the reused-code refusal, the lock notice and the recent-changes view; the cut is confirmed by seceng at its ruling). CodeQL scanning runs in CI and its cost per PR is measured.

**Issues:** POLY-155 (auth follow-ups 2), POLY-135 (CodeQL scanning).

**Lanes:** two, side by side (auth code; CI).

**Before the run (the Principal):** none open.
