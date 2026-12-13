# POLY-220e design check (ux-designer)

This check compares the shots of the build at 129c18ad against `docs/DESIGN/styled-screens/custodial-feeds.html`, `linked-entries.html` and the spec § Custodial accounts and their feeds. All 54 states were read at 1280 and at 390. Page shots were read in full; shots longer than 2600px were read to their end.

A finding number below points to the list after the table. ✓ means the state matches.

| State | 1280 | 390 |
|---|---|---|
| cards | ✓ | R1 |
| card-held | ✓ | R1 |
| card-moved | ✓ | R1 |
| card-spans-gap (empty By hand span, opening apart) | ✓ | R1 |
| card-after-unlink | ✓ | R1 |
| card-after-unlink-brokerage | ✓ | R1 |
| menu-fed | ✓ | R1 |
| menu-unfed | ✓ | R1 |
| menu-new | ✓ | R1 |
| menu-ended | ✓ | R1, M3 |
| viewer | F10 | F10 |
| ca-empty (Seedless Co) | ✓ | ✓ |
| add-held-yes | ✓ | ✓ |
| added-custodial | F8 | F8 |
| link-map | ✓ | M1 |
| link-map-empty | ✓ | M1 |
| link-map-error | ✓ | M1 |
| link-map-future | ✓ | M1 |
| link-map-none | ✓ | M1 |
| FORCED link-map-refused | ✓ | ✓ |
| change-ended | ✓ | M1 |
| change-mfa | ✓ | ✓ |
| change-untrack | ✓ | ✓ |
| change-untrack-mfa | ✓ | ✓ |
| unlink-confirm | ✓ | ✓ |
| unlink-confirm-brokerage | ✓ | ✓ |
| unlinking | ✓ | ✓ |
| unlinked | F9 | F9 |
| fr-held | ✓ | ✓ |
| fr-post-selected | M4 | M4 |
| fr-refused-review | ✓ | ✓ |
| fr-refused-row | ✓ | ✓ |
| je-fed | F2 | F2 |
| je-fed-date-error | F3 | F3 |
| je-line-in-feed | F4 | F4 |
| je-picker | ✓ | ✓ |
| je-unfed | ✓ | ✓ |
| opening-unfed | ✓ | ✓ |
| FORCED je-fed-refused | F5 | F5 |
| FORCED je-linked-meanwhile | F5 | F5 |
| move | ✓ | M1 |
| move-earlier | ✓ | ✓ |
| move-earlier-blocked | F1 | F1, M1 |
| move-later | ✓ | ✓ |
| move-later-blocked | ✓ | M1 |
| move-no-reason | M2 | M1, M2 |
| move-nothing-held | ✓ | ✓ |
| move-mfa | ✓ | ✓ |
| FORCED move-moving | ✓ | ✓ |
| FORCED move-refused-hand | ✓ | ✓ |
| FORCED move-refused-posted | ✓ | ✓ |
| FORCED move-refused-role | ✓ | ✓ |
| FORCED move-refused-network | F6 | F6 |
| FORCED moved | F7 | R1 |

The seven findings of the first check are fixed in this build: Journal IDs on the card, the opening balance in the By hand span, counts per span, the help sentence said once, the caution border on change-untrack, no Review button on held rows, and the link style.

## To fix before the verdict

1. **The move-earlier-blocked error prints a bare number.** It reads "the latest 4"; it should read "the latest JE-000004" (spec § Move feed start, "Too early").
2. **je-fed opens already wrong.** Opened from a fed card, Date starts on today, which is past the cap, so the date error shows before anyone types. It should start on the day before the feed start, the last day the account takes (Mar 2, 2025), with the help line and no error.
3. **je-fed-date-error shows the wrong footer hint.** It reads "Enter a description to post."; it should read "Choose a date before Mar 3, 2025 to post." A date that blocks posting outranks an empty description in the hint.
4. **je-line-in-feed shows the date error, not the line error.** The state opens New journal entry from Transactions or the General Ledger (not from the card), dated in the covered range, with Bank Y checking chosen in the picker. The mark sits under line 1's account: "Bank Y checking takes entries by hand dated before Mar 3, 2025, its feed start. Choose an earlier date, or another account." The footer hint reads "Choose a date before Mar 3, 2025, or another account for line 1, to post."
5. **FORCED je-fed-refused and je-linked-meanwhile show no refusal.** The note at the top ("**Not posted.** …", spec § Entries by hand, `in_feed_range`) and the date marked invalid are missing; both shots show the form as opened.
6. **FORCED move-refused-network shows no dialog.** Both shots show the page alone. The dialog stays open with its network note at the top.
7. **The FORCED moved toast differs by width.** At 1280 it reads only "Primary Checking's feed start is now Feb 27, 2025." At 390 it has the full text: "… 4 transactions are waiting in For review." with **Open For review**. Both widths need the full toast.
8. **added-custodial shows the form with a validation error** ("Choose the account type."), not the result. The state is after Add account succeeds: the dialog closed, with the new card or its toast.
9. **unlinked shows no toast.** After the unlink job, the toast reads "Unlinking Bank Y via Plaid. Primary Checking takes entries by hand from Sep 14, 2026." with **See its card**, worded with the seed's names.
10. **The viewer sees "a former member" as the mover.** In Feed start moves, the owner's page names Fiona Feeds, but the viewer's page names "a former member" though Fiona is still a member. Every member sees the mover's name. If a viewer cannot read member names under RLS, that goes to the architect; the page must not call a current member "former".

## Minor

- **M1. On a phone, the dialog footer wraps badly.** The hint and Cancel share one row and the primary button drops to a row of its own. On a phone the hint takes its own row above Cancel and the primary button (spec § Phone).
- **M2. move-no-reason shows "Enter a reason." but leaves the Reason box border neutral.** Mark the box invalid, as the date field is.
- **M3. menu-ended on a phone opens the menu detached from its trigger,** over the totals card. It should anchor to the ⋯ it came from.
- **M4. fr-post-selected lists two identical bullets** ("Corner Market: dated before …"). Lead each with its date and amount, "Mar 7 · Corner Market · −$27.17:", so the two can be told apart.

## Rulings made in this check (spec @ this commit)

- **R1. Phone card row.** The mask and institution leave the name's row and lead the line under it: "··1234 Bank Y · Feed from Mar 3, 2025 · by hand before it". The name row holds the name, ⋯ and the chevron, and the name truncates only when it alone is too long.
- The card line "Feed from Mar 15, 2026 · by hand before it and between feeds" (an account with two feeds) is accepted and added to the spec.
- The Confirm it's you button names the action it confirms (Save, Move feed start), as the step-up component does elsewhere. Accepted.

## Not checked

The "fake" provider name in "at fake" and "via Fake" comes from the demo seed, not from the page.
