---
id: POLY-106
title: M1 integration check
status: in-progress
milestone: POLY-M1
parent: null
blocked_by: [POLY-62, POLY-90, POLY-86, POLY-87, POLY-88, POLY-89, POLY-91, POLY-104, POLY-128, POLY-129, POLY-133, POLY-134]
assignee: qa-engineer
paths: [process/cairn/issues/POLY-106.md, process/cairn/issues/POLY-183.md, process/cairn/milestones/POLY-M1.md, process/cairn/reviews/POLY-106/**, process/STATE.md, tests/integration/**, apps/web/tests/**]
labels: [qa]
priority: P1
pr: null
created: 2026-11-08
updated: 2026-12-02
---

The ARCH §11 POLY-M1 close check, run end to end on staging through the real deploy path. It closes the milestone and does not re-test what the feature issues prove.

## Acceptance criteria

- [ ] A user invited by the operator signs in (email and one OAuth provider), creates an entity after the second-step gate, and grants another user a viewer membership; the viewer sees exactly that entity. — waits for the Principal: `process/cairn/reviews/POLY-106/m1-close-check.md` Part 2, steps 1 to 3
- [x] The RLS battery is green in CI, inversion self-test and pool-reuse test included. — CI run 46838744448, job `db`: `tests/db/battery.test.ts` 8 passed (inversion self-test, pool reuse), pgTAP 14 of 14; `process/cairn/reviews/POLY-106/m1-close-check.md` Part 1
- [ ] On a two-owner entity, a direct invite, a role raise and a co-owner removal are refused, and the founder cannot drop owner (ARCH §3.1b). — waits for the Principal: `process/cairn/reviews/POLY-106/m1-close-check.md` Part 2, step 5
- [ ] An owner raise of an unenrolled viewer is held, and promoted on enrolment (ARCH §3.1c). — waits for the Principal: `process/cairn/reviews/POLY-106/m1-close-check.md` Part 2, step 4
- [ ] Migrations apply in CI and on staging through the real runner as poly_migrator; the app shell renders DESIGN tokens. — migrations: met, `process/cairn/reviews/POLY-106/m1-close-check.md` Part 1 (33 of 33 on staging, runner logs in as `poly_migrator`); the shell seen by a person: Part 2 step 1, waits for the Principal
- [x] Release condition: POLY-91 (held raise) and POLY-90 (the 1 → 2 revocation) have landed before any release with real users. Until then a sole owner can raise an existing member to manager or owner with no second step (seceng F3, POLY-62 review). — POLY-90 done (PR #163), POLY-91 done (PR #174)

## Comments

### @team-lead — 2026-12-01

From POLY-133 (PR #178, 2026-12-01): the phone shell (menu sheet, two-tier top row, entity switcher at 390px) was verified by Playwright at 390×844 and by built screenshots, never by hand on a phone. Add a check on a real iPhone against staging to this issue's run: safe areas, the swipe that closes the sheet, and the account menu opening upward.

### @team-lead — 2026-12-02

From POLY-183 (2026-12-02). Two items land in this issue's run. (1) After POLY-183 merges, read the `build` run on `main` and `polycarpic-ops status` on the box: staging should carry POLY-181 (PR #187). (2) The running edge Caddy keeps busybox 1.37.0-r31 (CVE-2026-140044) until the Principal cuts and deploys a signed `edge-4`; seceng found nothing reaches the flaw (`process/cairn/reviews/POLY-183/security-review.md` §3), and INFRA's patch rule puts the latest date at 2026-12-09.

### @team-lead — 2026-12-02

Feature started. Branch: `feature/poly-106-m1-integration-check`. Tonight: the parts that can be read without the Principal (CI evidence and read-only checks on the staging box); the sign-in walks and the iPhone check wait for the Principal, with a runbook.
