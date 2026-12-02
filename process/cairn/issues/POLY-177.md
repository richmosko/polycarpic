---
id: POLY-177
title: Offers: polish and cleanup
status: done
milestone: POLY-M1
parent: null
blocked_by: []
assignee: frontend-lead
paths: [apps/web/**, packages/**, apps/migrate/**, tests/**, scripts/layers/**, docs/DESIGN/**, docs/ARCH/**, docs/SECURITY/**, docs/INFRA/**, process/cairn/issues/POLY-177*.md, process/cairn/issues/POLY-178.md, process/cairn/reviews/POLY-177/**, layers.json, eslint.config.js, apps/*/package.json, packages/*/package.json, pnpm-lock.yaml, package.json, .github/workflows/**, infra/ci/**]
labels: [polish, tenancy]
priority: P3
pr: https://github.com/richmosko/polycarpic/pull/182
created: 2026-12-01
updated: 2026-12-01
---

One batch of small items left by POLY-174 (PR #176), none of them a fault in what shipped. Sources: `process/cairn/reviews/POLY-174/design-review.md` (ux's built-against-drawn table), `verdict.md` K2, `security-review.md` F1–F6.

## Acceptance criteria

- [x] New entity dialog: the subtitle carries its second sentence, "You can share it with others once it exists." — apps/web/tests/e2e/entities.spec.ts: "create: the five types…" (exact two-sentence line)
- [x] The Settings set-up page shows its own title in the top bar, not the fallback. — apps/web/src/lib/shell/nav.test.ts: "pageTitle" (any path under /settings reads "Settings")
- [x] At 390 px a member's own row gives "Offered <role> by … · expires …" the row's full width. — apps/web/tests/e2e/offers.spec.ts: "the owner offers a viewer the manager role…" (line under the name, at most 2 lines, at least 60 % of the row)
- [x] On the waiting page, Notifications opens from the avatar. — apps/web/tests/e2e/passkey-offer.spec.ts: "several accepted invitations wait" (R3: centred at 1280, bottom sheet at 390; the page has no avatar)
- [x] "Use a passkey instead" on the provider sign-in-again dialog: confirmed shown when the account has a passkey. — apps/web/tests/e2e/providers.spec.ts: "the provider sign-in-again dialog offers…" (absent with no passkey, shown with one)
- [x] The older emails say "Polycarpic" (capital P), with their test pins updated as was/now. — packages/mail/src/mail.test.ts: "POLY-177 the name in every template" + pins in apps/worker jobs.test.ts, tests/db auth-mail-flows and worker-mail-jobs
- [x] A decline notice says whether an invitation or a role offer was declined (the notices reader gains the kind; architect and seceng read the change). — tests/db/offers.test.ts: "POLY-177 0032" (six rows, subject rule, pre-existing rows, catalog) + apps/web/src/lib/notifications/notices.test.ts
- [x] Unused code removed: the `email_not_verified` branch in `SecondStepSetup.svelte`; the screens' offer-no-mfa rendering; `accept_offer`'s not-enrolled path for a caller who already holds a seat is noted in ARCH as fixture-only or removed in a new migration. — no test by ruling; grep at 9ab58c7a: no `email_not_verified` in apps/web/src, no `offer-waiting` kind, no `mine?.waiting`; ARCH note at c1f60f10; pins as was/now in banner, waiting, offer-page tests
- [x] Screens never looked at as built are shot and checked: both emails (the link-shaped-name fallback included), Confirm it's you for Lower and Remove with the rows afterwards, the unnamed "changed while you were signing in" line, and the "now an owner" banner. — shots in the main checkout's temp/poly-177-built/ (frontend-177); ux-177's comparison and re-check: process/cairn/reviews/POLY-177/design-review.md § Re-check at 7c61b7b5

## Comments

### @team-lead — 2026-12-01

Feature started. Branch: `feature/poly-177-offers-and-shell-polish`. By the Principal's instruction (2026-12-02) this loop carries POLY-178 (Shell: polish and cleanup) as well: one branch, one PR, one team; the sub-issues sit under POLY-177 and POLY-178's criteria are ticked in its own file. First step is the architect's inventory of both issues against the tree (POLY-177a); the not-found page and the "more" rule go to the ux-designer before any build (POLY-177b).

### @team-lead — 2026-12-01

Lead decisions after the inventory and ruling (`reviews/POLY-177/inventory.md` @ c1f60f10), under the Principal's per-loop grant.
1. **Ruling accepted as written (R1–R6, the paths table of §6).** One migration, 0032, replacing `app.my_notices()` in place; no migration for `accept_offer`'s dead path (ARCH note).
2. **Added to scope:** the notices for an accepted and a cancelled role offer, which the architect found still read as invitations. They are untrue today, the same CASE in 0032 fixes them, and a second migration later would cost a loop. ux-designer gives one line each; the architect adds them to R1 as an addendum.
3. **POLY-178's last criterion is re-worded:** the "no entity" state is shot (or rests on `entity-selector.ssr.test.ts` if the database refuses an account with no membership); the drill-down back link and the open "More actions" menu cannot be reached by any route and move to the first issue that builds one (noted on POLY-63).
4. **seceng reads R1 and R5 before the build and reviews the built sha** (POLY-177f): a definer replaced in a migration, and an error page that must echo nothing.
5. Estimate: $38–50 (the architect's).
NOT decided: the wide-screen "more" rule and the waiting page's panel placement, which are the ux-designer's in POLY-177b.

### @team-lead — 2026-12-01

Lead decision on the not-found page (design @ 3d38cf4a, ruling Addendum 1 @ 8b1802b0), under the Principal's per-loop grant: **the requested path is not shown on the page.** The design drew it as a chip and Addendum 1 allowed it percent-encoded as text. What it buys: nothing the address bar does not already show. What it costs: anyone can send a signed-in user a link whose path reads as a message ("/your-account-is-locked-call-…"), and that text then appears inside the app's own frame, under its name and the user's entity. R5 returns to its first form: the page renders no part of the URL. The ux-designer redraws the two states without the chip, and draws the signed-out dead-link state (bare layout, Sign in), which is built in this loop and so is drawn first. The rest of the design and of Addendum 1 stands.

### @team-lead — 2026-12-01

Lead picks, once each, where the design @ 68620781 and the frozen ruling @ 61b6e81a cross (under the Principal's per-loop grant):
(a) **Offer notices name the member, not the address** (the ruling's Addendum 2 and 0032 as built at f096eb0c stand). A role offer goes to someone who already holds a seat, whose name the owner already sees in the member list, and today's accepted notice already names the person; the address form would make that one worse. Invitation notices keep the address, since an invited person may have no account. seceng-177 rules whether the name may pass through the reader; if it may not, all three fall back to the address. The ux-designer changes the three offer lines in DESIGN to the name.
(b) **Every status below 500 shows the not-found state; 500 and above the "This page didn't load" state** (Addendum 1 stands). A page that says "didn't load" for a 403 tells the reader something is there. The ux-designer changes § Page status back to that.
R3 (centred modal) and R4 (no wide-screen "more") already agree. Nothing else is open between the design and the ruling.

### @team-lead — 2026-12-01

PR opened: https://github.com/richmosko/polycarpic/pull/182 (carries POLY-178). Verdict pass on the head (verdict.md @ d70cef23); security pass on the head (4443065e); gate green (gate.md @ 32c46aa5); head-match PASS from 32c46aa5. Awaiting the PR's own CI run.

### @team-lead — 2026-12-01

Validate passed (gate.md @ 32c46aa5, verdict pass on the head @ d70cef23, security pass on the head @ 4443065e, PR CI run 46808101879 green on a20f5f95); merging via PR #182. Closing, with POLY-178.
