---
id: POLY-M2b
name: Notices & Members
kind: product
major: POLY-V1
status: planned
target_tag: null
ga: false
---

**Cut from POLY-M2 on 2026-12-15** (`process/DECISIONS.md`). No issue here waits on POLY-M2a or POLY-M2c, but all three add migrations, so their merges go in turn. POLY-77 (POLY-M10) waits on POLY-193.

**Definition of done:** a broken provider link or a failed import batch reaches the entity's people through the notification list and by email, with an audit event. Every seated member sees who the other members are. Co-owners are told when a member's MFA is reset, and the journal post's cost under the lock is measured again.

**Issues:** POLY-193 (link health and notifications), POLY-198 (members list for every member), POLY-200 (MFA lock follow-ups 1).

**Lanes:** POLY-193 first: it builds the notification list the other two write to. POLY-198 and POLY-200 then run side by side unless POLY-200 has to change `app.has_role`.

**Before the run (the Principal):** none open. POLY-198 reverses a rule SECURITY states (§4.2.1, C-15) on the Principal's ruling of 2026-12-06.
