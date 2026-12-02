---
id: POLY-139
title: Sign-in and Sessions screens
status: backlog
milestone: POLY-1.0
parent: null
blocked_by: []
assignee: ux-designer
labels: [design]
priority: null
pr: null
created: 2026-11-11
updated: 2026-12-01
---

POLY-86 shipped placeholder pages for `/sign-in` and Settings → Sessions because DESIGN has no screen for either (ruling follow-up 1; verdict follow-up 14).

## Acceptance criteria

- [ ] DESIGN carries a Sign-in screen (bare page, no app shell) including the failed-attempt and rate-limited states.
- [ ] DESIGN carries a Settings → Sessions screen: readable timestamps, a device label per session, the current-device marker, and revoke with its step-up prompt. The breadcrumb names the page; it reads "polycarpic" today.
- [ ] The account menu's Profile, Notifications, Preferences and Shortcuts entries are either designed with a destination or removed; they are disabled placeholders today.

## Comments

### @team-lead — 2026-11-12

From the POLY-87 loop: `/sign-up` exists as a minimal page (reads `?invitation=`, strips it from the address bar, offers Google and GitHub) and `/` redirects to `/dashboard?entity=<id>`. When one sign-up seats several viewer invitations (the token-less paths match every live invitation for the address), the landing entity is the newest membership with an arbitrary but stable tie-break on `entity_id`; the entity selector is where the user gets the choice.

### @team-lead — 2026-11-19

From the POLY-153 loop (seceng build-review §3 and §6, `process/cairn/reviews/POLY-153/build-review.md`). **F1:** a sign-in from a browser that already carries a live session ends that earlier session in the same transaction. POLY-153 clears the handle cookie when a sign-in is held at the second step; this is the stronger option seceng filed for later (about a quarter-day, a guess).

### @team-lead — 2026-11-20

From POLY-150 (designer's build review).

1. **Shell on Settings (items 7 and 9).** The breadcrumb reads "Home / polycarpic" and the entity selector reads "No entity" for a signed-in user, who always has a Person.
2. **Split layout.** `/sign-in` and `/sign-in/second-step` are plain columns; DESIGN draws the split layout with the forest art. Build both with Sign-in's look.
3. **Accepted look gaps in the second-step screens (items 11 to 17).** Method cards without icons or ring, the On pill, icons on Copy all, Download and the Entities message, and the viewer's entity name.

### @team-lead — 2026-11-21

From POLY-137 (merged 2026-11-21, PR #144; Principal, `process/DECISIONS.md` 2026-11-21). The three bare pages `/sign-in/forgot`, `/sign-in/reset` and `/sign-in/cancel-method` shipped undesigned; the Principal finds them generic and amateur and wants them redesigned to fit the rest of the design. Design first: ux-designer produces styled screens, the Principal sees them, then the build. Security wording and behaviour that must survive the redesign are in `process/cairn/reviews/POLY-137/wording-review.md` and DESIGN 5.14 (same answer for a known and an unknown address; tokens only in the URL fragment; a plain visit to the cancel page changes nothing). Not a condition of the first deploy.

### @team-lead — 2026-11-29

From POLY-168's design review (`process/cairn/reviews/POLY-168/design-review.md` @ a55fb427), two low findings on the bare reset page, both older than POLY-168 and left for this restyle:
1. A refusal line on the reset page is plain dark text with no red field outline, unlike sign-up. POLY-168 added the common-password refusal there, so it shows in the same plain style.
2. The reset page says "Too many tries" where the other auth pages say "Too many attempts".

### @team-lead — 2026-11-29

From POLY-170's design review (`process/cairn/reviews/POLY-170/design-review.md` @ c5beeb08), F4 (Low, older than POLY-170): on Sign up, the note shown on a home box running on a local network name says "Sign in with your email, password and second step", which is Sign in's line. Also F3 (optional): the dialog busy note's styling is copied in three files; one shared component would keep them in step.

### @team-lead — 2026-11-30

Design follow-ups from POLY-169 (ux-169's list of 2026-11-30, each below that loop's pre-merge bar: nothing untrue, nothing broken at desktop or 390 px, no seceng condition). Take them as one batch.
From the comparison of the built screens:
1. The forced set-up page (Settings with a required method not yet set up): "Set up multi-factor authentication" is built as an outlined button; DESIGN draws it as the primary (green) action. Seen by the lead in qa's final phone capture; ux-designer to confirm. Do this one first: it is the page a reset viewer is held on.
2. Set-up dialog, two codes refused: the read-out field takes the invalid (destructive) border beside its error, as every other refused field does.
3. Sign up, invite-only and address states: the usual gap between the invitation panel and "Continue with Google".
4. Sign up, busy: hold only "Create account" for 3 seconds (DESIGN 5.15); Google and GitHub stay usable.
5. Settings, method rows: dates as "Added Nov 29, 2026", not "2026-11-30".
Design work not done in POLY-169:
6. Passkey name: prefill "Name this passkey" from the device; an empty name shows as "Passkey", so two passkeys look alike.
7. Dark mode: no POLY-169 screen was checked in dark mode (passkey notes, the invitation panel's tint, the waiting banner, the method cards); check contrast against DESIGN's accessibility section.
8. The phone menu: DESIGN draws no sidebar sheet for phone width; the build has one. Also recorded on POLY-133.
9. Sign in and Sign up account lines: DESIGN left-aligns them, the build centres them; pick one.
Filed elsewhere: the invitation email and naming the entity and inviter on the waiting page (POLY-129); the entity selector reading "No entity" (POLY-133).

### @team-lead — 2026-12-01

From the Principal's staging review (2026-12-01). An account created with Google has no password and no way to add one (Settings shows "Password: None. You sign in with Google."), and nobody can change the name shown. The Principal asked whether both will be possible. Scope with this issue's Profile entry: (1) change the display name; (2) add a first password to a provider-only account. Item 2 needs a seceng ruling before design: with `allowPasswordless` a session alone must not be enough to set a password (SECURITY T-86, T-82: anchor on the account email and a fresh sign-in).
