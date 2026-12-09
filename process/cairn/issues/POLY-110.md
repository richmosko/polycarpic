---
id: POLY-110
title: Export with ledger fingerprint
status: done
milestone: POLY-M2
parent: null
blocked_by: [POLY-109, POLY-89, POLY-150, POLY-151, POLY-166]
assignee: null
paths: [packages/ledger/**, packages/tenancy/**, packages/db/**, packages/auth/**, packages/mail/**, apps/web/**, apps/worker/**, tests/**, layers.json, eslint.config.js, apps/*/package.json, packages/*/package.json, pnpm-lock.yaml, package.json, pnpm-workspace.yaml, .gitignore, process/cairn/reviews/POLY-110/**, .github/workflows/**, infra/ci/**, infra/backup/**, infra/postgres/gate-check.sql, scripts/layers/**, docs/ARCH/**, docs/SECURITY/**, docs/DESIGN/**]
labels: [ledger, security]
priority: P1
pr: https://github.com/richmosko/polycarpic/pull/206
created: 2026-11-08
updated: 2026-12-09
---

Every export of an entity's books carries the head of its hash chain, so the owner can later prove the books are the ones the system held (PRD §4; SECURITY C-24). The export is also what the purge guard requires: a SHA-256, the snapshot marker and an export.completed audit event (ARCH §3.4 guards 3–4, §2.4 ExportReceipt). Placed in M2 (PM placement, adopted).

## Acceptance criteria

- [x] An export shows the fingerprint on the page and inside the file; an entity with no posted entries says so. — apps/web/tests/e2e/export.spec.ts: "reaches the page from General Ledger, exports after Confirm it's you, and the file, the fingerprint, the receipt and the re-check agree"; tests/db/export-head.test.ts: "an entity with no posted entries: head null, head_reason no_posted_entries, no journal rows, and the recompute is null too"
- [x] Re-checking an export against a later ledger confirms the chain through that head is unchanged. — tests/db/export-recheck-route.test.ts: "criterion 2: after later postings the old export still re-checks as unchanged through its own head"
- [x] Export needs the second-step prompt (step-up). — tests/db/export-definers.test.ts: "an owner who is not stepped up gets step_up_required / 42501"; apps/web/tests/e2e/export.spec.ts: "reaches the page from General Ledger, exports after Confirm it's you, and the file, the fingerprint, the receipt and the re-check agree"
- [ ] The export covers every purgeable table (the same catalog-derived list the purge uses) plus attachments. — tables met: tests/db/export-lists.test.ts: "exportTables(tx) on the live catalog returns the 14 tables, nothing hand-typed" and "INVERSION CANARY: a table with entity_id and no RLS, made after the migration, is derived and is reported unplaced"; attachments deferred to POLY-195 (no attachment table exists yet; a later table is derived at run time and CI fails until it is placed)
- [x] export.completed carries the SHA-256, the snapshot marker and {journal_number, entry_hash, alg_version}. — tests/db/export-route.test.ts: "one event with sha256 = SHA-256 of the received bytes, bytes = their length, marker = the header's, head = the header's; one mail per owner"
- [x] Test: the export's head equals the verifier's. — tests/db/export-head.test.ts: "criterion 6: the header's head equals the verifier's (verify_chain ok, entries = head number) and the stored head"

## Comments

### @team-lead — 2026-12-08

Feature started. Branch: `feature/poly-110-export-ledger-fingerprint`.

### @team-lead — 2026-12-08

Lead decisions before the ruling, under the Principal's delegation of 2026-12-07 (inputs: inventory 109380ca, security conditions f7a3aa99).

- D1 (which tables): the list is derived from the catalog as every table with an `entity_id` column minus a named exclusion list with reasons, held two-way by a test (seceng S24, S25; the inventory's option b). Not the six tables that carry a `poly_purge` DELETE policy today: that reading leaves raw imports and drafts out, which PRD §5 requires. Criterion 4's "purgeable" is read this way.
- Own-personal-data export (PRD §5, first half of the export requirement): out of this issue; a different code path.
- O1, off-box verifier tool (a script the owner runs on two export files with no database): not built here; filed on POLY-189. This issue delivers S22 (1) to (3): the head in the file and on the page, every chained field in the file, and a test that the file's rows recompute its head. Reported to the Principal as reversible.
- O3: S27's condition (the export covers attachment bytes wherever they are stored) is noted on POLY-195 now.
- O4, operator alert on export (SECURITY §9): not built here; it stays with the other unbuilt §9 alerts.
- O5: re-check is owner only, no step-up; it gets a matrix row.
- O6: every other owner gets a notification row when an owner exports.
- Receipt: no new table; the `export.completed` event is the receipt (S14, inventory point 7).

NOT decided here, for the architect's ruling within the conditions: the file format, the snapshot marker's form (S13 binds it: deletes detected, no xmin comparison), the caps (file size, upload size, durations), the rate numbers if other than S28's, and who builds what.

### @team-lead — 2026-12-08

Lead decisions after seceng's Addendum A (9fb689a0), under the Principal's delegation. Where these differ from my earlier comment, these hold.

- Snapshot marker: a per-entity write sequence bumped by statement-level triggers on every exported table, with a catalog test that every exported table carries the trigger (A3). Not the `xmin` / `pg_current_snapshot()` form: it rests on an unmeasured 32-bit comparison, and the wrong reading there lets a purge through. The architect's paper on that form stays a record in its temp/, not built.
- Other owners: every owner, the exporter included, gets a mail through the existing outbox in the export's transaction, carrying the time, the chain head and the file's SHA-256 (A4). This replaces the in-app notification row of my earlier comment (O6). It is also a second copy of the head leaving the box without the owner acting (R-1).
- The file holds none of `audit_event`, `membership`, `invitation`, `notification`, `app.job_grant` (A1, A2). Members do not appear in the file; actor ids in entries stay as bare ids.
- Export and purge share one derivation and keep separate exclusion lists, the difference pinned by a test (A1).
- Step-up is checked once, at the start, in the database (A5). Rate limits as A7. Matrix pins as A8.

NOT decided here: the file format (JSON Lines is admitted by A10), the caps, and who builds what. Those are the ruling's.

### @team-lead — 2026-12-08

Lead decisions during the build (delegated loop), 2026-12-09. (1) Test seam for the export's caps (C3.1): the caps are an optional argument defaulting to exported constants (`EXPORT_LIMITS` in `apps/web/src/lib/api/export-stream.ts`; `buildExport`'s `{maxBytes, deadline}`), and the route passes none. Passed over: an environment variable, which would also be a way to raise the cap in production. (2) Routed, not decided by the lead: the drill list at 100 (ruling Addendum 3, which also found the `_91` trigger-order bug), no HTML-escaping in the plain-text mail (seceng Addendum E), the two new `app` tables as unlisted matrix entries (seceng Addendum F). (3) Filed from the Principal's question on fake data: POLY-201, POLY-202, POLY-203.

### @team-lead — 2026-12-08

PR opened: https://github.com/richmosko/polycarpic/pull/206. Awaiting Validate.

### @team-lead — 2026-12-09

Validate passed; merging via PR #206. Closing. CI on b262ff17: 14 of 14 jobs green on the third attempt of the image job (two attempts hit a 240 s timeout building the provision test box, an apt download stall; noted for POLY-187). Follow-ups for POLY-189: peak memory of one cap-size export in the real image under staging's 384m (seceng BR-1, BR-5); a connection wait before the export begins is outside the 120 s timer and holds the one slot (seceng's closing review); BR-2 wider name strip; BR-3 matrix definer deny cell needs an error. BR-4 forward-only seq is on POLY-114. INFRA line 553 still says 56 guard triggers; now 100 (docs PR after merge, with seceng's SECURITY edit). Attachments in the export are deferred to POLY-195.
