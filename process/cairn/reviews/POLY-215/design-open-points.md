# POLY-215 design: open points

Drawings: `docs/DESIGN/styled-screens/contra-accounts.html`; words: `docs/DESIGN/design-system-spec.md` § Contra accounts; flow: `docs/DESIGN/index.html` 5.28. Each point gives a recommendation and the alternative. The drawings show the recommendation, except point 1, which is drawn both ways.

1. **An account with entries: can it change to or from contra?** (architect's ruling)
   - **Recommended: no, locked with the reason** (`#edit-locked`, refusal `#edit-refused`). Changing it flips the sign every past entry reads with, so a balance sheet already looked at or exported would change without a new entry. The tax treatment follows the same rule ("can't be changed once added"), so the remedy reads the same: add a new account and move the entries with Correct entry. It also keeps the update-time guard short: the flag changes only while the account has no entries.
   - Alternative: allowed, with a note on what changes (`#edit-editable`). Simpler for a manager who made a mistake, but history reads differently after the change.
   - Either way an account with no entries can change (`#edit-unused`).

2. **Rename becomes Edit.** With a second editable field, the menu item and dialog are **Edit** / **Edit account**, holding Name and the switch.
   - Recommended: Edit account, as drawn.
   - Alternative: keep Rename for the name, and add menu items "Make it a contra account" / "Make it a plain account" with a short confirm. More clicks, but no rename of an existing control (qa selectors on "Rename" would change under the recommendation).

3. **An account added under a contra account.**
   - Recommended: it is contra too; the switch is on and locked, with the reason (`#add-under-contra`). A sub-account of accumulated depreciation is accumulated depreciation; a plain child would add to Assets while its parent subtracts.
   - Alternative: the switch stays free, off to start, like everywhere else. One rule fewer, but it lets a parent and its child pull in opposite directions.

4. **The sign of a contra balance in lists that add up** (General Ledger tree, Balance sheet, the Dashboard; POLY-206 draws the tree and register).
   - Recommended: under its class, a minus sign ("−$6,000.00") in normal ink, so the column totals its class (`#tree`); in its own register and line sentences, its balance on its own side, no minus ("starts at $6,000.00").
   - Alternative: the positive figure everywhere with its side marker ("$6,000.00 Cr"). Every figure positive, but the column no longer adds up by eye.

5. **Where the switch is offered.** The Principal ruled it is on every class. Two places follow from that and may surprise:
   - under 2100 Credit cards on the No path (a plain liability), and under the nature parents 1100 to 1400, where the account would count in Allocation and on the Dashboard as a negative amount.
   - Recommended: offer it there too (one rule, as ruled); the badge and the minus sign of point 4 show it wherever it appears.
   - Alternative: hide the switch under 1100 to 1400 and 2100, where a contra account is rare and would show in Allocation and the Dashboard's Accounts card.

6. **A contra category's tax treatment.**
   - Recommended: it takes a treatment from the same list as any category in its group, the one it offsets (sales returns: Ordinary income; insurance reimbursements: Medical and dental expenses), and the tax calculation nets it against that treatment.
   - Alternative: a separate treatment per contra kind. More exact for a future tax calculation, but it grows the fixed list.

7. **The line sentence names the class in plain words** ("which lowers what you own", "which lowers income"), matching the existing sentence table.
   - Recommended: plain words, as drawn.
   - Alternative: the class name ("which lowers Assets"), matching the switch's explanation. Shorter to build, but it mixes two vocabularies on one line.
