---
id: POLY-109
title: Ledger hash chain + verifier
status: in-progress
milestone: POLY-M2
parent: null
blocked_by: [POLY-107, POLY-64]
assignee: backend-lead
paths: [packages/**, apps/worker/**, tests/**, layers.json, eslint.config.js, apps/*/package.json, package.json, pnpm-lock.yaml, pnpm-workspace.yaml, .gitignore, infra/**, scripts/layers/**, .github/workflows/**, docs/ARCH/**, docs/SECURITY/**, docs/INFRA/**, process/cairn/reviews/POLY-109/**, process/cairn/issues/POLY-109.md, process/DECISIONS.md]
labels: [ledger, db, security]
priority: null
pr: null
created: 2026-11-08
updated: 2026-12-06
---

SECURITY C-24 / ARCH §3.2.9 (Principal P4, 2026-11-07): journal_chain written at commit by the deferred app.chain_entry() trigger under the counter lock, the late-line guard, a pinned and versioned canonical encoding, and the weekly per-entity verifier whose break is SEV1. It exposes the head the export carries.

## Acceptance criteria

- [ ] journal_chain is append-only, inserted only by poly_journal; the head lives on the counter; entries are never UPDATEd to hold a hash.
- [ ] The canonical encoding spec (field order, numeric text form, UTF-8 NFC) is committed beside the code with alg_version = 1 and golden vectors.
- [ ] The late-line BEFORE INSERT trigger on journal_line refuses a line for an already chained entry.
- [ ] The weekly verifier job runs via app.job_targets; a break writes an audit_event, a notification, and an email to every owner and the operator.
- [ ] ledger.head(entity) returns {journal_number, entry_hash, alg_version}, null for an entity with no posted entry.
- [ ] Tests: ARCH §3.2.9 Tests, except the export-head equality (POLY-110).

## Comments

### @team-lead — 2026-12-06

Required here, by the Principal's decision of 2026-12-06 on POLY-191 (decision 12, deferring once more from POLY-64 and POLY-191): the restore drill's trigger list (`LEDGER_TRIGGERS` in `infra/backup/restore-lib.sh`) gains the import and posting guards, so a restore that came back without them fails the drill. At least: `raw_transaction_90_frozen` and `raw_transaction_91_no_truncate` (POLY-64), and every ENABLE ALWAYS trigger POLY-191's migrations add on `raw_transaction`, `draft`, `rule` and `journal_entry` (the names are in `process/cairn/reviews/POLY-191/architect-ruling.md`). Count the list against the catalog, not against this comment. This is an acceptance item of this issue, not a note; until it lands, the drill does not check those guards.

### @team-lead — 2026-12-06

Feature started. Branch: `feature/poly-109-ledger-hash-chain`.
