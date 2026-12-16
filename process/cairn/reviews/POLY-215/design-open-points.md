# POLY-215 design: open points

Drawings: `docs/DESIGN/styled-screens/contra-accounts.html`. Words and the text table for tests are in `docs/DESIGN/design-system-spec.md` § Contra accounts; the flow is `docs/DESIGN/index.html` 5.28. Every design point is decided in the lead's two comments on POLY-215 and drawn as decided, except one, where those two comments cross.

1. **The form of a contra account's line and opening sentence.** The decisions comment (Q4, "sentences speak of the account's own balance") gives "Accumulated depreciation, which offsets Assets, goes up by $X". The calls on the design points (point 7, "plain words, as the existing sentence table does") give "… goes up by $X, which lowers what you own". The two forms are:
   - **A (drawn now):** "Accumulated depreciation – Sailboat, which offsets Assets, goes up by $500.00." It names the class, in the switch's own words ("offsets its class").
   - **B:** "Accumulated depreciation – Sailboat goes up by $500.00, which lowers what you own." It uses the plain words of the existing table, for the class's total.
   - Both speak of the account's own balance. The spec's text table is written in A; switching to B changes the table, three journal states and the two opening states. Recommended: A. The lead's message with the Q4 decision asked for it, and it names the account and the class in the switch's own words. The lead picks.
