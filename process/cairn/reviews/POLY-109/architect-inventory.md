# POLY-109 — architect inventory

Tree read at `34000f7c` (migrations 0001–0040; the last is `0040_posting_rules.sql`). Each criterion is tested against the tree, not against the issue text, which predates POLY-107, POLY-108, POLY-64 and POLY-191.

## Verdict on the premise

The premise holds: no chain, no head, no verifier, no `ledger.head` exists, and the ledger the chain hangs on (counter, stamp, deferred balance check) is built as ARCH §3.2.9 assumes. Four things the issue takes as given are **not** built and are in this loop's scope unless cut (open points O1–O4 below): a connection-less job in `app.enter_job`, a worker read path on the ledger tables, an operator mail address, and the drill's DR12 verifier. None of them breaks the design; each widens the loop.

## Criteria

| # | Criterion | State | Evidence |
|---|---|---|---|
| 1 | `journal_chain` append-only, inserted only by `poly_journal`; head on the counter; entries never UPDATEd | **open** | No `journal_chain` anywhere in `packages/db/migrations/` or `packages/db/src`. Counter is `entity_journal_counter (entity_id, last_number)` only — `0033_ledger_tables.sql:1-5`; no `head_number`/`head_hash`. `poly_journal` holds `UPDATE (last_number)` only — `0034_ledger_rules.sql:41`. The counter's row rule allows exactly `last_number = old + 1` — `0034:85-91` (`journal counter moves by one`), so a second UPDATE at commit to move the head is refused as built: `app.refuse_journal_row()` must change. Append-only scaffolding to reuse: `app.refuse_journal_statement/row()` + `app.refuse_truncate()` — `0034:65-114`. Entry immutability already holds (`journal_entry_05/90/91`, ENABLE ALWAYS — `0034:97-110`). |
| 2 | Canonical encoding spec beside the code, `alg_version = 1`, golden vectors | **open** | No spec, no vectors. `packages/ledger/src/` has `index.ts, custodial.ts, reads.ts, errors.ts` and tests; nothing on hashing. |
| 3 | Late-line BEFORE INSERT trigger on `journal_line` refuses a line for a chained entry | **open (part-precedent)** | `journal_line_10_open_entry` (`0034:215-240`, ENABLE ALWAYS `0034:279`) refuses a line from **another** transaction (`journal entry % is posted`, 42501). It does not cover the same-transaction early fire under `SET CONSTRAINTS … IMMEDIATE`; that needs the new check against `journal_chain`. |
| 4 | Weekly verifier via `app.job_targets`; a break writes `audit_event`, notification, email to every owner and the operator | **open** | See "What exists" below: the job mechanism, the tables and the mail outbox exist, but none admits this job. |
| 5 | `ledger.head(entity)` returns `{journal_number, entry_hash, alg_version}`, null when no posted entry | **open** | No head reader in `packages/ledger/src/index.ts` (exports: `postEntry`, `postEntries`, `correctEntry`, `balances`, reads). |
| 6 | Tests: ARCH §3.2.9 Tests less export-head equality | **open** | No test names `journal_chain` except the drill's DR12 tripwire (`tests/infra/backup/drill.test.ts:271-287`, `CREATE TABLE public.journal_chain ()`). |
| 7 | Drill: `LEDGER_TRIGGERS` gains the import and posting guards (lead comment, 2026-12-06) | **open** | `infra/backup/restore-lib.sh:272-278` lists 20 triggers, all from 0034 and 0036; pinned as `20 ledger triggers armed` in `tests/infra/backup/drill.test.ts:84` and `ledger-check.test.ts:70,76`. Catalog count below. |
| 8 | (found, not in the criteria) Drill DR12 | **open, forced** | `infra/drill.sh:191-199`: once `public.journal_chain` exists in a restored copy, DR12 prints `FAIL DR12 a hash-chain table exists but the chain verifier is not in this drill`. The migration that creates the table therefore fails every drill until DR12 verifies the chain. This is in scope by construction. |

## What exists (grepped)

