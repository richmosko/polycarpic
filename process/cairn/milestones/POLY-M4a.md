---
id: POLY-M4a
name: Lots & Allocation
kind: product
major: POLY-V1
status: planned
target_tag: null
ga: false
after: [POLY-M4]
---

**Cut from POLY-M4 on 2026-12-15** (`process/DECISIONS.md`). Runs after POLY-M4, which supplies the investor persona and the price feed.

**Layers:** L3 securities sub-ledger, L6 portfolio (docs/ARCH §2.1, §11).

**Definition of done:** persona 3 (buys, sells, dividends, return of capital) produces correct lots, lot matches and book value, valued at the daily EOD price. The allocation view compares holdings against targets.

**Issues:** POLY-67 (securities lot sub-ledger, scoped to Option C: lots at custodial accounts, ARCH §3.6), POLY-69 (asset-allocation view), POLY-228 (position reconciliation, split from POLY-72; after POLY-67).

**Lanes:** one. POLY-69 reads what POLY-67 builds. POLY-67 is the largest issue left in the major; its inventory decides whether it is split before the build.

**Before the run (the Principal):** the lot-matching method choices POLY-67's inventory raises; a tier for each.
