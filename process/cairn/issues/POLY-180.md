---
id: POLY-180
title: Shell and offers: second polish batch
status: backlog
milestone: POLY-1.0
parent: null
blocked_by: []
assignee: frontend-lead
labels: [polish, frontend]
priority: P3
pr: null
created: 2026-12-01
updated: 2026-12-01
---

One batch of small items left by POLY-177 and POLY-178 (PR #182), none of them a fault in what shipped. Sources: `process/cairn/reviews/POLY-177/design-review.md` (the designer's five follow-ups) and `verdict.md` (F1–F5). Rows that change what a user sees go to the ux-designer before any build.

## Acceptance criteria

- [ ] The Theme control's selected state is visible by more than a fill of about 1.0–1.06:1 against its track, on the desktop menu and the phone sheet, and the test pins the cue users see (verdict F1).
- [ ] The page title appears once on Entities and Settings: DESIGN changes first, then the build (the top row and an on-page heading repeat it today).
- [ ] The Sessions page (`/settings/sessions`) is designed and built; today it is a bare table with raw timestamps that wrap at 390px.
- [ ] The signed-in not-found page sits where it is drawn at desktop, and its mark has its edge in light mode.
- [ ] A disabled primary button in dark mode reads as disabled (it reads close to enabled at 50% today; predates POLY-177).
- [ ] Every modal uses one scrim, the phone sheet's, so dark content behind it reads as covered; the scrim test also proves it sits on top.
- [ ] Removed: the stale comment in `waiting.ts` and the leftover guard in `MembersList.svelte` for the waiting role-offer state.
- [ ] The error page shows a reference once the server gives an error an id (`handleError` returns none today).
- [ ] **The invitation page offers "Decide later"** (Principal, staging run 2026-12-02): a link from the Accept or Decline page to the dashboard, where the invitation banner already waits. Nothing is accepted or declined by it.
- [ ] **A viewer sees who else is in the entity** (Principal, 2026-12-02): today `app.my_entity_members` (0029) and the `membership_select` policy show a viewer only their own row, by design (managers and owners see everyone). The Principal's view: joining an entity implies trust, and a shared ledger with no names is impractical. Architect and seceng rule on what a viewer learns (name and role, as S4 already limits it for managers) before the migration; tests assert the viewer's rows and that nothing beyond S4's columns is returned.
- [ ] **A member can leave an entity** (Principal, 2026-12-02): no control or rule exists. Architect and seceng rule first: the founder and a sole owner cannot leave, what the other owners are told, step-up before the write; DESIGN draws the control.
- [ ] **The deployed version is shown to a signed-in user** (Principal, 2026-12-02): the short commit and the build time (for example `c36da2e · 2 Dec 08:22 UTC`), at the foot of Settings or the account menu; DESIGN says where. The build passes the commit into the image and the page reads it; a PR number is not available to the build and is not shown. Signed-out pages, error pages and the health answer never carry it, with a test that they do not; seceng reviews where it appears.
