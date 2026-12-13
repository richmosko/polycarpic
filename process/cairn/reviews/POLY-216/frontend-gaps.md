# POLY-216e frontend: gaps against the design and open asks (frontend-216)

Built at 6dc750ba..948ac13b: Adjust balance dialog (new and Correct entry), card menu + "Adjustments by hand" row, chart row menu, opening balance on a linked account (feed-start cap, before_feed), Posted adjustment row and popover Reason, For review mirror line, picker answers per system key, empty-state sentence.

Held (not built): `#for-review-before-opening` (A2); `#dup-on-posted`, `#dup-popover`, `#review-match`; resolve/exceptions states (POLY-71); D7 `no_imports` is built as ruled (menu item disabled with its reason).

Not drawn, built minimally, ux-216 to confirm or draw:
1. Correct entry on an adjustment (the popover button exists; no correction dialog is drawn). Built as the Adjust balance dialog with title "Correct entry", the reversal/replacement note of New journal entry, fields prefilled including the reason, Post correction enabled once anything changes. D9 says "reason required again": confirm whether the reason must be retyped.
2. "See them on Posted" links to /transactions: Posted has no per-account filter. A filter is new scope.
3. "Match to that transaction instead" (For review twin) and "Open that entry" (Posted twin) are links to /transactions (and `?entry=` for the mirror line); nothing is matched or posted by them.
4. Static design draws line 1 of a Decrease as the other side (DR 3200); the spec text says line 1 is the linked account. Built to the spec text.
5. Card option-card descriptions ("The books show more owed on X than the card issuer reports.") are my words; the spec gives only the titles.

Asks of backend-216: export `linkedInfo`/`LinkedInfo` from `@poly/ledger`; `ManualRow.custodial`/`signedAmount` for an `opening` on a locked account too (Posted row "Opening balance · Primary Checking", signed amount); ideally `custodial` carries institution, last 4 and account type (Correct entry reads them to word the subtitle).

Fixtures I touched outside my paths (type errors from backend's new required fields): view.test.ts (accounts), rows.ssr.test.ts, transactions/view.test.ts, three custodial-accounts page tests.
