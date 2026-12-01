# POLY-133 design review: built against drawn

Built: frontend-133's 32 screenshots at `cb5cc80a` (phone 390 and desktop 1280, light and dark; users mona = owner of five entities, the current one with four members; nora = one entity; alexr = viewer). Drawn: `docs/DESIGN/styled-screens/phone-shell.html` and the desktop styled screens. Code read at `cb5cc80a` where a screenshot alone could not settle it.

Kinds: **fix before merge** = untrue, broken, or unlike the drawing in a way a user sees; **follow-up** = a difference that predates this loop or needs a DESIGN change, not a build change.

## Phone (390), light and dark

| State | Built shot | Result | What differs | Kind |
|---|---|---|---|---|
| `#closed` / `#several`: name, cluster 3 + "+N", chevron | mona-closed | match | 24px circles, −8px overlap, 2px ring in the surface colour, "+1" outlined chip; More actions absent (no route has actions) | — |
| `#one-entity` | nora-closed | match | own circle only | — |
| Viewer cluster (seceng §3) | alexr-closed | match | one circle, no "+N" | — |
| `#switcher-open`: flat list, own role | mona/nora/alexr-selector-open | match | full-width menu, 52px rows, initial circle, "Type · Role", check, `--accent` current row, Manage entities after a divider | — |
| `#menu-open`: sheet | mona/nora-sheet-open | match | geometry, brand row and Close menu, 8 items, scrim, chevron up | — |
| Sheet: current nav item, dark | dark sheet-open | differs | label is near-black on the `--sidebar-accent` fill; drawn in `--sidebar-accent-foreground` (blue). The docked sidebar has the same style today | follow-up |
| Sheet / sidebar avatar circle | sheet-open, desktop | differs | grey `--sidebar-border` fill; drawn `--secondary` with blue initial, 34px in the sheet. Predates this loop (docked sidebar) | follow-up |
| `#menu-avatar`: icons | sheet-avatar-menu | differs | items have no icons; drawn with an icon per item (Lucide user, settings, bell, sliders-horizontal, moon, log-out) | **fix before merge** |
| `#menu-avatar`: divider | sheet-avatar-menu | differs | divider sits between Preferences and Theme, and none before Log out; drawn: no divider above Theme, one divider above Log out | **fix before merge** |
| `#menu-avatar`: Profile and Preferences greyed | sheet-avatar-menu | differs | shown disabled; that is true (neither page exists), and DESIGN's rule is that a page that does not exist is never a live link. The drawing shows them enabled and is the side to change | follow-up (ux-designer, DESIGN) |
| `#menu-avatar`: Theme control, Keyboard shortcuts hidden, opens upward | sheet-avatar-menu | match | — | — |
| `#no-entity`, `#drill-down`, `#more-open` | not captured | not checked | no seeded user without an entity; no drill-down route; no route passes actions | — |

## Desktop (1280), light and dark

| State | Built shot | Result | What differs | Kind |
|---|---|---|---|---|
| Trigger: name + cluster | mona/nora/alexr-closed | match | circles measure 24px with the 2px surface ring (`size-6`, `border-2`), so the visible fill is 20px, as drawn; they read smaller only at 1× | — |
| Selector open | *-selector-open | match | 260px, right-aligned, same rows as the phone | — |
| Top row: "Home /" crumb | *-closed | differs | built shows "Home / Dashboard"; DESIGN's top row shows the page's own crumbs only ("Dashboard") | **fix before merge** |
| Top row: border and surface | *-closed | differs | built has a bottom border on a 56px bar; DESIGN's top row has no border and is not a header surface (§ Layout & shell 2) | **fix before merge** |
| Sidebar, docked | *-closed | match apart from the avatar circle above | — | — |

## Counts

Fix before merge: 4 (avatar menu icons; avatar menu divider; "Home /" crumb; top-row border). Follow-up: 3 (current nav item colour in dark; avatar circle fill; Profile/Preferences drawn enabled).

## Re-check at f73c95dc

frontend-133's 12 re-shot screenshots (phone 390 and desktop 1280, light and dark: closed, selector open, avatar menu).

| Fix before merge row | Result | Evidence |
|---|---|---|
| Avatar menu: icons | fixed | phone sheet avatar menu, light and dark: an icon on every item; desktop avatar menu likewise |
| Avatar menu: divider | fixed | phone: no divider above Theme, one divider directly above Log out; desktop: one divider above Log out |
| Desktop top row: "Home /" crumb | fixed | desktop closed and selector open, light and dark: "Dashboard" only |
| Desktop top row: border | fixed | desktop closed and selector open, light and dark: no bottom border |

4 of 4 fixed. One further desktop-only difference, which predates this loop: the wide avatar menu shows "Shortcuts" with no icon (drawn "Keyboard shortcuts" with one) and Theme as a three-item radio list (drawn as one Theme row). Kind: follow-up.
