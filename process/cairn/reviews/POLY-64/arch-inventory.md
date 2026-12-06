---
kind: review
issue: POLY-64
sub-issue: POLY-64b
author: architect
base: 482efac5
---
# POLY-64 architect inventory (the split review)

Letters as filed at 5930fa06:
- A = POLY-191: drafts, rules, confirm.
- B = POLY-196: parser sandbox.
- C = POLY-193: link health, notifications.
- D = POLY-195: attachments.
- E = POLY-192: custodial create, R-41.

G1 and G2 are decided. This loop builds the server-side link and mapping path: fake source only, API only, manager and up. The dialog, unlink, Sync now and the schedule go to POLY-194. S1 to S3 stay open for the ruling, which follows seceng's conditions.

Read at 482efac5: POLY-64 and every comment on it; migrations 0011, 0033, 0035; `packages/db/src/context.ts` (withSystem); `packages/secrets/src/{types,open}.ts`; `packages/tenancy/permission-matrix.json`; ARCH §2.2, §2.3, §2.4, §3.1, §3.2a, §3.3; SECURITY C-60 and T-41; the POLY-63/65/67/71/72/73/77/109 headers.

## Verdict

The cut can be built in this order. It follows ARCH's own layer line: L2 `packages/import` holds the adapters, the raw store and de-dup, and L4 `packages/posting` holds drafts, rules and confirm. Nothing in this loop needs a table or type from A to E. Three seams still need a decision at this loop's ruling (S1 to S3), and two pieces of scope sit in no issue (G1, G2).

## (1) Buildable in this order?

Yes. This loop reads nothing from A to E. These are the points where the order needs care:

- **S1. Grants against jobs that have no connection.** Once `enter_job` checks a grant, it refuses every call that has none. Grants are minted at link, so a job with no connection (the POLY-109 verifier, the tax-period freeze) has no grant. No job calls `withSystem` today (grep: zero callers), so this loop is the first caller and must set the rule. Options: (a) check the grant only when `p_connection` is not null, and keep the no-connection jobs on job_targets' earliest-owner path; or (b) add entity-level grants, minted when the entity is created. I lean to (a), with a fixed allowlist of job names that may run with no connection. This decides whether POLY-109 waits on this loop. It does.
- **S2. The worker must read the sealed grant before the marker exists.** Before `enter_job`, `poly_worker` holds no identity, so FORCE RLS on `provider_connection` shows it 0 rows. The sealed grant therefore lives in an app-schema table with no RLS (proposed `app.job_grant`), reached by a definer. The same gap covers scheduling: `job_targets` is revoked from poly_worker (0011:112), so the scheduler has no way to list what to poll. Proposal: one definer, `app.job_schedule(job)`, returns (entity_id, connection_id, the sealed grant) and never the principal.
- **S3. Keeping a grant apart from a credential.** If the grant is sealed under the same `Binding` (connection, entity, provider) as the credential, the two ciphertexts can be swapped, and the opener would hand the credential's plaintext to the grant path, or the other way round. Make them distinct, either with a purpose field in the AAD (a change to `packages/secrets`) or with a reserved provider value for grants. This needs seceng at the ruling.
- The status column on `raw_transaction` and its posted-freeze trigger (ARCH §3.3, the append-only list) land here, so the table is whole. A only flips the status.

## (2) Acceptance criteria

| # | Original | Outcome |
|---|---|---|
| 1 | custodial attach via provider_account | **stays**, reworded |
| 2 | G3 grouping | **moves to A**, verbatim |
| 3 | G1–G6 + worker poll | **splits**: the worker half stays, the confirm half moves to A |
| 4 | opener | **stays**, verbatim |
| 5 | structural de-dup | **stays**, one clause added |

