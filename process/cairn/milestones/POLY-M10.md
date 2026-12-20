---
id: POLY-M10
name: Real-Data Import & Rules
kind: product
major: POLY-V1
status: planned
target_tag: null
ga: false
after: [POLY-M2b, POLY-M2c]
---

**Cut from POLY-1.0 on 2026-12-15** (`process/DECISIONS.md`). Runs after POLY-M2b (POLY-193) and POLY-M2c (POLY-196).

**Layers:** L4 first real-data adapter (docs/ARCH §2.1, §11).

**Definition of done:** the credential-free CSV/OFX file import works end to end through the parser sandbox, so the Principal can run one entity on real data (PRD goal 1). Rules are managed on one page, a rule can opt in to auto-post, and a saved split entry posts inline from For review.

**Issues:** POLY-77 (real-data import adapter), POLY-197 (rules management page), POLY-208 (rule auto-post), POLY-199 (split entries inline).

**Lanes:** three (the file adapter; rules, POLY-197 then POLY-208; the For review list).

**Before the run (the Principal):** sample export files from the Principal's own institutions, with real values removed, as parser fixtures; a tier for each.
