# POLY-134: red run (qa-engineer)

A row is recorded red only when its red was reproduced on the builder's red sha. Each plant is restored and the restore checked
(`git status` clean on the product file, test green again). Commands run from the worktree root; db files use
`npx vitest run -c tests/db/vitest.config.ts <file>`, web unit tests run from `apps/web`.

## B3: forged post to the revoke action (qa-engineer)

Test: `tests/db/web-server.test.ts`, describe "POLY-134 B3". Two sessions for one user (the acting one with a fresh Confirm it's you,
which the revoke asks for), POST `/settings/sessions?/revoke` with the other session's id.

| Case | Expected | Asserted in |
|---|---|---|
| foreign, missing, `null` and http-scheme Origin | 403 `Cross-site POST form submissions are forbidden` | response, then `SELECT count(*) FROM public.session` is 1 for both ids |
| our Origin (positive) | 200, body `"type":"success"` | the other id's count is 0, the acting id's is 1 |

Plant: `csrf: { trustedOrigins: ['*'] }` in the Kit options of `apps/web/vite.config.ts`, rebuilt (`pnpm --filter @poly/web build`).
Red: `foreign: expected [200, '{"type":"success",...revoked...}'] to equal [403, 'Cross-site POST form submissions are forbidden']`:
the forged post revoked the session. Restored (`git checkout`), rebuilt, green.

## B8: four planted faults from POLY-174 (qa-engineer)

| Test | Plant | Result | Test change |
|---|---|---|---|
| held press, `apps/web/src/lib/notifications/offer.test.ts` | `claimIntent` returns the held intent for an owner offer (accepted on arrival) | red: "never accepts an owner offer", `expected 'accept' to be null` | none |
| same | `claimIntent` does not clear what is held | red, 3 tests: fires once, owner offer, dropped with no row | none |
| same | `onNavigation` drops only on `popstate` | red: "dropped by any other navigation" | none |
| same | `holdOnClick` ignores ctrl, shift, alt | red: "held only by a plain click" | none |
| O6 corpus, `packages/auth/src/client-ip-corpus.test.ts` | `clientAddressKey` reads the rightmost entry | red, 3 corpus rows: `198.18.0.1, 203.0.113.77`, `203.0.113.77,198.18.0.1`, `garbage, 203.0.113.77` | none |
| C5.3, `apps/web/tests/e2e/offers.spec.ts:312` | `ConfirmDialog.svelte` calls `apply(false)` on mount when `returned` | red on the `writes` assertion, line 320 (`nothing is sent on arrival`: a PATCH 403 recorded). The first plant was red only on the dialog assertion, so the test was changed: `networkidle`, then `writes`, then the dialog. Original passes after restore | reorder of the assertions in the test |
| SC 7.14 token-prefix, `tests/db/offers-api.test.ts` | lookup route answers `404 invalid` on a non-canonical 43-character token | **old test stayed green** (no such case); new test red: `a live token with a non-canonical last character: code 'invalid' vs 'not_found'` | two dead cases added: a live token with its last character moved +4 (canonical, another token) and +1 (non-canonical) |

Every product file was restored by `git checkout` after its plant; `git status` was clean before the next. The C5.3 original passed again after restore.

## Build-now rows (builders' red commits, reproduced by qa-engineer)

Each reproduced by detaching this worktree at the red sha and running the command shown; green is the builder's commit.

