---
id: POLY-177
title: Offers: polish and cleanup
status: in-progress
milestone: POLY-M1
parent: null
blocked_by: []
assignee: frontend-lead
paths: [apps/web/**, packages/**, apps/migrate/**, tests/**, scripts/layers/**, docs/DESIGN/**, docs/ARCH/**, docs/SECURITY/**, docs/INFRA/**, process/cairn/issues/POLY-177*.md, process/cairn/issues/POLY-178.md, process/cairn/reviews/POLY-177/**, layers.json, eslint.config.js, apps/*/package.json, packages/*/package.json, pnpm-lock.yaml, package.json, .github/workflows/**, infra/ci/**]
labels: [polish, tenancy]
priority: P3
pr: null
created: 2026-12-01
updated: 2026-12-01
---

One batch of small items left by POLY-174 (PR #176), none of them a fault in what shipped. Sources: `process/cairn/reviews/POLY-174/design-review.md` (ux's built-against-drawn table), `verdict.md` K2, `security-review.md` F1–F6.

## Acceptance criteria

- [ ] New entity dialog: the subtitle carries its second sentence, "You can share it with others once it exists."
- [ ] The Settings set-up page shows its own title in the top bar, not the fallback.
- [ ] At 390 px a member's own row gives "Offered <role> by … · expires …" the row's full width.
- [ ] On the waiting page, Notifications opens from the avatar.
- [ ] "Use a passkey instead" on the provider sign-in-again dialog: confirmed shown when the account has a passkey.
- [ ] The older emails say "Polycarpic" (capital P), with their test pins updated as was/now.
- [ ] A decline notice says whether an invitation or a role offer was declined (the notices reader gains the kind; architect and seceng read the change).
- [ ] Unused code removed: the `email_not_verified` branch in `SecondStepSetup.svelte`; the screens' offer-no-mfa rendering; `accept_offer`'s not-enrolled path for a caller who already holds a seat is noted in ARCH as fixture-only or removed in a new migration.
- [ ] Screens never looked at as built are shot and checked: both emails (the link-shaped-name fallback included), Confirm it's you for Lower and Remove with the rows afterwards, the unnamed "changed while you were signing in" line, and the "now an owner" banner.

## Comments

### @team-lead — 2026-12-01

Feature started. Branch: `feature/poly-177-offers-and-shell-polish`. By the Principal's instruction (2026-12-02) this loop carries POLY-178 (Shell: polish and cleanup) as well: one branch, one PR, one team; the sub-issues sit under POLY-177 and POLY-178's criteria are ticked in its own file. First step is the architect's inventory of both issues against the tree (POLY-177a); the not-found page and the "more" rule go to the ux-designer before any build (POLY-177b).
