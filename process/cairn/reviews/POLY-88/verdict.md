# POLY-88 verdict (gate 4), architect-88, 2026-11-28

**Pass, with criterion 1 open for the Principal.** The verdict is measured against:
- the ruling, `ruling.md` @ f4874182;
- the seam comments on POLY-88.md: 472cc101, 51e7c844, 8ecadcf9, b407bb38, 129c2cfe, 5687b7d6, 7cfb31c5, ff5820e8, a45d5f75;
- seceng's `security-review.md`, through d3fa22f8;
- qa's `gate.md` @ 5ffb505f.

The code was read at c55ba249 and cbda18b9, and the web at 0bb6b18c and later.

| Axis | Result | Evidence | sha |
|---|---|---|---|
| Criterion 1: both buttons sign in on staging | **open: the Principal** (INFRA §8.14, R13 with step 3 as corrected) | Only the e2e Google round trip, against a local stand-in, has run | — |
| Criterion 2 (S5, limit A, V2) | pass | gate rows 2 and 8; mutants A1 to A5, A7 | 5ffb505f |
| Criterion 3 (O11) | pass | gate row 3; H1 | 5ffb505f |
| Criterion 4, re-worded: no provider token persisted (O10) | pass | gate row 4; A19 | 5ffb505f |
| Criterion 5 (O5, O6, O8, S9, V1, `fresh_sign_in`, W1) | pass | gate row 5; A1, A6, D4 to D11, F1, W1 | 5ffb505f |
| Criterion 6 (O9) | pass | gate row 6; A9 to A13 | 5ffb505f |
| Token conditions S1 to S10 | pass | gate rows 7 to 9; D1b kills the restored 0023 branch; D1 is equivalent (seceng accepts) | 5ffb505f |
| OAuth conditions O1 to O17, T1 to T9 | pass | gate rows 9 to 12 and its T table. O14's Caddy log test ran in CI's `image` job | 5ffb505f; CI 46191870801 |
| Seam acceptances after the ruling | pass, each with a test | the gate's "Later rulings and build review" table:<br>• /settings 303 (S1)<br>• C1 and M3<br>• decode-once (N2)<br>• `my_second_step` email<br>• `fresh_sign_in`<br>• the unlink limit | 5ffb505f |
| Design review | passed, no open defect; row 3 is follow-up 3 (POLY-M2) | `design-review.md` | d8f6df29 |
| Security build and web reviews | met | V1 to V3 fixed @ cbda18b9; W1 met @ d193eb22 (seceng e91bd480) | cbda18b9, d193eb22 |
| Never-red tests (seceng @ d3fa22f8) | shown red: N1, N2, N3 | N1b survives, and correctly: with the matcher widened, the handler still refuses an unconfigured last segment. The matcher's own assertion catches N1 | 5ffb505f |
| Mutants | 48: 46 killed, 2 survived (D1 equivalent; N1b covered by a second line) | gate mutant table | 5ffb505f |
| Standing pins | every change cites a seceng ruling or an architect seam; none loosened unruled | gate "Standing pins changed" | 5ffb505f |
| Architectural drift | none (detail below) | the gate's grep table; code read | cbda18b9 |
| Departures from the ruling's text, each recorded | V2; C1; /settings 303; the landing on / | V2: a live code with an unlinked account answers `address` (seceng build review). C1: a 429 or 404 on the callback passes through. /settings: the 303 route (472cc101). The landing on /: a45d5f75 | — |
| Docs | ARCH 1.33.1; PRD 1.5.2 and 1.5.3; INFRA §8.14; DESIGN 5.15 | ARCH @ 51fb9628, PRD @ 09d5fc58 and 080d02fa, INFRA @ cbda18b9, DESIGN @ 5a42d3cd | as listed |
| CI | green on all ten jobs, `image` and `deploy-real` included | run 46191870801 on 0cb1999f. Later commits are tests, docs and web copy fixes (0342d5a9, 77b6ccf6), covered by the gate's web re-run on the tip. The PR's own run covers the final tip | 0cb1999f |
| Operator unittests | 667 OK (tests/infra/ops), 93 OK (tests/infra/operator) | run by the lead on the tip | tip |
| Suite time against `main` | db battery +45 s (+16%), 278 s to 323 s, +121 tests, one run each. About 25 s of that is real 10 s deadlines in `provider-deadline`. e2e flat at 5.0 min | gate "Suite times" | 5ffb505f |

**What is mounted where (R9).** There are four secret names and six files:
- auth mounts `oauth_google_client_id`, `oauth_google_secret`, `oauth_github_client_id` and `oauth_github_secret`;
- web mounts the two `_client_id` names only;
- so each client id exists in both auth's and web's directory, and `set-secret` writes both.

**What "no drift" rests on:**
- `apps/web/src/hooks.server.ts` is unchanged.
- The definer calls stay in `invitation.ts`.
- The build kept to the R10 split.
- The deadline wrapper is installed once.
- `TOKEN_LESS` and `accountDropIdToken` are gone.

**Notes, not blocking:**
- `app.invitation_live` answers true for a bootstrap invitation on an instance that already has users, so that case shows the invited-address page. Only the operator holds such a code.
- Background JPEGs of about 3 MB were added to `apps/web/src/lib/auth/assets` for the auth pages (DESIGN's choice). This is not a ruled item.
- qa measured an e2e race outside this feature: BetterAuth's `findVerificationValue` deletes every expired verification row on each lookup, so specs running in parallel can remove each other's expired holds. The test was moved to the serial project.

**Follow-ups for the lead to file:**
1. POLY-1.0, before POLY-164: the deploy refuses, without quarantining it, a candidate that mounts a missing secret file. This is the ruling's follow-up 1.
2. POLY-129: check the code and show the names before the account step. This is already a condition there.
3. POLY-M2: keep `next` through a provider sign-in, the Settings "Sign in again" included.
4. A test-infrastructure item, in the milestone of the next e2e work: BetterAuth's sweep of expired verification rows makes expiry tests order-dependent. Any new expiry spec runs in the serial project, or the sweep is stubbed in e2e.
