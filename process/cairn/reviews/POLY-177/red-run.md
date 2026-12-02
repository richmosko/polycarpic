# POLY-177 / POLY-178: each test shown red (qa-engineer, POLY-177e)

Base for every red: `8b1802b0` (the ruling's last commit; no builder code), with qa's test files overlaid in a throwaway worktree (removed). Test shas: `f6713307` (thin slice), `d7b625e8` (0032), `87c66a31` (rest). "Mut." = shown red by mutating the built code, base had no such state.

| Row | Test | Command (from the repo root unless noted) | Failing assertion at base |
|---|---|---|---|
| 177-1 | entities.spec "create: the five types" | `playwright test --project=chromium tests/e2e/entities.spec.ts -g "create: the five types"` (apps/web) | `getByText('Each entity keeps its own books. You can share it with others once it exists.', exact)` count 0, expected 1 |
| 177-2 | nav.test.ts pageTitle x5 | `vitest run src/lib/shell/nav.test.ts` (apps/web) | `TypeError: pageTitle is not a function` (all five) |
| 177-3 | offers.spec "owner offers a viewer the manager role" | `playwright test … tests/e2e/offers.spec.ts -g "Offer"` | line width 159.5 px, expected ≥ 184.8 (60 % of the row) |
| 177-4 | passkey-offer.spec "several accepted" | `playwright test … tests/e2e/passkey-offer.spec.ts -g "several accepted"` | centre x of {"x":16,"width":400}: expected ≤ 8 from 640, received 424 |
| 177-5 | providers.spec "provider sign-in-again dialog" | Mut.: `{#if hasPasskey}` → `{#if true}` in ConfirmItsYou.svelte | "no passkey, no link": expected count 0, received 1 (the link-never-shown half is the positive assertion after the passkey row) |
| 177-6 | mail.test.ts (3 tests), jobs.test.ts (9), tests/db pins | `vitest run packages/mail apps/worker --exclude '.claude/**'` | `Your polycarpic sign-in link` not to match `/polycarpic/`; `'Your polycarpic sign-in link'` to be `'Your Polycarpic sign-in link'` |
| 177-7 | tests/db/offers.test.ts "POLY-177 0032" x5 | `vitest run -c tests/db/vitest.config.ts tests/db/offers.test.ts -t POLY-177` | kinds `['joined',…]` expected `['offer_accepted',…]`; declined, cancelled likewise; "the chain has 0032" false. Also run against a no-op 0032: the five fail on the same kinds. |
| 177-7 | notices.test.ts (copy, schema) | `vitest run src/lib/notifications/notices.test.ts` | `noticeCopy(offer_accepted)` undefined; schema `offer_accepted` success false |
| 177-8 | banner, waiting, offer-page pins (was/now) | `vitest run src/lib/notifications src/routes` | banner kind `offer-waiting` vs `offer-open`; waiting foot; setUpCopy(offer) ≠ setUpCopy(invite). The removals themselves are the verdict's grep, no test |
| 178-1 | shell.spec "current nav item's label" (light, dark) | `playwright test … tests/e2e/shell.spec.ts -g "current nav item"` | colour ≠ `--sidebar-accent-foreground` |
| 178-2 | shell.spec + shell-phone.spec avatar circle (x2 modes each) | `playwright test … -g "avatar circle"`, `-g "sheet's avatar"` | fill `rgb(231, 232, 233)` (dark) / `rgba(255, 255, 255, 0.08)`, expected `--secondary` |
| 178-3 | shell.spec "desktop account menu, as drawn" | `playwright test … -g "account menu"` | `menuitem "Keyboard shortcuts"` not found. The keyboard case (arrow to Dark, Enter) and the 1280 "no More actions" case pass at base by design: positive guards for R6 and R4 |
| 178-5 | error-page.test.ts (6), error-html.test.ts (2), shell.spec "signed-in 404" (2) | `vitest run src/routes/error-page.test.ts src/error-html.test.ts`; `playwright test … -g "signed-in 404"` | `Failed to load url /routes/+error.svelte`; `ENOENT error.html`; heading "There’s nothing at this address" not visible |

Shot-only rows (177-9, 178-6): no test; `ux-177` compares the folder.

## Addition (seceng S2.3, 89213633 +)

shell.spec "a signed-in 404": no `set-cookie` on the response (`await res.headersArray()`; `headers()` omits it). Mutation: `res.headers.append('set-cookie', ...)` in `signedInPage()` (apps/web/src/hooks.server.ts) -> `a signed-in 404 sets no cookie`, 6 added lines in the diff. Reverted (`git diff --stat` shows only the spec); clean tree green.

## Late frontend fixes (7c61b7b5; ux-177 design review rows 12 and 07)

- Icon: `iconIn()` (support.ts) reads which named icon a line draws from its svg shapes. offers.spec A2 expects `info` on the signed-in-again line; entities.spec keeps `check` on "is now a viewer" and "was removed". Red with `7c61b7b5^`'s entities/+page.svelte restored: offers.spec A2 "a line that says nothing was done carries info": expected info, received check. Reverted, diff clean.
- Scrim: passkey-offer.spec "several accepted": scrim box equals 0,0,1280,800 and is topmost at the four corners. Red with the overlay set to `inset-y-0 left-0 w-1/2`: "the scrim box equals the 1280x800 viewport". A mutation to `z-0` stayed green (nothing sits above it), so stacking is not what the test discriminates; the tip has the full-viewport scrim. Reverted, diff clean.
