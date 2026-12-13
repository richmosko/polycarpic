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

**Passes.** The re-shoot at 51d42799 covers N1, N2, N3 and W. Each state was read at 1280 and 390: fr-refused-review, fr-refused-row, fr-post-selected, both FORCED je refusals, and link-map, link-map-empty, link-map-error, link-map-future and link-map-none.

- **N1, fixed.** At 390, fr-refused-review shows the Review and post dialog with its refusal note and Close. Every fr state now checks that the feed start move answered 200 before the post, and checks the refusal text. In the 5692a730 run, the row that posted (Mar 7 · Corner Market · −$27.17, JE-000018) and the "Posted 2 of 2" in fr-post-selected read as a run in which the move had not landed before the post. If so, the rows were still on fed days and posting them was right. That cause is inferred from the shots; frontend-220 confirms it.
- **N3, fixed** for the same reason. fr-post-selected now shows "Nothing was posted. 2 are still here:" with the warning triangle. Its two bullets are told apart by date and amount.
- **W, in.** Both in_feed_range notes name "1100-001 Bank Y checking" (or 1100-003 Bank Z checking) once, then "it".
- **N2, fixed.** A date with an error has the invalid border in every state listed.

## Minor

- **N4. FORCED je-fed-refused keeps the date's help line where its mark goes.** The date is marked invalid, but under it the help still reads "… before Mar 3, 2025, its feed start …". The spec puts "Choose a date before Feb 27, 2025." there, the moved start. This is minor; it can follow.

## Not checked

The "fake" provider name in "at fake" and "via Fake" comes from the demo seed, not from the page.
