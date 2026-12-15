---
id: POLY-M7
name: Cap Table & Approvals
kind: product
major: POLY-V1
status: planned
target_tag: null
ga: false
---

**Cut from POLY-1.0 on 2026-12-15** (`process/DECISIONS.md`). First of the POLY-1.0 slices: POLY-M8, POLY-M9 and POLY-M12 wait on it.

**Definition of done:** every entity carries a total unit count and effective-dated, append-only holder rows. On an entity with more than one owner, membership changes and cap-table edits take effect only once every other owner approves, and the founder's force works end to end.

**Issues:** POLY-93 (cap table), POLY-112 (co-owner approvals and founder).

**Lanes:** one. POLY-112 builds on POLY-93.

**Before the run (the Principal):** none open; both are Full tier (new tenancy tables under row-level security).