**POLY-64 criteria (exact wording):**
1. Each raw row belongs to one provider_account and reaches a custodial account only through that provider_account's nullable mapping, never through a ledger account (ARCH §3.1, POLY-108). The fake source's accounts are mapped, and every row it writes resolves to its custodial account.
2. apps/worker runs the import poll as an idempotent job unit through `withSystem` (ARCH §2.3, §3.3). A second run over the same range inserts no raw row, and its import_batch counts every row it read as a duplicate.
3. The import poll in apps/worker passes `ingest` an opener bound to the job's one connection (built from `secrets/open`), never `open()` itself. `ingest` and the adapters type it with the type-only `Opener` from `@poly/secrets`; the fake source accepts it and opens nothing (ARCH §2.2, SECURITY A-39).
4. Raw rows de-duplicate structurally (ARCH §3.1, §6.1, from mosko-fintech 021). `import` computes the hash, never the adapter, and stores it under a unique de-dup index written with INSERT … ON CONFLICT DO NOTHING. Re-running the same batch inserts no row, and the skipped rows are counted as duplicates on import_batch (ARCH §2.4).
5. *(new, POLY-145 e2)* Linking a connection mints a job grant, stores its hash, and seals it with `packages/secrets` under a binding the credential cannot open (S3). `app.enter_job` refuses a call that carries no grant, a revoked grant, or a wrong grant, and each refusal is asserted by SQLSTATE and message. Under a valid grant, a `system:<job>` marker gets the import-path writes for the entity and connection it was entered for, and reads no other entity's rows and no table outside the import tables.
6. *(new, SECURITY C-60 / T-41, the safety half)* A job whose linking user has lost their membership, or has deleted their account, writes 0 rows. Viewers never read `raw_transaction.payload`; manager and owner do.

**A gets:** criterion 2 verbatim, plus: "Confirm enforces gates G1 to G6 (ARCH §3.2a) and posts through `@poly/ledger`. In the same transaction (owned by `posting`) the consumed raw rows flip to `posted` and the entry's `source_ref` links them; a posted raw row then refuses UPDATE and DELETE." The PM drafts A's criteria for rules and drafts.

**C gets** the other half of C-60: the connection flips to `principal_invalid`, writes an audit_event and a notification, and shows on the dashboard.

## (3) Tables and migrations in this loop

Pattern from 0033/0034 and 0035/0036: the tables first, then the rules.
- **0037_import_tables.sql** (+ `packages/db/src/schema/import.ts`):
  - `provider_connection`: entity_id; linked_by_user_id NOT NULL; source_type; the sealed credential columns (enc, ciphertext, key_id, alg_version); and `link_health` with default `ok` and its four-value CHECK. C writes the transitions, so C needs no ALTER.
  - `provider_account`: a composite FK (entity_id, connection_id); `tracked`; a nullable composite FK (entity_id, custodial_account_id).
  - `import_batch`: status and the new / duplicate / needs_category counts. needs_category stays 0 until A fills it.
  - `raw_transaction`: insert-only; status draft|posted; payload jsonb; `dedup_hash` unique on (entity_id, dedup_hash).
  - `app.job_grant`: connection_id, entity_id, grant_hash, the sealed columns, revoked_at.
- **0038_import_rules.sql:**
  - FORCE RLS and the policies for the matrix rows on these tables (read-raw-payload, upload-csv-ofx, link/unlink/relink-connection).
  - poly_app may INSERT and UPDATE the sealed columns but never SELECT them.
  - The posted-freeze triggers.
  - `enter_job` replaced with a grant parameter, which changes `withSystem`'s signature.
  - A real `job_targets` body, and `app.job_schedule` (S2).
- **Deferred:**
  - `draft` and `rule` go to A.
  - attachment, attachment_blob and entry_attachment go to D.
  - `reported_balance` goes to POLY-72 and `reported_position` to POLY-67. The interface still pins `fetchBalances`, and the fake implements it.
  - `entity_import_settings` goes to whichever issue builds Sync now and the schedule (G2).
  - `notification` and `audit_event` already exist (POLY-62).

## (4) Dependencies

