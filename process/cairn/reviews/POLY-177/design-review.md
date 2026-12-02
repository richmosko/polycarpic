# POLY-177 / POLY-178 design review: built against drawn

Built: frontend-177's 52 PNGs and `emails-rendered.txt` in `/Users/mosko/Projects/polycarpic/temp/poly-177-built/` (frontend source at ac9e485e). Drawn: DESIGN at fe1af5b6 (`not-found.html`, `phone-shell.html`, `dashboard.html`, design-system-spec.md § Page status, § Sidebar, § Header, § Invitations), and POLY-174's drawings and `process/cairn/reviews/POLY-174/wording.md` for the states never looked at as built. Every shot was read: 390 first, light and dark, then desktop.

Kinds: **fix before merge** = untrue, broken, or unlike the drawing in a way a user sees; **follow-up** = a difference that predates this loop or needs a DESIGN change, not a build change.

## Phone (390), light and dark

| # | State | Result | What differs | Kind |
|---|---|---|---|---|
| 01 | Entities, avatar circle in the top-row cluster | match | `--secondary` fill and blue initial in both modes | — |
| 02 | `/settings/sessions` title | match | top row reads "Settings" | — |
| 03 | Signed-in 404 | match | title, Error 404, heading, body, full-width Go to Dashboard, shell whole, no "more" | — |
| 04 | New entity dialog | match | both subtitle sentences | — |
| 07 | Waiting page, Notifications | match | bottom sheet, 12px insets, over the scrim | — |
| 10 | Confirm it's you, Lower and Remove | match | "Lowering Lee Lower to viewer on Ledger Trust needs a fresh check. You won't be asked again for 5 minutes.", Confirm and lower; Remove destructive, Confirm and remove | — |
| 11 | Rows after Lower and Remove | match | "Lee Lower is now a viewer of Ledger Trust." above the cards; the row reads Viewer; Remy Remove gone from Ledger Trust | — |
| 12 | Unnamed "changed while you were signing in" line | differs | the words match wording.md; the line carries the check icon, which says something applied when nothing did. Drawn now: Lucide `info` in `--muted-foreground` (spec § Invitations, Row menu) | **fix before merge** |
| 13 | "You're now an owner" banner | match | wording.md line 99 exactly, Dismiss under the text | — |
| 15 | Provider sign-in-again dialog | match | "Use a passkey instead" shown, the account having a passkey; Sign in again to confirm with the Google mark | — |

## Desktop (1280), light and dark

| # | State | Result | What differs | Kind |
|---|---|---|---|---|
| 01 | Current nav item and avatar circle | match | dark: `--sidebar-accent-foreground` blue label on the pale fill, semibold; avatar `--secondary` with blue initial; light likewise | — |
| 02 | Settings title | match | — | — |
| 03 | Signed-in 404 | differs (slightly) | the block starts about 30px higher than drawn (rings meet the top row) and in light mode the mark tile shows no 1px inset edge, so it reads as a soft blob | follow-up |
| 04 | New entity dialog | match | — | — |
| 05 | Account menu | match | icons on every item, Theme one row with Light/Dark/Auto, "Keyboard shortcuts" with `keyboard`, one divider above Log out. Keyboard shortcuts is muted like Profile and Preferences: true (no page yet), and DESIGN now says so | — |
| 06 | Dashboard, no "More actions" | match | no icon, no separator | — |
| 07 | Waiting page, Notifications centred | differs | the scrim dims the form pane but not the illustration pane: the art stays at full brightness beside a modal, light and dark. Drawn: a modal over a scrim covering the viewport | **fix before merge** |
| 10, 11, 12, 13, 15 | as above | match, 12 as above | — | as above |

## Emails (`emails-rendered.txt`)

| State | Result |
|---|---|
| Invitation, normal (manager) | match: subject, "to help manage … as a manager", role sentence, link, MFA paragraph, expiry |
| Role offer, normal (owner) | match: subject, "where you're a manager now", owner sentence, "you stay a manager" |
| Invitation, link-shaped names | match: "Someone", "an entity", the left-out line directly under the first line (wording.md 175–180) |
| Role offer, link-shaped names | match, "You'll see the full offer after you sign in." |

## Follow-ups (not in this loop's build)

- **Doubled page title** (Entities, Settings): the top-row title and an on-page `h1` with the same word, at 390 most visibly. The Entities drawing has it too, so DESIGN changes first (ux-designer): the on-page heading row keeps its button and drops the repeated title.
- **Sessions page** (`/settings/sessions`): undrawn and unstyled: a bare table with raw ISO timestamps that wrap at 390. Design first, then build.
- **404 placement and mark edge** at desktop (row 03 above).
- **Dark mode disabled primary** (New entity, Create entity): at 50% on the dark card it reads close to enabled. Predates this loop.

## Drawn states with no built screenshot, and what each rests on

- **Server error (`#error`, 500 and above):** no fixture reaches a 5xx; rests on `src/routes/error-page.test.ts` and `src/error-html.test.ts`.
- **Signed out (`#signed-out`):** the hook sends a signed-out visitor to sign-in first, so no route reaches it; rests on `error-page.test.ts` (signed-out case).
- **No entity:** not reachable by fixture (own Person always present); rests on `src/lib/shell/entity-selector.ssr.test.ts`.
- **Phone menu sheet, current item and avatar circle (178-1, 178-2 at 390):** not shot; the criterion names the phone sheet. A 390 `#menu-open` shot, light and dark, is needed before merge to close it.
- **`/settings/second-step` title (177-2):** shot on `/settings/sessions`; the same prefix rule serves both.
- **Drill-down back link and open "More actions":** no route has either (moved to the issue that builds one).
- **Older emails' "Polycarpic" capital P (177-6):** not in the rendered set; rests on the mail tests.

## Counts

Fix before merge: 2 (row 12 icon; row 07 scrim). Shot needed before merge: 1 (phone sheet at 390). Follow-up: 4. Matches: 9 of 10 states at 390, 9 of 12 at desktop, 4 of 4 emails.

## Re-check at 7c61b7b5

frontend-177's re-shots: 07 (desktop and 390), 12 (unnamed form) and 12b (the signed-in-again line), 16 (phone menu sheet at 390), light and dark.

| Row | Result | Evidence |
|---|---|---|
| 12: icon on the "Nothing was changed" line | fixed | Lucide `info` in `--muted-foreground` at 390 and desktop, both modes; 12b "You’re signed in again. Nothing has been sent yet." carries `info` too, which is right (nothing applied) |
| 07: scrim over the illustration | withdrawn, no defect | measured by frontend-177: the overlay is topmost over the whole 1280×800 viewport at 40% black, and the art's mean RGB falls by ×0.6 when the panel opens. The art is dark, so the dimming is hard to see. Follow-up: use the phone sheet's scrim (`oklch(0.12 0.01 230 / 48%)` with a 3px backdrop blur) for every modal, so dark content behind it reads as covered |
| Shot needed: phone menu sheet (178-1, 178-2 at 390) | match | dark: the current item "Entities" in `--sidebar-accent-foreground` blue on `--sidebar-accent`, semibold; the avatar a `--secondary` circle with a blue initial. Light: likewise with the light-mode tokens |

Fix before merge left: 0. Follow-ups: 5 (the four above and the shared modal scrim).
