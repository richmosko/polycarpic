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
