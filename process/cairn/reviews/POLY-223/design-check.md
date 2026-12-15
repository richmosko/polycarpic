# POLY-223: design check of the built Combine screens (ux-designer)

Built shots: frontend-lead-223 `temp/poly-223-built/`. Build: frontend local 2a09f235 (branch 2ec5709d plus one unpushed fix). There are 50 PNGs, all read, including the 22:32 re-shots. Reference: `docs/DESIGN/styled-screens/combine-entries.html` and spec § Combining entries @ 9e2fbe24. ✓ means the shot matches; Fn is a finding and Gn a gap below.

| State | 1280 | 390 |
|---|---|---|
| posted | ✓ | ✓ |
| select-two | ✓ | ✓ |
| select-three | ✓ | ✓ |
| select-one | ✓ | ✓ |
| select-dates | ✓ | ✓ |
| select-hand | ✓ | ✓ |
| select-cap | ✓ (selected tint and tick boxes in view) | ✓ |
| viewer | ✓ (no tick boxes, no bar, short card line) | ✓ |
| posted-empty | ✓ | ✓ |
| posted-empty-viewer (extra) | ✓ "Entries appear here once a manager posts them." | ✓ |
| combine | ✓ | ✓ |
| combine-adds (scrolled #combine) | ✓ "holding the three bank transactions", "none returns" | ✓ |
| combine-about | ✓ | ✓ (in place) |
| combine-lines | ✓ (a different edit from the drawing: a memo, plus a new line with no category, Combine disabled with "Choose a category for line 6 to post."; changed dots shown) | ✓ |
| combine-off | ✓ (line 4 lowered rather than line 5 removed; same difference, hint and disabled Combine) | ✓ |
| combine-zero | ✓ ("Lines 1 and 2", the $0.00 note, "holding both bank transactions. It adds up to $0.00, and that is allowed.", "neither returns") | ✓ |
| combine-posting | ✓ ("Combining…", Cancel and fields disabled) | ✓ |
| combine-done | ✓ (F1 closed) | ✓ |
| combine-done-popover | ✓ (Combined badge, "Combined by … · from" with links, each original struck under "— reversed by", footer Ungroup and Correct entry) | ✓ |
| original-popover | ✓ (Reversed, "combined into … with …", payee kept for one bank transaction, Open JE-000022) | ✓ |
| viewer-combine-popover | ✓ ("Combined by a manager", no footer) | ✓ |
| refused-changed | ✓ (Close only) | ✓ |
| refused-generic | ✓ (Close only) | ✓ |
| refused-network | ✓ (fields stay, Combine back) | ✓ |
| combine-dark | ✓ | ✓ |

No ID or signed amount breaks across lines in any shot (subtitle, toast, trail).

## Findings

- **F1. The combined entry's rows keep a tint after posting.** In combine-done, and in the popover shots taken over it, both rows of JE-000022 have the selection tint while their tick box is clear. The spec says the selection clears after posting. If the tint is the selection's, remove it. If it is a deliberate "just changed" highlight shared with Ungroup and Correct entry, say so and it stands.
- **G1 (closed).** The 22:32 re-shots add combine-adds at both widths, and Posting adds for three entries matches. The re-shot combine-about, combine-lines and combine-off were read again and still match.

- **F1 (closed: stands).** The tint is the `is-new` mark that Correct entry and Ungroup set on the rows they just changed (TransactionsView `marked`). The selection is cleared, so this matches.

**Must fix:** none. **May ship:** none. **Not checked:** none.

## Notes (not findings)

- The toast in combine-done names the wrong originals (JE-000014 and JE-000015 into JE-000022). The mocked 201 causes this (README), not the build.
- On Posted, a grouped or combined entry's category tag reads "Not deductible" with no account number, while a single entry's reads "7150 · Not deductible". Each row of such an entry also repeats the category. This looks like existing Posted behaviour, not new in this build. The lead decides whether it is a follow-up.

## The lead's walk at 1456 px

- **W1 (must fix, DESIGN changed).** The first tick inserts the bar above the table and pushes every row down about 87 px, so the next click misses its row.
- **W2 (must fix, DESIGN changed).** The bar is not sticky, so after ticking a row low in the list, Combine into 1 entry is off screen.
- Both follow from the drawing as it stood, which put the bar above the list and made it sticky only at 760 px and below. The design now docks the bar and its help line after the list, sticky 12 px from the bottom of the screen at every width (`.cb-dock`; spec § Combining entries, "Where it starts"; `combine-entries.html` #select-two). Ticking moves no row, and the bar stays in reach. The help line sits above the bar, inside the dock.

**Dock re-shots (frontend f67fe0b6), read at 1280 and 390:** select-two and select-dates match. The ticked rows are low in the list, the help line sits above the bar in the dock, and the bar is in view 12 px from the bottom. Rows are not pushed: the dock sits after the list. W1 and W2 are closed.

**Not re-shot on the dock:** select-three, select-one, select-hand and select-cap. Their text and disabled control were checked on 2a09f235, and their placement uses the same dock as the two re-shot states, so only their placement is unchecked.

**Verdict: the built screens match the design** (2a09f235, plus the dock at f67fe0b6). Must fix: none. May ship: none. Not checked: the placement of the four selection states named above.
