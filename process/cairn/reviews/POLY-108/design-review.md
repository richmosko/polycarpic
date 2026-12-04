# POLY-108 design review: built Custodial Accounts against DESIGN

Reviewer: ux-designer. Build: origin 4209d590 (frontend-lead's 20 captures, `temp/poly-108-built/` in the frontend-108 worktree). Drawing: `docs/DESIGN/styled-screens/custodial-accounts.html` (`#empty`, `#empty-viewer`, `#no-prices`, `#viewer`) and `design-system-spec.md` § Custodial Accounts.
Data differs by fixture only (4 accounts: no Roth IRA or Savings; the card is named "Visa"). That is not a difference in design.

## Per state

| State | Result | Difference | Ruling |
|---|---|---|---|
| empty (desktop, phone; light, dark) | match | Card chrome, title, one paragraph, the owner's sentence; no count, figures, toggle or More | — |
| empty-viewer | match | Ends "An owner or manager of this entity adds them." | — |
| no-prices | match | Four columns; cash-only accounts market = book = cash, $0.00 Unrealized; Brokerage and Crypto Wallet "—"; groups with them "—"; the prices line and "net book value"; no badges, chevrons or lots; institutions sorted by book value; the card shows owed as negative with "—" for cash and Unrealized; masks on every card with one on file, none on Crypto Wallet; second label is the institution, the card included; group figures wrap as whole pairs at 390 | — |
| no-prices | difference | The mask is regular weight in the build and semibold in the drawing (inherited from the name) | accept the build; drawing and spec now say regular weight |
| no-prices-by-type | match | Fixed type order (Checking, Brokerage, Crypto wallets, Credit cards); Savings, with no accounts, draws no group; cards sit under the headers as the spec says; header figures as drawn | — |
| viewer | match | Same page as the owner's, no More menu | — |

## The architect's two points

**(a) An entity holding only credit cards.** The build shows "—" (read as "No price yet") in the totals. That is wrong: nothing is missing a price; there are no asset accounts. Rule (spec, § Custodial Accounts, "No prices"): with no asset account the totals card's four figures are `$0.00`, there is no prices line, and the owed line reads "Assets only. Owed on credit cards −$1,204.00, net −$1,204.00." **The build changes. must-fix.** More generally, the market and Unrealized totals show "—" only when an included account holds anything but cash; a totals card over cash-only accounts and cards shows figures and no prices line.

**(b) Institution under the name on the card.** The build is right. The drawing's "Credit card" label was wrong in the example and is fixed (f8d5e1c0): the second label is the institution for every account type. **The drawing changed; the build stays.**

## The lead's two points

**(c) The card's market figure, and a group that nets it: match.** Drawn and specified (§ Custodial Accounts, "A credit card is a liability"): a card's market and book value both show what is owed as a negative, because a liability carries no price, so market = book, as O4 gives for anything holding no non-cash. A group header nets that negative into its market and book (drawn: Bank Y $17,430.75 = $17,634.75 + $1,000.00 − $1,204.00; built: $16,430.75 = $17,634.75 − $1,204.00), and its cash stays the cash of the group's asset accounts. The totals card is different by design: it sums asset accounts only, the figure Allocation reads, and states the owed amount and the net on the line under it.

**(d) Crypto Wallet cash $0.00 and the card's cash "—": match.** Drawn that way. The wallet is an asset account with a cash sub-account whose balance is zero, so it shows `$0.00`; a card has no cash sub-account, so cash does not apply and shows "—" (`aria-label="Not applicable"`).

## One rule for the totals, (a) and (c) together

The spec's words (§ Custodial Accounts, "A credit card is a liability"): "In a group header the negative nets into market and book value, and cash stays the cash of the group's asset accounts. The totals card sums asset accounts only, which is the figure Allocation reads, and a line under it states what is owed on credit cards and the net."

So, for builders and qa:
- **Group header:** market and book sum every account in the group, cards included as negatives; cash sums the group's asset accounts only, and a group with no asset account (the Credit cards type group) shows cash "—". Market shows "—" only when an account in the group holds anything but cash.
- **Totals card:** market, book, cash and Unrealized sum asset accounts only; the owed line states the cards and the net. Market and Unrealized show "—" only when an asset account holds anything but cash, and then the prices line shows and the owed line ends "net book value". With no asset account the four figures are `$0.00`, no prices line, and the owed line ends "net" (must-fix (a)).

## Must-fix for the build

1. (a) above: an entity with no asset account shows `$0.00` totals, no prices line, and the plain "net" owed line.

## Re-look on 4eb9e854

Must-fix (a) is met, and the totals rule holds. Cards only: four `$0.00`, no prices line, "net −$1,204.00"; the Bank Y header nets the card and shows cash "—". Cash and card: figures, no prices line, owed line ends "net $16,430.75". No prices: unchanged from the first review.
