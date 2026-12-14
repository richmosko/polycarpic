---
id: POLY-218
title: POLY-211 follow-ups
status: backlog
milestone: POLY-M2
parent: null
blocked_by: []
assignee: null
labels: []
priority: null
pr: null
created: 2026-12-12
updated: 2026-12-13
---

Batch of small items left by POLY-211 (PR #222).

## Acceptance criteria
- [ ] Design may-ship points from the check @ 31d029af: 7 (opening Balance field alignment and comma), 8 (info note spacing and size), 9 ("Post opening balance" wraps to three lines at 390), 12 (popover height on phone), and the dotted underline on Dr/Cr in the account picker.
- [ ] `docs/DESIGN/styled-screens/transactions.html` no longer draws the General Ledger link or "Dismiss possible duplicate" in its popover.
- [ ] The Corrected badge border assert in `journal-entry.spec.ts` is shown red on a planted fault (it was never reached on the pre-fix build).
- [ ] ARCH §3.2 cross-references that drifted are corrected.

## Comments

### @team-lead — 2026-12-13

From POLY-216 (design check): the For review row's Post answer for a `changed` row reads "Close and open it again", which differs from the DESIGN spec's text for that state. It predates POLY-216 and was left as found. Align the text or the spec.

### @team-lead — 2026-12-13

Follow-ups from POLY-219 (Correct imported entries), 2026-12-14. Sources: `process/cairn/reviews/POLY-219/design-check.md` (final at a9f73868), the ruling and `build-review.md`.
- D3: the review dialog's "Memo" label becomes "Description" (Principal's decision on POLY-219).
- F2: the Posted card's subtitle sentence is missing.
- F3: a blank description leaves an empty slot between separators ("· ·").
- F4: a grouped entry's popover names one payee for the whole entry.
- F5: account codes show only on rows with the pencil (grouped and viewer rows lack them).
- F6: the corrected toast sits over the last row at 1440 until it goes.
- A row corrected twice heads the middle entry "Original entry" in its trail, though that entry was itself a correction.
- The For review 409 toast says "Close", but a toast has no Close button (it has Dismiss).
- Folded account path: the full path shows only in the browser's native `title` tooltip, which the Principal found too small on his walk. The designer's proposal: make the folded "…" a button ("Show full path") that unfolds the path in place at the row's text size; it must work on touch. Shared `AcctPath`, so it changes every folded path.
- Architect advisory A2: the Posted read makes two more queries per page load over at most 100 entries; unmeasured.
- A future "close a bank account" issue designs its own states; POLY-219 removed the closed-account refusal because nothing creates that state.
