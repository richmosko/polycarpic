# POLY-133 ruling (architect, gate 1)

Inputs: `inventory.md` @ b9fe20fe, lead decisions on `POLY-133.md` @ 22bc9266, `security-conditions.md` S1–S15 @ 82900071. The phone sheet's drawn states (POLY-133b) arrive as Addendum 2; everything else here is final. Claims are `(unmeasured)` unless a command is cited; none of them gates a build on a number.

## R1. One resolver, one place

`apps/web/src/lib/shell/shell-data.ts` (new, pure, no I/O) is the only code that decides the current entity and the cluster:

```ts
export const ENTITY_HINT = 'poly-entity';
export type SwitcherEntry = { id: string; name: string; type: string | null };   // type = EntitySummary.type (system key)
export type Cluster = { initials: string[]; count: number };                     // initials.length <= 3, own first
export function readEntityHint(raw: string | undefined, entities: readonly { id: string }[]): string | null;  // S4: regex, then in-memory match; returns the list's id
export function resolveEntity(entities: readonly { id: string }[], asked: string | null, hint: string | null): string | null;
export function clusterOf(members: readonly EntityMember[], entity: string | null): Cluster | null;
export function withEntity(path: string, entity: string | null): string;          // S10: URLSearchParams, never the incoming query
```

- `resolveEntity`: `asked` if it is a list id, else `hint` if it is a list id, else `entities[0]` (own Person), else `null`. It never returns a string that is not a list entry's `id` (S5, S11).
- `clusterOf`: rows of `entity` only; own row (`me`) first, then the function's order; `initials` = first 3 by `initialOf(name)`; `count` = number of rows (S13). A viewer gets `{ initials: [own], count: 1 }`.
- `withEntity(path, null)` returns `path` unchanged.
- `entityHref` and `currentEntity` in `entity-switcher.ts` are removed; `entityLabel` and `initialOf` stay there.

## R2. The read

`packages/auth/src/web.ts` gains `myShell(handle): Promise<{ entities: EntitySummary[]; members: EntityMember[] }>`: `entitiesOf(tx)` and `membersOf(tx)` in one `withSession`. No SQL of its own, no new definer, no migration (S13). `listMyEntities` and `myEntityMembers` stay for their current callers.

## R3. The root layout

`apps/web/src/routes/+layout.server.ts`, after the existing held-user early return (S8, S15), calls `myShell` once and returns:

```ts
switcher: SwitcherEntry[];   // id, entityLabel(name), type
current: string | null;      // resolveEntity(entities, url.searchParams.get('entity'), readEntityHint(cookies.get(ENTITY_HINT), entities))
cluster: Cluster | null;     // clusterOf(members, current) — the current entity only (S14)
```

Nothing else of `members` leaves the server: no user ids, no full names, no other entity's rows (S14). The held branch returns none of the three keys.

## R4. Landing at `/`

`apps/web/src/routes/+page.server.ts`: `readEntityHint(cookies.get(ENTITY_HINT), await listMyEntities(handle))`; if it matches, `redirect(307, withEntity('/dashboard', id))`; else today's `myLandingEntity` path (newest joined, else own Person). The `Location` is built from the matched list id (S5). No Set-Cookie anywhere (S1); a hostile value is ignored silently, never logged or echoed (S6, S7).

## R5. The hint writer

`apps/web/src/lib/shell/entity-hint.ts` (new, browser only): `writeEntityHint(id: string)` writes `poly-entity=<id>; Path=/; SameSite=Lax; Max-Age=31536000` plus `; Secure` when `location.protocol === 'https:'`, no `Domain` (S2, S3). Called from `+layout.svelte` in an `$effect` on `data.current` when it is non-null, so it writes only the resolved id and never runs for a held user (S2, S8). Sign-out does not clear it (S9 accepts).

## R6. The carrier and the switch

