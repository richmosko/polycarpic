---
id: POLY-M2b
name: Notices & Members
kind: product
major: POLY-V1
status: planned
target_tag: null
ga: false
after: [POLY-M2d]
---

**Cut from POLY-M2 on 2026-12-15** (`process/DECISIONS.md`). No issue here waits on POLY-M2a or POLY-M2c, but all three add migrations, so their merges go in turn. POLY-77 (POLY-M10) waits on POLY-193.

**Definition of done:** a broken provider link or a failed import batch reaches the entity's people through the notification list and by email, with an audit event. Every seated member sees who the other members are. Co-owners are told when a member's MFA is reset, and the journal post's cost under the lock is measured again. Each service's memory cap on the box rests on a measurement. The chart names Equity by entity type, offers each entity type only its own tax treatments, and the picker and ledger screen follow-ups are closed.

**Issues:** POLY-193 (link health and notifications), POLY-198 (members list for every member), POLY-200 (MFA lock follow-ups 1). Added 2026-12-20 on the Principal's word, from the close of POLY-M2c: POLY-255 (box memory caps measured), POLY-251 (sign-in pool refuses hidden commands), and the chart follow-ups POLY-257 (Equity name per entity type), POLY-259 (tax treatments offered across entity types) and POLY-263 (picker and ledger screens).

**Lanes:** POLY-255 before POLY-193, since POLY-193 adds work to the box. POLY-257, POLY-259 and POLY-263 run as one Standard loop on the chart and picker code, before or beside the rest; none waits on the notification list. POLY-251 runs with POLY-200. POLY-193 first among the three original issues: it builds the notification list the other two write to. POLY-198 and POLY-200 then run side by side unless POLY-200 has to change `app.has_role`.

**Before the run (the Principal):** none open. POLY-198 reverses a rule SECURITY states (§4.2.1, C-15) on the Principal's ruling of 2026-12-06.
