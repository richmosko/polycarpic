# POLY-174c: design additions (ux-designer)

Strings are in `wording.md`; states are in `docs/DESIGN/styled-screens/`.

## 1. Provider-only return to the action

Drawn: `login.html#confirm-again`, `entities-access.html#lower-returned` → `#lower-returned-you`, `invitation.html#invite-returned` → `#invite-returned-confirm`, and the provider variant's text in `invitation.html#invite-provider`. Sequence and fallbacks: `wording.md` §5.

- **Return pages, proposed for seceng's list:** `/entities` (Lower, Remove) and the invitation page opened as View offer opens it (Accept, flow C A4.4). `/settings/second-step` stays for the Settings actions that already return there.
- **What comes back is the decision, not the action.** The page reopens the action's own confirmation with a note that nothing has changed yet, and pressing it opens Confirm it's you once. It never applies on arrival, so a crafted return cannot act.
- **The address carries no action.** The tab keeps the pending action, as the set-up dialog's `poly-setup-resume` already does, because a provider sign-in comes back with no `next`. ux has no view on the exact carrier; the words do not depend on it.
- **The check on return:** a sign-in does not count as Confirm it's you (process/DECISIONS.md 2026-12-01: the database stamps a fresh check only for a passed Confirm it's you or a first set-up). So the press opens Confirm it's you once, with no password field: the code, a backup code or a passkey (`entities-access.html#lower-returned-you`, `invitation.html#invite-returned-confirm`). Passing it applies the action.
- **Build gap to close:** the built `ConfirmItsYou.svelte` shows the error "Sign in again to confirm it's you." with a text link, then sends the person to `/sign-in?next=%2Fsettings%2Fsecond-step`. The drawing has the provider-variant body and a **Sign in again to confirm** button with the provider's glyph, and comes back to the page the check was for.

## 2. New entity opening state and card order

- **`entities-access.html#new-entity-start`** draws what is built: no type selected, no Tax classification field, Create entity `aria-disabled` and described by "Choose a type." under the form, Name empty. The first type card holds the tab stop. The app needs no change.
- **Card order:** your own Person first, then by name, ignoring case (ties by id). This is what `listMyEntities` does (`ORDER BY own_person DESC, lower(name), id`), and the switcher uses the same order. The drawings now follow it: Rivera Household before The Moskos in every state and in the switcher. DESIGN spec § Invitations and role offers → Entities screen states the rule. The app needs no change.

## 3. Wordmark: **Polycarpic**

The product name is a proper noun. Every sentence, email, page title and drawing (48 places) already reads "Polycarpic", and the brand mark carries no lettering that would argue for a lower-case logotype. **The app changes.** It is not one line but five strings: `apps/web/src/lib/shell/Sidebar.svelte:55`, `apps/web/src/lib/shell/TopBar.svelte:15` (fallback title), and `apps/web/src/routes/sign-in/{cancel-method,forgot,reset}/+page.svelte` (the bare pages' wordmark). DESIGN index's bare-pages line now reads `Polycarpic`.

## 4. Part 2 drawings checked against the Part 1 build

Fixed in the drawings:
- `#lowered`, `#offer-withdrawn`: Jo Lee's row now reads Viewer. In `#removed` the row is gone. Each had shown the row unchanged.
- The only-you line includes Person, since Person is creatable (DECISIONS 2026-12-01).
- `#pending`: a **Cancelled: the entity now has two owners** invitation row was missing. A seated member's closed-offer line with **Offer again** was missing too (Jo Lee, "Declined owner · Nov 29").
- Offer role → Confirm it's you was not drawn: added `#offer-confirm`. The invite check's button is now **Confirm and send**, matching Part 1's "Confirm and lower".
- "use Offer role on their row" is now "use Offer a role on their row", the menu item's real name. The owner notice says "the person who runs Polycarpic", not "the operator".
- A seated member cannot lack multi-factor authentication (`app.second_step_needed()` holds any seat on a shared entity), so a role offer has no set-up or waiting state; it is accepted through Confirm it's you.
- The emails overflowed at phone width (the header values did not wrap). Fixed in `invitation-email.html`.

Step-up on Lower/Remove, the 403 `step_up_required` → Confirm it's you → resend sequence, and the 409 reasons match the Part 2 drawings with no other change. Every `{code}` maps to a fixed text (`wording.md` §7).

**Every Part 2 row of the flow's "Screens and states" table now has a drawn state.** Each state was opened at 1280, 960 and 390 px in headless Chromium (92 states per width across `entities-access`, `invitation`, `passkey-offer`, `sign-up`, `login`, `dashboard`, `invitation-email`; predicate: no page-level horizontal scroll and no dialog, menu, card, member row or banner past the viewport). Every state passes at all three widths except one item outside Part 2:
- `dashboard.html` at 390 px: the dashboard's own summary card grid scrolls sideways (cards at 303–607 px). The Part 2 banners on it fit. This is the dashboard layout, not this loop's; it needs a follow-up if the built dashboard does the same.
