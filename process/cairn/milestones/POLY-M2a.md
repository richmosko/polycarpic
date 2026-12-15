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

**Issues:** POLY-232 (inputs: template lists and contra wording, drafting only), POLY-215 (contra accounts), POLY-212 (account move and renumber), POLY-209 (chart templates and chooser), POLY-206 (General Ledger screens), POLY-218 (POLY-211 follow-ups), POLY-227 (hand entries in Recent activity, a fix). POLY-225 and POLY-226 moved to POLY-M2d on 2026-12-15.

**Lanes:** POLY-232 runs first: POLY-215 and POLY-209 wait on the Principal's picks from it. The account guard lane is POLY-215 then POLY-212 (both change the account shape guard, so they run in turn). POLY-209 runs beside it. POLY-206 starts once POLY-215 has merged. POLY-218 and POLY-227 wait on nothing and fit anywhere.

**Tiers (the Principal, 2026-12-15):** POLY-215 Full, POLY-212 Full, POLY-209 Standard, POLY-218 Light; POLY-232 is Light (drafting).

**Before the run (the Principal):** a tier for POLY-206 (proposed on the issue: Standard, seceng as reviewer) and for POLY-227 (the lead's proposal: Standard, seceng as reviewer, since its second criterion is a seat-rule test). During the run: the pick from each set of options in POLY-232.
