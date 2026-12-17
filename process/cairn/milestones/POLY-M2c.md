---
id: POLY-M2c
name: Import & Drill Upkeep
kind: product
major: POLY-V1
status: in-progress
target_tag: null
ga: false
---

**Cut from POLY-M2 and POLY-M3 on 2026-12-15** (`process/DECISIONS.md`). No issue here waits on POLY-M2a or POLY-M2b, but all three add migrations, so their merges go in turn. POLY-M3 waits on POLY-202; POLY-77 (POLY-M10) waits on POLY-196.

**Definition of done:** the ledger follow-ups of POLY-107 are built or decided, and a restore drill on a quiet or empty ledger no longer ends `DRILL FAILED: DR9`. Sync now and the per-entity import schedule work. Provider responses and files are parsed in a sandbox service with no network and no secrets. The couple persona generates two Persons and a Household with a joint account. The dashboard, General Ledger and Transactions reads take no longer as other entities' books grow.

**Issues:** POLY-238 (dashboard reads' timing), first; POLY-244 (its follow-ups); POLY-190 (the drill and database rules; POLY-189's items are split over it, POLY-244 and later issues), POLY-204 (sync now and import schedule), POLY-221 (feeds follow-ups), POLY-196 (import parser sandbox), POLY-202 (couple persona).

**Lanes:** POLY-238 runs before POLY-189, since both edit `packages/ledger`. Then four that share no files: ledger triggers and the drill (POLY-190); the import worker (POLY-204, then POLY-221); the sandbox service (POLY-196); persona fixtures (POLY-202). POLY-190 and POLY-204 both add migrations, so their merges are taken in turn.

**Before the run (the Principal):** the schedule floors for POLY-204; a tier for POLY-204, POLY-221, POLY-196 and POLY-202.
