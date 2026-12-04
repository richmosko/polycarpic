---
id: POLY-M2
name: Ledger, Import & Dashboard
kind: product
major: POLY-V1
status: in-progress
target_tag: null
ga: false
---

**Layers:** L2 import (raw) + fake adapter, L3 ledger, L4 posting, L6 first screens (docs/ARCH §2.1, §11).

**Definition of done:** the fake persona 1 import lands raw rows (hash de-duped), and rules propose drafts. Confirming a draft posts a balanced entry, and posted rows reject UPDATE/DELETE at the DB. Corrections are reversal + new entry. Categories and tax-treatment tags apply. The per-entity dashboard renders the posted entries in under 2 s at single-household scale.

**Stories:** POLY-107 (ledger core), POLY-108 (custodial accounts), POLY-130 (secrets seam: seal, open, bound opener; gap filed 2026-11-09), POLY-64, POLY-65, POLY-109 (hash chain + verifier), POLY-110 (export with ledger fingerprint), POLY-63 (in that order: the dashboard needs posted entries to show). With POLY-M1 this is the first Implement slice (Principal, 2026-11-06).

**Hash chain (Principal, 2026-11-07):** the per-entity ledger hash chain and its weekly verifier ship with the ledger (SECURITY C-24, docs/ARCH §3.2.9); its issue is POLY-109, and the export that carries the head is POLY-110.

**From POLY-M1 (regroup of 2026-11-25):** POLY-166 (per-entity second-step lock; designed in POLY-91's ruling, built here before POLY-110 makes shared entities common). POLY-63 is blocked by POLY-133 (the shell's entity selector, POLY-M1). POLY-107 needs only done issues, so this milestone can start before POLY-M1 closes.
