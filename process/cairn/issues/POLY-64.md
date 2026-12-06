---
id: POLY-64
title: Provider-agnostic import adapter interface + fake source
status: done
milestone: POLY-M2
parent: null
blocked_by: [POLY-107, POLY-108, POLY-130]
assignee: null
paths: [packages/import/**, packages/db/**, apps/worker/**, apps/web/**]
estimate.cost_usd: "150.00"
labels: []
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/199
created: 2026-09-27
updated: 2026-12-06
---

PRD §4 Story 2. Kickoff §2.6/§2.11: draft to confirm flow, DB-trigger-enforced immutability once posted. Source: docs/PRD/index.html

## Acceptance criteria

- [x] Each raw row belongs to one provider_account and reaches a custodial account only through that provider_account's nullable mapping, never through a ledger account (ARCH §3.1, POLY-108). The fake source's accounts are mapped, and every row it writes resolves to its custodial account. — tests/db/import-poll.test.ts: "after mapping two of the fake's three accounts and polling, every row joins to its account's custodial account, and the unmapped account's rows join to none" (shown red with a planted wrong mapping); tests/db/import-tables.test.ts: "provider_account, import_batch and raw_transaction carry exactly the ruled columns" (no custodial or ledger column on a raw row)
- [x] apps/worker runs the import poll as an idempotent job unit through `withSystem` (ARCH §2.3, §3.3). A second run over the same range inserts no raw row, and its import_batch counts every row it read as a duplicate. — tests/db/import-poll.test.ts: "a second run over the same range inserts nothing and counts every row a duplicate"; apps/worker/src/jobs/import-poll.test.ts: "withSystem gets the job name, the target and the grant bytes the grant opener opened"
- [x] The import poll in apps/worker passes `ingest` an opener bound to the job's one connection (built from `secrets/open`), never `open()` itself. `ingest` and the adapters type it with the type-only `Opener` from `@poly/secrets`; the fake source accepts it and opens nothing (ARCH §2.2, SECURITY A-39). — apps/worker/src/jobs/import-poll.test.ts: "per target: a job_grant opener and a credential opener for the same connection, entity and provider", "ingest gets the credential opener and never the grant opener", "the credential opener is never used by the poll itself: the fake source opens nothing"; packages/import/tests/types/seam.ts via packages/import/tests/types/seam.test.ts (the type-only Opener)
- [x] Raw rows de-duplicate structurally (ARCH §3.1, §6.1, from mosko-fintech 021). `import` computes the hash, never the adapter, and stores it under a unique de-dup index written with INSERT … ON CONFLICT DO NOTHING. Re-running the same batch inserts no row, and the skipped rows are counted as duplicates on import_batch (ARCH §2.4). — tests/db/import-tables.test.ts: "the unique key (entity_id, dedup_hash) refuses a plain duplicate with 23505", "a re-run inserts none and counts every row as a duplicate", "a skipped row leaves the stored row as it was (DO NOTHING, not DO UPDATE)"; tests/db/import-policies.test.ts: "the de-dup insert as the worker inserts once and skips the repeat"; packages/import/src/hash.test.ts (the hash is computed in import, golden vectors)
- [x] Linking a connection mints a job grant, stores its hash, and seals it with `packages/secrets` under a binding the credential cannot open. `app.enter_job` refuses a call that carries no grant, a revoked grant, or a wrong grant, and each refusal is asserted by SQLSTATE and message. Under a valid grant, a `system:<job>` marker gets the import-path writes for the entity and connection it was entered for, and reads no other entity's rows and no table outside the import tables (POLY-145 e2). — tests/db/import-link-post.test.ts: "the stored sealed grant opens under the matching private key, as a job_grant, to 32 bytes whose sha256 is grant_hash; it does not open as a credential"; tests/db/import-enter-job.test.ts: refusals 3 (no grant, 22004), 7 (wrong grant, 42501 "job grant refused") and 8 (revoked grant), each by SQLSTATE and message; tests/db/import-policies.test.ts: "SELECT sees only C1's rows in every import table", "INSERT into import_batch: C1 in E is accepted; C2 in the same entity and C3 in another entity are 42501", "SELECT as the worker is 42501 \"permission denied for table %s\"" (no table outside the import tables)
- [x] A job whose linking user has lost their membership, or has deleted their account, writes 0 rows. Viewers never read `raw_transaction.payload`; manager and owner do (SECURITY C-60, T-41). — tests/db/import-enter-job.test.ts: "the linker downgraded to viewer: P0002 and the job writes 0 rows", "the linker's memberships removed, the user row kept (the tombstone as POLY-115 will leave it): P0002"; tests/db/import-policies.test.ts: "after enter_job, the linker's membership is removed by another committed transaction: the next INSERT is 42501", "a viewer reads raw_transaction and its dedup_hash and gets 0 rows from the payload table; the manager reads both"; tests/db/import-tables.test.ts: "DELETE of the linker's user row is refused 23503"

## Comments

### @architect — 2026-09-28

Scope addition from SECURITY v1 (OQ-3, SECURITY §4.4; ARCH §3.1 and §3.3 @ eaa825e): provider_connection.linked_by_user_id is NOT NULL and is the principal that import-job writes run under (actor stays system:<job>). When that user's membership is revoked or their account is deleted, the connection flips to principal_invalid, surfaces on the dashboard, and writes an audit_event. It must never fail silently. Viewers never read raw_transaction.payload (manager+ only).

### @architect — 2026-09-28

Scope addition (team-lead ruling, 2026-09-28): the upload/attach UI folds into this issue. That covers attaching supporting documents to an entry, draft or account, and unlinking. It follows ARCH §3.5 @ fcffe6c and SECURITY T-37 / C-46: attachment + attachment_blob + entry_attachment with entity_id composite FKs; 10 MB limit; server-sniffed type allowlist; download-only serving (RFC 6266 filename, nosniff, CSP default-src 'none'; sandbox); per-entity quota and rate limit; purge coverage. Viewers read; manager+ uploads.

### @architect — 2026-10-02

Scope addition (team-lead ruling, 2026-10-02): the notification centre folds into this issue. It uses an entity-scoped, per-recipient notification table (RLS-covered; insert-only except read_at), written in the same transaction as each alert event, and a header bell with NotificationList plus an unread count. In scope here: the producers for link health (token_expired, principal_invalid, stale) and failed import batches. Later producers (aged CIT, auto-post switched off, membership changes, purge pending, tax due dates) land with their own issues. Email delivery via Resend follows the user's notification preferences in Settings. Source: ARCH §2.4 and §3.1 @ 82d671c.

### @architect — 2026-10-10

Correction (DESIGN pass 6, 2026-10-10): there is no header bell. Notifications are proposed to open from the avatar popover, with an unread badge on the avatar (ARCH §2.4). Everything else in the notification scope comment stands.

### @architect — 2026-11-08

Re-scoped 2026-11-08. The ledger core moves to POLY-107 and custodial accounts to POLY-108; POLY-64 posts into them. The notification and audit_event tables move to POLY-62; this issue keeps the notification centre UI and the link-health producers. Scope: ImportAdapter plus fake source, raw store and de-dup, drafts, rules, confirm with gates G1 to G6, and the worker's import poll. Data-source priority per custodial: files, then a direct free API, then Plaid, then SimpleFIN; implementation order fake, files, direct, Plaid, SimpleFIN. Before v1.0 the Plaid Sandbox feeds the real adapter on staging and no real books exist.

### @architect — 2026-11-13

**scoped job grants (POLY-145 option e2)**

The worker enters a transaction only through `app.enter_job` (stage 1), which marks it `kind = 'system:<job>'`. Write this issue's import-path policies so that a `system:*` marker gets only the import-path writes, and only for the entity and connection the job was entered for. Read the scope from the marker, and give it nothing outside the import tables. A job grant is minted when a connection is linked, stored as a hash, sealed under the keyring with `packages/secrets`, and checked by `app.enter_job`. Once grants exist, `enter_job` refuses a call with no valid grant. Stage 1's `enter_job` takes no grant, so this issue is where the check begins (seceng #21). Tests:
- `enter_job` with no grant, or a revoked one, is refused;
- a job with no grant reads 0 rows;
- with a grant, it cannot read another entity or any non-import table.

Estimate: +1.5–2.5 loop-days on this issue (`pricing.md` (e2), confidence M).

### @architect — 2026-11-13

**parser sandbox (POLY-145 option e3)**

The code that parses provider responses and uploaded files runs in its own compose service, not as a child process: a child shares the worker's uid and can read `/run/secrets`. That service has:
- `network_mode: none`, no secrets, a read-only filesystem and a non-root user;
- a shared tmpfs or socket volume, through which it receives one input and returns plain typed rows;
- a small writer in the worker that validates every row before it touches the database.

Tests:
- the sandbox container has no secret file, no network and no database socket;
- malformed and oversized inputs are refused at the writer.

Estimate: +3–4 loop-days and one more container, an RSS guess of 100–200 MB (`pricing.md` (e3), confidence M). It is independent of the identity design.

### @team-lead — 2026-12-04

From POLY-108 (Principal, 2026-12-04): when this issue builds the create control for custodial accounts, re-evaluate SECURITY R-41 (full account numbers typed into the name or institution fields; seceng's recommendation was to refuse runs of 7 or more digits). Bring the question to the Principal at this issue's ruling.

### @team-lead — 2026-12-06

Feature started. Branch: `feature/poly-64-import-adapter`.

### @team-lead — 2026-12-06

**Scope split (Principal, 2026-12-06; reviewed by architect and product-manager).** This issue keeps: the ImportAdapter interface and fake source, the raw store with structural de-dup, the worker's import poll, the scoped job grants (POLY-145 e2), the 0-rows half of C-60, and a server-side link and mapping path for the fake source (no UI). The acceptance criteria above were reworded to the architect's text. Moved out: drafts, rules and confirm with G1 to G6 → POLY-191; custodial create control and R-41 → POLY-192; link-health transitions and the notification centre → POLY-193; the connect dialog, unlink, Sync now and the schedule → POLY-194; attachments → POLY-195; the parser sandbox (e3) → POLY-196. Earlier comments on this issue that describe moved scope now describe those issues.

Lead decisions under the Principal's loop grant of 2026-12-06: POLY-193 stays in POLY-M2; POLY-63, 65, 67, 71, 72 and 73 now wait on POLY-191; POLY-77 also waits on POLY-193 and POLY-196; POLY-109 still waits on this issue. NOT decided here, left to this loop's ruling with seceng: grant checks for jobs that have no connection (S1), how the worker reads the sealed grant and the schedule before the marker exists (S2), and how a grant is sealed apart from a credential (S3). Risk acceptances and the merge stay with the Principal.

### @team-lead — 2026-12-06

**Lead note, 2026-12-06 (form for the job marker's reach).** The form is seceng's, as pushed at 398d6791 in `process/cairn/reviews/POLY-64/security-conditions.md` ("F2: the form that stands"): `app.current_user_id()` is unchanged under a job marker; the worker's policies match `app.job_entity_id()` and `app.job_connection_id()` and re-check the linker's role on every statement; the worker's SELECT on entity, membership, audit_event, notification and invitation is revoked; a pin over `pg_policies` (K34) refuses any worker policy that does not check the job's own entity. My messages on this point crossed seceng's addendum twice; nothing was built on either. Not decided by the lead: the form itself, which is seceng's ruling.

### @team-lead — 2026-12-06

**Lead note, 2026-12-06, replacing the note above.** The form for the job marker's reach is seceng's file as pushed at 278b785a: addendum A1 whole. `app.current_user_id()` is NULL under a `system:*` marker; import policies read the definer `app.job_scope()`, which re-checks the linker's role on each call; the worker's SELECT on entity, membership, audit_event, notification and invitation is revoked; K34 pins every worker policy to `job_scope()`. This was seceng's own first written ruling; my two messages naming the other form are withdrawn. Nothing was built on either.

### @team-lead — 2026-12-06

**Lead note, 2026-12-06, final; it replaces both notes above.** The form for the job marker's reach is seceng's file as pushed at 4a262468, chosen by seceng on the merits when asked with no lead preference: `app.current_user_id()` is unchanged under a job marker; worker policies match `app.job_entity_id()` and `app.job_connection_id()` and re-check the linker's role on every statement (K13); the worker's SELECT on entity, membership, audit_event, notification and invitation is revoked (K14); K34 pins every worker policy to the job's own entity; K35 revokes the worker's EXECUTE on `visible_entities` and `owner_count`; K36 makes `has_role` answer false under a job marker for any entity but the job's own. There is no `app.job_scope()`. Nothing was built on the earlier forms.

### @team-lead — 2026-12-06

PR opened: https://github.com/richmosko/polycarpic/pull/199. Awaiting Validate.

### @team-lead — 2026-12-06

Validate passed (qa: "validate green" at ecb9a841; PR run 47649322712 green in all 14 jobs); merging via PR #199 on the Principal's word. Closing. Still the Principal's to decide after this merge: R-2's revisit trigger (it read "when POLY-64 lands") and R-41's trigger to POLY-192; seceng's drafts are in its hand-off of 2026-12-06. Nothing visible on screen yet: drafts and confirm are POLY-191.
