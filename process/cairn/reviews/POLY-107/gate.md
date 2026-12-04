# POLY-107 validate gate (qa-engineer) — draft

Status: started, not signed. Evidence below is from runs on the branch; the sign-off run is on the final tip.

## P6 (definers.json), as-was against as-now

Read at 61ec5d39 against 4f861e3a. The `has_role` entry now lists `poly_app, poly_journal, poly_worker` (as ruled, R12). Five new entries, each owned by `poly_journal`, `execute: []`: `create_journal_counter`, `journal_entry_stamp`, `check_entry_balanced`, `journal_line_open_entry`, `check_reversal_mirror`. Matches P6; `posting_date_allowed` and the invoker guards are correctly absent. Bite: the has_role grant cut turns 18 cases red, and the catalog test in ledger-numbering covers owner, definer, search_path and no PUBLIC execute for every poly_journal function (mutants in red-run.md).

## Criteria against proof

| # | Criterion | Proven by | Not yet proven |
|---|---|---|---|
| 1 | Balanced at commit; UPDATE/DELETE/TRUNCATE refused except poly_purge | ledger-tables (balance, deferral, per-entry sum, fewer than two lines); ledger-append-only (every role, SQLSTATE and message, R14 per-role TRUNCATE, replica mode, purge tombstone form with a row-trigger-only case); 14 mutants red | Nothing. Tick as written, appending: "(built as crossing X1: the row's entity is tombstoned and current_user is poly_purge, no setting read; lead's comment c58ef664)" (lead's word, 2026-12-04). |
| 2 | Actor forced; composite FK (entity_id, account_id) | ledger-rules (forced actor, marker kinds, X8 role check, composite keys MATCH SIMPLE, line policy, open entry) | Nothing known. |
| 3 | Counter, gapless under rollback, caller number overwritten, multi-entity lock order | ledger-numbering (rollback, savepoint, COMMIT refusal, concurrency by behaviour, REPEATABLE READ 40001, entity trigger ENABLE ALWAYS, backfill via ledger-migration); ledger-posting (postEntries ascending order, opposite-order concurrent postings, no 40P01) | The package order is the ruled form (X4). Residual pinned by ledger-numbering "raw SQL in opposite entity order as poly_app": one 40P01, the other commits, no gap on either entity, resolved inside 10 s (seceng states the residual in its review). |
| 4 | correctEntry writes reversal and replacement in one transaction; posting_date_allowed true | ledger-posting (numbers n+1, n+2, null replacement, refused replacement leaves neither, viewer refused, second correction refused, reversal of reversal); ledger-mirror (eight mirror refusals, trigger catalog, posting_date_allowed true, grants, stub false refused before the counter); packages/ledger input.test.ts (16) | Nothing known. |
| 5 | Property test: trial balance zero (G2) | ledger-property (200+ operations, two entities, refused attempts, corrections, independent SQL sum, gapless numbers; seed logged) | Shown red: with both balance triggers dropped it fails at the first run (the raw unbalanced attempt commits); with them non-deferred it fails at once too. Three runs per test; the cost on CI should be read from the run of record. |
| 6 | Tests: ARCH §3.2 invariants and the C-24 counter items | The files above, the pgtap and pin edits (P1 to P5), the matrix rows | The line-by-line map is in the next section. The C-24 chain items (head hash, verifier, line-after-chain trigger) are POLY-109 by the inventory, so they are outside this gate. |

## Other open items before sign-off

- Run of record by the builder: whole tests/db at e1dafb65, 2488 passed, 1 skipped. The skip is `tests/db/web-server-limits.test.ts`, the S6 slow-client measurement, `it.runIf(POLY_MEASURE_S6 === '1')`: an opt-in measurement, not a disabled check; it predates this loop and is the only runIf in tests/db.
- A whole-folder run on the final tip, `pnpm pre-pr`, and tests/ci in a clean checkout; the lead's quiet-machine rule applies.
- No UI in this loop, so no browser acceptance step; the acceptance run is the db suite plus packages/ledger on the deployed branch image in CI.

## ARCH §3.2, line by line

| §3.2 item | Proof | Note |
|---|---|---|
| Balanced entries: deferred constraint trigger, Σ base_amount = 0 per entry, at least two lines | ledger-tables (deferral catalog, per-entry sum, fewer than two lines, SET CONSTRAINTS ALL IMMEDIATE fails closed and a one-statement balanced entry commits); property test | ARCH says the trigger sits "on journal_line"; the build queues it on both tables so an entry with no lines is caught too. A stricter form; ARCH's text could say so. |
| Append-only: BEFORE UPDATE OR DELETE and BEFORE TRUNCATE, no login role holds TRUNCATE | ledger-append-only (every role, exact messages, replica mode, per-role TRUNCATE table R14, catalog pins, ENABLE ALWAYS) | `journal_chain`, `change_approval`, `lot*`, `tax_*`, `raw_transaction` are other loops. |
| The one exception: DELETE by poly_purge "for the entity named in app.purge_entity" | ledger-append-only purge cases: tombstone form, live entity refused, two-entity statement refused whole, owner and superuser refused, row-trigger layer alone | ARCH §3.2 and §3.4 still name app.purge_entity; the built form is the tombstone (X1). The architect should align the text. |
| Corrections through correctEntry: reversal then replacement in one transaction; reverseEntry internal | ledger-posting, ledger-mirror (the mirror trigger, X2), input.test.ts | reverseEntry on its own: the package exposes only what the contract names; not separately tested. |
| Two-way link (drafts, raw rows, G4) | none | Not in this loop (drafts and import are POLY-130 and later). |
| Single posting date; posting_date_allowed always true, the seam | ledger-mirror (true for poly_journal, EXECUTE for poly_journal only, SQL STABLE empty search_path, stub false refused 23514 before the counter) | |
| Same-entity legs: composite FK (entity_id, account_id) | ledger-rules composite keys (MATCH SIMPLE as ruled), ledger-posting cross-entity account 23503 | |
| Actor recorded: forced by BEFORE INSERT trigger, actor_kind user requires actor_id = current user | ledger-rules (forced actor, marker kinds, app.actor ignored, poly_app cannot supply the columns) | ARCH mentions rule/system actors; v1 stamps user only (X5 ruling, marker kind session). |
| Gapless Journal ID: unique per entity, trigger assigns, caller cannot supply, counter locked until commit, rollback returns the number, different entities never contend | ledger-numbering (all of these, concurrency by behaviour, REPEATABLE READ, P0002 with no counter, R13 counter rules in ledger-append-only) | "JE-000214" format: packages/ledger formatJournalId, input.test.ts. |
| A correction takes two numbers | ledger-posting (n+1, n+2) | |
| Several entities take the counters in entity_id order | ledger-posting (ascending order, opposite caller orders concurrently, no 40P01) and the raw-SQL residual case in ledger-numbering | |
| Lots tie to the ledger | none | POLY-M3. |
| Hash chain (C-24) | none | POLY-109. The C-24 counter items in this loop are the counter's tests above: creation at 0 by the entity trigger (ENABLE ALWAYS, backfill), caller number overwritten, poly_app cannot write the counter, a direct call of a trigger function fails, each poly_journal function attached only to its intended table. |
