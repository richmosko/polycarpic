---
id: POLY-133
title: Shell entity selector
status: in-progress
milestone: POLY-M1
parent: null
blocked_by: [POLY-62, POLY-86]
assignee: frontend-lead
paths: [apps/web/**, packages/auth/**, packages/tenancy/**, tests/**, docs/DESIGN/**, docs/ARCH/**, docs/SECURITY/**, process/cairn/issues/POLY-133*.md, process/cairn/reviews/POLY-133/**, layers.json, eslint.config.js, apps/*/package.json, packages/*/package.json, pnpm-lock.yaml, package.json, scripts/layers/**, .github/workflows/**, infra/ci/**]
labels: [frontend, tenancy]
priority: null
pr: null
created: 2026-11-10
updated: 2026-12-01
---

The root layout loads `EntityList` from `@poly/tenancy` under `withTenant` and feeds `EntitySelector` through the seam POLY-128 left (ruling R5: `entities: readonly { id: string; name: string }[]`, `current: string | null`). Until this lands the selector renders a disabled "No entity" trigger. Drafted by the architect at the POLY-128 gate-1 ruling; `blocked_by` POLY-62 (merged) and POLY-86 (the session).

## Acceptance criteria

- [ ] The root layout loads the signed-in user's entities under `withTenant` and passes them to `EntitySelector`; a user sees exactly the entities `app.visible_entities()` returns.
- [ ] Switching entity re-renders the current screen for the chosen entity (DESIGN §5.7).
- [ ] The avatar cluster follows DESIGN's "max 3 + N" rule.
- [ ] With no entity the trigger stays disabled with the accessible name "No entity".
- [ ] The Playwright smoke covers one entity, several entities and a switch, in light and dark.

## Comments

### @team-lead — 2026-11-29

From POLY-169 (ux-169, 2026-11-30): DESIGN had no phone layout for the app shell; on a phone the sidebar covered most of the screen. POLY-169's design adds a minimal rule (below 760px the sidebar folds away and dialogs fit the screen). Still to draw and build: the sidebar menu sheet for a phone (DESIGN's sidebar-07). The viewer the Principal has in mind uses an iPhone, so design it before this issue's build.

### @team-lead — 2026-12-01

Feature started. Branch: `feature/poly-133-shell-entity-selector`. First step is the architect's inventory: the issue predates POLY-129 and POLY-174, which built a switcher (`+layout.server.ts` loads `switcher`, `EntitySelector.svelte` exists); each acceptance criterion is checked against the tree and the issue trimmed to what is missing. The phone sidebar menu sheet is drawn by ux-designer before any build (comment of 2026-11-29).
