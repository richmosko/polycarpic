---
id: POLY-175
title: Hand over a Person entity
status: backlog
milestone: POLY-1.0
parent: null
blocked_by: []
assignee: product-manager
labels: [story]
priority: P3
pr: null
created: 2026-11-30
updated: 2026-11-30
---

Raised in POLY-129's design review (2026-12-01). The Principal decided that "New entity" may create a Person entity for someone with no account, such as a child with custodial accounts. That Person belongs to its creator. If the person it describes later signs up, sign-up makes them a fresh Person entity of their own, and nothing lets them say "this existing one is me": inviting them as an owner leaves them with two Person entities.

This issue is research and design: how a created Person is handed over to the person it describes (merge with or replace the one made at sign-up, who must agree, what the original owner keeps, what happens to the household roll-up).

## Acceptance criteria
- [ ] The hand-over is designed, reviewed by seceng and approved by the Principal before any build.
