# POLY-177 + POLY-178: inventory and ruling (architect, POLY-177a)

Read at `3e5f2b86` (branch tip). Nothing run. "FE" = frontend-lead, "BE" = backend-lead, "qa" = qa-engineer, "ux" = ux-designer (POLY-177b).

## 1. Inventory

Counts: 15 criteria. **Met 0, part-met 2, open 13. Needs a migration: 1** (177-7). New definer: none. New page: 1 (178-5, `+error.svelte`). New user-facing wording: 177-7, 178-5 (ux), and 178-3 ("Keyboard shortcuts", drawn).

| # | Criterion | State | What the tree shows | Owner, files | Mig. / wording |
|---|---|---|---|---|---|
| 177-1 | New entity subtitle, 2nd sentence | open | `lib/entities/NewEntityDialog.svelte:137` has the first sentence only | FE: that file | no / drawn (wording.md §1) |
| 177-2 | Settings set-up page title | open | `lib/shell/TopBar.svelte:20` matches `NAV` by exact path, else "Polycarpic"; `/settings/sessions` falls back too | FE: `lib/shell/nav.ts`, `TopBar.svelte` | no / "Settings" exists |
| 177-3 | 390: own row's offer line full width | open | `lib/entities/MembersList.svelte:49-53`: the line sits in the name column beside the badge | FE: that file | no / no |
| 177-4 | Waiting page: Notifications "from the avatar" | open, **premise off** | The waiting page (`routes/passkey-offer`) is bare: no avatar. `NotificationsPanel.svelte:45` is fixed `bottom-[72px] left-4`, the docked sidebar's avatar spot, so on a bare page it lands bottom-left over the form. R3 below | FE: `NotificationsPanel.svelte`, `routes/passkey-offer/+page.svelte` | no / no |
| 177-5 | "Use a passkey instead" on the provider dialog | part-met | `lib/second-step/ConfirmItsYou.svelte:219` `{#if hasPasskey}<AltMethods …/>`; `hasPasskey` from `passkeys.length` (`routes/invitation/[id]/+page.server.ts:20`, `routes/entities/+page.server.ts:24`). No test renders the provider variant; shot 13's account has no passkey | qa: test; FE: the shot | no / no |
| 177-6 | Older emails say "Polycarpic" | open | `packages/mail/src/templates.ts` lines 19-86: 21 lowercase uses (sign-in link, code, reset, method added/removed, MFA reset, backup codes, password, provider linked/unlinked). Pins: `packages/mail/src/mail.test.ts:80`, `apps/worker/src/jobs/jobs.test.ts:148-174`, `tests/db/auth-mail-flows.test.ts:30,52,199`, `tests/db/worker-mail-jobs.test.ts:106,134`, `tests/db/helpers/legacy-mailer.ts:10,13`. `MAIL_FROM`'s display name is operator config (INFRA), out of scope | BE: templates; qa: pins | no / case only |
| 177-7 | Decline notice says invitation or offer | open | `app.my_notices()` (`0031_offers.sql:539`) maps both to `declined`; `notices.ts:18` has one line for both | BE: migration, `packages/tenancy/src/offers.ts`; FE: `notices.ts`; ux: one line | **yes** (R1) / **yes** |
| 177-8a | `email_not_verified` branch | open | `SecondStepSetup.svelte:213`; nothing in `apps/*/src`, `packages/*/src` sends that code | FE | no |
| 177-8b | Screens' offer-no-mfa rendering | open | R2 lists every branch | FE | no |
| 177-8c | `accept_offer` not-enrolled path for a seated caller | **met at this push** | ARCH § seating "Routes" bullet now says the branch is fixture-only (R2) | architect | no |
| 177-9 | Screens never shot | open, shots only | §3 | FE shoots, ux compares | no |
| 178-1 | Dark: current nav label colour | open | `Sidebar.svelte:90` current item sets `bg-sidebar-accent font-semibold`, no text colour | FE: `Sidebar.svelte` | no / ux names token |
| 178-2 | Avatar circle fill | open | `AvatarMenu.svelte` trigger circle `bg-sidebar-border` (sidebar and sheet) | FE: `AvatarMenu.svelte` | no / ux names token |
| 178-3 | Desktop account menu | open | `AvatarMenu.svelte:82-110`: Theme is a heading + 3 radio rows; "Shortcuts" has no icon; `icons.ts` has no `keyboard` | FE: `AvatarMenu.svelte`, `icons.ts` | no / drawn |
| 178-4 | Wide-screen "more" | open, ux | No route passes `more` (`TopBar.svelte:51`). R4 | ux first; then qa one assertion | no |
| 178-5 | In-shell not-found page | open | No `+error.svelte` anywhere under `routes/`; Kit's default renders inside the shell for a signed-in 404 (signed out, the hook redirects to sign-in first) | ux draws; FE: `routes/+error.svelte` (new), `nav.ts` title | no / **yes** |
| 178-6 | Shots: no entity, drill-down back link, More open | open, part reachable | Only "no entity" is reachable (§3). No route has a drill-down; no route passes actions | FE shoots | no |

