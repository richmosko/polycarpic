---
id: POLY-107
title: Ledger core
status: done
milestone: POLY-M2
parent: null
blocked_by: [POLY-62, POLY-84]
assignee: backend-lead
paths: [packages/ledger/**, packages/db/**, packages/tenancy/**, tests/db/**, tests/layers/**, tests/ci/**, tests/infra/**, layers.json, eslint.config.js, package.json, pnpm-lock.yaml, infra/**, docs/ARCH/**, docs/SECURITY/**, docs/INFRA/**, process/cairn/reviews/POLY-107/**, process/cairn/issues/POLY-107.md, process/DECISIONS.md]
labels: [ledger, db]
priority: null
pr: https://github.com/richmosko/polycarpic/pull/196
created: 2026-11-08
updated: 2026-12-04
---

packages/ledger and its database invariants (ARCH §3.2): journal_entry / journal_line, the balanced-entry deferred trigger, append-only and TRUNCATE triggers, the forced actor, the composite same-entity FK, the gapless journal number under poly_journal with the counter row created by an AFTER INSERT trigger on entity, and correctEntry(). POLY-64 posts into it. Custodial accounts and the chart by nature are POLY-108.

## Acceptance criteria

- [x] Balanced (Σ base_amount = 0, at least two lines) at commit; posted rows reject UPDATE, DELETE and TRUNCATE except poly_purge for the GUC entity. — tests/db/ledger-tables.test.ts: balanced at commit (C-22, G1); tests/db/ledger-append-only.test.ts: R1 refusal for every role, R14 per-role TRUNCATE, X1 and R2 purge (built as crossing X1: the row's entity is tombstoned and current_user is poly_purge, no setting read; lead's comment c58ef664)
- [x] actor_kind / actor_id forced by trigger (A-5); composite FK (entity_id, account_id). — tests/db/ledger-rules.test.ts: forced actor (C-23, A-5); the composite same-entity keys (G2)
- [x] entity_journal_counter and the numbering trigger (poly_journal, A-23): gapless under rollback; a caller-supplied number is overwritten; multi-entity transactions lock in entity_id order. — tests/db/ledger-numbering.test.ts: gapless numbering per entity, concurrency; tests/db/ledger-posting.test.ts: postEntries: insert order and lock order (X4)
- [x] correctEntry() writes reversal and replacement in one transaction; posting_date_allowed() returns true. — tests/db/ledger-posting.test.ts: correctEntry (assertion 16); tests/db/ledger-mirror.test.ts: posting_date_allowed (X3, assertion 17)
- [x] Property test: the trial balance is zero after random postings (G2). — tests/db/ledger-property.test.ts: the trial balance is zero after random postings
- [x] Tests: ARCH §3.2 invariants and the C-24 counter items. — process/cairn/reviews/POLY-107/gate.md: ARCH §3.2 line by line; tests/db/ledger-numbering.test.ts: the counter and its creation (R3, R11)

## Comments

### @architect — 2026-11-10

Before this lands, rule the GL table name/schema: ARCH OQ-36 (v1.15.5). ARCH §3.2 calls it `account`, but BetterAuth already owns `public.account`. Also fix the two matrix rows in `packages/tenancy/permission-matrix.json` that name it (found in the POLY-84 review).

### @team-lead — 2026-12-03

Feature started. Branch: `feature/poly-107-ledger-core`.

### @team-lead — 2026-12-03

Form to build, after the inventory (d2948aef), seceng's conditions (19efbaf0) and the architect's ruling (66110e22). Where the two crossed, this names the form once. Rule used: where two forms meet the same condition, the one that loosens no existing pin wins; where one is stronger at small cost, the stronger wins.

**Settled by both, not crossed**
- OQ-36: the GL table is `public.ledger_account`. This issue builds the minimal table; POLY-108 adds the chart columns.
- A line can be added only in its entry's own transaction (new; neither ARCH nor SECURITY had it). In this loop.
- The balance check is queued from `journal_entry` too, sums per entry, and the two-entry offsetting case is a required test.
- Append-only: statement-level and row-level BEFORE UPDATE OR DELETE plus BEFORE TRUNCATE, `ENABLE ALWAYS`, invoker. A refusal with a SQLSTATE for every role, never zero rows; no permissive policy is added. seceng's R1 per-role table is the test plan, and seceng's SQLSTATEs and messages are the ones asserted.
- The numbering trigger checks the caller before it touches the counter.
- Counter rows: the migration backfills live entities as `poly_journal`; a tombstoned entity gets none, and a posting to an entity with no counter fails closed (P0002). A reversal cannot be corrected, and an entry is reversed at most once.
- `fast-check` as a pinned devDependency.

**Crossings**
- **X1, purge exception: the architect's form.** DELETE is allowed when `current_user = 'poly_purge'` and the row's entity is tombstoned (`purged_at IS NOT NULL`). No setting is read, so pgTAP 12 and pgTAP 02 `raw_context_read` stand unmodified and no exemption is needed. seceng's R2 proofs still apply: poly_purge's exact grants, no login role in poly_purge, and a delete of a tombstoned entity's rows that leaves a live entity's rows intact (and is refused for a live entity).
- **X2, mirror check: seceng's form.** The database refuses a reversal that does not mirror its original (23514), by a deferred trigger.
- **X3, `posting_date_allowed`: the architect's form.** Called from the `poly_journal` definer stamp trigger, EXECUTE for `poly_journal` only; poly_app's ten-function pin stands.
- **X4, lock order: the architect's form.** No `app.lock_counters` helper. `postEntries` inserts in ascending `entity_id` order and the numbering trigger takes each lock at that entity's first insert. Tests: the order, and that a caller who manages one entity of two is refused before the second entity's counter is touched.
- **X5:** the posting kind is `web` (the tree's name for a signed-in session).
- **X6:** poly_worker gets no grant on the journal tables or the counter in this loop; its SELECT arrives with POLY-109's verifier.
- **X7:** the counter is `public.entity_journal_counter`, with a matrix row.

**Existing pins that change, each reviewed by qa as-was against as-now:** the tenancy matrix's active-row count (6 to 7, `post-split-group-correct` goes active) and the new counter row. Nothing else existing is loosened; anything else the build turns red comes to the lead first.

### @team-lead — 2026-12-03

One more crossing named, after seceng's R11 and R12 (security-conditions.md at b4301439) and the architect's view. It adds to the form of my earlier comment; nothing else changes.

- **X8, where the manager check runs: seceng's form.** The `poly_journal` definer stamp trigger calls `app.has_role` itself, before it touches the counter, so "check before lock" is one function's own statement order and does not rest on two triggers' names. `poly_journal` (NOLOGIN) gets EXECUTE on `app.has_role` only, granted under `SET ROLE poly_authz` in 0034. `has_role` reads the caller from the transaction marker, not `current_user`, so inside the definer it still answers for the person posting; `poly_govern` already calls two functions of the same kind. No `journal_entry_05_role` trigger is built.
  Why this one although it changes a pin: my rule prefers the form that loosens no pin only where both forms meet the condition equally. Here the security owner holds that the other form is the weaker guarantee, and the pin that changes is an inventory list extended by one no-login role under seceng's written ruling. The one existing pin that changes: the `has_role` entry of `packages/db/sql/definers.json` (grantees become poly_app, poly_journal, poly_worker), reviewed by qa as-was against as-now. Test: with `has_role` stubbed to false the insert is refused and the counter is not locked.
- **Counter backfill (R11):** in 0034 under `SET ROLE poly_journal`, through a temporary SELECT on `entity (id, purged_at)` with a policy `USING (purged_at IS NULL)`, both dropped in the same file; one INSERT with no ON CONFLICT; the file ends on poly_owner. The migration test asserts poly_journal ends with no column privilege and no policy on `entity`, one counter row at 0 per live entity and none for a tombstone, and is shown red with the REVOKE removed.

### @team-lead — 2026-12-03

Correction to crossing X5 of my "Form to build" comment: the posting kind is `session`, not `web`. qa-107 found it and I checked the tree: migration 0017 (line 26) sets `tx_identity_kind_check` to `signup`, `auth`, `session` or `system:<job>`, and `enter_session` writes `session` (0015 line 105). `web` was read from 0011, which later migrations replaced; no `web` row can be inserted any more. seceng's original text was right. The stamp accepts `session` only; `signup`, `auth` and `system:<job>` are refused with "journal entries need a signed-in user".

### @team-lead — 2026-12-03

Scope added by the Principal's word (2026-12-04, option A): the restore drill's ledger check is built in this loop, as sub-issue POLY-107e (devops-engineer). Reason: `infra/drill.sh` fails DR9 on purpose once a ledger table exists, so the ledger cannot merge with the drill red (CI run 47276779938, backup job). Form: seceng's R15 in `security-conditions.md`: DR9 real on both restores (tables present, every entry balances with two or more lines, trial balance zero, numbers gapless with counters in step, ledger triggers armed), a new DR12 for the hash chain that skips with "history is not verified" until POLY-109, F8's skip rule tied to the catalog. Held for the Principal: R15's removal of "newest entry within 20 minutes" from DR9. Also in this loop on seceng's recommendation (`security-review.md`, Replica mode): the stamp, lines, mirror and balance triggers become ENABLE ALWAYS. Review fixes F1 (frozen at ee01ad53), F2 and U1 are built at d907873a.

### @team-lead — 2026-12-04

PR opened: https://github.com/richmosko/polycarpic/pull/196. Gate signed by qa-engineer on f066e738; seceng's sign-off at 59dd780d (ledger 98f41622, drill scripts bc6dd813). Full CI green on f066e738 (run 47306724790). Follow-ups filed: POLY-189 (ledger), POLY-190 (restore drill, including the Principal's open ruling on the 20-minute check). Costs: estimate 130 to 170 USD; loop-stats at PR time 111 USD.

### @team-lead — 2026-12-04

Validate passed; merging via PR #196. Closing. PR CI green on ba83849a, every job (run 47309109601).
