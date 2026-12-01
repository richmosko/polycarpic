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