- **Counter row and its lock.** Built. `app.journal_entry_stamp()` (`0034:145-187`, poly_journal definer, BEFORE INSERT, ENABLE ALWAYS) does `UPDATE … SET last_number = last_number + 1 … RETURNING` after every refusal; the row lock holds to commit. Counter born at 0 by `entity_90_journal_counter` (`0034:272-274`); backfilled for live entities (`0034:291-299`). INSERT policy `counter_journal_insert WITH CHECK (last_number = 0)` (`0034:45`) — will need the seed in it. No seed column, no head columns.
- **Deferred triggers on `journal_entry`.** `journal_entry_20_lines` (balance), `_30_mirror`, `_40_import` (0040:399), all `DEFERRABLE INITIALLY DEFERRED`, ENABLE ALWAYS. Line side: `journal_line_20_balanced`. A chain trigger named `journal_entry_50_chain` fires after 20/30/40 for the same entry event (same-event triggers fire in name order) and before line-event triggers queued later.
- **`app.job_targets`.** Built, poly_authz definer, `0038:156-167`, answers `'import_poll'` only. **`app.enter_job`** (`0038:169-221`) requires a connection (K1: "the list of jobs that may run with no connection is empty"), a 32-byte job grant matched against `app.job_grant`, and `p_job IN ('import_poll')` (K2). A per-entity verifier with no connection and no grant cannot enter. → O1.
- **Worker read of the ledger.** None. `poly_worker` holds nothing on the ledger tables (`0034:15`, X6), and `app.visible_entities()` is revoked from it (`0038:41`, K35). ARCH §3.2.9 says `poly_worker` reads chain and counter "through ordinary tenant RLS, viewer and up" — that is not true of the tree. → O2.
- **Weekly mechanism in apps/worker.** Generic: `apps/worker/src/jobs/schedule.ts` runs each job at start then every `everyMs` (setInterval, no persisted last-run); table in `jobs/index.ts`. A 7-day `everyMs` works, but every worker restart (every staging deploy) runs it again and resets the clock. ARCH §7.4's "a verifier run that has not completed in 8 days alerts" needs a persisted last-completed time; nothing records one. → O5.
- **Journal SQL is confined.** Lint `poly/journal-sql-in-ledger` (`tests/layers/journal-sql.test.ts`): only `packages/ledger/src` and `packages/db/src/schema/ledger.ts` may name `journal_entry`, `journal_line`, `entity_journal_counter`. The verifier's SQL lives in `packages/ledger`; the worker job only calls it. Whether `journal_chain` joins the rule's table list is a ruling item.
- **`notification`.** Table built (`0002:68-76`: `entity_id`, `recipient_user_id`, `kind`, `payload`, `read_at`). Only writer: `poly_govern` (`0013:14-15`, insert of `second_step.reset`). No ledger kind; `kind` has no CHECK.
- **Email to owners.** `app.mail_outbox` (`0020`; kinds CHECK last set in `0030:20`, ten kinds, no ledger kind), written by `poly_govern` definers only (`0021:13-20`), drained by `apps/worker/src/jobs/mail.ts` (switch on kind, throws on unknown). Templates in `packages/mail`. Adding `ledger_chain_break` = a kind in the CHECK, a template, a render case.
- **Email to the operator.** **Not built.** No operator address in `packages/config/src/registry.ts` (no `ALERT_*`/`OPERATOR_EMAIL`); host-side "alerts" (`infra/ops/lib/release.py:107`) write a state file, not mail; ARCH §7.4 path A (app email through Resend) has no operator recipient anywhere. → O3.
- **`audit_event`.** Built (`0002:1-10`, nullable `entity_id`, `actor`, `kind`, `payload`); written by many definers (0003…0040, e.g. `app.audit_rule_change()` 0040:412). No ledger-break kind.
- **Purge.** Not built (`entity.purged` and a purge function appear nowhere outside docs). The chain's purge path is therefore only the `poly_purge` DELETE grant + policy pattern of `0034:50-58`, untested end to end until the purge loop.

## Drill trigger list against the catalog

ENABLE ALWAYS triggers on the four named tables, from the migrations (no later migration drops or re-enables any of them):

| Table | Trigger | Migration | In `LEDGER_TRIGGERS` |
|---|---|---|---|
| raw_transaction | raw_transaction_90_frozen | 0038:342,344 | no |
| raw_transaction | raw_transaction_91_no_truncate | 0038:343,344 | no |
| raw_transaction | raw_transaction_80_change | 0040:219,448 | no |
| raw_transaction | raw_transaction_40_import (constraint) | 0040:401,448 | no |
| draft | draft_10_stamp, draft_20_own_entry, draft_40_import (constraint), draft_60_flip, draft_70_drop_lines, draft_90_frozen, draft_91_no_truncate | 0040:220-221,393-397,444,450-451 | no (7) |
| rule | rule_10_stamp, rule_20_version, rule_50_audit, rule_91_no_truncate | 0040:229-230,437,446,454 | no (4) |
| journal_entry | journal_entry_05_refuse, _90_append_only, _91_no_truncate, _10_stamp, _20_lines, _30_mirror | 0034 | yes (6) |
| journal_entry | journal_entry_40_import (constraint) | 0040:399,449 | **no** |

Missing from the list on the named tables: **16** (4 + 7 + 4 + 1). Same-family ENABLE ALWAYS triggers the comment does not name, also absent: `draft_line` ×5 (`_50_bump_insert/_update/_delete`, `_90_frozen`, `_91_no_truncate`, 0040:452-453), `custodial_account` ×3 (`_05_refuse`, `_90_append_only`, `_91_no_truncate`, 0036:26), and the import tables' audit and truncate guards (`provider_connection_50_audit`, `provider_account_50_audit`, `provider_connection/provider_account/import_batch/raw_transaction_payload _91_no_truncate`, 0038:323-355; `app.job_grant_91_no_truncate` is in schema `app`, which the drill's `'public.$tb'::regclass` lookup cannot name). Plus whatever this loop adds (chain, late-line, chain no-truncate/append-only). → O6.

