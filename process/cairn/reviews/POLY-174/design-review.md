# POLY-174: built screens @ e81d1f31 against the drawings and wording.md (ux-174)

Source: `/Users/mosko/Projects/polycarpic/temp/poly-174-built/`. Every 390 px shot and the desktop shots of the states that differ were read. **Must** means it must be fixed before merge: untrue, broken, or against a condition. **Polish** can follow.

## Differences

| # | State (file) | Width | What differs | Class |
|---|---|---|---|---|
| 1 | entities #pending (50) | desktop | Addresses break mid-word once Resend and Withdraw sit beside them: "ana@example.co / m" and "lee.with.a.rather.long.addr / ess@example-company.c / om". "ana@example.co" reads as a different, real-looking address. **Fix:** the address column gets `min-width: 0` and breaks only after `@` or `.` (`<wbr>` after each, with `overflow-wrap: normal`). Below about 480 px of card width, the buttons wrap under the text, as they already do at 390. | **Must** (untrue) |
| 2 | invitation #offer-no-mfa (46) | both | **Unreachable, not a defect.** `app.second_step_needed()` (0027) holds every account with any seat outside its own unshared Person until it enrols, viewers included, and a pending reset holds anyway. So a seated member always has multi-factor authentication before they can see an offer, and they accept it through Confirm it's you. ux proposes retiring #offer-no-mfa, the role-offer set-up wording, `passkey-offer#offer-waiting` and `dashboard#offer-waiting`, and the flow E3 sentence. The ruling names these states (R-list lines 101 and 112), so the architect drops them there. | Retire (no fix) |
| 3 | passkey-offer #offer-waiting (48) | both | As #2. | Retire (no fix) |
| 4 | Top bar on the dashboard (20, 43, 71) | 390 | The crumb "Dashboard" runs into the entity name: "DashboardAlex Rivera (Person)", "DashboardNora New (Person)". Entities truncates the name with "…"; the dashboard does not. Every invitation path ends on this page. **Fix:** the same `min-width: 0` and `truncate` on the selector name as Entities. | **Must** (broken overlap; may predate this loop, so fix or file) |
| 5 | Top bar on /settings/second-step (46, 48) | both | The crumb reads "Polycarpic", the TopBar fallback, where it should read "Settings". | Polish |
| 6 | entities #pending (50) | both | Invitations are listed closed first (Cancelled, Couldn't join, Expired, Declined, Accepted, Sent), the reverse of the drawing. Live ones (Sent, Accepted and waiting) should lead, then closed ones newest first. | Polish |
| 7 | entities #pending (50) | 390 | "Sent Dec 1 · expires Dec / 8" splits the date. Use a no-break space inside each date ("Dec 8"). | Polish |
| 8 | entities #member-view (26) | 390 | The own-row line "Offered manager by Mona Owner · expires Dec 8" wraps to four lines in the name column beside the badge. Better: let the line take the row's full width under the name. | Polish |
| 9 | invitation #invite-provider (13) | both | "Use a passkey instead" is absent. That is correct only if this test account has no passkey. If it has one, the link must show. | Polish (verify) |
| 10 | Waiting page, Notifications from "Decline one" (45) | desktop | The popover opens at the bottom left of the page, over the form, not from the avatar. It is usable. | Polish |

## Matches (no difference found)

