# POLY-220e design check (ux-designer)

Against `docs/DESIGN/styled-screens/custodial-feeds.html` and the spec § Custodial accounts and their feeds. Shots: frontend-220's set of 54 states, desktop 1280 and phone 390. Read in full: cards, card-held, card-after-unlink, menu-fed, move-earlier, move-mfa (phone), link-map (desktop and phone), change-untrack, unlink-confirm, je-picker (desktop and phone), fr-refused-row.

## To fix before the verdict

1. **Entry refs print as bare numbers.** The card's "Where its entries come from" prints "the latest 4" and "the latest 8", and the link-map help prints "latest entry by hand (15)". Each should be the Journal ID: JE-000004, JE-000008, JE-000015. The card menu already shows "JE-000001" correctly.
2. **The opening balance is missing from the By hand span.** Primary Checking has an opening balance (JE-000001, named in its menu), but its span reads "By hand to Mar 2, 2025 · 4 entries, the latest 4 (Feb 26, 2025)". The spec reads "By hand to Mar 2, 2025 · opening balance JE-000101 (Dec 31, 2024) and 14 entries, the latest JE-000118 (Feb 26, 2025)".
3. **Entries are counted on the wrong span.** Savings reads "By hand to Mar 2, 2025 · 3 entries, the latest 8 (Sep 2, 2026)", but Sep 2, 2026 is in the span "By hand from Jul 31, 2026". Each By hand span counts only the entries dated inside it, and names its own latest entry. A span with none gets no count.
4. **The help line under the Change accounts list says one sentence twice.** "A tracked account's transactions import into the custodial account you choose." appears twice, in link-map and change-untrack. The spec has it once: "…from its **feed start** (the bank feed's start date) on. Before that day its entries are kept by hand. **Not tracked** means…". The words "feed start" are bold.

## Minor

5. In change-untrack, the "Ends Primary Checking's feed." box has the neutral border. The design uses the caution border (`.feed-start-ends`).
6. In For review, the held rows show a disabled **Review** button. The spec says "its checkbox disabled, no Review and no Post". Remove the button.
7. In For review, the "Where its entries come from" at the end of the reason line does not look like a link. Give it the link style (underline), as the card's "For review" link has.

## Matches

Move feed start and its What changes lines; the MFA lines; the step-up dialog (subtitle names the action); the Unlink consequences, with the automatic end and the right dates; the card menu notes; the Not offered for posting list (25 of 61, Show 25 more); the Feed start moves list; the picker notes; the phone layouts checked.

## Not checked

The "fake" provider name in "at fake" and "Bank Y via Fake" comes from the demo seed, not from the page.
