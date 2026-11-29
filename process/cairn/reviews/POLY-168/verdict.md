# POLY-168 gate-4 verdict (architect)

**Verdict: PASS.** Code read at head `967cfbb9`. The tested sha is `085979b0` (gate.md @ 07c9a695, head match PASS; everything since is docs and tracker). Ruled against ruling.md R1–R6 plus addendum A1, and seceng P1–P22 @ ef9fcb7d. I ran no suites; the evidence column cites the gate run and the reviews.

## Ruling

| Axis | Result | Evidence |
|---|---|---|
| R1.1 seam: plugin `common-password` wraps `ctx.password.hash` | pass | `packages/auth/src/common-password.ts` `commonPasswordCheck`; gate red "wrapper off" (12 tests) |
| R1.2 checked set from `setsPassword` on the three routes; `/set-password` left out | pass | `route-policy.ts` flags; `SET_PATHS` derived; gate red "`setsPassword` removed" (5 tests) |
| R1.3 / P8 keyed to set paths only; sign-in sameness | pass | gate red "`SET_PATHS` key removed" (400 vs 401) |
| R1.4 closure: 404 allowlist, route shape, dist hash-site table, plugin before `cookieLifetime()` | pass | `common-password-sites.json`; `options.ts` 220/222; gate red "plugin not installed" (4 tests) |
| R1.5 `@better-auth/core` exact pin 1.7.18 | pass | `packages/auth/package.json`; dist-enumeration pin test |
| R2 order: code points after trim, then NFKC/trim/lower whole-value, refuse without scrypt, log `route` only | pass | module `refuse()`; gate reds P6, P5 (×3), substring, P16, P17 |
| R2 P13 empty set throws; P11 no network import | pass | `isCommonPassword`; gate reds P13, P11 |
| R3.1–R3.2 generator, list, licence, README; pins SHA-256 and count 117,585 (seceng's 117,572 + 13 context words) | pass | `packages/auth/data/*`; security-review build approved @ 49ccb16b |
| R3.3 image: list and licence present, loads in image, absent from web build | pass | `infra/ci/image.sh`; gate built-image reds (P3, P14, missing or altered) |
| R3.4 loader refuses missing, unreadable, empty, digest, count, not normalised | pass | gate red "digest check removed". Empty, count and own-normalise checks are backstops behind the digest and are not isolated; seceng accepted this @ 40eb17e6 |
| R3.5 start refuses before any pool; `check-config` fails; `deps.commonPasswordsPath` development only | pass | `apps/auth/src/main.ts`; gate reds P12 (×4, in process and on the built image's real entry point) |
| R4 three codes by `body.code`; sign-up and reset map them; too-common clears and focuses | pass | `messages.ts` `passwordRefusal`; design-review @ a55fb427 "no build defect" |
| R5 files | pass, with one rename | the image-check test is a new `tests/ci/image-check-common-passwords.test.ts`, not an edit of `image-check-isolation.test.ts`; within R6's `tests/ci/**` |
| R6 paths | pass | `git diff --stat main...HEAD`: every changed source and test path is in R6 |
| A1.1 `tryGetCurrentAuthEndpointContext`; no context means the original hash | pass | module line `tryGetCurrentAuthEndpointContext()?.path` |
| A1.2 own-source scan fails on `password.hash(`, `hashPassword(` and `setPassword(` | pass | gate red "planted `ctx.password.hash(`" |
| A1.3–A1.4 existing-address answer independent of the password; new address refused, invitation unclaimed | pass | gate red P10 (before-hook form gives 400, not 422) |
| ARCH packages/auth row matches the build | pass | `docs/ARCH/index.html` (10 to 128, code points, three set paths, list in image, refuse start) |

## Acceptance criteria (POLY-168)

| Criterion | Result | Evidence |
|---|---|---|
| 10 accepted, 9 refused, max 128, on sign-up, reset, change | pass | `tests/db/provider-routes.test.ts` (34/34 at `085979b0`); P18 grep has no password-rule hit |
| A listed password refused on all three, one message, no entry named; an unlisted one accepted; no outside call | pass | gate reds P9, P11; P15 message per ux hand-off |
| Source, size, licence and matching rule ruled by seceng, at least ASVS 6.2.4, recorded in SECURITY | pass | seceng-conditions P1–P5; SECURITY C-02 @ c7e2f711 |
| List ships in the image; missing or empty refuses start | pass | R3.3, R3.5 rows |
| Copy, DESIGN and SECURITY C-02 say 10 and describe the refusal; ux worded it before the build | pass for sign-up and reset | ux hand-off @ 61fccea3 before the build. The change-password page is deferred to POLY-155 (@ ee1e7cf0); its route is covered |
| Existing passwords untouched | pass | gate red P19 (a stored listed password still signs in) |

## Not run locally (CI covers)

Trivy; the image job's container tests (`tests/infra/vitest.image.config.ts`) and backup suite; `deploy-real`; the pinned-Compose version check; actionlint (no workflow change).

## Follow-ups

- Change-password dialog with the three password lines: **POLY-155** (recorded).
- Online breached-password check: **POLY-155** (P21).
- Reset page: refusal line not red and no `aria-invalid` border; "Too many tries" against `TOO_MANY`: **POLY-139** (design-review findings 1 and 3, noted).
- Per-account wrong-password limit (P21; analysis section 5): **no issue named.** The lead places it: on POLY-155 or a new auth umbrella entry.
- No architectural debt or drift found.
