# Contra toggle on Add account: wording options

**What this decides:** the label and one-line explanation of the switch that marks a new account as a **contra account**: an account whose normal balance is the opposite of its class. Accumulated depreciation under Assets is credit-normal (Cr); owner draws under Equity are debit-normal (Dr). POLY-215 builds the option you pick.

**How the options differ**

| | Label | Explanation (one line) | Shape |
|---|---|---|---|
| **A: term first** (recommended) | **Contra account** · offsets its class | "Its balance reduces Assets instead of adding to it, so its normal balance is the opposite side. For accumulated depreciation and the like." | A switch. The label stays the same for every class; the explanation names the class picked in Under. |
| **B: plain first** | **Reduces Assets** (a contra account) | "Its balance is taken off Assets rather than added to it. Accumulated depreciation is the usual example." | A switch. The label itself changes with Under ("Reduces Equity", and so on). |
| **C: pick the side** | **Normal balance**: Debit (Dr) / Credit (Cr) · contra account | "Leave it on debit unless this account offsets Assets. That makes it a contra account." | Two cards instead of a switch. The class's own side is chosen to start, and the opposite card is the contra one. |

In all three, a line under the control reads **Normal balance Dr** or **Cr**, using the Dr/Cr marker from Set opening balance. It changes the moment the switch or card changes, so the side is never hidden.

**Recommendation: A.** It follows the standing rule: the standard term is the name, and a plain phrase sits beside it. An accountant or a CPA reading the chart finds the word they expect. A non-accountant gets the plain explanation, and the Dr/Cr line shows what the switch does. B reads well, but its label changes with Under, so the control has no fixed name for help text or for qa's selectors. "Reduces Equity" for owner draws is also correct but sounds odd. C is the most exact, but it puts a debit-or-credit choice in front of every person adding a plain account, and most will never need it. It also makes the most common case, a normal account, look like a decision.

## Drawings

Each page shows the same three states: **1** the switch off (a plain asset), **2** on under 1000 Assets (Cr), **3** on under 3000 Equity (Dr). The screenshots are at desktop width (1280) and phone width (390); open the HTML in a browser to see it live.

| Option | Desktop | Phone (390) | HTML |
|---|---|---|---|
| A | [option-a-desktop.png](option-a-desktop.png) | [option-a-phone.png](option-a-phone.png) | [option-a.html](option-a.html) |
| B | [option-b-desktop.png](option-b-desktop.png) | [option-b-phone.png](option-b-phone.png) | [option-b.html](option-b.html) |
| C | [option-c-desktop.png](option-c-desktop.png) | [option-c-phone.png](option-c-phone.png) | [option-c.html](option-c.html) |
| Notes for POLY-215 | [notes-for-poly-215-desktop.png](notes-for-poly-215-desktop.png) | [notes-for-poly-215-phone.png](notes-for-poly-215-phone.png) | [notes-for-poly-215.html](notes-for-poly-215.html) |

The drawings use `docs/DESIGN/tokens.css` and `screen.css` and copy the Add account dialog from `docs/DESIGN/styled-screens/chart-of-accounts.html`. The few styles for the new control sit inline in each page and move into `screen.css` with the pick.

## Notes for POLY-215

- **Where it sits in the form:** held question, Name, Under, the placement note, **then the contra control**, then Number. It comes after Under because the explanation and the Dr/Cr line both name the class, and the class is known only once Under is chosen. Before Under has a value, the control is shown but disabled, with the explanation "Choose Under first".
- **Off to start**, every time, including when Add account is opened from a row.
- **Only on the No path.** A custodial account (Yes) is never contra, so the control is not shown there. Equity has no held question, so it shows straight away.
- **The Dr/Cr marker on Add account:** the Add account dialog has no Dr/Cr marker today; it is on Set opening balance and the journal entry lines. The drawings add a "Normal balance Dr/Cr" line to Add account (the `.ob-side` / `.nb-lead` markup) so the effect of the switch can be seen. Set opening balance for a contra account is drawn in the notes page: the read-out says **Cr**, and the lines swap (Dr Opening Balance Equity, Cr the contra account).
- **Badge in account lists:** a small outline badge after the name, **Contra · Cr** or **Contra · Dr**, placed like the custodial badge; its tooltip reads "Contra account: normal balance credit, the opposite of Assets". It shows the side because the side is what a reader needs to know. Drawn on the chart in the notes page.
- **After the account is added**, the toast's Set opening balance offer is unchanged.

## Open questions

1. **Income and expense categories:** contra income (sales returns, discounts given) is a standard idea. Should the switch appear when adding under Income or an expense group, where the tax treatment field already sits? The drawings leave it out (assets, liabilities, equity only) to keep category adds short; say if you want it there.
2. **Changing it later:** POLY-215 rules whether an account with entries can switch to or from contra. The drawings show the switch only at creation. If it can change later, Rename (or a new Edit) gains the same control.
3. **Badge text:** "Contra · Cr" (side shown) or just "Contra"? Recommended: side shown.
