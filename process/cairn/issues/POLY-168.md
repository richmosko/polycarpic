---
id: POLY-168
title: Password minimum 10 and common list
status: in-progress
milestone: POLY-M1
parent: null
blocked_by: []
assignee: backend-lead
labels: [auth, security]
priority: null
pr: null
created: 2026-11-28
updated: 2026-11-29
---

The Principal's decision of 2026-11-29 (`process/DECISIONS.md`): the password minimum drops from 12 to 10, and every password set is checked on the box against a bundled list of common passwords. Source: seceng's analysis, `process/cairn/reviews/POLY-88/password-length-analysis.md`. The online breached-password check is out of scope here (noted on POLY-155).

## Acceptance criteria

- [ ] Sign-up, reset and change accept a 10-character password and refuse a 9-character one; the maximum stays 128.
- [ ] Sign-up, reset and change refuse a password on the bundled list, with one clear message that does not say which list entry matched; a password not on the list is accepted. The check runs on the box with no outside call.
- [ ] The list's source, size, licence and matching rule (case, surrounding spaces) are ruled by seceng before the build, cover at least OWASP ASVS 6.2.4 (top 3,000 that meet the length rule), and are recorded in SECURITY.
- [ ] The list ships in the release image and a missing or empty list refuses start rather than passing every password.
- [ ] Page copy (sign-up, reset, change), DESIGN and SECURITY C-02 say 10 and describe the refusal; ux-designer words the refusal before the build.
- [ ] Existing passwords are untouched: nobody is forced to change one.

## Comments

### @team-lead — 2026-11-29

Feature started. Branch: `feature/poly-168-password-min-10-common-list`. The Principal authorized driving it to completion (2026-11-29).

### @team-lead — 2026-11-29

Scope call (team-lead, under the Principal's grant for this loop): ux-168 found the Settings "Change password" dialog is not built. This loop does not build it. The 10-character rule and the list check still apply to the change path on the server and are tested there; the dialog, with ux-168's ready strings (DESIGN 5.15, `settings.html#change-password`), goes to POLY-155. Criterion 5's "change" page copy is deferred to POLY-155 for that reason.
