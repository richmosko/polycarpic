---
id: POLY-217
title: Period close
status: backlog
milestone: POLY-M5
parent: null
blocked_by: []
assignee: null
labels: []
priority: null
pr: null
created: 2026-12-12
updated: 2026-12-14
---

Period close: locking, period balances, fiscal year start. Filed on the Principal's word, 2026-12-12. To be designed by the architect and seceng together and built before the reports milestone (POLY-M5), so reports are built on it.

Context: equity is computed on read and no closing entry is posted (ARCH §3.2). `posting_date_allowed(entity, date)` always passes today and is the hook. A balance sheet reads an entity's whole history; the only index on `journal_line` is (entity_id, account_id); nothing has been measured at volume.

## Acceptance criteria
- [ ] An entity has a "locked through" date; a post dated on or before it is refused in the database through `posting_date_allowed`.
- [ ] Who locks and unlocks is ruled with seceng and audited; what a late correction does (refused, or a labelled prior-period adjustment in the open period) is ruled and put to the Principal.
- [ ] Per-account balances are stored at each period end in a tenant table under RLS; a balance sheet reads the latest stored period plus later lines.
- [ ] The fiscal year start is a per-entity setting; Retained earnings and Net income cut on it.
- [ ] The tie to the tax period close (POLY-113) is ruled.
- [ ] Balance sheet and roll-up read times are measured at a realistic volume (ten entities, ten years), with a date index if the measurement calls for one.
