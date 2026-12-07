---
id: POLY-109d
title: Build: chain, verifier and head
status: done
milestone: POLY-M2
parent: POLY-109
blocked_by: []
assignee: backend-lead
paths: [packages/db/**, packages/ledger/**, packages/mail/**, packages/config/**, apps/worker/**, infra/postgres/gate-check.sql, tests/**, process/cairn/reviews/POLY-109/**, process/cairn/issues/POLY-109.md, pnpm-lock.yaml, package.json, packages/*/package.json, apps/*/package.json, layers.json, eslint.config.js, .gitignore]
stage: execute
estimate.cost_usd: "50.00"
estimate.tokens: 130000000
estimate.gate_cycles: 4
actual.cost_usd: "5.8981"
actual.tokens: 26408837
actual.gate_cycles: 6
actual.wall_clock: 67
ratio: "0.12"
labels: [bloat]
priority: P2
pr: null
created: 2026-12-06
updated: 2026-12-07
---

Sub-issue of POLY-109. Scope and order: `process/cairn/reviews/POLY-109/architect-ruling.md` (§12 who builds what) and the parent's criteria.

## Acceptance criteria

- [ ] Migrations 0041 and 0042, the encoding spec, verify-v1.sql, the verifier job, the mails, the operator address and head(), green against qa's tests.

## Comments

### @backend-lead — 2026-12-07

Build hand-off, rows pushed @ f9d82150 (verify-v1.sql and final 0042 in a2d8a0ad).
- Deviation from §5.3: addendum 3(a) (seceng A1). poly_verify holds SELECT (id, email) on public."user"; verify_chain reads it only joined to an owner membership row of the entity checked.
- N2, journal_entry_stamp: its latest earlier definition is 0034_ledger_rules.sql, not 0040 (0040 does not define it). 0042 differs from it by CREATE OR REPLACE and the two normalize(..., NFC) lines.
- N2, app.refuse_journal_row(): only the poly_journal counter branch changed (the +1 check became the §4.1 rules); the DELETE branch with the purge exception and the final append-only refusal are as before.
- Not covered by the ruling: journal_chain's ruled PK (entity_id, journal_number) trips pgTAP 02 pk_not_uuid (C-18); the exemption entry needs SecEng review.
- Commands the worktree guard refused as too complex were split or run from scratchpad scripts, as its message says.