| B | Red sha | Command | Red (count, failing assertion) | Green sha |
|---|---|---|---|---|
| B1 | e7c9b64b | `pnpm exec vitest run tests/layers/lint.test.ts` | 10 of 373 fail, one per fail fixture in `24-svelte-html` (assign innerHTML, computed innerHTML, outerHTML, `bind:innerHTML`, createContextualFragment, document.write, writeln, insertAdjacentHTML, setHTMLUnsafe, innerHTML under a disable comment): `expected rule no-restricted-syntax: expected [] to include 'no-restricted-syntax'` | a1e4f9fa |
| B7 | e7c9b64b | `pnpm --filter @poly/mail exec vitest run` | 4 of 54: `1.2.3.4`, `10.0.0.1`, the U+3002 quad, `Host 192.168.0.1 now`: `expected '1.2.3.4 invited you to Family Trust…' not to match /\d{1,3}([.。…` (the kept names `Fund 2.0`, `v1.2.3`, `Trust 2024.1` pass) | a1e4f9fa |
| B5 | c093abf2 | `pnpm --filter @poly/db exec vitest run src/migrations-check.test.ts` | 18 of 69 fail, all "B5: …": 11 refused forms (concatenation, format, variable, USING, INTO, two literals across a line, E-prefix, dollar-quoted, lower case, plain SQL, no closing semicolon) `expected [] to include 'dynamic-execute'`; pin exactness (0019 only, 6 one-character variants) | ea4b983d |
| B5 E1 | none (test and fix share ccbaf947) | `migrations-check.test.ts` from ccbaf947 against `migrations-check.ts` from ea4b983d | 1 of 72: `B5 E1: the pinned statement twice in 0019 is refused, once [red if: the pin exempts every copy]`: `expected [] to have a length of 1 but got +0` | ccbaf947 |
| B5 E2 | plants on ccbaf947's source | same file | compare made case-insensitive: 2 red (`a case change`, `B5 E2: the pinned text in another case is refused [red if: the pin compare ignores case]`). `pg_catalog.` stripped from both sides of the compare: 1 red (`no schema on the call`). Both restored, 72 pass | ccbaf947 |
| B5 V1 (verdict) | 852cf08a | same command | 4 of 80 fail: `V1: a variable named function`, `…named procedure`, `function in a concatenation`, `FUNCTION in upper case, no name` `is refused as dynamic-execute [red if: the trigger exemption needs no name and (]`: `expected [] to include 'dynamic-execute'`; the 4 trigger-form passes already green | 57d7db80 |
| B6 C1 (seceng) | 0c8d8fd0, reproduced a second time in this turn's gate | `tests/ci/check-bidi.test.ts` | 7 of 39 (see the Notes) | 3c0adabc |
| B2 | 39fd977f (the cases pass on real code, as the builder said) | `cd apps/web && npx vitest run src/hooks.server.test.ts` | plant 1, cookie echoed (`?? 'expanded'`): 2 red, `expected '<html data-sidebar="false">' to be '<html data-sidebar="collapsed">'` and `true: expected '<html data-sidebar="true">' to be '<html data-sidebar="expanded">'`. Plant 2, `%poly.sidebar%` replace dropped: 3 red, incl. `false: expected '<html data-sidebar="%poly.sidebar%">' not to contain '%poly.'`. Both restored | n/a (test only) |
| B10 | 39fd977f | `cd apps/web && npx vitest run src/lib/shell` | 2 of 52, `sidebar-state.test.ts` and `theme.test.ts` "on https adds Secure and nothing else [red if: Secure is dropped]": `expected [ Array(1) ] to deeply equal [ Array(1) ]` | 71b0ec88 |
| B6 | 353c5a6b | `pnpm exec vitest run -c tests/ci/vitest.config.ts tests/ci/check-bidi.test.ts` | 28 of 28 fail, one per refused character, kept character and path:line case: the script does not exist (`infra/ci/check-bidi.mjs does not exist`, `expected [] to have a length of 1 but got +0`). Job red on the tree before the rewrite, reproduced: eb123845's `infra/ci/check-bidi.mjs` run on 353c5a6b exits 1 and names `arch-review.md:40` (4), `security-review.md:81`, `:82` (4 each), `:101` (1), and the script's own class at `check-bidi.mjs:9` (4, fixed in 13f235ed) | eb123845, 13f235ed |

Notes. B6's red is the missing script, then (eb123845's script on 353c5a6b's tree) the review files and the script's own class. B6's later cases: seceng C1 (a NUL byte exempts a file) red on 0c8d8fd0, 7 of 39 (`a.ts`, `a.svelte`, `db/a.sql`, `a.md`, `a.yml`, `a.sh`, `LICENSE` `[red if: a NUL exempts a source or text file]`), green 3c0adabc; upper-case extensions red on e4cf4add, 4 of 43, green dcca7b5c. The ruling's "plain directory rather than a temp repo" and "UTF-8 file skipped" cases are for the verdict to read in the test.

