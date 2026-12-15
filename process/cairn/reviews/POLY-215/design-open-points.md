# POLY-215 design: open points

Drawings: `docs/DESIGN/styled-screens/contra-accounts.html`; words and the text table for tests: `docs/DESIGN/design-system-spec.md` § Contra accounts; flow: `docs/DESIGN/index.html` 5.28. Points already decided in the lead's decisions comment on POLY-215 (Q3 sub-accounts, Q4 sentences, Q5 custodial, Q6 "Less:" row) are drawn and are not repeated here. Each open point gives a recommendation and the alternative.

1. **An account with entries: can it change to or from contra?** (the architect's Q2)
   - **Recommended: no.** It is allowed only while the account has no entries and no sub-account, as the inventory recommends. Otherwise the switch is locked and the reason is shown (`#edit-locked`; the refusal is `#edit-refused`). The remedy reads the same as the tax treatment's: add a new account and move the entries with Correct entry.
   - Alternative: allowed, with a note on what changes (`#edit-editable`). The drawing not chosen is deleted when the ruling lands.

2. **Rename becomes Edit.** With a second editable field, the menu item and the dialog become **Edit** / **Edit account**, holding Name and the switch.
   - Recommended: Edit account, as drawn. qa's selectors on "Rename" change with it.
   - Alternative: keep Rename for the name, and add menu items "Make it a contra account" / "Make it a plain account" with a short confirm.

3. **Where the switch is offered.** It is on every class, as ruled. That includes two places that may surprise: under 2100 Credit cards on the No path (a plain liability), and under the nature parents 1100 to 1400. There the account counts in Allocation and on the Dashboard as a deduction.
   - Recommended: offer it there too (one rule); the badge and the "Less:" row show it wherever it appears.
   - Alternative: hide the switch under 1100 to 1400 and 2100.

4. **A contra category's tax treatment.**
   - Recommended: it takes a treatment from the same list as any category in its group: the one it offsets (sales returns: Ordinary income; insurance reimbursements: Medical and dental expenses). The tax calculation nets it against that treatment.
   - Alternative: a separate treatment for each kind of contra account, which grows the fixed list.
