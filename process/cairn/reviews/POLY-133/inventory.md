# POLY-133 inventory: what POLY-128, POLY-129 and POLY-174 already built

Read against the tree at `25015296` (feature branch tip, 2026-12-01). Paths are from the repo root.

## 1. The five criteria

| # | Criterion | State | Where it is built | What shows it |
|---|---|---|---|---|
| 1 | Root layout loads the user's entities and passes them to `EntitySelector`; the user sees exactly their own entities | **Met** (wording stale) | `apps/web/src/routes/+layout.server.ts` (`switcher` from `listMyEntities`, POLY-129 R4); `packages/tenancy/src/entities.ts` `listMyEntities` (membership join for `app.current_user_id()`, unpurged); `apps/web/src/lib/shell/TopBar.svelte` passes `page.data.switcher` | `tests/db/entities-api.test.ts` l.49 (scoped to the caller, own Person first); `tests/db/tenancy.test.ts` l.110 (`visible_entities` = caller's entities); `apps/web/src/lib/shell/switcher-data.test.ts` (survives the merge with `/entities` data); `apps/web/tests/e2e/entities.spec.ts` l.233 (menu lists every entity) |
| 2 | Switching entity re-renders the current screen for the chosen entity (DESIGN §5.7) | **Part-met** | `entity-switcher.ts` `entityHref` → always `/dashboard?entity=<id>`; `currentEntity` reads `?entity=` only | `entities.spec.ts` l.233 (choice lands on `/dashboard?entity=`); `entity-switcher.test.ts` |
| 3 | Avatar cluster follows "max 3 + N" | **Missing** | `EntitySelector.svelte` draws one circle, the initial of the entity's name | none |
| 4 | With no entity the trigger is disabled with accessible name "No entity" | **Built, untested** | `EntitySelector.svelte` `entities.length === 0` branch | none: no unit test renders a component, and no e2e user can reach an empty list |
| 5 | Playwright smoke: one entity, several, a switch, light and dark | **Part-met** | — | several + switch: `entities.spec.ts` l.191, l.233 (light only). One entity: no spec asserts the selector for a one-entity user. Dark: no selector assertion in dark |

The issue's text says "under `withTenant`" and names `EntityList`; neither name exists now. `withTenant` is banned from web by `tests/layers/web-no-betterauth-sql.test.ts` l.50; the read is `withSession` through `@poly/auth/web`, and the type is `EntitySummary`.

## 2. How the current entity is held today

- **The address only.** `?entity=<id>` in the URL; `currentEntity()` takes it when it is one of the user's, else the first entry (own Person).
- `/` redirects to `/dashboard?entity=<myLandingEntity>`: the **newest joined** entity, else own Person (POLY-87 R3, `packages/tenancy/src/invitation.ts` `landingEntity`).
- Only `/dashboard` reads `entity` (its banner choice). The six other nav screens are `EmptyState` placeholders with no load.
- No cookie, no storage, no database column for the current entity.

What is missing for criterion 2:
1. Choosing an entity always goes to `/dashboard`, not the screen the user is on.
2. Sidebar links, breadcrumb "Home" and every in-app link drop `?entity=`; after one click the selector falls back to own Person while the user believes they are in Family Trust. This is the visible bug.
3. DESIGN §5.7 says land on the **last-viewed** entity, else own Person. The code lands on the newest-joined entity. Last-viewed needs somewhere to store it (cookie or column); none exists. Conflict for the ruling: DESIGN vs POLY-87 R3.
4. ARCH §2.4 row "Entity selector (top row)" says "The selected entity scopes every screen's DTO request" without saying how it is carried. The ruling fixes that and ARCH gets the one line.

## 3. DESIGN states → route and data source

| DESIGN state | Source | Route | Data | Built |
|---|---|---|---|---|
| Selector: name + cluster (every styled screen top bar) | design-system-spec.md § Header, Avatar cluster | every shell route | `switcher` (layout) | name yes; cluster one circle only |
| Switcher open (`entities-access.html#switcher`): radio list, check on current, divider, Manage entities | flow 5.17 | every shell route | `switcher` | yes |
| Cluster "+N" for 4th+ member | spec § Avatar cluster (not drawn) | every shell route | members of the current entity: `myEntityMembers` (`app.my_entity_members()`) | no |
| Parents with included entities nested, an entity under each parent | §5.7 bullet 2 | — | no inclusion table exists (migrations to 0031) | out of scope: no data; belongs with the parent roll-up issue |
| Land on last-viewed, else own Person | §5.7 diagram | `/` | none stored | no (newest-joined instead) |
| Current screen re-renders for the chosen entity | §5.10 diagram | the current path | `?entity=` | no (always `/dashboard`) |
| Held user: one disabled label, own name | §5.11, ARCH §4 sign-in gate | any, while held | session row | yes (`heldLabel`), `second-step-held.spec.ts` |
| No entity, disabled | issue only; DESIGN says the switcher is always present | — | — | built, unreachable |
| Phone: sidebar menu sheet (sidebar-07) | POLY-133b, being drawn | every shell route below 760px | none new | no |

