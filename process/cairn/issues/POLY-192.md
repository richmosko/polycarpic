---
id: POLY-192
title: Custodial account create control
status: done
milestone: POLY-M2
parent: null
blocked_by: [POLY-108]
assignee: null
paths: [apps/web/**, docs/**, tests/**, packages/**, process/cairn/reviews/POLY-192/**]
estimate.cost_usd: "45.00"
estimate.gate_cycles: 3
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/214
created: 2026-12-06
updated: 2026-12-09
---

A manager or above creates a custodial account (name, institution, kind) from the Custodial Accounts page; the POST API exists from POLY-108 and this adds the control. At this issue's ruling, re-evaluate SECURITY R-41 (full account numbers typed into the name or institution fields; seceng's recommendation was to refuse runs of 7 or more digits) and bring the question to the Principal. Split from POLY-64 on 2026-12-06.

## Acceptance criteria

- [x] A manager or above creates a custodial account from the page; a viewer sees no create control. Proof: `apps/web/tests/e2e/custodial-create.spec.ts` (owner creates, POST 201, listed; viewer has no button or dialog and the API answers 404 `not_found` with nothing written); `apps/web/src/routes/custodial-accounts/page.create.ssr.test.ts` (no button, form or dialog text in a viewer's markup); `tests/db/custodial-create-form.test.ts` and `tests/db/custodial-api.test.ts` (manager and owner 201, viewer 404, no row).
- [x] The new account can be the target of a provider_account mapping. Proof: `custodial-create.spec.ts` "create then map" (the account made through the page is an option in the connection's Change accounts); the Bare Co map-step test (an entity with no custodial account shows the note and Done).
- [x] The R-41 decision is recorded (refuse, warn or accept) by the Principal; if refusing, the message says why in plain words. Recorded: the Principal chose B, warn, 2026-12-10 (the comment on this issue; SECURITY R-41, accepted with a page warning). Proof of the warning: `custodial-create.spec.ts` R-41 block (warns at 7 digits, not 6; each field; full-width digits; confirm sends one POST; cancel sends none; a second click or Enter within 150 ms does not confirm) and `tests/db/custodial-create-form.test.ts` (the API still accepts 7 or more digits).
- [x] Empty, error and validation states are designed first (ux-designer). Designed in DESIGN section 5.5 (ux-192, 7f0bf19f to ed873cbc) before the build; the copy tests read every message from `CREATE_COPY` (`apps/web/src/lib/custodial/create.test.ts`, `custodial-create.spec.ts`).

## Comments

### @team-lead — 2026-12-09

Feature started. Branch: `feature/poly-192-custodial-account-create`. Standard tier. Started on the Principal's word of 2026-12-10 (drive to completion and merge) because POLY-205's staging check cannot map an account: staging has no custodial account and no page control makes one. R-41 stays the Principal's: the 2026-12-04 decision (no refusing rule) stands in the build unless the Principal changes it; the question is put again at this loop.

### @team-lead — 2026-12-09

R-41 decided by the Principal, 2026-12-10: **B, warn**. When a name or institution holds 7 or more digits in a row, the page shows the message and asks "Save anyway?"; the person may save, and the server accepts as today. The Principal's reason: a rare case, and the person typing accepts the responsibility. Put to the Principal with seceng's and the lead's recommendation of A (refuse) and its cost stated. R-41 stays an accepted risk with the warning added to its controls (security-conditions.md §1, outcome B).

### @team-lead — 2026-12-09

PR opened: https://github.com/richmosko/polycarpic/pull/214. Awaiting Validate (CI). Verified code at e6f81a4c (`cairn gate --head` PASS); security review 0 blocking after the delta review.

### @team-lead — 2026-12-09

Validate passed (CI run 48460530900 green on 593a4a2a; qa's full e2e 328 green on the tip build; security review 0 blocking); merging via PR #214 on the Principal's word of 2026-12-10. Closing. The staging page check follows the deploy.