Mechanics to note: the drill test pins `20 ledger triggers armed` (three places); a missing table in the list makes the `regclass` cast error, which the loop reads as `?ERR` → "L4 could not be read", not as "missing".

## Guards that will trip (expected, to be updated in the build)

- `tests/db/helpers/grants.ts` — the exact grants snapshot (new `poly_journal` and `poly_worker` grants).
- `packages/db/sql/definers.json` + `tests/db/helpers/definers.ts` + `tests/layers/revoked-names.test.ts` — every new definer needs a row.
- `infra/postgres/gate-check.sql` definers list (`:84-90`) — if the chain functions are gated like POLY-191's.
- Ledger DB suites that assert `journal counter moves by one` or the counter's columns: `ledger-append-only`, `ledger-numbering`, `ledger-tables`, `ledger-rules`, `ledger-migration`, `custodial-seed`, `posting-schema`, `matrix`; pgtap `04_tenancy.sql`, `11_poly_app_grants.sql`.
- `tests/infra/backup/drill.test.ts` (DR12 tripwire cases at `:271-287` invert once DR12 is built; trigger count `:84`), `ledger-check.test.ts:70,76`, `ledger-seed.ts` (its seeded ledger must now carry chain rows).
- `apps/worker/src/jobs/jobs.test.ts` — pins the job table.

## Open points needing a decision

- **O1 — How the verifier enters.** `enter_job` admits only `import_poll`, with a connection and a grant. Options: (a) extend K1/K2 with a connection-less `ledger_verify` job with no grant, principal = earliest owner from `job_targets`; (b) no job marker at all: one `poly_journal`-owned definer `app.verify_chain(entity)` that poly_worker may EXECUTE, which recomputes in SQL and records a break itself, returning only a verdict. (b) also closes the forged-break hole (a worker that can record a break can mail every owner a false SEV1). Seceng's call first; (a) changes a recorded K1 rule.
- **O2 — Worker read path.** ARCH says the worker reads by tenant RLS; the tree denies it (X6, K35). Either grant `poly_worker` job-scoped reads on the ledger tables (new policies on `app.job_entity_id()`), or take O1(b) and give the worker no ledger read. ARCH §3.2.9 text is corrected either way.
- **O3 — The operator's address.** No such configuration exists. A new config var (e.g. `ALERT_EMAIL`, worker only, `secret: false`) and the `check-config` refusal for staging/prod without it; or route the operator copy through path B / a host alert. Principal-level only if it adds an operator setup step.
- **O4 — One verifier or three.** The trigger hashes in SQL; DR12 must recompute on a restored copy as `postgres`; the export (POLY-110) and owners may want a TS recomputation. A function inside the restored database is not independent evidence of that database. Ruling: where the reference implementation lives and which copies the golden vectors bind.
- **O5 — 8-day staleness alert** (ARCH §7.4). Needs a persisted last-completed time per entity or per run and someone who reads it. In scope or a follow-up?
- **O6 — Drill list scope.** The 16 named, or also the 15 same-family ones (`draft_line`, `custodial_account`, import tables), and the new chain triggers. Recommend all on `public` tables.
- **O7 — Backfill.** Any posted entry already on staging (posting merged in 0040) must be chained by the migration, in number order per entity, or the first verifier run raises SEV1 on every entity. Staging was last read before POLY-191 merged; whether it holds entries is unknown.
- **O8 — Canonical field set.** Which `journal_entry` columns are hashed (`created_at`'s text form, `source_ref`, `actor_*`), and whether `line_no` order or `id` order fixes line order. Ruling item; listed so seceng can condition it.

## Rough size

- **Migrations:** 2 — `0041_ledger_chain_tables.sql` (generated: `journal_chain`, counter `head_number`/`head_hash`, snapshot) and `0042_ledger_chain_rules.sql` (custom: grants/policies, `refuse_journal_row` change, `create_journal_counter` seed, `chain_entry`, late-line guard, head reader, verifier entry, break recorder, outbox kind, backfill, append-only triggers).
- **Source files:** ~10 — `packages/db/src/schema/ledger.ts`, `packages/ledger/src/chain.ts` (+ `CHAIN-ENCODING.md` and `chain-vectors.json`), `packages/ledger/src/index.ts`, `packages/db/src` job wrapper, `packages/mail` template, `apps/worker/src/jobs/{ledger-verify.ts,index.ts,mail.ts}`, `packages/config/src/registry.ts` (O3), `infra/backup/restore-lib.sh`, `infra/drill.sh`, `packages/db/sql/definers.json`, `infra/postgres/gate-check.sql`.
- **Tests:** ~5 new (`tests/db/ledger-chain.test.ts`, `ledger-chain-verify.test.ts`, `ledger-chain-catalog`/pgtap, `packages/ledger/src/chain.test.ts` vectors, worker job test) and ~12 touched (list above). Expect a POLY-191-sized loop, larger if O1(a) and O3 both land here.