01 signed-out (C6.1) · 02 sign-in held · 03 #confirm-again · 04 sign-up held (line under Create account as drawn) · 05 #cap · 06 sign-up #link-dead · 07 wordmark on a bare page · 10 #invite · 11 #decline-confirm · 12 #invite-confirm ("Confirm and accept") · 13 provider body text · 14 #no-change · 15 #unavailable · 16 #too-many · 17 #link-dead = 18 #wrong-account (identical, signed in) · 19 #already-joined · 20 #invitation-open banner · 21 #invite-declined · 22 #offer · 23 #offer-confirm · 24 #offer-decline-confirm · 25 #offer-open · 27 #notices-member · 28 #offer-owner (duties note) · 29 #offer-declined · 30 #joined · 31 #role-now (manager) · 40 #invite-new · 41 #invite-setup · 42 #invitation-waiting · 43 waiting banner · 44 two accepted ("they all take effect", "Decline one") · 51 viewer row menu · 52 manager row menu · 53 #offer-owner dialog (caution note) · 54 #offer-role · 55 offer Confirm it's you ("Confirm and send") · 57 #invite · 58 invite Confirm it's you · 59 #invite-member ("Offer a role") · 60 #invite-limit · 61 #invite-sent · 62 #notices-owner (cancelled; couldn't join and declined with Open Entities only) · 63 #lower-confirm · 64 #remove-confirm · 65 #lower-returned · 66 send return line · 67 changed meanwhile (named) · 68 #offer-withdrawn (row now Viewer, "Their offer of owner was withdrawn.") · 69 #multi-owner menu · 70 #multi-owner-owner-row · 71 empty Notifications. The sidebar wordmark reads "Polycarpic" at desktop. Card order is own Person first, then by name (68: Family Trust, Ledger Trust, The Moskos).

## Carry-over items (POLY-174 comment from POLY-129)

1. **Provider-only return:** matches where shot (03, 13, 65, 66, 67). Not shot: the Accept return (#invite-returned, #invite-returned-confirm), the Lower/Remove return's Confirm it's you (#lower-returned-you), and the provider body for Lower, Remove and Settings.
2. **New entity opening state and card order:** card order matches. The opening state (#new-entity-start) is not shot.
3. **Self-leave:** out of scope; nothing to compare.
4. **Wordmark:** "Polycarpic" on the sidebar, auth and bare pages. The fallback title shows where a page title is expected (#5).

## Drawn Part 2 states with no screenshot

- entities-access: #withdraw-confirm (listed as not taken), #lower-confirm-you, #lower-returned-you, #remove-confirm-you, #lowered, #removed, #offer-confirm's after-row, #new-entity-start
- Status lines with no state: withdraw ("Invitation to … withdrawn."), resend / re-invite / offer again ("… sent again …"), the unnamed changed-meanwhile line
- invitation: #invite-returned, #invite-returned-confirm
- passkey-offer #offer-waiting and the role-offer set-up (47): the shots show the hold page instead (#2, #3)
- dashboard #offer-waiting (49, not taken) and #role-now for the owner role
- invitation-email: neither email is shot, nor the M1 fallback ("Someone", "an entity", and the left-out line)

## Re-check of frontend-174's d952779d (retaken 20, 43, 50, 56, 71; new 72–77)

| # | State (file) | Result |
|---|---|---|
| 1 | entities #pending (50) | **Fixed.** Addresses break only after `@` or a dot at both widths ("lee.with.a.rather.long.address@ / example-company.com"). |
| 4 | Dashboard top bar (20, 43, 71) | **Fixed.** The name truncates ("Alex Rivera (P…") and the crumb stays whole. |
| 6 | Invitation order (50) | **Fixed.** Live first (Sent, Accepted and waiting), then closed, newest first. |
| 7 | Dates (50) | **Fixed.** "Dec 8" stays together. |
| — | #withdraw-confirm (56) | Matches: the title, body and destructive Withdraw. |
| — | Withdraw status (72) | Matches: "Offer of manager to Alex Rivera withdrawn." The row's offer line is gone. |
| — | Resend status (73) | Matches: "Invitation sent again to ana@example.com. The earlier link no longer works." |
| — | #invite-returned (74) | Matches: the note, and the "once more" line above Accept. |
| — | #invite-returned-confirm (75), #lower-returned-you (76) | Matches: no password field; the code, a passkey or a backup code; "Confirm and accept" / "Confirm and lower". |
| 11 | #new-entity-start (77) | Matches except the subtitle. It reads "Each entity keeps its own books."; Part 2 adds "You can share it with others once it exists." (wording.md §1). **Polish** (one string). |

Still open: polish items 5, 8, 9 and 10 above, and #11. No must-fix is left. Still not shot: both emails and the M1 fallback, #lower-confirm-you, #remove-confirm-you, #lowered, #removed, the unnamed changed-meanwhile line, and #role-now for the owner role.
