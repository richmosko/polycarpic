---
id: POLY-71
title: Transfer matching + Cash-in-Transit clearing
status: backlog
milestone: POLY-M3
parent: null
blocked_by: [POLY-191, POLY-202]
assignee: null
labels: []
priority: null
pr: null
created: 2026-09-27
updated: 2026-12-17
---

PRD §5 FR (reworded). Date-window matching lives at the import layer, never at posting. Same-date legs post as one multi-leg entry; different-date legs post through Cash in Transit (source-date: Dr CIT/Cr source; destination-date: Dr destination/Cr CIT). Unmatched legs stay open; items older than a configurable threshold (default 3 business days) surface on an exceptions report. Source: docs/PRD/index.html

## Acceptance criteria

- [ ] An unmatched leg is not posted to Cash in Transit without explicit approval.
- [ ] A wrong match can be corrected after posting: the matched entry is split so each bank leg posts in its own entry against Suspense, with the ledger balanced, no bank line changed and nothing returned to For review (the mechanism is POLY-222).
- [ ] The matcher reads only what a bank gives (dates, amounts, accounts, payees), never a row's stored payload. It is tested against the couple's expected answer (POLY-202), where any pairing within a group of interchangeable pairs is right.

## Comments

### @architect — 2026-11-08

Decomposition 2026-11-08: an unmatched leg stays a staged draft until matched or explicitly approved into Cash in Transit. The cross-entity booking choice is POLY-111.

### @team-lead — 2026-12-12

From POLY-216 (Principal, 2026-12-12), for this issue's scope:
- Resolve a stuck transfer by hand (designed in DESIGN § Entries on linked accounts, not built) moves here.
- Match a hand adjustment to an import that arrives later (POLY-216 ruling O2), so the manager does not reverse the adjustment by hand.
- The Principal's case: a card payment arrives as two imported transactions, one per feed, on different days; some pairs will need a manual match, not only a duplicate flag.
POLY-191 is done, so nothing blocks this issue. Moving it ahead of POLY-M3 is a proposal the lead owes the Principal.

### @team-lead — 2026-12-13

From POLY-219 (Principal, 2026-12-14): a wrong transfer match must be correctable, keeping the ledger balanced and each reconciled balance unchanged, with nothing returning to For review. His form: split the matched entry into separate entries, each bank leg against Suspense (not Cash in Transit, which means money really in transit), each then corrected like any imported entry. Criterion added; the split mechanism is POLY-222. Until this issue builds matching, no matched transfer can be made in the app; POLY-219 ships a popover saying a transfer cannot be corrected, which this issue changes.

### @team-lead — 2026-12-17

Before this issue starts: the couple persona has to be on staging. The steps are in `process/cairn/reviews/POLY-202/staging-steps.md` (route A, one sign-in); they were run in a database test and not on staging.
