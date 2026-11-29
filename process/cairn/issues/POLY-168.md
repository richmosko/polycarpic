---
id: POLY-168
title: Password minimum 10 and common list
status: done
milestone: POLY-M1
parent: null
blocked_by: []
assignee: backend-lead
labels: [auth, security]
priority: null
pr: https://github.com/richmosko/polycarpic/pull/168
created: 2026-11-28
updated: 2026-11-29
---

The Principal's decision of 2026-11-29 (`process/DECISIONS.md`): the password minimum drops from 12 to 10, and every password set is checked on the box against a bundled list of common passwords. Source: seceng's analysis, `process/cairn/reviews/POLY-88/password-length-analysis.md`. The online breached-password check is out of scope here (noted on POLY-155).

## Acceptance criteria

- [x] Sign-up, reset and change accept a 10-character password and refuse a 9-character one; the maximum stays 128. — tests/db/provider-routes.test.ts: "/sign-up/email: 9 and 129 are refused with no user and the invitation unclaimed; 10 and 128 sign up"; "/reset-password" and "/change-password": "9 and 129 are refused with nothing written; then 10 is accepted" and "128 is accepted"
- [x] Sign-up, reset and change refuse a password on the bundled list, with one clear message that does not say which list entry matched; a password not on the list is accepted. The check runs on the box with no outside call. — tests/db/provider-routes.test.ts: "<path>: a listed password in any case, with surrounding spaces or full-width, is 400 PASSWORD_TOO_COMMON with nothing written; then an unlisted 10-character password is accepted"; packages/auth/src/common-password.test.ts: "imports only node:fs, node:crypto, node:url, better-auth and @better-auth/core; no fetch, no dynamic import; no haveIBeenPwned"
- [x] The list's source, size, licence and matching rule (case, surrounding spaces) are ruled by seceng before the build, cover at least OWASP ASVS 6.2.4 (top 3,000 that meet the length rule), and are recorded in SECURITY. — packages/auth/src/common-password.test.ts: "P1-P4: the bundled list and what travels with it" and "P5: one matching rule"; ruled in reviews/POLY-168/seceng-conditions.md; recorded in SECURITY C-02
- [x] The list ships in the release image and a missing or empty list refuses start rather than passing every password. — apps/auth/src/common-password-start.test.ts: "P12: a bad list refuses start, before any pool or listener"; tests/ci/image-check-common-passwords.test.ts: "image.sh check covers the common-password list"; real image in reviews/POLY-168/gate.md
- [x] Page copy (sign-up, reset, change), DESIGN and SECURITY C-02 say 10 and describe the refusal; ux-designer words the refusal before the build. — apps/web/src/auth-pages-137.test.ts: "row 17, POLY-168 R4: messages.ts holds the password lines of DESIGN 5.15 character for character, and passwordRefusal picks one by code only"; apps/web/tests/e2e/providers.spec.ts: the POLY-168 sign-up and reset cases. The "change" page copy is deferred to POLY-155 (dialog not built)
- [x] Existing passwords are untouched: nobody is forced to change one. — tests/db/provider-routes.test.ts: "P19: an account whose stored password is on the list still signs in"; "an existing password shorter than 10 still signs in"

## Comments

### @team-lead — 2026-11-29

Feature started. Branch: `feature/poly-168-password-min-10-common-list`. The Principal authorized driving it to completion (2026-11-29).

### @team-lead — 2026-11-29

Scope call (team-lead, under the Principal's grant for this loop): ux-168 found the Settings "Change password" dialog is not built. This loop does not build it. The 10-character rule and the list check still apply to the change path on the server and are tested there; the dialog, with ux-168's ready strings (DESIGN 5.15, `settings.html#change-password`), goes to POLY-155. Criterion 5's "change" page copy is deferred to POLY-155 for that reason.

### @team-lead — 2026-11-29

PR opened: https://github.com/richmosko/polycarpic/pull/168. Gates: ruling ecc85d89 + A1 b0ae19c7; tests red c0563700; build 86bb2707, gate green 07c9a695 (tested 085979b0); verdict PASS 052b96d4. Finish gate: the cairn Python suite's known parallel flake (2 tests in test_otel_receiver_watchdog_attribution.py) failed again and passed serially (2017 OK); nothing under scripts/cairn changed here (POLY-143).

### @team-lead — 2026-11-29

CI run 46304634033 on 75b635c5 was red in two jobs. (1) deploy-real B4: the test helper started a second createAuth process inside the 192 MiB auth container and was OOM-killed once the list was loaded (measured by backend-168; the service itself survived). Fixed after the gate in the test only, 88f655e4: the helper hashes with the library's hashPassword. Nothing but that test file changed since the gated sha 085979b0; only CI can prove B4. (2) db: one port-collision flake in an unchanged file, noted on POLY-143. The measurements also showed a weakness that predates this loop: four simultaneous hashes kill the auth container at staging's limit. seceng ruled the merge may proceed (security-review.md, "Auth memory headroom", 6d1699b9) on the condition that POLY-170 lands before any production deploy.

### @team-lead — 2026-11-29

Validate passed; merging via PR #168. CI green on 2f801d18 (run 46307676610, 11m47s). Closing.
