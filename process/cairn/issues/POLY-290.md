---
id: POLY-290
title: Unchanged correction refused
status: backlog
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: null
labels: []
priority: P3
pr: null
created: 2026-12-26
updated: 2026-12-26
---


A correction of an imported entry that names the account the line already has passes every check in `packages/ledger/src/import-correct.ts` and writes a reversal and an identical replacement. The screens never send one (Quick category returns early on the current category), so a direct request is the only way to it; it posts nothing wrong, but it adds two entries that say nothing. Found by the POLY-263 reviewer.

## Acceptance criteria
- [ ] A correction that changes nothing is refused by the server with its own reason, and writes no entry.