- Every in-shell link is built with `withEntity(<path>, page.data.current)`: the eight `NAV` items in `Sidebar.svelte`, breadcrumb Home in `TopBar.svelte`, Settings in `AvatarMenu.svelte`, Manage entities in `EntitySelector.svelte`, and every link in the phone sheet (S10).
- Choosing an entity: `goto(withEntity(page.url.pathname, id))`: the user stays on their screen (lead decision 1). The selector reads `page.data.current`; it no longer resolves anything itself.
- The raw `?entity=` is never rendered (S12); pages name the entity from `switcher`.

## R7. The selector

- Trigger: the current entity's name, then the cluster: `initials` as overlapping circles (24px, −8px overlap, 2px ring in the surface colour), then a `+{count − 3}` chip when `count > 3` (design-system-spec § Avatar cluster). Text only, never `{@html}` (S15).
- List rows: the entity's own initial in one circle (as `entities-access.html#switcher` draws), its name, and the type as a muted word when `type` is non-null. List rows carry no member data (S14).
- Held and No entity branches unchanged.

## R8. Phone breakpoint

The app shell's phone rule is Tailwind `md` (768px). DESIGN's shell rule says "below 768px"; screen.css's other 760px rules are not the shell. The sheet itself: Addendum 2.

## R9. ARCH

Architect edits ARCH §2.4 "Entity selector (top row)" and the Entities row's switcher sentence to state R1–R6 as current behaviour. ux-designer edits DESIGN for R7's list row and R8.

## R10. Who builds what (paths are exclusive)

| Who | Paths |
|---|---|
| frontend-lead | `apps/web/src/lib/shell/shell-data.ts`, `entity-hint.ts`, `entity-switcher.ts`, `EntitySelector.svelte`, `TopBar.svelte`, `Sidebar.svelte`, `AvatarMenu.svelte`, the sheet component (named in Addendum 2); `apps/web/src/routes/+layout.server.ts`, `+layout.svelte`, `+page.server.ts`; `packages/auth/src/web.ts` |
| qa-engineer | `apps/web/src/lib/shell/shell-data.test.ts`, `entity-switcher.test.ts`, `switcher-data.test.ts`, `entity-selector.ssr.test.ts` (new); `apps/web/src/routes/page.server.test.ts`, `layout.server.test.ts`; `apps/web/vitest.config.ts`; `apps/web/tests/e2e/entities.spec.ts`, `entities-fixtures.ts`, `shell-phone.spec.ts` (new) |
| ux-designer | `docs/DESIGN/**` |
| architect | `docs/ARCH/index.html`, `process/cairn/reviews/POLY-133/**` |
| seceng | `process/cairn/reviews/POLY-133/security-*.md` |

## R11. Tests (qa; each shown red on its fault first)

- **Thin slice first:** `shell-data.test.ts` is published red and frontend-lead greens `shell-data.ts` before touching any component.
- `shell-data.test.ts`: `resolveEntity` order and its never-a-foreign-id rule; `readEntityHint` for each S7 value (garbage, 4 KB, `<script>`/quote, foreign UUID, purged id, uppercase UUID); `clusterOf` for a viewer (one initial, count 1), an owner of 2, an owner of 5 (3 initials, count 5), own row first; `withEntity` encoding and `null`.
- `page.server.test.ts`: the S4–S8 cases at `/` (each hostile value → fallback, no byte of it in `Location`; valid own id lands on it; held reads no hint).
- `layout.server.test.ts`: page data keys exactly `session, switcher, current, cluster`; `cluster` holds no ids or names; held branch has none of them.
- `entity-selector.ssr.test.ts`: renders `EntitySelector` with `entities: []` through `svelte/server` and asserts a disabled button named "No entity". Needs the Svelte plugin in `apps/web/vitest.config.ts` `(unmeasured)`: if it cannot load in one attempt, qa reports the error and this case is ruled in Addendum 2.
- e2e in `entities.spec.ts`, light and dark, using the existing `ent-*` states (no new sign-in, POLY-143): one-entity user's selector; switch on `/transactions` stays on `/transactions`; a sidebar click keeps `?entity=`; reload and `/` land on the last-viewed entity; S12's hostile `?entity=` never in any `href`; a viewer's cluster is one circle and no chip; an owner of a 4+-member entity sees 3 + chip (qa seeds the members in `entities-fixtures.ts`).
- `shell-phone.spec.ts` at 390×844, light and dark: per Addendum 2.
- No change to the three no-Set-Cookie guards (S1).

