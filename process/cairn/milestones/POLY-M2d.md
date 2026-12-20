---
id: POLY-M2d
name: Search & Dashboard Detail
kind: product
major: POLY-V1
status: done
target_tag: null
ga: false
after: [POLY-M2a]
---

**Cut from POLY-M2a on 2026-12-15** (`process/DECISIONS.md`). Runs after POLY-M2a and before POLY-M2b, by the Principal's word; the letter follows the order of filing, not the run order. POLY-225 adds a migration, so its merge goes in turn with POLY-M2b's and POLY-M2c's.

**Definition of done:** a member finds an account, a posted entry or a transaction not posted yet by text from the header, within the entities they hold a seat in. Each dashboard account row shows when it was last fed, and each cash, savings, card and loan row shows a sparkline of its balance; investment rows follow with market values in POLY-M4.

**Issues:** POLY-225 (header search), POLY-226 (dashboard sparklines and last-fed), POLY-235 (M2a screen follow-ups, Light, filed 2026-12-16).

**Lanes:** two, side by side once both are designed: search (a full-text migration, the header, a new read) and the dashboard rows. ux-designer draws both first. POLY-235 waits on nothing and fits anywhere.

**Before the run (the Principal):** a tier for each (the lead's proposal: POLY-225 Full, since the architect rules what a viewer sees and the refusal cases are security tests; POLY-226 Standard). ARCH places search at POLY-M3; the architect confirms nothing in POLY-M3 is needed first.
