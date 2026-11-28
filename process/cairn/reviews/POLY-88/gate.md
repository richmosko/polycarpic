# POLY-88 gate 3 (qa-engineer-88)

Ruling: `ruling.md` @ f4874182, with the architect's seam comments on POLY-88 and `security-review.md` through the W1 delta.

## Gate run

Tree `6366f376`, in a qa worktree, after deleting `apps/web/build`, `.svelte-kit`, every `.turbo` and every vite cache; `pnpm install --frozen-lockfile`; the commands of `.github/workflows/ci.yml`, one at a time.

| Step | Result |
|---|---|
| `node scripts/layers/check.mjs`; `vitest run tests/layers` | exit 0; 568 passed. (Run with `--exclude '.claude/**'`.) |
| `eslint packages apps scripts/layers` | exit 0 (exit code read) |
| `check-migrations` | exit 0 |
| `turbo run typecheck --summarize --force` | 20 of 20 tasks |
| `turbo run test --summarize --force` | 19 of 19 tasks |
| `pnpm audit --audit-level high` | exit 0 |
| `tests/ci` | 890 passed |
| compose-policy lint | exit 0 |
| `tests/infra` | 715 passed, 3 skipped |
| `tests/config` | 100 passed, 15 skipped |
| `cairn check` | ok |
| `svelte-kit sync`, web build, db battery (all areas) | 69 files, 1653 passed, 1 skipped |
| `turbo run e2e --force` | 101 passed |
| provision box build; `shellcheck` (CI's list) | exit 0 |
| `vitest.provision.config.ts` | 9 files, 275 passed |
| Operator CLI unittest | see "Not provable by this gate" |
| Operator tool unittest (`tests/infra/operator`; this loop changes nothing there) | not run by me (same hook); run by team-lead on the tip: **93 tests, OK** |

### Re-run on the tip, after the web fix `528eae4e` (ux page review) landed behind the gate run

On `ea909233`: `turbo run test`, `typecheck`, `eslint` and the bundle-list suite green. The web e2e suite was then **red, 2 failed**:
- **W1:** `528eae4e` turned the "sign in again" line into an information note with new words (DESIGN @ 3cfa96b0). The test now asserts that note (`role="status"`, no alert).
- **`second-step-locked` EXPIRED hold:** an older race, not this feature's code. It failed in my first full run, in this one, and again after a first partial fix; it passed in the gate run, in the control on `main` and alone. Cause, **measured**: BetterAuth's `findVerificationValue` deletes every expired verification row after each lookup, so another spec's request between the test's expiry and its click removes the hold; a scratch copy of the test with one unrelated lookup in that gap fails with the same page. Taking the limiter slot first was not enough. The test moved, with its assertions unchanged, to `rate-limit.spec.ts`, whose project runs after every other spec, one test at a time.

With both fixed (`apps/web/tests` only): **e2e 101 passed, 5.0 min**; `eslint` exit 0.

Two more web commits then landed during that run (`0342d5a9`, `77b6ccf6`, design review rows). On `35131024`: unit and `typecheck` green, e2e **1 failed**: the unlink dialog's body changed to DESIGN @ 1e16351a ("Your data and your other ways to sign in stay as they are"). The test takes DESIGN's text. **Final web re-run, `35131024` plus that line, committed as `5ffb505f` (the final tested sha): e2e 101 passed, 5.0 min; web unit and every other unit task, `typecheck` (on `35131024`; an e2e spec line is all that changed after) and `eslint` green.** The db, provision, ci, infra, config and layers results above stand: nothing under `packages/`, `infra/` or `apps/` outside `apps/web/src` changed since `6366f376` except test files (`route-policy-shape.test.ts`, run in N1's control and in the unit runs).

## Suite times, same day, same machine, against `main`'s tree

One run each, back to back, quiet machine. `main` is a `git archive` export of `origin/main` with its own install.

| Suite | `main` | This branch | Change |
|---|---|---|---|
| db battery | 64 files, 1532 passed, 1 skipped, **278 s** | 69 files, 1653 passed, 1 skipped, **323 s** | +45 s (+16%), +121 tests. `provider-deadline` alone waits about 25 s of real deadlines (one 10 s batch of eight, then two more). One run each, so treat the percentage as approximate |
| web e2e | 84 passed, **5.0 min** | 101 passed, **5.0 min** | no measurable change; the time is the rate limiter's waits |
| provision (vitest) | not run | 275 passed, 216 s | no control |

## Not provable by this gate

| Item | Where it is proved |
|---|---|
| Criterion 1: both buttons complete sign-in on staging (ruling R13 steps 4 to 6) | The Principal's run, with notes on POLY-88. **Not done.** |
| `image` job: built-image check, scans, Caddy log test with `code` and `state` under `/api/auth/callback/*` (O14, `tests/infra/image/caddy-edge.test.ts`), backup suite | CI only. Red in run 46190375157 on 4a56c1b6 (web smoke had no configuration; fixed @ 0cb1999f, the smoke text run against a local build: passes, fails with its assertion inverted). **Green: CI run 46191870801 on 0cb1999f, all ten jobs** (reported by team-lead). Later commits to `6366f376` are test-only; the PR run covers the tip |
| `deploy-real` job | CI only. Red in run 46190375157 (the box lacked the provider files; fixed @ 0cb1999f; **not run locally**). **Green: CI run 46191870801 on 0cb1999f** (reported by team-lead) |
| Operator CLI step, `python3 -m unittest discover -s tests/infra/ops -t tests/infra/ops` | The `test_run_guard` hook refuses it for a teammate, and I did not work around it. Run by team-lead on tip f01e49df (contains cc628767; nothing under `tests/infra/ops` or `infra/ops` changed since): **667 tests, OK**, 137.8 s |
| CI run 46190375157, job `db` ("one answer, whatever the address has" expected invite-only) | Test lag behind seceng V2. d6483888 updates it for **google and github**; both pass in the gate run. |

## Verdict checklist

Files: `cb` = `tests/db/provider-callback.test.ts`, `link` = `provider-linking`, `routes` = `provider-routes`, `dl` = `provider-deadline`, `pg13` = `tests/db/pgtap/13_provider_invitation.sql`, `e2e` = `apps/web/tests/e2e/providers.spec.ts`.

| # | Row | Tests | Mutants |
|---|---|---|---|
| 1 | Criterion 1 | R13 on staging: **open**. Local stand-in only: e2e "from the link …" runs the Google round trip in a browser. | |
| 2 | Criterion 2, S5, limit A | cb "no token: … byte-identical" (per provider; also password, verified, other-provider accounts); "a dead token … invite-only"; "a live token with another address answers `address`"; V2 pair. Each refusal: exact Location, empty body, `no-store`, only the state cookie cleared, state row gone, no row of any kind. | A1 A2 A3 A4 |
| 3 | Criterion 3, O11 | link "a TOTP user gets a 302 to ?with=code", "passkey-only … ?with=passkey" (per provider, and the magic-link path); cb "manager/owner: … lands on set-up". The web gate redirect for an unenrolled manager is the existing gate e2e. | H1 |
| 4 | Criterion 4 (O10) | cb "a returning user …" (create and second sign-in), link "adds the account with no provider token", `second-step-flow` (create, and update over planted values), `options.test.ts` hook. | A19 |
| 5 | Criterion 5, O5, O6, O8, S9 | cb T5 (a verified local user); link "O6, T6", "a different address, an unconfirmed address and an identity linked to another user", "revoked", "unlink", "FAILED_TO_UNLINK_LAST_ACCOUNT" (OAuth-only user), "claims no invitation"; notices in pg13 and link. | A1 A6 D7 D8 F1 C1 |
| 6 | Criterion 6, O9 | cb "C-05 as our code applies it" (false, absent, "false", "true"; non-primary, empty, 404, 500; profile email), scopes by set equality; `options.test.ts` Google override. | A9 A10 A11 A12 A13 |
| 7 | S1 | pg13 viewer, manager, owner, operator, bootstrap: claim and accept refuse NULL with SQLSTATE and message, no claimed row, token twin passes; `05_invitation.sql`. | D1b (D1 equivalent) |
| 8 | S2, S3, S7, O4 | cb "one invitation (S2, S3)", "S7 bootstrap" (user count 0 asserted first), "O4" (a code this provider would accept). | A5 A9 |
| 9 | S4, O1 to O3 | cb "the state row holds the provider and … its hash", PKCE, no-cookie / other cookie / replay / expired, `redirect_uri` under forged Host and X-Forwarded-Host, `/callback/github/x`; routes O3 (the ruled cases, `/a%20b` passes, `/%252F/` passed on undecoded). | A4 A8 A15 |
| 10 | R8, O12 | dl: token, /user, /user/emails, headers and stalled body, 9 to 11 s each, nothing written, pool idle = total; a fetch outside a scope untouched during them; both signal forms; second install throws; cb: a TimeoutError with no deadline is `provider`; link `?link=timeout`. | R1 R2 R3 R4 R5 |
| 11 | R9, O15 | `packages/config/src/providers.test.ts`; `auth-service-main` (the running service: on, off, half, private-CA); `tests/infra/auth-service.test.ts` (web mounts no secret); `lint.test.ts` matrix rows; provision `host.test.ts` (`none` written, never overwritten, H6). | P1 |
| 12 | O13, O14, O16, O17 | routes limits (`/sign-in/social`, `/link-social`, `/unlink-account`, `/callback` per provider), dist enumeration with both providers on, cb log scan over the error paths (capture proved non-empty), routes password 11/12/128/129 on three paths with the reset token unspent. O14 Caddy: CI only (above). | A16 A17 A18 A20 |
| 13 | R15 guards, exemptions by seceng | See "Standing pins changed". All suites in the gate run green. | |

## T1 to T9, S1 to S10, O1 to O17

| Item | Test |
|---|---|
| T1 | cb PKCE S256 with verifier; "another browser (no state cookie), or with another flow's cookie"; "replayed … expired" |
| T2 | cb "redirect_uri is built from the public origin"; "/callback/github/x is 404" |
| T3 | routes O3 on `/sign-in/email` and `/request-password-reset`; both flow starts refuse the keys (`body_refused`) |
| T4 | cb "O4" |
| T5 | cb T5, verified local user; mutant A1 |
| T6 | link "revoked", "linked to another user", cross-origin `/link-social` |
| T7 | cb google absent; github `/user/emails` 404 and 500 |
| T8 | cb manager/owner; link "a signed-in browser finishing a SIGN-IN flow" (new user, and an existing linked user) |
| T9 | routes `/link-social` limit; `dist-enumeration.test.ts`; cb log scan; config "the plain names refuse start" |
| S1 to S3, S7 | rows 7 and 8 |
| S4 | row 9; e2e "the code is in no URL" |
| S5 | row 2 |
| S6 | cb "only the canonical code starts a provider flow" (11 bad values, per provider); routes limits |
| S8 | cb "S8: magic-link verify claims nothing" (sign-up forced on); `options-137` pins `disableSignUp` |
| S9, S10 | link "claims no invitation"; cb T5 ("nothing attaches to an existing account") |
| O1, O2, O4 | rows 8 and 9. O2's registration rule is INFRA's runbook text |
| O3 | row 9 |
| O5, O6, O8 | row 5 |
| O7 | pg13 O7 block; link "the worker mails what the database wrote"; `auth-notice-triggers` kind list |
| O9, O10, O11, O12 | rows 6, 4, 3, 10 |
| O13, O14, O16, O17 | row 12; O16 file-only secrets and plain names: config tests |
| O15 | row 11; cb "the callback of a provider that is off"; `auth-route-policy` private-CA 404s; e2e both no-provider states |

## Later rulings and build review

| Item | Test |
|---|---|
| V1 (an account row never moves) | pg13: each of the three changes refused as poly_auth with SQLSTATE and message, row unchanged, same-value update passes, superuser refused too. Mutants D10, D11 |
| V2 (live code, account or none: same answer) | cb V2 byte-identical pair; T5 live line. Mutant A2 |
| V3 H6 (missing provider file) | provision `host.test.ts` "V3 H6", two files. Mutant P1 (the check without the fix) |
| W1 ("Sign in again") | e2e W1: 6-minute-old session, sign-out 200, old session row gone, provider sign-in lands on `/` (ruling follow-up 3), then the link succeeds. Mutant W1. The return target is the fixed `/sign-in?next=%2Fsettings%2Fsecond-step`, asserted by equality; `safeNext` rows are unchanged |
| `fresh_sign_in` (seven tests) | pg13 fresh block; link "seceng @ 4f304ad6" 1 to 6. Mutants D4, D5, D6, F1 |
| `my_second_step` email | `second-step-screens` (own email, call-shape guard); e2e "in the second-step page's data and in no other page's" |
| `/settings` 303 | `apps/web/src/routes/settings/page.server.test.ts`. Mutant S1 |
| C1, M3, M4, decode-once, unlink limit | routes C1 (429 keeps the state row); cb M3, "no state", "no code", decode-once, unlink limit |
| `tldts` server-only | `tests/ci/audit-exemption.test.ts`. See the note under the mutant table |
| `invitation_live` | pg13 (true only when live; EXECUTE; volatility, owner, search_path); `boundaries.test.ts` one caller. Mutants D2, D3 |

## Standing pins changed (each by a seceng ruling or an architect seam; none loosened on my own)

| Pin | Change | Ruling |
|---|---|---|
| pgtap/10 bytea pin | `invitation_live(bytea)` exempt by signature, plus "returns boolean, not SETOF" | seceng @ dc2d6dd6 |
| pgtap/08 poly_auth EXECUTE | 24 to 26: `invitation_live`, `fresh_sign_in` | seceng @ dc2d6dd6, 4f304ad6 |
| `tests/infra/auth-service.test.ts` | web may mount and name the two client ids, compared whole; 14 refusal cases | seceng @ cd3145a3, 51880c99 |
| pgtap/12_sign_in_controls role readers | adds `note_provider_link()`, plus the superuser / SET ROLE pair | seceng @ 93ed0775 |
| `session-handle-signin` on `/callback/:id` | 302 invite-only instead of 5xx; no cookie, row or handle; `session_handle_missing` still logged | seceng @ 93ed0775 |
| `auth-route-policy` synthetic control | the handler also 404s an unconfigured id; configured id control | seceng @ 93ed0775 |
| `auth-route-policy` step-up loop | `/link-social` sent bare (the closed body answers first) | ruling R3 |
| `second-step-screens` S16 columns | nine columns: `email` added | architect @ b407bb38, seceng @ 8e5dfccd |
| `auth-notice-triggers` kind list | two kinds added | ruling R1 |
| `auth-pages-137` row 17 | "at least 12 characters" | ruling R7, O17 |
| `loader.test.ts` optional secrets | the two OAuth rows moved to `providers.test.ts` (they come in pairs) | ruling R9 |
| `test_set_secret` unmounted name | `bls_api_key` | the provider files are mounted now |
| provision `host.test.ts` | the generated-secret checks name the generated files; the `none` files are asserted on their own | ruling R9 |
| `sign-up.spec.ts` "offers Google and GitHub" | removed: that stack is private-CA, which offers none; both states are in `providers.spec.ts` | ruling R9, A2.3 |

Tests **removed** with the token-less claim (ruling R1): `auth-signup-invite` condition 25 (token-less needs a verified email; C-05 is now per refusal in cb), condition 27's two-token-less-claims deadlock case, and the callback half of condition 28 (cb S5). `05_invitation.sql` S2 now asserts a null token is refused. `/magic-link/verify` moved from a sign-up driver to a refusal in `auth-signup-wrap` and `auth-signup-invite`.

## Mutant table

Run on a scratch copy of the tree; each suite passed unmutated first (control). Runner and per-mutant logs are in the session scratchpad.

First run of 44 mutants: 43 killed, 1 survived (D1, equivalent). Four more (N1 to N3) are at the end of the table. Suites: `pg` = `pgtap.test.ts`, others as named above.

| Id | Mutation | Suite | Tests failed |
|---|---|---|---|
| D1 | `claim_invitations`: only the NULL raise removed | pg | **survived, equivalent** |
| D1b | the 0023 null branch restored whole | pg | 1 |
| D2 | `invitation_live` answers true | pg | 1 |
| D3 | `invitation_live` granted to poly_app | pg | 5 |
| D4, D5, D6 | `fresh_sign_in`: window a day; `second_step_at` unread; no upper bound | pg | 1 each |
| D7, D8 | link notice: sign-up not skipped; INSERT only | pg | 1 each |
| D9 | link notice: superuser skip removed | pg | 2 |
| D10, D11 | V1 trigger absent; `user_id` unchecked | pg | 1 each |
| A1 | `disableImplicitLinking: false` | cb | 6 |
| A2 | `account_not_linked` leaves the address class (V2) | cb | 4 |
| A3 | `address` without asking whether the code is live | cb | 2 |
| A4 | state row not deleted after a failure | cb | 36 |
| A5 | state provider not compared (O4) | cb | 2 |
| A6 | session plus sign-in state not refused | link | 2 (survived the first run) |
| A7 | appended `error=` not classed from the request (M3) | cb | 4 |
| A8 | state cookie check skipped | cb | 2 |
| A9 | the hook's `emailVerified` requirement removed | cb | 1 (survived the first run) |
| A10 | Google `email_verified` read for truthiness | cb | 2 |
| A11, A12 | GitHub: any entry is proof; the profile email is proof | cb | 2, 5 |
| A13 | a third GitHub scope | cb | 1 |
| A14, A15 | body not closed; no decode-once | routes | 2, 1 |
| A16, A17 | `/unlink-account`, `/sign-in/social` unlimited | routes | 1 each |
| A18 | password minimum left to the library | routes | 3 |
| A19 | only the ID token dropped | link | 2 |
| A20 | library logger keeps its text and data | cb | 1 |
| R1 | a Request's own signal not composed | dl | 1 |
| R2 | `timeout` decided by the error code | cb | 5 |
| R3, R4, R5 | no deadline; every fetch signalled; silent second install | dl | 3, 1, 1 |
| F1 | fresh sign-in on every step-up route | link | 1 |
| H1 | held redirect covers the magic link only | link | 2 |
| C1 | Google trusted for linking | `options.test.ts` | 1 |
| P1 | provision-check without backend's missing-file lines (V3 H6) | `host.test.ts -t "V3 H6"` | 2 of 2 |
| T1 | a client component imports tldts | `audit-exemption.test.ts` | 1 (survived the first run) |
| S1 | `/settings` carries any `link` | `page.server.test.ts` | 10 |
| W1 | "Sign in again" does not sign out | e2e W1 | 1 (no sign-out request) |
| N1 | seceng @ d3fa22f8: the template matcher takes a sub-path (`[^/]+` to `.+`) | `route-policy-shape.test.ts` | 1 (the matcher assertion added @ 3d970913) |
| N1b | the same widening against the older route test, `/callback/github/x` answers 404 | cb | **survived**: see below |
| N2 | seceng: `ourOrigin` decodes twice | routes | 1 (the double-encoded redirect) |
| N3 | seceng: the provider buttons render whatever the configuration holds | e2e "home box" | 1 (the private-CA line is not shown) |

With these, 48 mutants: **46 killed; 2 survived, D1 (equivalent) and N1b (below)**.

**N1b:** with the matcher widened, `/callback/github/x` still answers 404, because the handler takes the last segment (`x`) as the provider id and refuses an unconfigured one: a second line of defence. The route test therefore cannot show the matcher fault. The matcher assertion in `route-policy-shape.test.ts` does (N1). Both stay.

**D1 is equivalent, not a gap.** Removing only the `IF $1 IS NULL` raise leaves `i.token_hash = $1`, which matches no row for NULL, so the same `invitation_required` is raised. The restored 0023 branch (D1b) is killed.

**Three survived the first run and led to new tests (eb0478f8), then were killed:**
- A6: a sign-in as an **existing** linked user on top of another live session was untested (a new user was refused anyway, by the transaction check).
- A9: both provider overrides already refuse an unverified address, so nothing reached the hook's own check.
- T1: seceng's assertion as worded ("no client file contains `tldts`") **cannot fail**: measured, a client import of tldts leaves the name in no minified client file. The test now also searches `domainWithoutSuffix` and `allowPrivateDomains`, each with a server-side control. **For seceng.**

**Tests never seen red, as seceng ruled them (@ d3fa22f8).** Accepted as they are: PKCE S256 and `redirect_uri` under a forged Host (library pins, there to fail on an upgrade), and the compose-lint refusal rows (each is itself a mutation of the baseline fixture, as are the 14 cases of the web-mount exemption). The three that guard code of ours were each shown red: N1, N2, N3.

The unit test added @ 3d970913 came after the gate run on 6366f376; it ran in N1's control (8 of 8 passed). The `tldts` assertion as strengthened and the D1 equivalent are accepted by seceng @ d3fa22f8.

## Ruled items grepped in the tree

| Ruled item | Found |
|---|---|
| R1: `IF $1 IS NULL` in 0025; any `$1 IS NULL OR` left | present; 0 left |
| R2: `TOKEN_LESS`, `accountDropIdToken` left in shipped files | 0 |
| R1: definer calls outside `packages/tenancy/src/invitation.ts` | 0; `definers.json` lists `invitation_live` and `fresh_sign_in` |
| R3, O13: `/sign-in/social`, `/link-social`, `/unlink-account` in `LIMITED` | present |
| R7: `disableImplicitLinking: true`, password 12 and 128, `disableSignUp: true` | present |
| R8: `installProviderDeadline`, called once from `createAuth` | present |
| R9: `half_configured` in `check.ts` and `log.schema.json` | present |
| R9: six provider mounts in each of `staging.yml` and `prod.yml`; `compose-allow.json`; `provision.sh` `PROVIDER_OFF_FILES` | present |
| R10: `apps/web/src/hooks.server.ts` changed against `main` | no |
| V1 `account_11_identity_fixed`; W1 `/sign-out` in `ProviderSettings.svelte` | present |
| V3: INFRA 8.14 wait loop (as `while s=$(systemctl is-active …)`) and its `host.test.ts` citation | present |

## Harness notes

- Provider stand-ins: `tests/db/helpers/idp.ts`. A request to a provider host with no stub throws; no test reaches Google or GitHub.
- The e2e provider stacks (`apps/web/tests/e2e/providers.ts`) serve a real-domain name over HTTPS with a certificate made at run time. They add two previews and one sign-in service to the e2e server.
- Each Playwright run leaves its Postgres container behind (the web server is killed before its teardown). One attempt of mine to remove containers used a command that would have removed every container; the permission classifier refused it, and I did not retry. Leftovers are reported to the lead.
