---
id: POLY-181
title: Staging UX fixes
status: in-progress
milestone: POLY-M1
parent: null
blocked_by: []
assignee: frontend-lead
paths: [process/cairn/issues/POLY-181.md, process/cairn/issues/POLY-155.md, process/cairn/issues/POLY-143.md, process/cairn/milestones/POLY-1.0.md, apps/web/src/lib/**, apps/web/src/routes/sign-in/second-step/**, apps/web/src/routes/settings/**, apps/web/src/app.css, apps/web/tests/**, apps/web/package.json, apps/web/eslint.config.js, tests/layers/**, docs/DESIGN/**, docs/SECURITY/**, docs/*/*.pdf, process/cairn/reviews/POLY-181/**, process/STATE.md, process/DECISIONS.md]
labels: [frontend, polish]
priority: P2
pr: null
created: 2026-12-01
updated: 2026-12-01
---

One batch of defects the Principal found using staging on 2026-12-01, fixed before POLY-M1 closes (POLY-106). Rows that change what a user sees go to the ux-designer before any build; seceng reviews the wording of the held sign-in page.

## Acceptance criteria

- [ ] The held sign-in page (`/sign-in/second-step`) no longer opens on "Enter the code from your authenticator app" as its only prominent choice: a person whose only method is a passkey can see at once how to continue. The page stays the same for every caller and reveals no method an account has (POLY-150 R7); seceng signs off the wording and layout.
- [ ] Account menu: the pointer over Settings, Log out and the other items is not the text-select cursor (the cause is not yet diagnosed).
- [ ] Account menu: each enabled item shows a hover and a keyboard-focus highlight, on the desktop popover and the phone sheet.
- [ ] Account menu → Settings lands on a page that reads as Settings. The Principal landed on `/settings/sessions`, while `settingsTarget` sends `/settings` to `/settings/second-step`: find out which link goes where, then DESIGN names the landing and the build follows.
- [ ] Dark theme: the sidebar is a dark surface (a dark gray), not the light card `tokens.css` gives it today (`--sidebar: #F7F8F8`). DESIGN and `tokens.css` change first; contrast of text, the active row, the focus ring and the brand mark is measured.
- [ ] Dark theme: the account popover is clearly distinct from the surface behind it (edge, shadow or fill), measured, on desktop and the phone sheet.

## Comments

### @team-lead — 2026-12-01

Feature started. Branch: `feature/poly-181-staging-ux-fixes`.
