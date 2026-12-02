---
id: POLY-106
title: M1 integration check
status: in-progress
milestone: POLY-M1
parent: null
blocked_by: [POLY-62, POLY-90, POLY-86, POLY-87, POLY-88, POLY-89, POLY-91, POLY-104, POLY-128, POLY-129, POLY-133, POLY-134]
assignee: qa-engineer
paths: [process/cairn/issues/POLY-106.md, process/cairn/issues/POLY-183.md, process/cairn/issues/POLY-180.md, process/cairn/milestones/POLY-M1.md, process/cairn/reviews/POLY-106/**, process/STATE.md, tests/integration/**, apps/web/tests/**]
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
- [ ] An owner raise of an unenrolled viewer is held, and promoted on enrolment (ARCH §3.1c). — superseded: POLY-91 replaced the held raise with a refusal (`tests/db/role-raise-refusal.test.ts`) and POLY-169 made a second step a condition of joining; the Principal saw on staging, 2026-12-02, that C could not accept without a second step and that a raise waits for the member's acceptance. The criterion's wording is left as written.
- [ ] Migrations apply in CI and on staging through the real runner as poly_migrator; the app shell renders DESIGN tokens. — migrations: met, `process/cairn/reviews/POLY-106/m1-close-check.md` Part 1 (33 of 33 on staging, runner logs in as `poly_migrator`); the shell seen by a person: Part 2 step 1, waits for the Principal
- [x] Release condition: POLY-91 (held raise) and POLY-90 (the 1 → 2 revocation) have landed before any release with real users. Until then a sole owner can raise an existing member to manager or owner with no second step (seceng F3, POLY-62 review). — POLY-90 done (PR #163), POLY-91 done (PR #174)

## Comments

### @team-lead — 2026-12-01

From POLY-133 (PR #178, 2026-12-01): the phone shell (menu sheet, two-tier top row, entity switcher at 390px) was verified by Playwright at 390×844 and by built screenshots, never by hand on a phone. Add a check on a real iPhone against staging to this issue's run: safe areas, the swipe that closes the sheet, and the account menu opening upward.

### @team-lead — 2026-12-02

From POLY-183 (2026-12-02). Two items land in this issue's run. (1) After POLY-183 merges, read the `build` run on `main` and `polycarpic-ops status` on the box: staging should carry POLY-181 (PR #187). (2) The running edge Caddy keeps busybox 1.37.0-r31 (CVE-2026-140044) until the Principal cuts and deploys a signed `edge-4`; seceng found nothing reaches the flaw (`process/cairn/reviews/POLY-183/security-review.md` §3), and INFRA's patch rule puts the latest date at 2026-12-09.

### @team-lead — 2026-12-02

Feature started. Branch: `feature/poly-106-m1-integration-check`. Tonight: the parts that can be read without the Principal (CI evidence and read-only checks on the staging box); the sign-in walks and the iPhone check wait for the Principal, with a runbook.

### @team-lead — 2026-12-02

The Principal's run on staging, 2026-12-02 (steps 1 to 5 of `process/cairn/reviews/POLY-106/m1-close-check.md`; accounts by Gmail plus-addresses). Reported as behaving properly apart from these findings:

1. **The invitation page has no "decide later".** A person who signs in from an invitation link lands on Accept or Decline with no other way on. Opening the site directly shows the dashboard with the invitation banner, which is the intended fallback; the page needs a link to it.
2. **A viewer saw no other member of the shared entity**, not even the inviter. `app.my_entity_members` (0029) returns members of every visible entity for any role, so either the page B looked at does not show them or something filters them; to be reproduced.
3. **A member cannot leave an entity** of their own accord; no control exists and nothing in ARCH describes it.
4. Criterion 4 (held raise) described a rule that POLY-91 and POLY-169 replaced; the lead did not test the issue's premise against what had merged. Runbook step 4 is rewritten.

Not yet reported: step 6 (`edge-4`) and step 7 (iPhone).

### @team-lead — 2026-12-02

Correction to finding 2 of the Principal's run: it is the rule as built, not a defect. `app.my_entity_members` (0029) admits a row only when it is the caller's own or the caller holds manager or above, so a viewer sees themselves alone; the Principal confirmed the Entities page showed B no other member. The Principal wants a viewer to see co-members; that is a ruling and a migration, filed with findings 1 and 3 on POLY-180. The Principal agreed on 2026-12-02 that none of the three blocks the POLY-M1 close.

### @team-lead — 2026-12-02

`edge-4` (2026-12-02): the Principal added an office address to `POLY_STAGING_ALLOW` with `provision --stage host`, cut and pushed a signed `edge-4` on main at 55f3b054 (tag object 8532fc9e, signature verified in their terminal), and reports that `polycarpic-ops edge-deploy edge-4` went through. The first `edge-deploy` answered `gh: exit 1 (http-404)` because the `release` workflow (run 46942565510) had failed at the image pull during a GitHub Actions outage; the rerun passed at 19:02Z and published the release. The lead has not read the box since (the operator key is not loaded): the running Caddy's packages and the office address are the Principal's report. This closes POLY-183's last criterion once the box is read.

### @team-lead — 2026-12-02

Box status pasted by the Principal, 2026-12-02 20:02Z: `STATUS GREEN`; `OK deploy edge edge-4 549f4742bb8e, 36 m old`; staging app and deploy `OK` at 55f3b05. The six WAIT lines are prod, which is not deployed. `edge-4` is on the running edge, a week ahead of the 2026-12-09 date; POLY-183's last criterion is met.
