# POLY-166: built screens compared with DESIGN

Build ada9e4ff screenshots and `checks.txt` (frontend-166, `temp/poly-166-built/`), compared with `docs/DESIGN/styled-screens/entities-locked.html`, `second-step-required.html` and index.html flow 5.11 "Locked entities" at 04ce163d. Desktop is 1280 px and phone is 390 px; only light mode was checked.

| State | Desktop | Phone | Result |
|---|---|---|---|
| n4 Entities: banner, Person card, one locked card | match | match | The words, `Locked` badge, dashed card and **Set up MFA** match. The heading row (h1 Entities, New entity) and the Person card's "Only you…" with Invite member are the existing Entities build; DESIGN's drawing leaves them out. This is not a difference in the lock. |
| n4 selector open | match | match | There is one disabled row, "4 locked entities" / "Set up MFA to open them" / "Locked", then Set up multi-factor authentication and Manage entities. The accessible name, the arrow keys reaching the row, and Enter or a click doing nothing are confirmed in `checks.txt`. |
| n4 Dashboard, no redirect | match | match | The Person is current and nothing redirects. The Dashboard placeholder is unrelated to this loop. |
| n4 unlocked (after Done) | match | match | The status line "Multi-factor authentication is on. Your 4 locked entities are open." takes focus, all 5 cards show, the document is the same one (no reload), and Dismiss removes the line. |
| n4 unlocked, selector open | match | — | Every entity is listed and the locked row and the set-up item are gone. No phone shot. |
| n1 Entities and selector | match | match | The one-entity words match flow 5.11 "One locked entity" (banner, card, row and button name). |
| nothing3 / nothing1, Dashboard and Entities | match | match | The selector reads "No entity" (disabled). Heading, body and button match for 3 entities and for 1. |
| Typed locked id | match | — | The page opens on the user's Person and nothing names the locked entity (`checks.txt`). |
| reset-held page | **differs** | **differs** | (1) The selector shows "Mosko (Person)" (disabled). DESIGN said "No entity". **Ruled: the build stands**, and DESIGN was corrected at 04ce163d. (2) The build shows a **Sessions** tab beside Sign-in. DESIGN draws the panel alone ("Nothing else of Settings shows here") and the redirect exempts one route, so the tab either redirects back or opens a second route. It is carried over from POLY-150's build. seceng should confirm which, and if it opens, whether it may stay. |
| reset-held dialog | match | match | Step 1 of 3, the password, and Cancel / Continue match `second-step-dialog.html`. |
| Roll-up map | not built | not built | This matches criterion 3: the map is drawn in DESIGN for later. |

Console errors: none (n4). Dark mode was not shot.
