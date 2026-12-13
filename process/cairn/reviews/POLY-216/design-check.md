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

## Recheck at 1606f559

Fresh build of 1606f559 (frontend-216's V4 on backend's fields and G1 as a function; no `apps/` or `packages/` change between it and the tip checked), seeded by serve.ts (Travel Card ··7777 added). Desktop and 390px; dark for adjust-filled, adjust-popover and opening-on-posted. Unreached states reached by a temp script (not committed): request intercepts on POST `journal-entries`, one For review post, and two superuser INSERTs of raw import rows. Screenshots and texts: `/Users/mosko/Projects/polycarpic/.claude/worktrees/ux-216/temp/poly-216-check/recheck/<state>-<d|p|dd>.png`, `texts.json`.

| Item | Result | Evidence |
|---|---|---|
| V1 date-help spacing | fixed | adjust-filled-d |
| V2 Correct adjustment date rule | fixed: help sentence, `min` 2026-02-20, error "Choose a date on or after Feb 20, 2026." and "Fix the date to post." | adjust-correct-d, adjust-correct-date-error-d |
| V3 3200 first in Other side | fixed | adjust-offset-picker-d |
| V4 opening row on Posted | fixed: "Opening balance · Primary Checking" source, Equity › Opening Balance Equity, +$12,480.00 | opening-on-posted-d, -p, -dd |
| V5 picker-linked number | fixed | picker-linked-d |
| V6 radio beside the title | **not fixed**: the radio still sits on its own line above the title, in Adjust balance, Correct adjustment and the card variant | adjust-filled-d, adjust-correct-d, adjust-card-d |
| V7 "Dr ·" spacing, amount bold mono | fixed | adjust-filled-d |
| V8 footer on one row | **not fixed**: Match to that transaction instead still wraps to its own row at desktop | adjust-dup-d |
| V9 gap under the note | fixed | adjust-correct-d |
| V10 popover role | fixed: `role="dialog"`, "Journal entry JE-…" | adjust-popover-d |
| V11 subtitle spacing | fixed | opening-d |
| G1, two and three drafts | match: "…Comcast −$42.00 and 1 more…", "…and 2 more…", "Open them in For review" | adjust-pending-two-d, adjust-pending-three-d |

Newly reached states:

| State | Result | Evidence |
|---|---|---|
| adjust-card | match: "Decrease what you owe" and its text, "Normal balance Cr · What you owe on … goes down by $12.00.", line 1 DR the card | adjust-card-d, -p |
| adjust-posting, opening-posting | match: "Posting…", fields disabled | adjust-posting-d, opening-posting-d |
| adjust-refused-role, -unavailable, -network | match, texts exact | adjust-refused-role-d, -unavailable-d, -network-d |
| adjust-refused-feed | match: text exact, Date invalid with "Choose a date on or after Mar 15, 2026.", help and `min` moved | adjust-refused-feed-d, -p |
| no_imports (adjustment) | match, Close only | adjust-refused-noimports-d |
| opening-refused-feed, opening-refused-exists | match, texts exact (on Travel Card) | opening-refused-feed-d, opening-refused-exists-d |
| adjust-dup-posted | match: "…Posted as JE-000002…", Post anyway and Open that entry | adjust-dup-posted-d, -p |
| for-review-before-opening | **deviation V12**: the caution text is exact and the checkbox is disabled, but the row's Review still opens the post dialog, and Post answers the generic "Not posted. Something went wrong on our side…" (spec: the row cannot be selected or posted) | for-review-before-opening-d, for-review-before-opening-post-d |
| V13 (new, minor) | at 390px the `info` icon of the 3200 note touches its text ("ⓘ3200") | adjust-card-p |

Verdict: not yet a match. V6, V8 and V12 remain (V12 is a rule, V6 and V8 layout); V13 is minor. Everything else, including every state the first check could not reach, matches at desktop and 390px.

## Final pass at ce6a6c04

Fresh build of ce6a6c04, seeded; desktop 1280 and phone 390. Before_opening refusals reached by intercept on `drafts/post` (409 `before_opening`) and `drafts/post-selected` (`needs_review`, `before_opening`).

| Item | Result |
|---|---|
| V6 radio beside the card title | fixed |
| V8 dup footer primary button | fixed: own full-width row at 390, no wrap |
| V12 before-opening row | fixed: Review `aria-disabled`, described by the caution; checkbox disabled; "Dated on or before…" caution matches, for a same-day and an earlier import |
| V13 info icon and "3200" at 390 | fixed |
| Review and post, 409 | match: "Not posted." note, fields locked, Close only |
| A row's Post, 409 | **deviation D14**: the sentence matches, but the toast carries a "Review" action and the neutral tier; the spec says destructive tier, no action |
| Post selected line | match: "{payee}: dated on or before the account's opening balance, so it can't post. Its line in the list says how to fix it." |
| Count clauses | match: "1 is still here:", "3 are still here and 2 stay selected:", "2 are still here and 1 stays selected:" |
| Refused row at 390 | accepted without `.lk-wrap`: the amount and the disabled Review stay in view and the caution takes a full row |
| States passed before | re-read; no change |

**Verdict:** not yet a match; one deviation left, D14.

## D14 at e631f798

Fresh build of e631f798 (no app change since 30cfa733), seeded; a row's Post refused by intercept on `drafts/post`, light and dark, desktop 1280 and phone 390.

| Toast | Result |
|---|---|
| `before_opening` | match: destructive tier (light #b80909 on #fce6e6; dark #fc4f4f on #251415), `circle-alert`, `role="alert"`, no action; sentence as specified |
| `changed` | match: same destructive tier in both themes, **Review** action still there |

The `changed` sentence ("This transaction was changed since you opened it, so your changes weren't kept. Close and open it again to see the latest.") is already on main and outside this loop. Its wording for a row's Post, which has no dialog to close, is not the spec's "changed since you loaded the page … Review it again"; a follow-up, not a POLY-216 deviation.

**Verdict:** match. No deviation left.
