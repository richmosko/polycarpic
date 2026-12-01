---
id: POLY-122
title: Sign in with Apple
status: backlog
milestone: POLY-1.3
parent: null
blocked_by: []
assignee: backend-lead
paths: [packages/auth/**]
labels: [auth, post-ga-candidate]
priority: null
pr: null
created: 2026-11-08
updated: 2026-11-30
---

Deferred to the native iOS milestone (Principal, 2026-11-08); web v1 ships Google and GitHub. Held in POLY-1.3 Native App Prep (Principal, 2026-11-09). Blocked by the native iOS work, which is not yet filed, so blocked_by stays empty until it is. Known requirements are listed below.

## Acceptance criteria

- [ ] Apple Developer Program (paid) enrolment; the Services ID, Sign in with Apple key and team id held as operator secrets.
- [ ] Works only on a real public domain; disabled in .local mode like the other providers.
- [ ] Private-relay email: our sending domain registered with Apple's relay so mail reaches relay addresses.
- [ ] Hide My Email vs the C-05 invite-match rule: a relay address never matches an invitation, so linking happens while signed in; SecEng rules on the flow.
- [ ] C-05 Apple conditions (SECURITY v1.4 A-37): the ID token's `email_verified` is accepted as boolean `true` or the string `"true"`; a Hide My Email relay address matches no invitation and links only through an existing session; before this ships, the invite-acceptance flow for an invitee who hides their email is settled and Apple is added to C-05's tests.
- [ ] Name and email arrive only on the first sign-in and are stored at that callback.
- [ ] Apple tokens are revoked on account deletion.
- [ ] ARCH §2.2 / §7.8 / A-27, PRD and DESIGN sign-in wording updated.

## Comments

### @team-lead — 2026-11-11

From the POLY-86 loop (seceng S8; ruling follow-up 7): `/sign-in/social` with an `idToken` body is refused with 400 because it skips state and PKCE. Native sign-in reopens it under its own security review.

### @team-lead — 2026-11-30

From POLY-129's architecture re-check (2026-12-01): the entity name pattern in `apps/web/openapi/openapi.json` uses `\p{Cc}` and `\u` escapes, which need ECMAScript's `u` flag; JSON Schema does not promise it, so a native-client generator may reject or misread the pattern. The server is unaffected.