## 2. Ruling

**R1 (177-7, the form).** Migration `0032_notice_offer_kind.sql` (custom, journal + snapshot as `generate --custom` writes them) replaces `app.my_notices()` with `CREATE OR REPLACE`, the signature unchanged, under `SET ROLE poly_govern` then back to `poly_owner` as 0031 does; owner and grants are kept by the replace, so `definers.json` and the grant pins do not change. One change in the body: a declined row with `i.offer_user_id IS NOT NULL` returns kind `offer_declined`; every other mapping, the subject (the address), the joins, N1 and N2 stay as they are. Copy the control/bidi regex from 0031 as written (escapes, which the bidi guard allows). `NoticeKind` in `packages/tenancy/src/offers.ts` and the notices schema's `kind` enum (`apps/web/src/lib/api/schemas.ts:102`, FE, with `openapi.json` regenerated) gain `'offer_declined'`; `noticeCopy`'s switch gets the case with ux's line (the meta stays `Declined · <day>`, the button Open Entities). seceng reads the migration at the build gate: no new column, no new row reaches the reader; whether a row was an offer is already the owner's through `app.entity_invitations()`. Not a new column: a changed `RETURNS TABLE` needs DROP + CREATE + re-grant, for no gain.

**R2 (177-8).** No migration for `accept_offer`: removing the branch means adding a refusal for unreachable state (ARCH edit at this push). FE removes, keeping every invitation path: `SecondStepSetup.svelte:213`; the `offer-waiting` banner kind (`banner.ts` type and the `kind` line, `OfferBanner.svelte`'s last `{:else}` branch); `waitingCopy`'s role-offer branch and `severalCopy`'s `some(isRoleOffer)` foot (`waiting.ts`); `setUpCopy`'s role-offer branch (`offer-page.ts:19-20`) and `holdRaised` in OfferView's set-up `onfinish`; `dashboard/+page.svelte:45`'s role-offer `holdRaised`; `MembersList.svelte:49-50` (`mine?.waiting` line). A role offer that ever reaches the set-up path renders the invitation's set-up words: wrong text, nothing granted, fixture-only.

**R3 (177-4).** `NotificationsPanel` takes `placement?: 'sidebar' | 'center'`, default `'sidebar'` (today's spot). The waiting page passes `'center'`: centred in the viewport at desktop; at ≤760 px the existing bottom sheet for both. No new wording. ux confirms the centred form in 177b; if ux draws another anchor (below "Decline one"), FE follows the drawing and qa's box assertion moves with it.

**R4 (178-4).** Settled by ux in DESIGN. Recommended: "shown only when a page has actions" (an always-shown control that opens an empty menu is a dead control). Then nothing is built and qa adds one assertion: at 1280 `/dashboard` has no "More actions" button. If ux keeps "always shown", this ruling reopens for that row only.

**R5 (178-5, 177-2).** `routes/+error.svelte`, rendered by the root layout (inside the shell when signed in, bare on the bare paths). It branches on `page.status` only: 404 → ux's not-found words; anything else → ux's generic words. It never renders `page.error.message`, the URL or the path. `nav.ts` exports `pageTitle(pathname: string, status: number): string`: status 404 → ux's title; an exact `NAV` match → its label; a path under `/settings` → "Settings"; else "Polycarpic". `TopBar` uses it. No load, no endpoint, no new cookie.

**R6 (178-1/2/3).** Tokens per ux's 177b: current nav item `text-sidebar-accent-foreground` with its fill (docked and sheet); avatar circle `bg-secondary text-secondary-foreground` (provisional until 177b names them). Desktop menu: "Keyboard shortcuts", disabled, with a Lucide `keyboard` icon added to `icons.ts` as data (no `{@html}`); Theme as one row: icon, "Theme", and the three choices as `DropdownMenu.RadioItem`s laid out as one segmented control inside a `DropdownMenu.RadioGroup`, so they stay `menuitemradio`, arrow keys reach them and selection is shown by the segment fill. The phone variant is not touched.

## 3. Shots and checks with no code (FE shoots into the main checkout's `temp/poly-177-built/`, ux compares)

| Row | State | Fixture / state needed |
|---|---|---|
| 177-9 | Both emails, plus the M1 fallback | Rendered text from `templates.ts` (invitation, role_offer) for a normal inviter/entity and for link-shaped names ("Someone", "an entity", the line left out); a script output in temp/, no tracked code |
| 177-9 | Confirm it's you for Lower and Remove, then the rows (#lower-confirm-you, #remove-confirm-you, #lowered, #removed) | An enrolled password owner whose sign-in is older than 5 min (`offers-fixtures.ts` backdating, as the existing step-up shots do), a manager to lower and a viewer to remove |
| 177-9 | The unnamed "changed while you were signing in" line | The target row changed by a second owner between opening the dialog and confirming, the changed member's name unavailable to the page |
| 177-9 | "Now an owner" banner (#role-now, owner) | A manager accepts an owner offer after Confirm it's you; land on `/dashboard?entity=…&joined=1` |
| 177-5 | Provider sign-in-again dialog with the link | A Google/GitHub-only account with one passkey and a sign-in older than 5 min |
| 178-6 | No entity | An account with no membership row (fixture SQL); if the database refuses one, FE says so and the row rests on `entity-selector.ssr.test.ts` |
| 178-6 | Drill-down back link; More actions open | **Unreachable**: no route has either. Bubble-up to the lead |
| 177-4, 178-1/2/3, 178-5 | The changed states, 390 and 1280, light and dark | Existing seeded users (mona, nora, alexr) |

## 4. Standing guards

- `tests/layers` and `layers.json`: no new package edges; `@poly/web` imports types only from `@poly/auth/web`.
- POLY-134's lints: no `{@html}` (`tests/layers/fixtures/24-svelte-html`), the icon is data; the bidi guard (`infra/ci/check-bidi.mjs`) fails on a literal U+202A..U+202E or U+2066..U+2069 anywhere tracked: write escapes.
- No-Set-Cookie guards: the error page and the reader change add no cookie; a signed-in 404 keeps `no-store`.
- Refusal tests assert SQLSTATE and message; the migration needs every `tests/db` file run before the PR (a new migration), and `tests/ci/db-areas.test.ts` needs no entry if no new `tests/db` file is added: add cases to `tests/db/offers.test.ts`.
- e2e: the longest leg's step is ~433-470 s of 600. New browser cases go into existing spec files (`shell.spec.ts`, `entities.spec.ts`, `passkey-offer.spec.ts`), one page load each where possible; qa picks the lighter leg from the last run's leg timings. No new spec file.
- The notices route's strict body (`apps/web/src/lib/api/schemas.ts:102`, `kind: z.enum([...])`) must gain `offer_declined`, or the reader's new value fails the response schema; `apps/web/openapi/openapi.json` is then regenerated (the `openapi` freshness pair in `infra/ci/generated.json`). The `db-migrations` pair must regenerate nothing after 0032.

## 5. Assertions that would pass a wrong build

| Row | Passes a wrong build | Required instead |
|---|---|---|
| 177-1 | `toContain('Each entity keeps its own books.')` | the exact two-sentence string |
| 177-2 | `/settings/second-step` only (an exact-path map passes) | `pageTitle` for `/settings/second-step`, `/settings/sessions`, `/entities`, an unknown path at 404, and a NAV path at 404 |
| 177-3 | text present | at 390 the line's left edge equals the name's and its box is ≤ 2 lines high |
| 177-4 | the panel is visible | its box centre within 8 px of the viewport centre at 1280; bottom sheet at 390 unchanged |
| 177-5 | `hasPasskey: true` renders the link | the provider variant with true **and** false |
| 177-6 | `/Polycarpic/i` | case-sensitive exact pins; and every template kind's subject and text has no `polycarpic` match case-sensitively |
| 177-7 | one declined offer → `offer_declined` | a declined invitation stays `declined` in the same test, `cancelled`/`cap_reached`/`joined` unchanged, and poly_app's EXECUTE pin unchanged |
| 178-1 | class present | dark: computed label colour equals `--sidebar-accent-foreground` and differs from `--sidebar-foreground` |
| 178-2 | class present | computed fill equals `--secondary`, not `--sidebar-border` |
| 178-3 | `toHaveText([... 'Keyboard shortcuts' ...])` | plus an svg in that item, the three `menuitemradio` boxes share one top, and keyboard: open, arrow to Dark, Enter sets the cookie |
| 178-4 | none at 390 (already pinned) | none at 1280 too |
| 178-5 | text "Not found" (Kit's "404 Not Found" passes) | ux's exact heading, status 404, the sidebar present, the top bar title, a marker in the requested path absent from the HTML, `cache-control: no-store` |

177-8 has no test: the verdict greps the tree for each removed branch.

## 6. Who builds what (exclusive paths)

| Builder | Rows | Paths |
|---|---|---|
| backend-lead | 177-6 source, 177-7 DB + type | `packages/db/migrations/0032_*.sql`, `packages/db/migrations/meta/**`, `packages/tenancy/src/offers.ts`, `packages/mail/src/templates.ts` |
| frontend-lead | 177-1..4, 7 (copy), 8a/b; 178-1..3, 5; shots | `apps/web/src/lib/entities/{NewEntityDialog,MembersList}.svelte`, `apps/web/src/lib/shell/{TopBar,Sidebar,AvatarMenu}.svelte`, `apps/web/src/lib/shell/{nav,icons}.ts`, `apps/web/src/lib/notifications/{NotificationsPanel,OfferBanner}.svelte`, `apps/web/src/lib/notifications/{notices,banner,waiting}.ts`, `apps/web/src/lib/second-step/SecondStepSetup.svelte`, `apps/web/src/routes/+error.svelte` (new), `apps/web/src/routes/passkey-offer/+page.svelte`, `apps/web/src/routes/invitation/[id]/{OfferView.svelte,offer-page.ts}`, `apps/web/src/routes/dashboard/+page.svelte`, `apps/web/src/lib/api/schemas.ts`, `apps/web/openapi/openapi.json` |
| qa-engineer | every test above, red first | `apps/web/tests/e2e/{shell,shell-cues,entities,passkey-offer}.spec.ts` and fixtures, `apps/web/src/lib/shell/nav.test.ts`, `apps/web/src/lib/notifications/{notices,banner,waiting}.test.ts`, `apps/web/src/routes/invitation/[id]/offer-page.test.ts`, `apps/web/src/lib/second-step/alt-methods.test.ts`, `packages/mail/src/mail.test.ts`, `apps/worker/src/jobs/jobs.test.ts`, `tests/db/{offers,auth-mail-flows,worker-mail-jobs}.test.ts`, `tests/db/helpers/legacy-mailer.ts` |
| ux-designer (177b) | 177-7 line, 178-1/2/4/5 rules, R3 placement, comparison | `docs/DESIGN/**`, `process/cairn/reviews/POLY-177/design-*.md` |

Order: ux's 177b lands the not-found drawing and wording, the decline-offer line, R3 and R4 before FE builds 178-5/177-7 copy; everything else starts now. qa's red commit first.

**Estimate: $38-50 in all** (ux 8, architect 5 + verdict 3, BE 4, FE 10-14, qa 6-10, seceng read 2, lead 5), set against POLY-133 $41.78 and POLY-134 $25.40.

## Addendum 1 (ux-177's design at 3d38cf4a: § Page status, § Declined notices)

- **R1 amended.** For `offer_declined` the reader's `subject` is the offered member's display name (`public."user".name` of `i.offer_user_id`), stripped and capped by the same control/bidi regex and `left(…, 80)` as every other name; `role` is already returned. Invitations keep the address. Still `CREATE OR REPLACE`, signature unchanged. The owner already sees this name in the member list; seceng reads it at the gate. FE line: "<name> declined your offer of the <role> role on <entity>."
- **R5 amended (status).** 404, 403 and every other status below 500 render the not-found state; 500 and above the server-error state. `pageTitle`: below 500 → "Page not found", 500+ → "Something went wrong". FE also adds `apps/web/src/error.html` (Kit's static fallback: the server-error state, Try again only, no script, no placeholder but `%sveltekit.status%`).
- **R5 amended (path chip).** Allowed, replacing R5's "never the path": `page.url.pathname` exactly as the URL carries it (percent-encoded, **never decoded**), as a text node, CSS-truncated, the same string in `title`. No query, no fragment, never a link, never `{@html}`. Residual: a crafted link shows its own path text inside the shell (content spoofing, to a signed-in user who followed it); seceng reads.
- **Reference chip: not built.** `handleError` (`hooks.server.ts:158`) returns no id and no builder holds that file; the line is left out, as DESIGN allows.
- **§5 row 178-5 replaced:** ux's exact heading and body; status 404; sidebar present, no current item; top bar "Page not found"; a path holding a percent-encoded `<b>` and U+202E shows both percent-encoded as text (no element, no decoded character); a `?q=<marker>` and a `#<marker>` absent from the HTML; a 403 render equals the 404 render; `cache-control: no-store`. 177-7 adds: the offer line names the member, not the address.

## Addendum 2 (lead decisions, POLY-177.md @ 83ceb862). The ruling is frozen after this, except for a fault a test or seceng-177 finds.

- **R1 extended to three offer kinds.** In 0032's CASE, a row with `i.offer_user_id IS NOT NULL` maps `invitation.joined` → `offer_accepted`, `invitation.declined` → `offer_declined`, and `invitation.revoked` (reason `owner_transition`) → `offer_cancelled`; invitation rows keep `joined`, `declined`, `cancelled`; `cap_reached` is never an offer. For all three offer kinds `subject` is the offered member's name (`offer_user_id`'s `user.name`, the same strip and cap). Signature, joins, N1, N2 and grants unchanged.
- `NoticeKind` and `schemas.ts:102`'s enum gain all three; `openapi.json` regenerated. `noticeCopy`: `offer_accepted` reads like `joined` (no button, the `check` icon in `NotificationsPanel`), `offer_declined` like `declined` (Open Entities), `offer_cancelled` like `cancelled` (no button). The wording is ux-177's, one line each.
- **§5 row 177-7 replaced:** one invitation row and one offer row for each of joined, declined and cancelled, in the same test, each with its exact kind and subject (address for an invitation's declined and cancelled, name for every offer kind); `cap_reached` unchanged; poly_app's EXECUTE pin unchanged. A CASE that maps every row of a type to the offer kind fails it.
- **Path chip withdrawn** (lead decision, POLY-177.md @ a27def25). Addendum 1's path-chip bullet is void; R5 stands as first written: the error page renders no part of the URL (no path, query or fragment, no `title` holding one). Addendum 1's 178-5 row reads instead: a marker placed in the path, in the query and in the fragment is absent from the HTML (all three, one request each). The status mapping, `error.html` and the reference-chip bullets of Addendum 1 stand. Signed out, the hook sends any non-public path to sign-in (`hooks.server.ts:131`), so the bare not-found state appears only when a public or optional-session route fails; FE builds it from ux-177's drawing, with Sign in as the way on.
- **R1 subject (seceng S1.3, lead pick POLY-177.md @ 9f430734):** for all three offer kinds, `subject` is the offered member's name while `app.member_role(i.entity_id, i.offer_user_id) IS NOT NULL`, and `i.email` otherwise, or when the name is NULL or strips to empty; the chosen value goes through the strip and the 80 cap. Test: for each offer kind, a seated member's notice gives the name, and a member who has left gives the address.
- **178-6** restated in `POLY-178.md`: the "no entity" shot (or `entity-selector.ssr.test.ts` if no fixture reaches it); the drill-down back link and the open "More actions" menu move to the first issue that builds one.
