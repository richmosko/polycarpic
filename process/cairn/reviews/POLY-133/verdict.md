# POLY-133 verdict (architect, gate 4)

**Built sha: `f73c95dc`.** I checked each section against the code at that sha (`git show f73c95dc:<path>`), not against the reports. Supporting records: qa's gate `gate.md` @ 7ff3861d (full web e2e 203 passed, 543 s against main's 181 in 536 s; lint, layers, ci, typecheck and unit all clean); seceng's pass `security-review.md` @ 23756eaf (S1–S16, C1 met); ux's table `design-review.md` @ ab01c13f. I ran no suite.

**Verdict: pass.**

## Ruling against code

| Section | Result | Evidence at f73c95dc |
|---|---|---|
| R1 resolver | pass | `lib/shell/shell-data.ts`: `ENTITY_HINT`, `SwitcherEntry`, `Cluster`, `readEntityHint` (≤64, lowercase UUID, list match, returns the list's id), `resolveEntity` (asked → hint → first, list ids only), `clusterOf` (own first, ≤3 initials, count of visible rows), `withEntity`. `entityHref`/`currentEntity` are gone from `entity-switcher.ts`. |
| R2 read | pass | `packages/auth/src/web.ts` l.103 `myShell`: `entitiesOf` + `membersOf` in one `withSession`. No SQL, no migration. |
| R3 layout | pass | `routes/+layout.server.ts`: `myShell` after the held/no-handle return. Returns `switcher`, `current` and `cluster` (current entity only). |
| R4 landing | pass | `routes/+page.server.ts`: hint against `listMyEntities`, `Location` from the list id via `withEntity`, else `myLandingEntity`. No cookie is written. |
| R5 writer | pass | `lib/shell/entity-hint.ts` writes the S3 string; `+layout.svelte` `$effect` writes `data.current` only. |
| R6 carrier | pass | Sidebar NAV (`withEntity(item.href, …)`), AvatarMenu Settings, Manage entities, and the switch (`withEntity(page.url.pathname, id)`). The breadcrumb Home link no longer exists (lead's call 1 below), so R6's breadcrumb row is void. |
| R7 selector | pass | `EntitySelector.svelte`: name, cluster (text initials, `+{count−3}` chip), list rows with an initial and "Type · Role". Held and No-entity branches kept. |
| R8 / A2.2 fold | pass | `app.css` `--breakpoint-md: 47.5625rem` and `rail` at the same width; `app.html` `viewport-fit=cover`; `shell-phone.spec.ts` tests 760 (sheet) and 761 (docked). `lib/auth/auth.css` is untouched, as ruled. |
| R10 paths | pass | The diff `main..f73c95dc` under apps/ and packages/ touches only the R10 and A2 paths plus qa's test files. `icons.ts` (frontend, static paths) and `serve.ts` (qa, one seeded user) are small extras, both read by seceng. |
| R11 tests | pass | The `shell-data`, `entity-hint` (C1), `page.server`, `layout.server` and `entity-selector.ssr` tests, plus the `entities.spec` and `shell-phone.spec` e2e, exist. The red-first record is in gate.md. e2e growth is +7 s against the 60 s guard. |
| A1 S16 | pass | `withEntity` regex `/^\/(?![/\\])/`, else `/dashboard`. |
| A2 sheet | pass | `MenuSheet.svelte` is a bits-ui Dialog (`aria-label="Menu"`, scrim, Esc) wrapping `Sidebar variant="sheet"`. Focus goes to the current item on open and to Open menu on close; after following a link it goes to `#page-title`. It also closes on `matchMedia` widening and on a left swipe. The sheet variant ignores `rail:` and writes no `sidebar:state`. TopBar: Open menu with `aria-haspopup`, `aria-expanded` and `aria-controls="app-menu"`, two tiers below the fold. AvatarMenu `placement="up"`: opens upward, segmented Theme, no Shortcuts item. |
| A2.6 No entity | pass | `entity-selector.ssr.test.ts` through `svelte/server`. The plugin loaded, so the fallback was not needed. |
| A3.1 own role | pass | `SwitcherEntry.role` = `EntitySummary.role`. The row reads "Trust · Owner"; e2e asserts "· Viewer". |
| A3.2 More actions | pass | `{#if more}` only. No route passes it, and `shell-phone.spec.ts` asserts none renders at 390. |
| A4 trigger name | pass | One sr-only `Entity: {label}. Switch entity` plus the `aria-hidden` visible label, with the cluster and chevron `aria-hidden`. No `aria-label` on the trigger. qa's exact-name row is green, and axe runs with no rule disabled. |

## Design review (ux-133, built @ cb5cc80a against drawn, 390 and 1280, light and dark)

The four fix-before-merge rows are fixed in code at f73c95dc. The avatar menu has icons per item (`AvatarMenu.svelte` l.50–112) and one divider, above Log out. The "Home /" crumb is gone, and the top row has no border (`TopBar.svelte`). The three follow-ups are listed below. Not captured as built: `#no-entity` (covered by the SSR test), `#drill-down` (no route has one) and `#more-open` (no route has actions).

## The lead's calls, recorded

1. The desktop "Home /" crumb and the top-bar border were removed at the design review, so R6's breadcrumb carrier row goes with them.
2. The wide-screen "more" icon (DESIGN: always shown, with an empty menu) is left unbuilt until the first page with actions.
3. The lead's browser walk as the viewer on desktop passed: a switch stays on the screen, links keep the entity, `/` lands on the last-viewed entity, a hostile `?entity=` reaches nothing, and a switch from `//evil.example` lands on `/dashboard`. Chrome would not go below about 500px, so **phone width rests on qa's 390px specs and the design-review screenshots, not on a hand walk.**

## Docs

ARCH §2.4 states the phone sheet as current behaviour, and the selector row states R1–R6 and S16. SECURITY's client-cookie item states `poly-entity` and the `?entity=` rule. DESIGN carries § Phone shell and § Avatar cluster. CI's job split (POLY-133g) is outside this verdict.

## Follow-ups (not fixed here)

- **Design (ux-133's three):** the sheet's current nav item in dark uses near-black ink where `--sidebar-accent-foreground` is drawn; the avatar circle fill is grey where `--secondary` is drawn (both predate this loop and apply to the docked sidebar too); DESIGN draws Profile and Preferences enabled, but they are disabled because the pages do not exist, so the drawing should change.
- **Wide-screen "more" icon:** to build with the first page that has actions (call 2).
- **Nesting under parents and the No access row** in the switcher: with the parent roll-up issue (lead decision 3).
- **`sidebar:state` and `poly-theme` lack `Secure` on https** (seceng conditions, out of scope): POLY-134.
- **Hint survives sign-out** (S9 accepted): clearing it at Log out is optional hardening.
- **No phone hand walk:** a check on a real iPhone, or an emulator at 390, before the viewer the Principal has in mind uses it.
- **`#drill-down` back link** (spec § Phone shell): unbuilt until a drill-down route exists.
