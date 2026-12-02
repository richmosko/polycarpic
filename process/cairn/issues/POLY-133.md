---
id: POLY-133
title: Shell entity selector
status: done
milestone: POLY-M1
parent: null
blocked_by: [POLY-62, POLY-86]
assignee: frontend-lead
paths: [apps/web/**, packages/auth/**, packages/tenancy/**, tests/**, docs/DESIGN/**, docs/ARCH/**, docs/SECURITY/**, process/cairn/issues/POLY-133*.md, process/cairn/reviews/POLY-133/**, layers.json, eslint.config.js, apps/*/package.json, packages/*/package.json, pnpm-lock.yaml, package.json, scripts/layers/**, .github/workflows/**, infra/ci/**]
estimate.cost_usd: "65.00"
labels: [frontend, tenancy]
priority: null
pr: https://github.com/richmosko/polycarpic/pull/178
created: 2026-11-10
updated: 2026-12-01
---

The top-bar entity selector keeps the chosen entity across screens, draws DESIGN's avatar cluster, and the app shell gets a phone sidebar menu. The switcher list itself is built: the root layout loads `switcher` through `listMyEntities` (`@poly/auth/web`, `withSession`). Inventory of what is built and what is missing: `process/cairn/reviews/POLY-133/inventory.md`.

## Acceptance criteria

- [x] The root layout loads the signed-in user's entities and passes them to `EntitySelector`; a user sees exactly their own unpurged entities. *Built: `apps/web/src/routes/+layout.server.ts` (POLY-129 R4); shown by `tests/db/entities-api.test.ts`, `switcher-data.test.ts`, `entities.spec.ts`.* — apps/web/src/routes/layout.server.test.ts: "a signed-in user gets exactly session, switcher, current, cluster" and "the switcher carries only id, name, type and the callers own role per entity"; apps/web/tests/e2e/entities.spec.ts: "the switcher lists every entity, ends with Manage entities…"
- [x] Choosing an entity keeps the user on the screen they are on, now for the chosen entity; the chosen entity stays chosen on every screen the sidebar and top bar link to, and a reload keeps it (DESIGN §5.7, §5.10). — apps/web/tests/e2e/entities.spec.ts: "a switch on /transactions stays on /transactions; the sidebar, a reload and \"/\" keep the chosen entity" (light and dark); apps/web/src/lib/shell/shell-data.test.ts: "withEntity"
- [x] A signed-in user lands on the entity the ruling names (DESIGN §5.7 "last-viewed, else own Person" against POLY-87 R3 "newest joined"); an entity id the user holds no role on is never shown as chosen. — apps/web/src/routes/page.server.test.ts: "a hint that is one of the users entities lands on it, 307" and the hostile-hint cases; apps/web/src/lib/shell/shell-data.test.ts: "resolveEntity … never returns an id that is not a list entry"; apps/web/tests/e2e/entities.spec.ts: "?entity= with a foreign id names the own Person and is in no link"
- [x] The avatar cluster follows DESIGN's "max 3 + N" rule, from the data DESIGN settles (the entity's members, or its initial as the styled screens draw it). — apps/web/src/lib/shell/shell-data.test.ts: "clusterOf" (viewer, owner of 2, owner of 5); apps/web/tests/e2e/entities.spec.ts: "the owner of a 4-member entity sees 3 circles and a \"+1\" chip" and "a viewer of a 4-member entity sees one circle and no chip"
- [x] With no entity the trigger stays disabled with the accessible name "No entity", shown by a test. *Built in `EntitySelector.svelte` (POLY-128); untested.* — apps/web/src/lib/shell/entity-selector.ssr.test.ts: "with no entities is one disabled button named \"No entity\""
- [x] Below the phone breakpoint the sidebar opens as a menu sheet as POLY-133b draws it: scrim, Esc and following a link close it, focus moves in and returns to the menu button. — apps/web/tests/e2e/shell-phone.spec.ts: "open: a dialog named Menu, focus on the current item…", "Esc closes the sheet and focus returns to Open menu; a tap on the scrim does the same", "following a nav item navigates keeping ?entity=, closes the sheet and focuses the new title"
- [x] The Playwright smoke covers one entity, several entities, a switch that keeps the screen, and the phone menu, in light and dark. *Several entities and a switch to the dashboard are covered in light in `entities.spec.ts`.* — apps/web/tests/e2e/entities.spec.ts ("names the one entity and lists it alone"; several entities; a switch that keeps the screen; light and dark) and apps/web/tests/e2e/shell-phone.spec.ts (the phone menu, light and dark)

## Comments

### @team-lead — 2026-11-29

From POLY-169 (ux-169, 2026-11-30): DESIGN had no phone layout for the app shell; on a phone the sidebar covered most of the screen. POLY-169's design adds a minimal rule (below 760px the sidebar folds away and dialogs fit the screen). Still to draw and build: the sidebar menu sheet for a phone (DESIGN's sidebar-07). The viewer the Principal has in mind uses an iPhone, so design it before this issue's build.

### @team-lead — 2026-12-01

Feature started. Branch: `feature/poly-133-shell-entity-selector`. First step is the architect's inventory: the issue predates POLY-129 and POLY-174, which built a switcher (`+layout.server.ts` loads `switcher`, `EntitySelector.svelte` exists); each acceptance criterion is checked against the tree and the issue trimmed to what is missing. The phone sidebar menu sheet is drawn by ux-designer before any build (comment of 2026-11-29).

### @team-lead — 2026-12-01

Lead decisions after the inventory (`reviews/POLY-133/inventory.md` @ b9fe20fe), taken under the Principal's per-loop grant; each is reversible and is listed in the closing summary.
1. **No migration in this loop.** The current entity is carried in the address (`?entity=`), and every in-shell link keeps it. A switch stays on the screen the user is on.
2. **Last-viewed is a per-device hint**, written by the browser the way `sidebar:state` is, never by the server (the no-Set-Cookie guards stay as they are). Landing order at `/`: last-viewed if it is still one of the user's entities, else newest joined (POLY-87 R3 kept as the fallback), else own Person. The value is a hint and never an authority; row-level security decides.
3. **Nested parents in the switcher are out of scope** (no inclusion data exists).
4. Estimate after the inventory: $60–70, frontend-lead only.
NOT decided here: what the avatar cluster shows (the entity's initial as drawn, or its members as the spec says) and whether a viewer may see a "+N" count. seceng states what a viewer may learn first (POLY-133c); ux-designer then picks the form; the architect rules names and storage form for the hint.

### @team-lead — 2026-12-01

Lead decisions on the design's open points (ux-133's Q1–Q3, design @ f2d23137), under the Principal's per-loop grant.
1. **Fold point: 760px, one number.** The architect proposed 768 (Tailwind's default), the designer 760 (DESIGN's rule). Measured: page content already folds at 760 (`lib/auth/auth.css`, `routes/settings/second-step`), the shell at `md` = 768 in 22 places. Two numbers leave a 760–767 band where the page is in phone layout and the shell is not. The app's `md` moves to 760 in one place; DESIGN is unchanged. The architect names the form in Addendum 2; qa tests the fold at 759 and 760.
2. **The switcher list is flat in this loop.** Nesting under parents and the "No access" row stay DESIGN §5.7's written rule; no inclusion data exists. The `#switcher-open` drawn state shows the flat list that ships, so built and drawn can be compared; nesting gets a follow-up with the parent roll-up issue.
3. **List rows show the caller's own role** ("Trust · Owner"): `EntitySummary.role` is already read, and it tells the user nothing new. seceng confirms at Addendum 2.
4. **Cluster form: members** (the designer's pick within S13–S15).
NOT decided: what the top row's "more" control opens on a phone; the designer states it and the architect walks it to a route in Addendum 2.

### @team-lead — 2026-12-01

CI finding and lead decision (run 46759908927 on a63689a5, workflow_dispatch). Two failures in `unit` → "Web e2e": (1) `shell.spec.ts` axe, light and dark, the label-in-name fault already ruled in Addendum 4; (2) the step hit its 10-minute cap with 172 of 203 tests run. The cap was nearly spent before this loop: the same step took 560–576 s on POLY-174's three green runs and 531 s on POLY-129's. This loop adds 35 tests.
Decision: the e2e step is split so it fits, in this PR, by devops-engineer (POLY-133g). The 10-minute cap per step stays (POLY-169g); raising it would only move the wall. Workers stay at 2 per runner (a third password request gets AUTH_BUSY). The form (Playwright shards as parallel jobs, or another) is devops's to choose and measure; `tests/ci` pins change with it. NOT decided: any change to the sign-in limiter waits inside the specs (POLY-143).

### @team-lead — 2026-12-01

PR opened: https://github.com/richmosko/polycarpic/pull/178. Verdict pass at f73c95dc (verdict.md @ e9ce9947); security pass holds on fc20e86c; full CI green on fc20e86c (run 46770738848); head-match PASS. Awaiting the PR's own CI run.

### @team-lead — 2026-12-01

Validate passed (gate.md @ 7ff3861d, verdict pass, security pass on fc20e86c, PR CI run 46774037774 green on 26f9752a); merging via PR #178. Closing.
