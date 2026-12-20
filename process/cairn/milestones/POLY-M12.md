---
id: POLY-M12
name: Purge & Account Deletion
kind: product
major: POLY-V1
status: planned
target_tag: null
ga: false
after: [POLY-M7]
---

**Cut from POLY-1.0 on 2026-12-15** (`process/DECISIONS.md`). Runs after POLY-M7.

**Definition of done:** an entity purges with its guards in order, including one that holds units on other cap tables; a user deleting their account chooses transfer, purge or abort for each entity they solely own.

**Issues:** POLY-114 (entity purge and former holder), POLY-115 (account deletion in-flow).

**Lanes:** one. POLY-115 builds on POLY-114.

**Before the run (the Principal):** none open; both are Full tier (destructive paths).
