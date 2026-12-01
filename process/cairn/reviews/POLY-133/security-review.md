# POLY-133 security review (seceng)

**Reviewed sha: `6561671c`** (code up to `68256478`, qa's tests up to `6561671c`). Diff `22bc9266..6561671c`. I read the code against S1–S16 and read each security test for whether it fails on its fault. I ran no suite.

**Result: pass on `17ec2e90`.** C1 is met (§ Final check below).

## S1–S16 against the code

| # | Result | Where |
|---|---|---|
| S1 no Set-Cookie | pass | No `cookies.set` in the diff. The hint is written only by `entity-hint.ts` (`document.cookie`). The three no-Set-Cookie guards are untouched. |
| S2 value | pass | `+layout.svelte` `$effect` writes `data.current`, which `resolveEntity` returns only as a list id. |
| S3 attributes | pass in code, **untested** (C1) | `entity-hint.ts`: `Path=/; SameSite=Lax; Max-Age=31536000`, `; Secure` on `https:`, no `Domain`. |
| S4 server read | pass | `readEntityHint`: length ≤ 64, lowercase UUID regex, in-memory match against the list. It is never passed to SQL. |
| S5 hint only | pass | `+page.server.ts` builds `Location` with `withEntity('/dashboard', hinted)`, where `hinted` is the list's id. |
| S6 never echoed | pass | The page data carries `current` (a list id) only. No header carries it, and nothing logs it. |
| S7 hostile/stale | pass | Every non-match falls through to `myLandingEntity`. There is no throw and no log. |
| S8 held | pass | The hooks gate runs before any load. The layout returns early on `secondStepRequired`, before `myShell`. |
| S9 shared device | accepted | Sign-out does not clear the hint, as accepted. |
| S10 links | pass | Sidebar NAV, AvatarMenu Settings, Manage entities and the switch all go through `withEntity(…, page.data.current)`. The sheet reuses `Sidebar`. |
| S11 hint, no oracle | pass | `resolveEntity` falls back silently. No route branches on the parameter. |
| S12 not rendered | pass | The label comes from `switcher` by `current`. No raw `searchParams` value is rendered. |
| S13 one source | pass | `myShell` = `entitiesOf` + `membersOf` (`app.my_entity_members()`) in one `withSession`. There is no new SQL. |
| S14 minimal data | pass | `cluster` = `{ initials ≤ 3, count }` for the current entity. `switcher` = id, label, type, own role (A3.1). |
| S15 text only | pass | Initials and the chip are text interpolation. There is no `{@html}` or `innerHTML` in the diff. |
| S16 same-origin | pass | `withEntity`: `/^\/(?![/\\])/`, else `/dashboard`. |

Branch diff scan for literal U+202A–202E / U+2066–2069: **none** (perl `-CSD` over `git diff 22bc9266 6561671c`; the detector was checked on a planted U+202E).

Phone sheet: bits-ui `Dialog` wrapping `Sidebar variant="sheet"`. It adds no action the sidebar lacks. Matrix check (conditions §5) unchanged: no action needs a role above viewer or a step-up.

## Tests: would each fail on its fault

- `shell-data.test.ts`: S16 (`//`, `/\`) is red if the regex is dropped. `resolveEntity` never returns a foreign id. The cluster count is not capped, and only the asked entity's rows count. Each is red on its fault. The `readEntityHint` hostile cases stay green even without the regex, because the list match also rejects them. The regex is defence in depth, and the property under test (never used) is the right one.
- `page.server.test.ts`: each hostile hint is asserted absent from `Location` and from console output, and the matched case asserts the list id. These are red if the raw value is spliced in or logged.
- `layout.server.test.ts`: exact keys. The cluster has no ids or names, and no hostile `?entity=` or hint appears in the page data. A held user gets session only and `myShell` is not called. Each is red on its fault.
- e2e `entities.spec.ts`: hostile `?entity=` appears in no `href` and nowhere in the page. A viewer's `__data.json` holds no other member's name, the viewer sees one circle and no chip, and the switch keeps the path.
- qa recorded the red runs at `643c9726`. I did not re-run them.

## C1 (qa-133)

S3 has no test. Add `apps/web/src/lib/shell/entity-hint.test.ts`, stubbing `document` (cookie setter capture) and `location`. Assert the exact string written for `http:` (`poly-entity=<id>; Path=/; SameSite=Lax; Max-Age=31536000`, no `Secure`) and for `https:` (the same plus `; Secure`), with no `Domain`. Show it red by dropping `Secure` once.

## SECURITY doc

§ Controls, the client-cookie item, now states `poly-entity` and the `?entity=` rule as current behaviour.

## Re-check of `a63689a5` (design fixes, diff from `cb5cc80a`)

Pass. `TopBar.svelte` loses the breadcrumb Home link and its `withEntity` import, so one fewer carrier link and nothing new to carry. `AvatarMenu.svelte` changes icons and layout only. Settings still goes through `withEntity`, and Log out still calls the same `logOut`. `icons.ts` adds static path data that renders without `{@html}`. No new link, data, cookie or action. C1 still stands.

## Final check of `17ec2e90` (diff from `a63689a5`)

- **C1 met.** `entity-hint.test.ts` (`92a2862c`) asserts the exact string on `http:` and `https:`, no Domain or HttpOnly, Max-Age ≤ 400 days, and one cookie holding the id only. It is red if `Secure` is dropped (qa's run, gate.md @ `17ec2e90`); I read it but did not re-run it.
- **`EntitySelector.svelte` (Addendum 4):** the trigger's name comes from screen-reader-only text around `label`, which `switcher` supplies. Text only, no new data.
- **e2e fixtures:** one new seeded test user, `ent-solo`, signed in by `serve.ts` like the others. Test-only.
- **CI (`POLY-133g`):** the new `e2e` job has `permissions: contents: read`, uses the same SHA-pinned actions, `persist-credentials: false` and the frozen install with lifecycle scripts blocked (C-80). `PW_ARGS` comes from the static matrix and never from event data. `aggregate.mjs` requires `e2e` wherever `unit` used to cover it, so no gate is weakened.
- **Head `fc20e86c`: the pass holds.** `EntitySelector.svelte` reads the name from one screen-reader-only sentence built from `label`, with the visible name hidden from screen readers. It is text only. In `ci.yml` the leg arguments become a quoted array split from the static matrix value. The `tests/ci` and `tests/infra` pins add the `e2e` job name and the new call form. No gate is weakened.
