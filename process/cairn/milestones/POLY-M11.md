---
id: POLY-M11
name: Sign-in & Public Pages
kind: product
major: POLY-V1
status: planned
target_tag: null
ga: false
---

**Cut from POLY-1.0 on 2026-12-15** (`process/DECISIONS.md`). Blocked by nothing open; can run beside any ledger milestone.

**Definition of done:** the sign-in and Sessions screens are designed and built (before any second person signs in). The public home, Terms, Privacy and the set-up page exist (before the first prod deploy). "Trust this device" is offered at the second sign-in step. A password account is marked verified at its first set-up code. The instance's administrator has their view.

**Issues:** POLY-139 (sign-in and Sessions screens), POLY-182 (public home and linked pages), POLY-154 (trust this device), POLY-179 (email_verified from the first set-up code), POLY-173 (instance administration), POLY-180 (shell and offers: second polish batch).

**Lanes:** three (auth: POLY-154 then POLY-179; public pages: POLY-182; signed-in screens: POLY-139, POLY-180). User-facing pages go design-first.

**Before the run (the Principal):** the text of Terms and Privacy (POLY-182); POLY-173 is a story the product-manager still has to write into the PRD, and it leaves the milestone if that is not done by the start.
