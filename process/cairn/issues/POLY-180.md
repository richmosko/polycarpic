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
