---
id: POLY-194
title: Connection management
status: done
milestone: POLY-M2
parent: null
blocked_by: [POLY-64]
assignee: null
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/212
created: 2026-12-06
updated: 2026-12-09
---

The screens and jobs for managing a provider connection: the connect dialog (discover the provider's accounts, map each to a custodial account), unlink (enqueues a revoke job: the worker revokes at the provider, then deletes the row, ARCH §3.1), Sync now, and the per-entity import schedule (`entity_import_settings`). POLY-64 builds the server-side link and mapping path for the fake source; this issue builds what the user sees and the rest. Found as unhomed scope by the architect's split review on 2026-12-06.

## Acceptance criteria

- [x] A manager or above links a connection from the UI and maps each discovered provider account to a custodial account, or leaves it untracked. — tests/db/import-persona-link.test.ts: "each registered id links" and "Skip for now"; tests/db/import-link-post.test.ts; apps/web/src/routes/custodial-accounts/connections/page.ssr.test.ts
- [x] Unlink revokes at the provider through a worker job, then deletes the connection; the job grant is revoked first. — tests/db/import-unlink.test.ts: "T5"; tests/db/import-unlink-finish.test.ts: "T8" and "T11"; tests/db/connections-unlink-route.test.ts: "T14"; apps/web/tests/e2e/keepalive.spec.ts: "N34"
- [ ] Sync now runs one poll for one connection and shows its batch result. — deferred to POLY-204
- [ ] The import schedule is set per entity and the worker follows it. — deferred to POLY-204
- [x] A viewer sees connections and their state but no link, unlink or sync control. — tests/db/connections-list-route.test.ts: "a viewer"; apps/web/tests/e2e/connections.spec.ts: "the viewer"; tests/db/import-unlink.test.ts: "T6"
- [x] The dialog and controls are designed first (ux-designer). — docs/DESIGN/styled-screens/connections.html; apps/web/src/routes/custodial-accounts/connections/page.ssr.test.ts

## Comments

### @team-lead — 2026-12-06

Carried from POLY-64 (seceng, `process/cairn/reviews/POLY-64/security-review.md` @ 0f6580fe, and the F2 section's D2). (1) The permission-matrix rows unlink-connection and relink-token stay inactive in `packages/tenancy/permission-matrix.json` behind `requires: app.unlink_connection` / `app.relink_connection`. This issue creates exactly those functions, or changes `requires` in the same commit. (2) `app.job_grant` is keyed on `connection_id` in POLY-64, so a relink cannot keep a revoked grant row beside a new one; this issue decides the key and whether revoked rows are kept. (3) The hourly `import_poll` interval was ruled for the fake source only; this issue owns the schedule.

### @team-lead — 2026-12-06

Carried from POLY-64 (seceng, `process/cairn/reviews/POLY-64/security-review.md` @ 2c6cdf52). `poly_authz` (NOLOGIN, owner of the job definers) holds table-level SELECT on `provider_connection`, sealed columns included, because `app.mint_job_grant` checks `xmin` and Postgres refuses system columns under column-level SELECT (measured in POLY-64: SQLSTATE 42501, the link route 9 red of 27; reverted). Form ruled for this issue, which next changes the table: add `created_xid xid8 DEFAULT pg_current_xact_id()` that no login role can write; `mint_job_grant` checks it in place of `xmin`; `poly_authz` then gets column-level SELECT on the seven non-sealed columns. Estimate under 0.1 loop-day, unmeasured. seceng rates the residual as nil beyond T-30 and T-89 until then.

### @team-lead — 2026-12-06

Carried from POLY-64's architect build review (`process/cairn/reviews/POLY-64/arch-build-review.md` @ 3cd36de8, advisory 2). Deleting a connection is refused once it has raw rows: `raw_transaction_account_fk`, `raw_transaction_batch_fk` and `import_batch_connection_fk` are NO ACTION, while `provider_account` and `job_grant` cascade. Unlink must decide what happens to imported rows: keep them and stop the connection, or remove them.

### @team-lead — 2026-12-09

From POLY-201 (2026-12-09). (1) Criterion moved here: staging is populated by linking persona 1 (`fake-persona-1`) through the connect screen, and one poll lands a month of rows in For review. (2) The link route accepts `fake` only (`linkBody` in `apps/web/src/lib/api/schemas.ts`); this issue widens it to the registered persona ids. (3) `provider_connection_no_credential_check` names `fake` alone, so the database does not refuse a credential on a persona connection; widen it to every fake id in this issue's migration.

### @team-lead — 2026-12-09

From POLY-201 (2026-12-09), added: `linkFake` takes no provider argument yet; this issue adds it with the route change (insert the named adapter's accounts, carry the same id in the seal binding) and tests it through the route.

### @team-lead — 2026-12-09

Feature started. Branch: `feature/poly-194-connection-management`. Full tier (architect and seceng), design first (ux-designer). The Principal granted the drive on 2026-12-09 with the lead deciding in-loop questions on its recommendations; risk acceptances stay the Principal's.

### @team-lead — 2026-12-09

Scope cut at the inventory (d8f366c4, about 2× a POLY-110 build), decided by the lead on the Principal's grant: this loop ships parts A and B (criteria 1, 2, 5, 6, the staging check and the carried items). Criteria 3 and 4 (Sync now, the schedule) move to POLY-204 and stay unticked here as deferred. Also decided for the ruling: Q1 form (a), a `connection_revoke` job with the grant narrowed to it, subject to seceng; Q2 tombstone in place; Q3 the schedule is per entity with ARCH's floor, and DESIGN follows ARCH.

### @team-lead — 2026-12-09

PR opened: https://github.com/richmosko/polycarpic/pull/212. Awaiting Validate.

### @team-lead — 2026-12-09

Validate passed; merging via PR #212. Closing. Criteria 3 and 4 (Sync now, import schedule) are deferred to POLY-204.

### @team-lead — 2026-12-09

Proven on staging 2026-12-10 on c95f4819 by the Principal's page check: link with MFA step-up, map two accounts, drafts in For review, unlink to Unlinked. The step-up loop found on 2026-12-09 was the missing credential key pair (POLY-205); the mapping gap was the missing create control (POLY-192).
