# POLY-263: review

Reviewer: a fresh `Plan` agent briefed from `.claude/skills/risk-review/assets/reviewer-brief.md`. It read `a81f4fb2e..dbc27087a`, then the follow-up commit. **Reviewed sha: `ecb5b8152`.** It ran nothing. (The same fixes were also read once before, with POLY-259, on the first branch: `process/cairn/reviews/POLY-259/review.md` there.)

## Blocking

None, in either read.

## Notes

| Note | Outcome |
|---|---|
| The spec said New journal entry is the one picker with a Dr/Cr badge; Adjust balance's pickers have it too | Fixed in `ecb5b8152` |
| The table's hover colour outranked the lit row's tint, so on a phone a hovered or tapped lit row showed it in its gaps | Fixed in `ecb5b8152`, with a hover check in the page test and a planted fault |
| The server does not refuse a correction that names the account the line already has; the early return in Quick category is the only guard | Not new reach, and nothing wrong is posted. POLY-290 filed |
| The Quick category test's exact-name match would miss a current category that is a closed parent | Kept: it would fail, not pass falsely. The seeded category is a leaf |
| A Quick category list of exactly nine accounts now opens as a tree, where eight opened flat | Kept: the current category is one more row |
| The hover check runs in the light theme only | Kept, not covered: the dark rule is the same declaration with one more class |

## Found sound by the reviewer

Wrapping the search field changes nothing for the picker's other callers: `fitInBox` reads the pop's own box, no CSS selects the input or the pop's children, focus still goes through the same binding. Quick category has no clear row, starts at the current row, and its double-click and 600 ms guards are untouched. On desktop the cells cover the row, so the tint changes nothing there; dark mode follows the tokens. Each new test goes red without its fix. No existing test was changed. The spec paragraph holds no history.

## Not checked by the reviewer

Any test run. Safari's own search-field drawing. The styled screens against the new icon. Whether the test project emulates touch (it does not: the hover check was shown to fail on its planted fault).
