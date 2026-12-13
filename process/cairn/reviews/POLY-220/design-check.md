# POLY-220e design check (ux-designer)

This check compares the shots of the build at 5692a730, and its re-shoot at 51d42799, against `docs/DESIGN/styled-screens/custodial-feeds.html`, `linked-entries.html` and the spec § Custodial accounts and their feeds. All 54 states were read at 1280 and at 390. Page shots were read in full; shots longer than 2600px were read to their end.

A finding number below points to the list after the table. ✓ means the state matches.

| State | 1280 | 390 |
|---|---|---|
| cards | ✓ | ✓ |
| card-held | ✓ | ✓ |
| card-moved | ✓ | ✓ |
| card-spans-gap (empty By hand span, opening apart) | ✓ | ✓ |
| card-after-unlink | ✓ | ✓ |
| card-after-unlink-brokerage | ✓ | ✓ |
| menu-fed | ✓ | ✓ |
| menu-unfed | ✓ | ✓ |
| menu-new | ✓ | ✓ |
| menu-ended | ✓ | ✓ |
| viewer | ✓ | ✓ |
| ca-empty (Seedless Co) | ✓ | ✓ |
| add-held-yes | ✓ | ✓ |
| added-custodial | ✓ | ✓ |
| link-map | ✓ | ✓ |
| link-map-empty | ✓ | ✓ |
| link-map-error | ✓ | ✓ |
| link-map-future | ✓ | ✓ |
| link-map-none | ✓ | ✓ |
| FORCED link-map-refused | ✓ | ✓ |
| change-ended | ✓ | ✓ |
| change-mfa | ✓ | ✓ |
| change-untrack | ✓ | ✓ |
| change-untrack-mfa | ✓ | ✓ |
| unlink-confirm | ✓ | ✓ |
| unlink-confirm-brokerage | ✓ | ✓ |
| unlinking | ✓ | ✓ |
| unlinked | ✓ | ✓ |
| fr-held | ✓ | ✓ |
| fr-post-selected | ✓ | ✓ |
| fr-refused-review | ✓ | ✓ |
| fr-refused-row | ✓ | ✓ |
| je-fed | ✓ | ✓ |
| je-fed-date-error | ✓ | ✓ |
| je-line-in-feed | ✓ | ✓ |
| je-picker | ✓ | ✓ |
| je-unfed | ✓ | ✓ |
| opening-unfed | ✓ | ✓ |
| FORCED je-fed-refused | ✓ | ✓ |
| FORCED je-linked-meanwhile | ✓ | ✓ |
| move | ✓ | ✓ |
| move-earlier | ✓ | ✓ |
| move-earlier-blocked | ✓ | ✓ |
| move-later | ✓ | ✓ |
| move-later-blocked | ✓ | ✓ |
| move-no-reason | ✓ | ✓ |
| move-nothing-held | ✓ | ✓ |
| move-mfa | ✓ | ✓ |
| FORCED move-moving | ✓ | ✓ |
| FORCED move-refused-hand | ✓ | ✓ |
| FORCED move-refused-posted | ✓ | ✓ |
| FORCED move-refused-role | ✓ | ✓ |
| FORCED move-refused-network | ✓ | ✓ |
| FORCED moved | ✓ | ✓ |

Every finding of the check at 129c18ad is fixed in this build: F1 to F10, M1 to M4 and the phone card row (R1). The viewer's card reads "a manager". The unlink toast shows when the job starts (unlinking), with **See its card**; unlinked shows the page after it, with the toast gone. That is accepted.

## Verdict

**Passes. Final, on shots of 0d7ba63d at 1280 and 390.** The re-shoot at 51d42799 covers N1, N2, N3 and W. These states were read in it at 1280 and 390: fr-refused-review, fr-refused-row, fr-post-selected, link-map, link-map-empty, link-map-error, link-map-future and link-map-none. The shots of 425c4647, and of 0d7ba63d, were read at 1280 and 390: adjust, adjust-date-error, opening, opening-unfed, opening-date-error, FORCED opening-refused-feed, FORCED opening-refused-entry, FORCED opening-refused-feed-moved, FORCED je-fed-refused and FORCED je-linked-meanwhile. Their text is the "{date}, its feed start" wording throughout. N4, P2, P3 and P4 are fixed. At 0d7ba63d each opening refusal is worded from the answer's `bound`: opening-refused-feed-moved (loaded Mar 3, As of Mar 2, answer Feb 20, bound feed) reads "its feed start" in the note, the mark and the help, with the hint and an `aria-disabled` Post. opening-refused-entry reads as the entry form.

- **N1, fixed.** At 390, fr-refused-review shows the Review and post dialog with its refusal note and Close. Every fr state now checks that the feed start move answered 200 before the post, and checks the refusal text. Cause, from the database on a reproduction: in the 5692a730 run the script moved the feed start to Mar 8. The 10-per-minute map limit answered 429, and the script went on. The row that posted, Corner Market −$27.17 dated Mar 7, 2025 (JE-000018), was inside Primary Checking's feed (start Mar 3) at that moment. No row kept by hand posted. It is not a page fault.
- **N3, fixed** for the same reason. fr-post-selected now shows "Nothing was posted. 2 are still here:" with the warning triangle. Its two bullets are told apart by date and amount.
- **W, in.** Both in_feed_range notes name "1100-001 Bank Y checking" (or 1100-003 Bank Z checking) once, then "it".
- **N2, fixed.** A date with an error has the invalid border in every state listed.

## Fixed in this loop

- **N4, fixed at d1a3b560.** After an in_feed_range refusal, "Choose a date before Feb 27, 2025." takes the date help line's place.
- **P1, fixed.** At 390, adjust and adjust-date-error are shot scrolled in the dialog's own body: Date, the mark "Choose a date on or after Mar 3, 2025." and the help "… From Mar 3, 2025, its feed start: …" are in view.
- **P2, fixed.** Cancel and the primary button stay one group. A hint that does not fit beside them takes its own row above them (opening-date-error at 1280).
- **P3, fixed.** je-fed-refused (Mar 1 against Feb 27) and opening-refused-entry (Feb 20) show the mark, the invalid border, the footer hint and an `aria-disabled` Post. opening-refused-feed shows its note only. Its feed start is already the form's cap, so no date the form lets through can be refused against it. The case that is real, a start moved earlier after the form opened, waits on the before_feed bound kind (architect).
- **P4, fixed.** After an in_feed_range refusal, Post entry is `aria-disabled`, with the footer hint "Choose a date before Sep 11, 2026, or another account for line 1, to post." or "Choose a date before Feb 27, 2025 to post."
- **Ruled, not a finding: the adjust-date-error footer reads "Choose decrease or increase to post." with the date in error.** Spec § Adjust balance, Footer: the first match wins, so direction comes before amount, reason and the date hints. The direction is unset in that shot.

The card's gloss ("Its feed start (the bank feed's start date) is the first day its imports count from…") and the Move feed start help ("The first day {name}'s imports count from (the bank feed's start date)…") stay as they are. They define the term; the "{date}, its feed start" form is for a date bound.

## Not checked

The "fake" provider name in "at fake" and "via Fake" comes from the demo seed, not from the page.
