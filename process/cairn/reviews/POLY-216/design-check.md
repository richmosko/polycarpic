# POLY-216 design check of the built screens (ux-216)

Built app at bfc72734 (no `apps/` or `packages/` change between it and the tip checked), seeded by `apps/web/tests/e2e/serve.ts` (Linked Trust: Primary Checking with a feed from Feb 20, 2026, Brokerage with a feed, Spare Checking with no imports; Bare Co with no accounts). Compared against `docs/DESIGN/styled-screens/linked-entries.html` @ 69e487ab.

Method: every state driven in Chromium at 1280x900 and 390x844 (dark for four), overlay texts extracted from both the built page and the drawn state and diffed line by line; screenshots read by eye. Built screenshots: `/Users/mosko/Projects/polycarpic/.claude/worktrees/ux-216/temp/poly-216-check/built/<state>-<d|p|dd|vd|vp|ed|ep>.png` (d desktop, p phone, dd dark desktop, v viewer, e empty entity); drawn: `.../temp/poly-216-screens/NN-<state>-{desktop,phone}.png`. Texts: `.../temp/poly-216-check/built/texts.json`, diff `text-diff.md`. Data differences (names, dates, Journal IDs, amounts) are not deviations.

## Deviations (for frontend-216)

| # | State(s) | Drawn (spec) | Built | Weight |
|---|---|---|---|---|
| V1 | adjust, adjust-filled, adjust-date-error, adjust-dup (d, p, dd) | Date help: "…otherwise today. From Feb 20, 2026, the first day…" | "…otherwise today.From Feb 20, 2026…": no space between the sentences | text |
| V2 | adjust-correct, adjust-correct-changed | Date help ends with the feed-start sentence, and Date has `min` = feed start (Correct adjustment applies Adjust balance's rules) | "The day the difference arose, if you know it; otherwise today." only | text, rule |
| V3 | adjust-offset-picker | 3200 Reconciliation adjustments leads the Other side list | 1900 Suspense listed first, 3200 second | rule |
| V4 | opening-on-posted (d, p) | One row: "Opening balance · Bank Y checking", source line `flag` "Opening balance · Primary Checking", category Equity › Opening Balance Equity, amount signed like a bank row (+$12,480.00) | A manual-entry row: source "Opening balance" with no account, category "2 lines / Bank Y checking ··1234 · Opening Balance Equity", amount unsigned ($12,480.00). Matches frontend-gaps' ask of backend (`ManualRow.custodial` for an opening on a locked account) | layout, text |
| V5 | picker-linked | "Nothing to choose for "…". 1100-001 Bank Y checking takes its entries…" (number, then name) | "…. Bank Y checking ··1234 takes its entries…": the account number is missing | text |
| V6 | every Adjust balance and Correct adjustment state | Option cards: radio left of the title, on its line | Radio on its own line above the title | layout |
| V7 | adjust, adjust-filled and every state with a live line sentence; opening | "Normal balance Dr · What you own…", amount `<strong>` mono | "Normal balance Dr· What…" (no space before ·); amount in body weight | text, type |
| V8 | adjust-dup (d) | Footer: warning, then Cancel, Post anyway and Match to that transaction instead on one row | The primary button wraps to a row of its own at 560px | layout |
| V9 | adjust-correct, adjust-correct-changed | The note, then the 16px field gap before Change | No gap between the note and "Change" | layout |
| V10 | adjust-popover, viewer-popover, opening-popover | Popover is `role="dialog"` with an accessible name ("Journal entry JE-…") | A plain `div`, no role or name (likely the shared Posted popover, not new in this loop) | a11y |
| V11 | opening, opening-date-error | Subtitle "1100-001 Bank Y checking · Primary Checking ··1234, Bank Y" | "…checking ··1234· Primary Checking…": no space before · | text |

## Design gap (ux-216 to settle)

- G1, adjust and every Adjust balance state with drafts: two staged drafts on the account read "2 staged drafts on Primary Checking aren't posted yet: Feb 20 · Comcast −$42.00, in For review…", naming one of two. The spec draws only the one-draft text. Proposed: name the first and count the rest, "…: Feb 20 · Comcast −$42.00 and 1 more, in For review."

## Matches

ca-menu, ca-menu-opening-taken, ca-menu-no-imports, ca-menu-brokerage, ca-viewer (no menu), ca-empty (Bare Co), chart-menu, chart-menu-no-imports (both items disabled with the exact reasons), adjust-offset (no equity note when another account is chosen), adjust-invalid (amount 0: "Enter an amount above $0.00, in dollars and cents." and "Fix the amount to post."), adjust-date-error (error and hint exact), adjust-brokerage, adjust-dup (warning text exact), adjust-posted, posted (name, `scale` source line, reason, category, signed amount), adjust-popover (legs in line order, Reason, Correct entry), adjust-correct (title, subtitle, note exact; changed dot on Amount), adjust-corrected, viewer-posted and viewer-popover ("A manager", no footer), for-review-mirror, opening, opening-date-error, opening-posted, opening-popover, picker-obe, picker-transit, picker-gains, picker-adjustments. Phone and dark: same results as desktop for every state shot; no other layout break at 390px.

Outside this loop: the Custodial Accounts intro reads "a connection's account imports into it" where custodial-accounts.html draws "accounts import".

## Not checked

The seed cannot reach them without SQL or a fault: adjust-refused-feed, adjust-refused-role, -network and -unavailable, adjust-posting, opening-posting, opening-refused-feed and -exists (server races and outages); adjust-dup-posted (no posted import on the seed); adjust-card (no card account); for-review-before-opening (no import before the opening). The e2e suite at bfc72734 (399/399) asserts their texts.
