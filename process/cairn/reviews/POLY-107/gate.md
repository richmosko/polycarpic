# POLY-107 validate gate (qa-engineer) — draft

Status: started, not signed. Evidence below is from runs on the branch; the sign-off run is on the final tip.

## P6 (definers.json), as-was against as-now

Read at 61ec5d39 against 4f861e3a. The `has_role` entry now lists `poly_app, poly_journal, poly_worker` (as ruled, R12). Five new entries, each owned by `poly_journal`, `execute: []`: `create_journal_counter`, `journal_entry_stamp`, `check_entry_balanced`, `journal_line_open_entry`, `check_reversal_mirror`. Matches P6; `posting_date_allowed` and the invoker guards are correctly absent. Bite: the has_role grant cut turns 18 cases red, and the catalog test in ledger-numbering covers owner, definer, search_path and no PUBLIC execute for every poly_journal function (mutants in red-run.md).

## Criteria against proof

| # | Criterion | Proven by | Not yet proven |
|---|---|---|---|
| 1 | Balanced at commit; UPDATE/DELETE/TRUNCATE refused except poly_purge | ledger-tables (balance, deferral, per-entry sum, fewer than two lines); ledger-append-only (every role, SQLSTATE and message, R14 per-role TRUNCATE, replica mode, purge tombstone form with a row-trigger-only case); 14 mutants red | The criterion says "for the GUC entity"; the build and rulings use the tombstone form (X1). The wording should be amended, or the lead confirms the ruling supersedes it. |
| 2 | Actor forced; composite FK (entity_id, account_id) | ledger-rules (forced actor, marker kinds, X8 role check, composite keys MATCH SIMPLE, line policy, open entry) | Nothing known. |
| 3 | Counter, gapless under rollback, caller number overwritten, multi-entity lock order | ledger-numbering (rollback, savepoint, COMMIT refusal, concurrency by behaviour, REPEATABLE READ 40001, entity trigger ENABLE ALWAYS, backfill via ledger-migration); ledger-posting (postEntries ascending order, opposite-order concurrent postings, no 40P01) | Lock order is a package guarantee only: a raw SQL transaction that posts to two entities in descending order is not prevented by the database. Say so in the PR. |
| 4 | correctEntry writes reversal and replacement in one transaction; posting_date_allowed true | ledger-posting (numbers n+1, n+2, null replacement, refused replacement leaves neither, viewer refused, second correction refused, reversal of reversal); ledger-mirror (eight mirror refusals, trigger catalog, posting_date_allowed true, grants, stub false refused before the counter); packages/ledger input.test.ts (16) | Nothing known. |
| 5 | Property test: trial balance zero (G2) | ledger-property (200+ operations, two entities, refused attempts, corrections, independent SQL sum, gapless numbers; seed logged) | Not shown red against a mutant. Needs one run with balances() or the balance trigger broken (container). Three runs per test; the cost on CI should be read from the run of record. |
| 6 | Tests: ARCH §3.2 invariants and the C-24 counter items | The files above, the pgtap and pin edits (P1 to P5), the matrix rows | I have not mapped ARCH §3.2 line by line to a test; do that before sign-off. The C-24 chain items (head hash, verifier) are POLY-109 by the inventory, so they are outside this gate. |

## Other open items before sign-off

- Run of record by the builder: whole tests/db at e1dafb65, 2488 passed, 1 skipped. Name the skipped test and its ticket, or it counts against the "no skips" rule.
- A whole-folder run on the final tip, `pnpm pre-pr`, and tests/ci in a clean checkout; the lead's quiet-machine rule applies.
- No UI in this loop, so no browser acceptance step; the acceptance run is the db suite plus packages/ledger on the deployed branch image in CI.
