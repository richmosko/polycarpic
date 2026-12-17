---
id: POLY-249
title: Store the bank-reported balance
status: backlog
milestone: POLY-M10
parent: null
blocked_by: []
assignee: null
labels: [import, ledger]
priority: P2
pr: null
created: 2026-12-16
updated: 2026-12-16
---

From POLY-189 (POLY-216 follow-up 1), filed on its own by the Principal's cut list, 2026-12-17. Wanted with real feeds.

The balance a provider reports is not stored, so Adjust balance cannot show the difference it is closing.

## Acceptance criteria
- [ ] Each import stores the reported balance with its date and source, per custodial account.
- [ ] Adjust balance shows the reported balance, the book balance and the difference, and says so when none was reported.
- [ ] Open question answered by the Principal: whether correcting an adjustment makes the manager type the reason again.
