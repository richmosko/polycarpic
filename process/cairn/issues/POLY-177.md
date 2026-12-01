---
id: POLY-177
title: Offers: polish and cleanup
status: backlog
milestone: POLY-M1
parent: null
blocked_by: []
assignee: frontend-lead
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
