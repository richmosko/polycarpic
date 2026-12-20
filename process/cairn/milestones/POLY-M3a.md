---
id: POLY-M3a
name: Reconciliation & Attachments
kind: product
major: POLY-V1
status: planned
target_tag: null
ga: false
after: [POLY-M3]
---

**Cut from POLY-M3 on 2026-12-15** (`process/DECISIONS.md`). Runs after POLY-M3 or beside it: neither issue waits on transfer matching.

**Layers:** L5 posting (reconciliation), L7 reconciliation screens (docs/ARCH §2.1, §11).

**Definition of done:** custodial reconciliation compares each custodial ledger account against the provider's reported balances and lists the differences (positions follow in POLY-228, POLY-M4a). A manager attaches supporting documents to an entry or an account; viewers read and download them.

**Issues:** POLY-72 (custodial-account reconciliation), POLY-195 (entry and account attachments).

**Lanes:** two, side by side (posting reads; attachment storage).

**Before the run (the Principal):** the attachment type allowlist (POLY-195); a tier for each.
