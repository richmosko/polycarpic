# POLY-220e design check (ux-designer)

This check compares the shots of the build at 5692a730 against `docs/DESIGN/styled-screens/custodial-feeds.html`, `linked-entries.html` and the spec § Custodial accounts and their feeds. All 54 states were read at 1280 and at 390. Page shots were read in full; shots longer than 2600px were read to their end.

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
| link-map-empty | N2 | N2 |
| link-map-error | N2 | N2 |
| link-map-future | N2 | N2 |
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
| fr-post-selected | N3 | N3 |
| fr-refused-review | ✓ | N1 |
| fr-refused-row | ✓ | ✓ |
| je-fed | ✓ | ✓ |
| je-fed-date-error | ✓ | ✓ |
| je-line-in-feed | ✓ | ✓ |
| je-picker | ✓ | ✓ |
| je-unfed | ✓ | ✓ |
| opening-unfed | ✓ | ✓ |
| FORCED je-fed-refused | W, N2 | W, N2 |
| FORCED je-linked-meanwhile | W, N2 | W, N2 |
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

**Passes except N1, open.** The final line waits on frontend-220 naming which row posted at 390 and why, and on a correct 390 shot. A state drawn as a refusal that shows a successful post may be a fault in what the page lets through. W is to take in; N2 and N3 may follow.

- **N1. fr-refused-review at 390 shows no dialog.** The shot shows the list with a "Posted as JE-000018" toast. At 1280 the Review and post dialog shows its refusal note and Close. Re-shoot at 390, or fix it if the page does this.
- **W. The in_feed_range refusals name the ledger account once.** They use number and name, as the picker shows it, then "it". The custodial name is not needed. "**Not posted.** 1100-001 Bank Y checking's feed start moved to Feb 27, 2025 after this form opened, so an entry by hand on it must be dated before that, and nothing was saved. Choose an earlier date." The linked-meanwhile refusal reads the same way, ending "Choose an earlier date, or another account." (spec § Custodial feeds, entries by hand, @ this commit).

## Minor

- **N2. A date with an error keeps a neutral border** in link-map-empty, link-map-error, link-map-future, je-fed-refused and je-linked-meanwhile. Mark it invalid, as the Move feed start dialog does.
- **N3. fr-post-selected shows the warning triangle** on "Posted 2 of 2 selected". When every selected row posts, the banner takes the success icon. The triangle is for a run that skipped rows.

## Not checked

The "fake" provider name in "at fake" and "via Fake" comes from the demo seed, not from the page.