| Issue | blocked_by |
|---|---|
| POLY-64 | 107, 108, 130 (all done) |
| A drafts/confirm | 64 |
| B parser sandbox | 64 (it needs RawTxn and the writer's validation seam); independent of A |
| C link health + notifications | 64 |
| D attachments | A (for attaching to a draft); entry and account attachments need only 107 and 108 |
| E custodial create + R-41 | 108 only (the POST API exists; this adds the UI create control). Can run in parallel now |
| POLY-63 dashboard | replace 64 with A |
| POLY-65 categorization | replace 64 with A (rules) |
| POLY-67 lots | replace 64 with A; reported_position lands with 67 |
| POLY-71 transfers / CIT | replace 64 with A |
| POLY-72 reconciliation | replace 64 with A; reported_balance lands with 72 |
| POLY-73 reports | replace 64 with A |
| POLY-77 real adapter | 64, **B**, **C** (no real provider should run without the sandbox, or with link health able to fail silently), 130 |
| POLY-109 hash chain | 107, 64 (S1: the verifier is a no-connection `enter_job` caller); not A |

## (5) ARCH and SECURITY against the split

- **The e2 grants are in neither doc.** ARCH §3.3 still reads "Today job_targets returns no rows" and describes `enter_job` with no grant. SECURITY §4.4 and C-60 do the same. The design lives only in POLY-64's comment and in pricing.md. This loop must fold it into ARCH §3.3, SECURITY §4.4 and C-60. That is not a contradiction of the split, but it has to happen before the ruling can cite a doc.
- **SECURITY C-60** names "POLY-M2 (POLY-64)" for both the 0-rows test and the state flip. After the split it should cite POLY-64 and C.
- **ARCH §2.4** dates the notification centre "M2 (import and link health)". C has to stay in POLY-M2, or §2.4 changes. That is the PM's call.
- **ARCH §2.2** puts confirm and rules in posting (L4). A matches. No contradiction.

## Gaps: scope in no issue

- **G1. The link flow.** That is: the connect modal, discovering provider accounts, and the step that maps each one to a custodial account. Criterion 1 needs a mapping, and criterion 5 needs a link moment to mint the grant. My proposal: this loop builds the server-side link and mapping path (API routes, manager and up, fake source only) and no UI. The modal goes to C or to a new issue. PM to place it.
- **G2.** Three more pieces have no home:
  - Unlink, which enqueues a revoke job: the worker revokes at the provider, then deletes the row (ARCH §3.1).
  - Sync now.
  - The per-entity import schedule (`entity_import_settings`).
  
  The fake's revoke does nothing, so none of these is needed here. The PM should still place them; C is the natural home.
- **Size.** Even after the split, this loop is large: four tables plus the grant table, RLS, the `enter_job` rewrite, the adapter and fake, the worker job and the link API. e2 alone was priced at +1.5–2.5 loop-days. If cost has to come down, the link API (G1) is the piece to cut first. The tests could then seed connections directly, at the price of not exercising a real link moment for grant minting.

## Guards and checks the new tables touch

- **Permission matrix (`tests/db/matrix.test.ts`).** Five rows go active once their tables exist: read-raw-payload, upload-csv-ofx, link-connection, unlink-connection and relink-token. An active row with no probe fails with "table landed without probe", so each of these rows needs a probe in this loop. For unlink (manager `own`) and relink there are two ways out: build their policies here, or gate the rows with `requires` until POLY-194. The ruling decides which. read-books stays inactive until POLY-191 creates `draft`. import-schedule stays inactive until `entity_import_settings` exists.
- **Definers (`packages/db/sql/definers.json`, `tests/db/helpers/definers.ts`).** Each of these needs its entry:
  - the changed `enter_job` signature;
  - the real `job_targets` body;
  - the new `job_schedule` definer;
  - any grant-minting definer.
- **CI areas (`infra/ci/changes.mjs`, `tests/ci`).** `packages/import` is in no db trigger path, so it joins `TABLE.db` and one `DB_AREAS` area. Each new `tests/db` file needs a `DB_AREAS` entry and its pin in `tests/ci`.
- **Layers (`layers.json`, `tests/layers`).** No change is expected. The allow lists already cover this loop:
  - import gets db and secrets;
  - the worker gets import and secrets/open;
  - web gets import and secrets.

  The existing fixture that refuses `secrets/open` inside import stays. `journal-sql-in-ledger` means import names no ledger table.
- **Restore drill (`infra/backup/restore-lib.sh` LEDGER_TABLES / LEDGER_TRIGGERS).** This loop doesn't touch it. The drill covers the ledger, and no raw row can be `posted` until POLY-191 posts. The raw_transaction freeze triggers join LEDGER_TRIGGERS in POLY-191, when they start to matter.
- **tests/config.** No change expected. It runs by hand at the gate.
