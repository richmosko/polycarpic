---
kind: handoff
issue: POLY-109
author: backend-lead
build: f9d82150
---
# POLY-109 backend hand-off (POLY-109d)

Commits: `85fcf583` (thin slice), `a2d8a0ad` (final 0042 and `verify-v1.sql`), `f9d82150` (job, `head()`, mails, config).

## Built, by ruling section

| § | Built |
|---|---|
| 2 | `0041_ledger_chain_tables.sql` (generated; the `head_hash` ADD COLUMN hand-edited as ruled), `0042_ledger_chain_rules.sql`, both snapshots, `schema/ledger.ts`, `schema/second-step.ts` (outbox kind). `roles.sql`, `definers.json`, `migrate.ts`, `migrations-check.ts`, `gate-check.sql` carry `poly_verify` and the four new definers. |
| 3 | `chain/fields-v1.json`, `chain/ENCODING.md` (one vector written out by hand from qa's `vectors.json`; vectors not generated or edited by me). NFC in the stamp and the line guard. |
| 4.1–4.3 | Counter guard in `app.refuse_journal_row()`, `app.chain_entry()`, `app.journal_line_chain_guard()`, the five triggers ENABLE ALWAYS. |
| 4.4 | Backfill in 0042 as poly_journal, with the consistency checks, the postcondition and the cleanup assertion. |
| 4.5 | `poly_purge` SELECT and DELETE on `journal_chain`. `app.purge_entity` is not built, as ruled. |
| 5.1, addendum 4 | `chain/verify-v1.sql`. |
| 5.2, 5.3 | `app.verify_targets()`, `app.verify_chain(uuid)` (the file embedded between the BEGIN/END markers), `poly_verify`'s grants and policies. |
| 5.4 | `jobs/ledger-verify.ts`, `ledger.verify` in `buildJobs`, `verifyTargets`/`verifyChain` in `db/src/jobs.ts`, the two mails, the `ledger_chain_break` case in `jobs/mail.ts`, four integer log fields. |
| 5.5 | `OPERATOR_ALERT_EMAIL` in the registry and `check.ts`. Provision and compose are devops's. |
| 6 | `ledger/src/chain.ts` `head()`, exported. |

`layers.json`: `jobs/ledger-verify.ts` may import `db/src/jobs.ts`; `verify_targets` and `verify_chain` are reserved literals.

## Deviation from §5.3: addendum 3(a) (seceng's A1)

`public."user"` has no row security, so there is no policy: `poly_verify` holds `GRANT SELECT (id, email) ON public."user"` and nothing else there.

| MUST | Where it is met |
|---|---|
| 1. The pin asserts exactly `SELECT (id, email)` | qa's `tests/db/ledger-chain-grants.test.ts` privilege pin, with the `name` and UPDATE refusals; green at `f9d82150`. |
| 2. `verify_chain` reads `user` only through an owner membership row of `p_entity` | 0042, the `mail_outbox` insert: `FROM public.membership m JOIN public."user" u ON u.id = m.user_id WHERE m.entity_id = p_entity AND m.role = 'owner'`. It is the function's only read of `user`. |
| 3. §14.19's outbox refusals | 0042 policy `mail_outbox_verify_insert` (address is that user's own email; the user owns the entity the payload names); cases in `ledger-chain-grants.test.ts`. The policy reads `user` by `user_id` only. |
| 4. The hand-off names it | This section. |

## N2 diffs

- **`app.journal_entry_stamp()`.** The latest earlier definition is in `0034_ledger_rules.sql`. The ruling and brief point at 0040, which does not define this function; only 0034 and 0042 do. 0042's text is 0034's with `CREATE OR REPLACE` and two `normalize(…, NFC)` lines (`description`, `source_ref`). No check moved.
- **`app.refuse_journal_row()`** (earlier definition: 0034).
  - DELETE branch, including the `poly_purge` exception for a tombstoned entity: unchanged. `journal_chain` uses the same function, so the exception covers it.
  - poly_journal counter branch: the single "`last_number` + 1" check is replaced by §4.1's rules, in the ruled order and texts.
  - Final append-only refusal: unchanged.

## Built beyond the ruling's words

- The job logs two lines besides `ledger_verify.run`: `ledger_verify.target` (entity id, `err` as `{type, code}`) and `ledger_verify.alert` (the same `err` form). Error messages are never logged or mailed (H27).
- The job counts an `unknown_entity` answer as `unreadable` (seceng F1: an entity tombstoned mid-run gives a false alert).
- If listing the targets fails, the operator mail carries no counts and the run rethrows. A failure to send the end-of-run mail fails the run.
- `check.ts` refuses `OPERATOR_ALERT_EMAIL` as `forbidden` outside the worker. Its address rule has no length cap and does not require a dot.
- `verify_chain` sets `#variable_conflict use_column`.

## Changed after the first push: addendum 6 (`29e6fb43`, `40b6a56b`)

§2's primary key tripped pgTAP `02_rls_catalog.sql` `pk_not_uuid` (C-18). `journal_chain` is now `journal_chain_pkey` PRIMARY KEY `(entry_id)` with UNIQUE `journal_chain_entity_number_key`; `journal_chain_entry_id_key` is gone. 0041, `schema/ledger.ts` and the 0041/0042 snapshots changed; 0042 and `verify-v1.sql` did not. No exemption is needed. Checked: `generate` empty, typecheck, lint. Not run against a database.

## Ran

- Whole `tests/db` on `f9d82150`: 3154 passed, 30 failed, 36 skipped; 13 of 116 files red. One idle leftover container (`poly83-qa-a792b9d9`, from my interrupted run) was up throughout.
  - 4 web-server files lacked a web build; built and rerun green.
  - 9 files are old pins against the new schema (qa's, §12): `ledger-append-only`, `ledger-matrix`, `ledger-migration`, `ledger-numbering`, `matrix`, `pgtap` (01, 02, 03, 04, 07, 11), `posting-schema`, `second-step-reset`, `sign-in-controls-pins`.
- On `b4577b50`: `pnpm lint`, `turbo run typecheck test`, and `tests/config` green.
- `drizzle-kit generate` after 0042: empty.

## Not run

- Whole `tests/db` after qa's pin edits, and `pnpm pre-pr`.
- `tests/layers` since qa's `4f6d2871`.
- The drill and the provision suites (devops's), the 5 × 10 000 timing (qa's).
- 0042 against staging's data.

Worktree guard: commands it refused as too complex were split or run from scratchpad scripts, as its message says.