**Design conflict to settle before the build:** every styled screen draws the cluster as the **entity's** initial ("F" for Family Trust, one circle), while design-system-spec.md says the circles are the entity's **members**. The build follows the screens today. ux-designer-133 decides which; the cost differs (members needs a second read, §5).

## 4. Phone sidebar menu: what the build needs

Today below `md` (Tailwind 48rem = 768px; DESIGN's phone rule is 760px) the top bar shows a hamburger that toggles `open`, and the sidebar becomes a fixed card over the page. It has no backdrop, no close on navigation, no Esc, no focus trap or return, no `aria-expanded`/`aria-controls` on the hamburger, and it stays open after a link is followed. The build will need, pending POLY-133b's drawing:
- a sheet (bits-ui `Dialog`, already a dependency, or the shadcn `Sheet` pattern) with scrim, Esc and close-on-navigate, focus moved in and returned to the hamburger;
- the rail state never applied below the breakpoint (`rail:` is already `min-width: 48rem`);
- a decision on 760 vs 768: either a custom `--breakpoint` in `app.css` or DESIGN states 768;
- whether the entity selector moves into the sheet on a phone (the top bar's `max-w-[50vw]` trigger beside the breadcrumb is tight at 390px);
- e2e at 390×844 in light and dark, beside `settings-narrow.spec.ts`.

## 5. Standing guards the remaining work will meet

- **No Set-Cookie from web** (`apps/web/src/hooks.server.auth.test.ts` F1, `hooks.server.authtree.test.ts` l.35, `tests/db/web-server.test.ts` l.181–202): a signed-in page writes no cookie and `event.cookies.set` is never used. A server-written "last entity" cookie trips all three; a client-written cookie (as `sidebar:state` does) does not, but then hooks must read it like `sidebar:state`, and POLY-134 criterion 3 (hostile values never echoed) applies to it too.
- **`tests/layers/web-no-betterauth-sql.test.ts`**: web may not name `withTenant`; any new read goes through `@poly/auth/web`. A new function in `packages/auth/src/web.ts` is in its scan set.
- **`layers.json`**: web may import `auth/web` and `tenancy`; nothing new needed.
- **`second-step-boundary.test.ts`**: no `{@html}`; POLY-134 adds `innerHTML` lint. Names in the cluster are user text, rendered as text only.
- **Held page loads no entity data** (POLY-150 R1.3, layout returns early when `secondStepRequired`): any new members read must sit behind the same early return.
- **CSP / console guard** (`shell-signed-in.spec.ts` l.34): no remote image; the cluster stays initials.
- **e2e sign-in limiter** (POLY-143, POLY-150 item 1): every new sign-in adds limiter wait; new specs reuse the `ent-*` storage states from `entities-fixtures.ts`.
- **`?entity=` is a hint, never an authority**: `currentEntity` already ignores a foreign id; RLS decides. Any carrier (URL or cookie) keeps that rule.

## 6. POLY-134 and POLY-143 items touching these files

- POLY-134 c3: `sidebar:state` hostile-value test in `hooks.server.test.ts`. If the ruling adds an entity cookie, its test lands here, in this loop, with the same shape.
- POLY-134 c2: `innerHTML` lint; not this loop, but no new code may use it.
- POLY-143 (POLY-150 item 1, 2): limiter waits and leaked `serve.ts` containers grow with each e2e file; add tests to existing spec files where possible.
- No open fault in either umbrella is in `EntitySelector.svelte`, `TopBar.svelte` or `Sidebar.svelte`.

## 7. Size

- **Builders:** frontend-lead for the selector, the carrier and the phone sheet. **No migration.** At most one new read in `packages/auth/src/web.ts` (`myEntityMembers` exists; a combined shell read in one `withSession` would save a transaction per page) — small enough for frontend-lead under the ruling's paths, or a ~$5 backend-lead slice if seceng wants the `@poly/auth/web` surface reviewed by its owner. If last-viewed is stored in the database, that becomes a migration plus a definer and backend-lead is needed (estimate +$25–35).
- **Estimate (no migration):** architect ruling + verdict $10, ux-designer (POLY-133b) $10, seceng conditions + review $6, frontend build $20–25, qa tests + gates $15. **Total about $60–70.** Reference: POLY-129 ran about $59 across eight sub-issues (a–h actuals) with a migration; POLY-169 about $116 with design-heavy phone work.
