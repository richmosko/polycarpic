---
id: POLY-M5
name: Period Close & Statements
kind: product
major: POLY-V1
status: planned
target_tag: null
ga: false
after: [POLY-M4a]
---

**Layers:** L6 reports (docs/ARCH §2.1, §11).

**Definition of done:** an entity has a "locked through" date that the database enforces, with period balances and a fiscal year start (POLY-217). The declarative report engine renders the seeded read-only templates (Balance Sheet, Income Statement, Cash Flows, custodial NAV, NAV delta), with balance sheets by GL account and by custodial account. A user's clone survives a template upgrade.

**Stories:** POLY-217 (period close; designed by the architect and seceng together), then POLY-73, then POLY-68; one lane, so the reports are built on period close. POLY-68 also needs POLY-67 (POLY-M4a). POLY-217 joined on the re-cut of 2026-12-15 (`process/DECISIONS.md`). Statements render without the "estimated tax since last close" line until POLY-113 (POLY-1.0).
