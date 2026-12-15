# POLY-63 design check: built dashboard against the frames

Frames: `docs/DESIGN/styled-screens/dashboard.html` and DESIGN § 5.2 (`#dashboard-book`, `#dashboard-seedless`) @ be1c0a3d.
Built: frontend-lead-63's shots of base 89d729c4, `.claude/worktrees/frontend-63/temp/poly-63-built/`, every slice read at 1280 and 390.

**Verdict: may ship.** No state must be fixed. There are two may-ship differences (D1, D2), and the dark shot was not checked (D3).

| State | 1280 | 390 | Result |
|---|---|---|---|
| book (manager) | matched | matched | matches |
| book-viewer | matched | matched | matches; the same figures and no write control (Refresh only) |
| book-chart-1m | D1 | D1 | may ship (D1) |
| book-chart-1y | D1 | D1 | may ship (D1); 13 points, and the dates carry the year |
| book-credit-cards | matched | matched | matches: Visa −$500.00, then Store card −$42.00 "Added by hand" with initial S, then Travel Card $0.00; header −$542.00 equals Summary $542 |
| book-more-open | matched | matched | matches: Refresh alone in the More menu |
| no-accounts | matched | matched | matches: words, Go to Custodial Accounts, dashed chart box, no tabs, no change line |
| no-accounts-viewer | matched | matched | matches: text only, no button |
| no-entries | matched | matched | matches: rows at $0.00 by name, Credit cards $0.00, Go to Transactions (outline) |
| no-entries-viewer | matched | matched | matches: text only |
| parent-home | D2 | D2 | may ship (D2); the parent's own accounts only |
| book-dark-1280 | not checked | n/a | D3 |

## Differences

- **D1 (may ship; follow-up "dashboard chart headroom").** The y-range runs from the series minimum to its maximum with no margin, so the line is drawn on the plot's top and bottom edges. The top stroke is half clipped, and a 0.3% fall reaches the floor. The frame leaves room above and below the line. The fix: pad the range by 10% of its span above and below, so the line never touches an edge. For a flat series, keep the line at mid-height, as built.
- **D2 (may ship; fix it in this loop if it is a one-line change).** A 1-month change of exactly $0.00 renders "$0.00 (0.0%) 1 month change" in `--foreground`. Per § Delta coloring, no change is `--muted-foreground` and has no arrow. The arrow is already absent, as it should be; only the ink differs.
- **D3 (not checked).** `book-dark-1280.png` is byte-identical to `book-1280.png` (cmp), so no dark-mode shot exists. A reshoot is needed in dark before dark can be called matched. The frames draw no dark state, so this does not block the light verdict.

Seed data only, not a difference: the lowercase "opening balance" description and "Opening Balance Equity" as its category.