**Guard:** the e2e file time grows by at most 60 s locally against `main` at the merge base `(unmeasured)`; over that, qa reports before the build gate.

## Addendum 1 (seceng S16, `security-conditions.md` § Check of the ruling @ c7b03957)

- **R1 `withEntity`:** a `path` that does not start with exactly one `/` (empty, relative, `//…`, `/\…`) is replaced by `/dashboard` before the query is added. `goto(withEntity(page.url.pathname, id))` therefore never leaves the origin, error pages included.
- **R11 `shell-data.test.ts` gains:** `withEntity('//evil.example', id)` and `withEntity('/\\evil.example', id)` each start with `/dashboard?`; `withEntity('/transactions', id)` starts with `/transactions?` (the positive case). `readEntityHint` on an uppercase UUID of the user's own entity returns `null`.
- Numbering: the phone sheet, and the "No entity" fallback if the Svelte plugin fails, are Addendum 2. No further addendum before the build.

## Addendum 2 (POLY-133b design @ e3c68e8d, f2d23137; the last before the build)

Source: design-system-spec.md § Avatar cluster and § Phone shell, `styled-screens/phone-shell.html`. Where this and R7/R8 differ, this wins.

- **A2.1 Cluster form (R7 confirmed):** members, as R1–R3 and S13–S15 give them. Chip `+{count − 3}` when `count > 3`, styled as the spec's quiet outlined circle. The cluster is `aria-hidden`; the trigger's accessible name is `Entity: <name>. Switch entity`, with no count. Trigger adds a `chevron-down` (up while open). List rows: the entity's initial in a 32px circle, name over a muted type word from `type` (`person` → Person, etc.; null → no line), check and `--accent` on the current row. Nesting, "N included" and the No access lock are out of scope (lead decision 3).
- **A2.2 Breakpoint (R8 replaced):** DESIGN's single fold point is 760px, so the app adopts it. `app.css` sets `--breakpoint-md: 47.5625rem` (761px) in its theme and the `rail` variant's media query uses the same value; every existing `md:` (dialogs, sidebar, top bar) then folds at 760px with the rest of the product. `app.html`'s viewport meta adds `viewport-fit=cover`.
- **A2.3 Top row at ≤760px:** two tiers in `TopBar.svelte`. Tier 1: Open menu (`menu` icon, 44×44, `aria-haspopup="dialog"`, `aria-expanded`, `aria-controls` = the sheet's id) left; entity selector and "more" right, no separator. Tier 2: the page title `h1` (`tabindex="-1"`, so focus can land on it). Above 760px the one-line row is unchanged.
- **A2.4 The sheet:** new `apps/web/src/lib/shell/MenuSheet.svelte`, a bits-ui `Dialog` (`aria-label="Menu"`; overlay = scrim; Esc and scrim tap close; focus trapped) whose content is `<Sidebar variant="sheet">`. `Sidebar.svelte` gains `variant: 'docked' | 'sheet'`: the sheet is always expanded (ignores `rail:` and never writes `sidebar:state`), its brand row shows Close menu (`x`, 44×44) instead of the collapse control, and its geometry, sizes and motion are the spec's (reduced motion: fade only). The docked sidebar is hidden at ≤760px; the old `open` overlay in `+layout.svelte` is removed. On open, focus goes to the current nav item. Following a nav item navigates, closes, and focuses the new page's title (`afterNavigate`). A left swipe on the sheet closes it (pointer events). Widening past 760px while open closes it (`matchMedia` change). Closed on every load. Every link inside carries `withEntity` (S10).
- **A2.5 Avatar menu in the sheet:** `AvatarMenu.svelte` gains `placement: 'right' | 'up'`. In the sheet it opens upward at the sheet's width with 44px items, Theme as a Light / Dark / Auto segmented row, and no Keyboard shortcuts item. Docked behaviour unchanged.
- **A2.6 "No entity" fallback:** if `entity-selector.ssr.test.ts` cannot load the Svelte plugin in one attempt, qa reports the error to the lead and the criterion stays open for the lead to decide. There is no e2e substitute, because no real user reaches that state.
- **Paths (R10 additions):** frontend-lead adds `apps/web/src/lib/shell/MenuSheet.svelte`, `apps/web/src/app.css`, `apps/web/src/app.html`. qa's `shell-phone.spec.ts` covers, at 390×844 in light and dark: tiers and Open menu attributes; open → dialog named Menu, focus on the current item, `sidebar:state=false` cookie still shows an expanded sheet and is unchanged after; Esc and scrim tap close with focus back on Open menu; a nav item navigates keeping `?entity=`, closes, focuses the title; no horizontal overflow at 390; the one-entity and several-entity triggers and the open switcher fit the width. One case each at 760 (sheet layout) and 761 (docked). Swipe close: one case in light, by dispatched pointer events.

## Addendum 3 (lead decisions 3 and the "more" control, POLY-133.md @ 46e28273; design @ 3b8e9805)

Addendum 2 stands unchanged: phone layout at ≤760px, `md` = 761px, fold tested at 760 and 761. DESIGN @ 3b8e9805 says the same.

- **A3.1 Own role in list rows.** `SwitcherEntry` becomes `{ id; name; type: string | null; role: Role }`, with `role` = `EntitySummary.role` (the caller's own role; seceng-133 confirms against S14). The row's muted line reads `<Type> · <Role>` (for example "Trust · Owner"), or `<Role>` alone when `type` is null. No other member's role goes to the page. Tests: qa adds `role` to `layout.server.test.ts`'s exact-keys check of each `switcher` entry, and one e2e assertion that a viewer's row for that entity reads "· Viewer".
- **A3.2 More actions.** `TopBar.svelte` keeps the optional `more` snippet. On a phone the button renders only when a page passes `more`, and is named "More actions" (spec § Phone shell, `#more-open`). No route passes `more` in this loop, so nothing renders. qa asserts that at 390px no "More actions" button exists on `/dashboard`. The wide-screen rule (the icon always shows, with an empty menu) is not built here; it lands with the first page that has actions.
- The ruling is now frozen. It changes only for a fault that a test or seceng-133 finds.

## Addendum 4 (a fault found by a test: qa-133's axe `label-content-name-mismatch` on the trigger; fix under review @ 204a81bf)

- **204a81bf does not stand.** Drawing the initials and "+N" through CSS `::before` from `data-*` attributes hides them from axe's visible-text check while a sighted user sees the same thing. It quiets the checker without changing what the user gets, and it moves text into CSS content, where copying, forced colours and text tests lose it. Revert to text nodes.
- **The form:** the trigger has **no `aria-label`**. Its name comes from its content, which states A2.1's wording exactly: `<span class="sr-only">Entity: </span>{label}<span class="sr-only">. Switch entity</span>`, then the cluster (`aria-hidden="true"`, initials and chip as plain text) and the chevron (`aria-hidden`). The computed name is "Entity: <name>. Switch entity". It holds no initials and no count, because `aria-hidden` content is left out of the name (S13). The visible label, the entity name, is inside that name (WCAG 2.5.3). axe's rule then does not apply, because it tests only `aria-label` and `aria-labelledby`: the name now comes from content, which is the honest form rather than an exemption. The wording is unchanged, so ux-133 is not needed.
- **Accepted @ f73c95dc:** the name is one sr-only span, `Entity: {label}. Switch entity`, and the visible `{label}` is `aria-hidden`. Chromium adds a space around each absolutely positioned sr-only span, so the split form computes "<name> . Switch entity". Both texts come from the same `label` expression, and qa's exact-name test guards the wording.
- The "No entity" trigger keeps its `aria-label` (its visible text is the same words).
- **Tests (qa):** the trigger has no `aria-label` attribute; `getByRole('button', { name: 'Entity: Family Trust. Switch entity', exact: true })` finds it; for an owner of a 5-member entity the name contains neither "+2" nor any initial; the cluster's initials are text content (`toHaveText`); the axe run passes with no rule disabled.
