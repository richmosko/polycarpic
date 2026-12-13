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
| FORCED je-fed-refused | P3 | P3 |
| FORCED je-linked-meanwhile | P4 | P4 |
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

**Passes except P1 to P4, open.** The re-shoot at 51d42799 covers N1, N2, N3 and W. These states were read in it at 1280 and 390: fr-refused-review, fr-refused-row, fr-post-selected, link-map, link-map-empty, link-map-error, link-map-future and link-map-none. The shots of d1a3b560 were read at 1280 and 390: adjust, adjust-date-error, opening, opening-date-error, FORCED opening-refused-feed, FORCED opening-refused-entry, FORCED je-fed-refused and FORCED je-linked-meanwhile. Their text is the "{date}, its feed start" wording throughout. N4 is fixed in both je refusals at both widths. opening-unfed was not shot again. Its shot from the 51d42799 run stands, since the account has no feed and none of its text changed.

- **N1, fixed.** At 390, fr-refused-review shows the Review and post dialog with its refusal note and Close. Every fr state now checks that the feed start move answered 200 before the post, and checks the refusal text. Cause, from the database on a reproduction: in the 5692a730 run the script moved the feed start to Mar 8. The 10-per-minute map limit answered 429, and the script went on. The row that posted, Corner Market −$27.17 dated Mar 7, 2025 (JE-000018), was inside Primary Checking's feed (start Mar 3) at that moment. No row kept by hand posted. It is not a page fault.
- **N3, fixed** for the same reason. fr-post-selected now shows "Nothing was posted. 2 are still here:" with the warning triangle. Its two bullets are told apart by date and amount.
- **W, in.** Both in_feed_range notes name "1100-001 Bank Y checking" (or 1100-003 Bank Z checking) once, then "it".
- **N2, fixed.** A date with an error has the invalid border in every state listed.

## To fix in this loop

- **N4, fixed at d1a3b560.** After an in_feed_range refusal, "Choose a date before Feb 27, 2025." takes the date help line's place.
- **P1. The 390 shots of adjust and adjust-date-error end above Date.** Shoot them scrolled to Date, so the help, the mark and the help's wrap can be read.
- **P2. The opening-date-error footer wraps at 1280.** The hint and Cancel share a row, and Post opening balance drops below them. When the hint does not fit beside both buttons, it takes its own row above Cancel and the primary button, as on a phone (spec § Phone).
- **P3. The FORCED refusals are shot with dates that already pass.** opening-refused-feed is dated Feb 1 against Mar 3; opening-refused-entry Feb 1 against Feb 20; je-fed-refused Jan 20 against Feb 27. So no mark, invalid border, moved cap or footer hint shows, and Post stays live. Shoot each with a date on or after the bound it names: Mar 2, 2025 for the two opening refusals, Mar 1, 2025 for je-fed-refused. Then the As of mark, the invalid border, the footer hint and an `aria-disabled` Post can be read.
- **P4. After an in_feed_range refusal, New journal entry keeps Post live with no footer hint** (je-linked-meanwhile, dated Sep 20 against Sep 11). Until the date changes, Post entry is `aria-disabled`. The hint reads "Choose a date before Sep 11, 2026, or another account for line 1, to post." for a newly linked account, and "Choose a date before Feb 27, 2025 to post." for a moved start (spec @ this commit).

The card's gloss ("Its feed start (the bank feed's start date) is the first day its imports count from…") and the Move feed start help ("The first day {name}'s imports count from (the bank feed's start date)…") stay as they are. They define the term; the "{date}, its feed start" form is for a date bound.

## Not checked

The "fake" provider name in "at fake" and "via Fake" comes from the demo seed, not from the page.
