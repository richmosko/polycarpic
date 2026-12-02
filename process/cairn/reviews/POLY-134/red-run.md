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
| C5.3, `apps/web/tests/e2e/offers.spec.ts:312` | `ConfirmDialog.svelte` calls `apply(false)` on mount when `returned` | red at line 318: no dialog named "Lower Kim Keep to viewer?" (the applied press, its step-up expired, replaced it with the check step) | none; the red is the dialog assertion, the `writes` assertion after it was not reached |
| SC 7.14 token-prefix, `tests/db/offers-api.test.ts` | lookup route answers `404 invalid` on a non-canonical 43-character token | **old test stayed green** (no such case); new test red: `a live token with a non-canonical last character: code 'invalid' vs 'not_found'` | two dead cases added: a live token with its last character moved +4 (canonical, another token) and +1 (non-canonical) |

Every product file was restored by `git checkout` after its plant; `git status` was clean before the next. The C5.3 original passed again after restore.

## Build-now rows (builders' red commits, reproduced by qa-engineer)

_pending: B1, B2, B5, B6, B7, B10_
