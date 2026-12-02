---
id: POLY-181
title: Staging UX fixes
status: done
milestone: POLY-M1
parent: null
blocked_by: []
assignee: frontend-lead
paths: [process/cairn/issues/POLY-181.md, process/cairn/issues/POLY-155.md, process/cairn/issues/POLY-143.md, process/cairn/milestones/POLY-1.0.md, apps/web/src/lib/**, apps/web/src/routes/sign-in/second-step/**, apps/web/src/routes/settings/**, apps/web/src/app.css, apps/web/tests/**, apps/web/package.json, apps/web/eslint.config.js, tests/layers/**, docs/DESIGN/**, docs/SECURITY/**, docs/*/*.pdf, process/cairn/reviews/POLY-181/**, process/STATE.md, process/DECISIONS.md]
labels: [frontend, polish]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/187
created: 2026-12-01
updated: 2026-12-02
---

One batch of defects the Principal found using staging on 2026-12-01, fixed before POLY-M1 closes (POLY-106). Rows that change what a user sees go to the ux-designer before any build; seceng reviews the wording of the held sign-in page.

## Acceptance criteria

- [x] The held sign-in page (`/sign-in/second-step`) no longer opens on "Enter the code from your authenticator app" as its only prominent choice: a person whose only method is a passkey can see at once how to continue. The page stays the same for every caller and reveals no method an account has (POLY-150 R7); seceng signs off the wording and layout. — `apps/web/tests/e2e/second-step-held-page.spec.ts`: "the first view shows the title, the subtitle, the passkey button and the code field together", "B1, Tess" and "Kay as sent … renders exactly as Tess does" (same page for every caller), "on mount: no passkey request …"; `apps/web/src/routes/sign-in/second-step/held-page-files.test.ts`; seceng sign-off: `process/cairn/reviews/POLY-181/design-security-review.md`
- [x] Account menu: the pointer over Settings, Log out and the other items is not the text-select cursor (the cause is not yet diagnosed). — `apps/web/tests/e2e/account-menu.spec.ts`: "no enabled item shows the text-select cursor (pointer, select-none); disabled items show not-allowed" (popover and sheet, light and dark)
- [x] Account menu: each enabled item shows a hover and a keyboard-focus highlight, on the desktop popover and the phone sheet. — `apps/web/tests/e2e/account-menu.spec.ts`: "pointer hover fills each enabled item with --accent …" and "arrow-key focus shows the same highlight on Settings, Notifications and Log out" (popover and sheet, light and dark)
- [x] Account menu → Settings lands on a page that reads as Settings. The Principal landed on `/settings/sessions`, while `settingsTarget` sends `/settings` to `/settings/second-step`: find out which link goes where, then DESIGN names the landing and the build follows. — `apps/web/tests/e2e/settings-landing.spec.ts`: "the menu item lands on Sign-in, which reads as Settings" (desktop popover and phone sheet), "the entity is kept (B8)", the "Settings section row" tests; `apps/web/src/routes/settings/page.server.test.ts` and `apps/web/src/lib/auth/settings-target.test.ts` (the `/settings` redirect, unchanged)
- [x] Dark theme: the sidebar is a dark surface (a dark gray), not the light card `tokens.css` gives it today (`--sidebar: #F7F8F8`). DESIGN and `tokens.css` change first; contrast of text, the active row, the focus ring and the brand mark is measured. — `apps/web/tests/e2e/dark-surfaces.spec.ts`: "the sidebar is the --sidebar fill, a dark surface in both themes, with readable text" and "the menu sheet is a dark --sidebar surface"; `apps/web/src/tokens.test.ts` (app.css equals DESIGN's tokens.css); contrast measurements: `docs/DESIGN/design-system-spec.md` (Sidebar → Shell colours)
- [x] Dark theme: the account popover is clearly distinct from the surface behind it (edge, shadow or fill), measured, on desktop and the phone sheet. — `apps/web/tests/e2e/dark-surfaces.spec.ts`: "the account popover has the --popover-border edge, its fill apart from the page" (desktop) and "the account popover above the sheet has the --popover-border edge and is told apart from the sheet and the page" (phone sheet); fill at least 1.11:1 against the page

## Comments

### @team-lead — 2026-12-01

Feature started. Branch: `feature/poly-181-staging-ux-fixes`.

### @team-lead — 2026-12-02

PR opened: https://github.com/richmosko/polycarpic/pull/187. Awaiting Validate.

### @team-lead — 2026-12-02

Validate passed; merging via PR #187. Closing.

- seceng: criterion 1 signed off at 2bc231dc (design review and build check in `process/cairn/reviews/POLY-181/design-security-review.md`; G1 and G2 closed by 2bc231dc).
- CI on 2bc231dc: every job green; e2e legs 563 s, 237 s and 82 s.
- Loop: about 2 h 45 min, $29.45 by `cairn loop-stats` at close.
- The Principal's R-40 acceptance is in `process/DECISIONS.md` (2026-12-02).
