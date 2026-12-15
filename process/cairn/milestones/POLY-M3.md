---
id: POLY-M3
name: Transfers
kind: product
major: POLY-V1
status: planned
target_tag: null
ga: false
---

**Layers:** L5 posting (matching, reconciliation), L7 reconciliation screens (docs/ARCH §2.1, §11).

**Definition of done:** the couple persona's transfers match. Cash in Transit nets to zero, and aged items show on the exceptions report. A transfer between two entities carries the contribution/distribution or due-to/due-from choice.

**Stories:** POLY-71, then POLY-111 (cross-entity transfer treatment); one lane. Needs POLY-223 (POLY-M2) and POLY-202 (the couple persona, POLY-M2c). Re-cut 2026-12-15 (`process/DECISIONS.md`): reconciliation (POLY-72) and attachments (POLY-195) are POLY-M3a; POLY-196 and POLY-202 are in POLY-M2c. Before the run, the Principal sets the default age for the exceptions report. ARCH OQ-6 (cross-entity transfer booking) was ruled 2026-11-06: the user picks contribution/distribution (preselected) or due-to/due-from per transfer.
