---
id: POLY-191
title: Import drafts and confirm
status: backlog
milestone: POLY-M2
parent: null
blocked_by: [POLY-64]
assignee: null
labels: []
priority: null
pr: null
created: 2026-12-06
updated: 2026-12-06
---

Imported raw rows become draft entries that are reviewed and confirmed into the ledger. Rows group into one entry only within a single bank date (G3); confirm enforces gates G1 to G6 and posts through `@poly/ledger`; simple rules pre-fill account and category. Tables `draft` and `rule` land here (L4 `packages/posting`). PRD §4 Story 2. Split from POLY-64 on 2026-12-06.

## Acceptance criteria

- [ ] Each raw row yields at most one draft line; re-running the draft step creates no duplicate draft.
- [ ] Transactions group into one entry only within a single bank date (G3).
- [ ] Confirm enforces gates G1 to G6 (ARCH §3.2a) and posts through `@poly/ledger`. A failing gate leaves the draft unposted and says which gate failed.
- [ ] In the same transaction (owned by `posting`) the consumed raw rows flip to `posted` and the entry's `source_ref` links them; a posted raw row then refuses UPDATE and DELETE.
- [ ] A viewer sees drafts; only manager and above confirm; a viewer never sees raw payload.
- [ ] A rule applied to a draft is visible and can be overridden before confirm.
- [ ] The review screen is designed first (ux-designer), with empty, loading and gate-failure states.
