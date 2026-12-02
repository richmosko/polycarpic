# POLY-177 / POLY-178: build gate (qa-engineer, POLY-177e)

Tip gated: `9ab58c7a` (tests) on top of builders' `5c54a4a0` (0032) and `ac9e485e` (frontend). Local, one container suite at a time.

| Check | Command | Result |
|---|---|---|
| Types | `pnpm exec turbo run typecheck` | 20/20 (a cast of mine in `mail.test.ts` failed it once; fixed `fa3d668e`) |
| Unit | `pnpm exec turbo run test` | 19/19 tasks |
| Layers | `pnpm exec vitest run tests/layers` | 586 passed, 9 files |
| CI config | `pnpm exec vitest run -c tests/ci/vitest.config.ts` | 978 passed, 30 files |
| DB battery (0032 included, every file) | `pnpm exec vitest run -c tests/db/vitest.config.ts` | 76 of 77 files green on `af201a58`; the one failure was my catalog pin (`proconfig` text form), fixed `9ab58c7a`; `tests/db/offers.test.ts` 82/82 after. CI run 46802904931 (db job) was red for the same pin. |
| Bidi | `node infra/ci/check-bidi.mjs` | clean |
| e2e chromium 1/2 | `playwright test --project=chromium --shard=1/2` (apps/web) | 120 passed, 6.8 min |
| e2e chromium 2/2 | `--project=chromium --shard=2/2` | 93 passed, 2.2 min |
| e2e rate-limit | `--project=rate-limit --no-deps` | 3 passed, 30 s |

e2e legs against `main`: no local baseline for main was run; CI's longest step before this loop was about 433 to 470 s of the 600 s cap. Locally leg 1 is 408 s with this loop's new cases; leg 2 is 134 s. The new browser cases added about 15 tests, each 0.6 to 30 s (the providers and passkey-offer ones, ~28 s with their page loads, are in leg 1 and leg 2 respectively by file order); none is a new spec file. The lead's CI dispatch gives the real leg times: read them there.

Stale pins changed as was/now (each with its reason in the commit): `banner.test.ts`, `waiting.test.ts` x2, `offer-page.test.ts` (R2's removed role-offer branches); `shell.spec.ts` "Shortcuts" label and the first-link colour (the first link is the current item, which now has its own colour); `shell-cues.spec.ts` V7 (Theme is a segmented control, selection is the segment's fill, no check icon).

Not tested by design: 177-8 (verdict greps: `email_not_verified` absent from `apps/web/src`; no `offer-waiting` kind; no `mine?.waiting` line; `holdRaised` only on the raised path), 177-9 and 178-6 (shots).

## Re-gate @ 7c61b7b5 + tests

offers, entities and passkey-offer specs 38 passed (56 s); typecheck 20/20; eslint on apps/web clean. `check-bidi` fails on process/cairn/reviews/POLY-177/verdict.md:58 (literal U+202A, U+202E, U+2066, U+2069: architect-177 to write them as text).
