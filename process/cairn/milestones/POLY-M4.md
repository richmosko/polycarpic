---
id: POLY-M4
name: Market Data & Investor Persona
kind: product
major: POLY-V1
status: planned
target_tag: null
ga: false
---

**Layers:** L2 refdata (EOD prices, CPI-U) (docs/ARCH §2.1, §11).

**Definition of done:** persona 3 (an entity with a brokerage that buys, sells, receives dividends and return of capital) generates its rows, and the fake end-of-day price feed serves prices behind the price-provider interface. Any time-series chart toggles real vs nominal on CPI-U.

**Stories:** POLY-203 (investor persona and fake prices), POLY-75 (CPI-U series and the real-vs-nominal toggle); two lanes, side by side. ARCH OQ-5 (EOD price provider) must be answered by the Principal before the run. Re-cut 2026-12-15 (`process/DECISIONS.md`): lots and allocation (POLY-67, POLY-69) are POLY-M4a; period close (POLY-217) is in POLY-M5.
