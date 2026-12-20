---
id: POLY-1.0
name: Tax, Sharing & Real Data (GA)
kind: product
major: POLY-V1
status: planned
target_tag: v1.0.0
ga: true
after: [POLY-M7, POLY-M8, POLY-M9, POLY-M10, POLY-M11, POLY-M12]
---

**Layers:** L6 tax, L7 shared-access experience, L4 first real-data adapter (docs/ARCH §2.1, §11).

**Re-cut 2026-12-15** (`process/DECISIONS.md`): the stories below are built in six smaller milestones, and this one keeps the GA gates: POLY-164 (first prod deploy), POLY-105 (backup and storage first-run checks), POLY-116 (restore drill) and POLY-117 (capacity and cost). The gates run on real infrastructure with the operator present, never unattended. The slices: POLY-M7 cap table and approvals (POLY-93, POLY-112); POLY-M8 estimated tax (POLY-207, POLY-66, POLY-113); POLY-M9 sharing and membership (POLY-70, POLY-176, POLY-175, POLY-144); POLY-M10 real-data import and rules (POLY-77, POLY-197, POLY-208, POLY-199); POLY-M11 sign-in and public pages (POLY-139, POLY-182, POLY-154, POLY-179, POLY-173, POLY-180); POLY-M12 purge and account deletion (POLY-114, POLY-115). The definition of done below is met when all six and the gates are done.

**Definition of done (GA, tags v1.0.0):** the estimated-tax accrual, safe harbor and period freezes are correct against the federal and California tables, and the 2210 / Schedule AI export works. A household member with a viewer grant sees exactly what their memberships allow. The Principal runs at least one entity end to end on real data (PRD goal 1). Co-owner approval and the founder's force work end to end; an entity purges with its guards and an account deletes in-flow. The restore drill (POLY-116) passes. The Playwright smoke suite is green on prod.

**Stories:** POLY-66, POLY-113 (period close + tax true-up), POLY-70, POLY-112 (co-owner approvals + founder; the M1 gate refuses until then, lead ruling 2026-11-08), POLY-114 (entity purge + former holder), POLY-115 (account deletion), POLY-77 (file import as the real-data path), POLY-93 (cap table; built first, since POLY-66, 112, 113 and 114 need it), POLY-144 (in-app instance invite), POLY-154 (trust this device), POLY-139 (sign-in and sessions screens; before any second person signs in), POLY-182 (public home, Terms, Privacy and the set-up page; before the first prod deploy).

**GA gates:** POLY-116 (restore drill), POLY-117 (capacity + cost), POLY-164 (first prod deploy; blocked by every issue of POLY-M6 and by POLY-106).
