---
id: POLY-M2a
name: Chart of Accounts
kind: product
major: POLY-V1
status: planned
target_tag: null
ga: false
---

**Cut from POLY-M2 on 2026-12-15** (`process/DECISIONS.md`). Runs after POLY-M2. No issue here waits on POLY-M2b or POLY-M2c, but all three add migrations, so their merges go in turn.

**Definition of done:** an account can be marked contra, a hand-added account can be moved and renumbered, Trust and Corporation entities start from their own chart template, and the General Ledger page shows balances, the account register, the balance sheet map and the journal entries, read-only for all roles.

**Issues:** POLY-215 (contra accounts), POLY-212 (account move and renumber), POLY-209 (chart templates and chooser), POLY-206 (General Ledger screens), POLY-218 (POLY-211 follow-ups). Added at the close of POLY-M2 on 2026-12-15, from POLY-63: POLY-227 (hand entries in Recent activity, a fix), POLY-225 (header search) and POLY-226 (sparklines and last-fed); with them this milestone holds 8 issues, so the Principal may move POLY-225 and POLY-226 out before granting it.

**Lanes:** the account guard lane is POLY-215 then POLY-212 (both change the account shape guard, so they run in turn). POLY-209 runs beside it. POLY-206 starts once POLY-215 has merged. POLY-218 fits anywhere.

**Before the run (the Principal):** the Trust and Corporation category lists (POLY-209); the wording of the contra toggle (POLY-215); a tier for POLY-215, POLY-212, POLY-209 and POLY-218.
