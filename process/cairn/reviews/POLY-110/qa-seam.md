# POLY-110 test seam (qa, POLY-110d)

Texts come from arch-ruling.md R2-R8a, security-conditions.md (S, A, B, C) and security-ruling-review.md (RV1-RV7). A wording gap goes to the lead, not to a builder's output.
Helpers: `tests/db/helpers/export.ts` (fixtures, file parser, `headFromRows`, route calls, event/mail/seq readers, expected refusals `REFUSE`/`WEB`); `tests/db/helpers/web-api.ts` gained the two routes and `stream: true`.
Fixture identities: each `exportWorld(db)` is its own Trust (owner stepped up, co-owner, manager, viewer, outsider) plus entity B (same owner). One row per exported table in A and B.

## Spec files (a red sha per group follows; a builder pushes no row before its sha)
| file | covers |
|---|---|
| export-lists.test.ts | R3 catalog both ways (tables, columns), inversion canary, purge-list difference, `lists.json` shape (6 exclusions) |
| export-write-seq.test.ts | R4: bump per table x I/U/D, trigger set = list, grants, TRUNCATE (C4), guard 4 equality, post-export import, restore (C5) |
| export-definers.test.ts | R5: `begin_export` order/refusals/55P03, `complete_export` binding, event payload, outbox rows, S17 literal, RV4 confinement, pins |
| export-head.test.ts | R9 / S12 / S22: file rows recompute the header head; `verify_chain` ok; head under concurrent postings |
| export-recheck.test.ts | R5.5 / S21 / RV1: recompute, edit under disabled triggers, tail, no_head, no step-up |
| export-route.test.ts | R2, R6, S1-S16, S26, S30, RV2, RV3.1, A2: POST/405, headers (no Content-Length), identical 404 bodies, step-up, header, two entities, canaries, coverage, abort, failed COMMIT, caps, limits, logs |
| export-recheck-route.test.ts | R7, S19, A9, RV3.2 |
| export-page.test.ts | R8, RV6, RV7: owner check, five identical 404s, receipt card |
| export-mail.test.ts | R8a, C1, RV5: `export_mail_actor`, template escaping, Subject unchanged |
| packages/db/src/with-session-isolation.test.ts | `withSession(handle, fn, { isolation: 'repeatable read' })` (third argument): exact BEGIN text, `enter_session` second |
| matrix.test.ts, drill-trigger-list.test.ts (100), apps/web openapi-contract.test.ts (26 routes) | only the two edits of A8 as amended (line 35: 15 -> 17; line 99: `[link-connection, export-books]`) |

## What each builder must expose (names and shapes from the ruling; the tests import these)
backend-lead:
- Migration 0044: `app.entity_write_seq`, `app.bump_write_seq()`, 14 `<table>_95_write_seq` triggers (ENABLE ALWAYS), `app.export_begun`, `app.begin_export(uuid) -> (marker text, journal_number text, entry_hash text, alg_version smallint)`, `app.complete_export(uuid, text, bigint) -> uuid`, `app.recheck_export(uuid, bigint, text) -> (result text, journal_number bigint, code text)`, `app.export_mail_actor(uuid) -> (is_exporter boolean, name text)`; `mail_outbox_kind_check` admits `export_completed`.
- `@poly/ledger`: `exportTables(tx)`, `lastExport(tx, entityId) -> {at, actorUserId, fileName, sha256, bytes, head|null} | null`, `packages/ledger/export/lists.json` with `excludedTables` (6), `neverExport`, `exported`.
- `@poly/db`: `withSession(handle, fn, { isolation: 'repeatable read' })`.
- Routes: `apps/web/src/routes/api/v1/entities/[id]/export/+server.ts` (POST; GET answers 405) and `.../export/recheck/+server.ts` (POST); rate actions `export`, `export_recheck`.
- `permission-matrix.json`: `export-books` db:true with probe, new `recheck-books`; `definers.json`, `gate-check.sql` (six names), `restore-lib.sh` `LEDGER_TRIGGERS` (+14).
- Worker kind `export_completed` and template; `jobs.ts` `exportMailActor`.

frontend-lead: `apps/web/src/routes/settings/export/+page.server.ts` `load` (raw `?entity=`, `error(404)` unless the caller owns it), callable the way `custodial-api.test.ts` calls its page load.

## Corrections from Addenda 1 to 3 and E
- The file response has no `Content-Length` (RV2). `entity.name` in the header is cut to 128 code points plus `…` (RV3.1).
- A bodyless POST is answered 415 by the hooks: tests POST `{}`; the routes accept it.
- Exact refusals are Addendum 2's table (`export_bad_sha256`, `export_bad_bytes`, `recheck_bad_head`, all 22023). The re-check runs READ COMMITTED, 60 s.
- Re-check `journal_number` is a decimal string or null (item 8). `#done` needs the receipt's `at` equal to the header's `exported_at` as strings and equal bytes (item 9); `lastExport().at` is therefore a string.
- 42 triggers `<table>_95_write_seq_(ins|upd|del)`, pinned by name and tgtype (D1); drill list 100 with `entity_89_write_seq` and `entity_write_seq_91_no_truncate` (A3); `<table>_91_no_truncate`, mode A, on the 14 tables and the sequence table.
- Mail is one text/plain part; the planted name appears as `MalloryBcc: x@example.com<b>x</b>` (E1, E2). `export-mail.test.ts` is in the auth area and imports no ledger or web code, so it covers an entity with no entries.
- Per-account rate limits (export 2 a minute, re-check 10) mean every test export uses a fresh owner (`freshOwner`).
