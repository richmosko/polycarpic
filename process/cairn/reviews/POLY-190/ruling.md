# POLY-190 — gate 1, the ruling (architect)

Read on 8cf9acaa: POLY-190.md, POLY-189.md, infra/drill.sh, infra/backup/restore-lib.sh, infra/postgres/gate-check.sql and gate-check.sh, packages/db/sql/roles.sql, migrations 0052 to 0062, POLY-107 security-conditions R15/R15a and security-review D3 to D5, T2 to T4. Staging figures are the lead's read of 2026-12-17: 294 accounts, 0 names with the five characters, 0 active under an inactive parent, 2 imported lines, 0 lines in another currency. Nothing was run for this ruling; every claim that needs a run is tagged (unmeasured) and carries the test that settles it.

The test for every item is the finished app: daily feeds writing through a worker, several people per entity, years of entries, a box that is idle at night.

One migration: **`packages/db/migrations/0063_drill_and_db_rules.sql`** (migration count 64, so new list entries carry `@64`).

## 0. Already met (C14, C15)

- **C14 met in the database.** CHECK `journal_entry_marked` (0054:17, NOT VALID, so rows older than 0054 may be unmarked) gives every new non-reversal entry a source in (`import`, `manual`, `opening`, `adjustment`). A hand-source replacement needs its reversal: `check_manual_entry` R1 (0055:587, the latest body). An import replacement needs its reversal in the same transaction: `repoint_import_drafts` (0057:21). **Missing:** the one test over every source. Today the cases sit in three files (correct-import-guards, helpers/manual, helpers/import-correct). qa adds `tests/db/replacement-needs-reversal.test.ts`: one table over the four sources, each a replacement with no reversal, expecting 23514 and the source's own message (`replaces an entry that is not reversed` for the hand sources, `… not reversed in this transaction` for import). It is shown red with R1's branch removed from a copy.
- **C15 met.** POLY-229 is done: four `backup` shards ran 6 m 9 s to 6 m 58 s against a 15-minute cap (run 49512516381). POLY-116's dependency on DR12 is met: `chain_check` exists (POLY-109). **Guard:** this loop adds drill cases at about 33 s each. No shard may pass 7 m 30 s; devops rebalances `infra/ci/backup-shards.mjs` in the same push that adds a case.

## 1. C1, the restore point (DR4), and L5 removed

**Why the plain form fails.** Postgres switches segments on `archive_timeout` only "when there has been any database activity" (PG 17 docs, runtime-config-wal, archive_timeout). An idle box writes no WAL, so its newest archived segment can be hours old with nothing lost. "Replayed WAL end within archive_timeout of T" would then fail a quiet night, just as L5 did.

**The evidence that tells the cases apart is a commit the box makes every minute.** With it, the WAL always carries a timestamp no older than about a minute before the last switch, whatever the ledger does. Without it, idle and lost look the same.

- **Heartbeat (devops, prod only, where `archive_mode = on`).** A systemd timer, minutely, running as root through the existing compose exec path (the one `polycarpic-ops status` uses): `psql -U postgres -X -tAc 'SELECT pg_catalog.pg_current_xact_id()'`. The xid assignment forces a commit record with a timestamp. It needs no new role, credential or grant. A failed heartbeat never blocks the uploader (its own unit). Cost: one 16 MiB segment per 5 minutes even when idle, at most 288 a day before gzip (unmeasured: gzip size of a forced-switch segment; worst case about 160 GB over 35 days of retention, about $1 a month on B2). The finished app writes that often anyway.
- **What the drill reads.** On the base instance after promotion: `pg_last_xact_replay_timestamp()`, call it R. PG 17 docs (functions-admin): "If recovery has completed then this will remain static at the time of the last transaction applied during recovery." This is the replayed WAL end as a time, taken from inside the WAL, never from object names or upload times.
- **Where replay ended (seceng S1).** Also on the base after promotion: `pg_last_wal_replay_lsn()`, which stays fixed at the last record replayed. The segment is the one holding the last replayed byte, `pg_walfile_name(lsn - 1)`. On PG 17, `pg_walfile_name` of an LSN on a segment boundary names the next segment (measured: tests/db/drill-restore-point, "boundary (LSN 0/3000000) names segment 2"), so a closing switch record would otherwise name a segment past the set. Its low 16 hex digits (log and segment) must equal the newest listed segment's. The timeline is left out, because it changes at promotion. A segment missing from the middle of the set ends recovery early while the base still promotes. Only this check catches that, and it needs no clock.
- **Limit W = archive_timeout + 5 min**, archive_timeout read from `infra/postgres/postgresql.prod.conf`. The line must match `^archive_timeout = ([0-9]+)$` exactly once, in seconds. A value outside 60..600, a unit suffix, two matching lines or none is part 7 (seceng S2), so W never exceeds 15 min, INFRA D-4's RPO. Today W = 10 min. The 5 min covers the heartbeat (1), the uploader timer (1), the upload and clock skew. T is the drill start or `--before`, as R15a.
- **Rule:** `T − W ≤ R ≤ T + 5 min`, both edges inclusive, on full timestamps. Minutes in the text: floor in a PASS and ceiling in a FAIL, from the untruncated difference (this also closes D4).

| Case | Evidence | DR4 |
|---|---|---|
| empty ledger, heartbeat on | R = last heartbeat, ≤ ~7 min old | PASS |
| quiet ledger (last entry days ago) | same | PASS |
| idle app, box up | same | PASS |
| recent WAL lost (newest segments never reached the bucket) | R = last commit in the last segment that arrived, > W | FAIL |
| heartbeat stopped, or box down | R old | FAIL (correct: the restore point is old, whatever the cause) |
| no commit replayed at all | R is NULL | FAIL |

**Result texts, exact.** DR4 stays one line, parts joined by `; ` in this order. The PASS text:
`the base recovered through the WAL and promoted; the newest WAL chosen (<seg>) is the newest listed; it replayed to <R> (<m> min before <T>, <why>; limit <W> min)`. An R at or after T prints `<m> min after`.
The FAIL parts:
1. `the base did not recover through the WAL`. This part stands alone, as today.
2. `the newest WAL chosen (<a>) is not the newest listed (<b>)`. As today.
3. `it replayed to <R>, <m> min before <T> (<why>), beyond the <W>-minute limit: recent WAL is missing, or the box committed nothing (heartbeat stopped)`.
4. `it replayed to <R>, <m> min after <T> (<why>)`.
5. `it replayed no transaction, so the restore point cannot be read`.
6. `the restore point could not be read`. Used when the query errors or returns a malformed value; it is never a pass.
7. `the archive timeout could not be read from infra/postgres/postgresql.prod.conf`. This part also covers a value outside 60..600 s.
8. `it stopped replaying in <seg>, before the newest listed (<seg>): WAL is missing from the set`. This part comes after part 2. An unreadable LSN gives part 6.
`<R>` and `<T>` are UTC with `Z`, to the second.

**L5 goes from DR9 (D4 with it).** The base and dump DR9 lines keep `newest entry <ts|none>` as information, with no window suffix. R15a's L5 texts and cases are deleted. An empty ledger passes DR9 on both lines.

**Seam.** `restore_point <container> <T> <why>` in restore-lib.sh writes the DR4 parts. The comparison runs in one SQL statement (`/* DR4R */`), so the edge tests call it on a stock container with a literal R and need no restore.

**Tests (qa).** The full-drill cases (each about 33 s):
- (a) the happy run, with a heartbeat commit before the last upload: PASS.
- (b) no journal entries, heartbeat only: DR4 PASS, and DR9 PASS on both lines.
- (c) `--before = R + W + 1 s` on the happy set: part 3. The run must still select the planted set.
- (d) a base whose replayed WAL holds a `CHECKPOINT` and `pg_switch_wal()` but no commit after the base: part 5. This kills the mutant that reads the upload time of the newest WAL object, which (c) alone does not.

- (e) the happy set with one middle (not the newest) segment deleted from the bucket: part 8. Mutant: part 8 removed, so (e) goes green and the test is red.

Function-level archive_timeout cases: 600 passes; 601, 0, `5min`, two lines and no line each give part 7. Function-level edges: R exactly W before T passes, W + 1 s before fails, exactly 5 min after passes, 5 min + 1 s after fails, NULL, and a malformed value. Mutants: part 3 removed (c stays green, so red); R read on the dump instance.

## 2. C6, transaction timeouts

Set in `roles.sql` (`ALTER ROLE … SET`), not the migration: poly_migrator holds no CREATEROLE. poly_auth's 15 s is set the same way today. Function-level `SET lock_timeout` (0007, 0009, 0023, 0025, 0027, 0028, 0031: 2 s or 5 s) overrides the role value inside those definers and stays as it is.

| Role | idle_in_transaction_session_timeout | lock_timeout | Paths walked |
|---|---|---|---|
| poly_app | 30s | 5s | Page reads: short reads, no network awaited in a transaction (unmeasured). Export: `buildExport` reads in 500-row batches inside the transaction, with ms gaps, and sends after the build, so the 120 s timer is a statement deadline and not idle time. Hand and import posts: the counter row lock is held for ms (POLY-200: a 200-line post ≈ 1.25 of baseline). |
| poly_worker | 60s | 5s | The verifier: one `verify_chain` statement under a 60 s statement_timeout. That is active time, and it takes no row locks. Mail, purge and schedule jobs: single statements. Feed jobs in the finished app: the rule is **no network call inside a transaction**: fetch, then write. The 60 s kills a job that breaks it. |
| poly_operator | 60s | 5s | CLI invite and reset: single definer calls, human-paced outside the transaction. |
| poly_auth | 15s (kept) | 5s | IdP callbacks (R4.2). Its definers already set 5 s. |
| poly_backup | unset | unset | pg_dump holds one long read-only transaction. It can be idle while its output pipe is slow, so a timeout could kill the nightly dump. It takes only ACCESS SHARE and no row lock, so it never holds the counter. |
| poly_migrator | unset | unset (migrate.ts sets 600 s per run) | Deploy-time and continuous. A lock wait there is a deploy-design matter, not this item. |

**Effect.** An abandoned poly_app transaction is terminated after 30 s (FATAL 25P03). Its locks go with it, the counter lock included. A lock wait longer than 5 s fails with 55P03.

**55P03 is `busy` on every route that waits on an entity's write locks.** A feed or bulk post holds two per-entity row locks until it commits:
- the journal counter (the stamp on every `journal_entry` insert, 0042:353);
- the write sequence (`app.entity_write_seq`, updated by the `_95_write_seq` statement triggers on every ledger, draft, rule and feed table, 0044).

A person writing in the same entity waits on one or both of them. So the rule covers both locks, not the counter alone.
- **Seam.** One helper in `apps/web/src/lib/server/busy.ts`: `isBusy(e)` is true for SQLSTATE 55P03 or 40P01 on the error or its `cause`.
- **Each route below** tests `isBusy` first in its catch and answers `refuse(409, 'busy')`, the code account-move already sends (`schemas.ts:300`).
- **Packages must rethrow the error untouched.** Package code under these routes must not turn 55P03 into another code. `chart.ts:509` `guarded` keeps its `busy` and gains 55P03. `manual.ts` `policyRefusal` and `atSavepoint` must let 55P03 through.
- **Out of scope.** Invitations (55P03 is a refusal) keep their own meaning and are not on the list. The export is not on the list either, and has its own rule.
- **Export.** `too_many` (429) answers only the export's own single-run refusal: SQLSTATE 55P03 with message `export_in_progress`, raised by `begin_export` when `pg_try_advisory_xact_lock` fails. `packages/ledger/src/export.ts` `refusal()` matches both the code and the message. Any other 55P03 is a lock wait past poly_app's 5 s, and it ends as the deadline does: the transaction is rolled back, nothing is sent, and the answer is a 500 `failed`. The export sets no `lock_timeout` of its own. Test: an export whose read waits on a held lock past a lowered `lock_timeout` answers `failed`, not `too_many`. It is red with `refusal()` matching the code alone.

| Lock | Route (`apps/web/src/routes/api/v1/entities/[id]/…`) |
|---|---|
| counter | `journal-entries` (POST: hand, opening, adjustment); `journal-entries/[entryId]/correct`; `journal-entries/[entryId]/ungroup`; `journal-entries/combine`; `drafts/post`; `drafts/post-selected`; `accounts/[accountId]` (PATCH: lifecycle, contra, 0059:198); `accounts/[accountId]/move` |
| write sequence | `accounts` (POST); `drafts/[rawTransactionId]`; `rules/[ruleId]`; `provider-categories`; `provider-accounts/[pa]`; `custodial-accounts` (POST); `custodial-accounts/[ca]/feed-start` |

- **Clients.** Clients that already handle `busy` (copy-move.ts) keep their text. Every other client shows its existing generic failure for `busy` (unmeasured: whether that text reads well; ux-designer only if the lead asks).
- **Tests (qa).**
  - A pin that each route file on the list imports `isBusy`, so a new write route that leaves it out is seen at review.
  - Three behaviour cases on a clone, each with `ALTER ROLE poly_app IN DATABASE <clone> SET lock_timeout = '200ms'` while a second session holds the lock: `drafts/post` (counter), `accounts/[accountId]` PATCH (counter through the lifecycle), and `custodial-accounts/[ca]/feed-start` (write sequence). Each answers 409 `busy`, and each is red with the helper's check removed.

**Gate-check.** One line per role and value, beside step 21, in the same form: `FAIL role <r>: <setting> is not <v>`.

**Tests.**
- A catalog pin on `pg_db_role_setting` for the four roles. It is red with one value changed.
- A behaviour test: session A holds the counter lock with `SET idle_in_transaction_session_timeout = '1s'` and goes idle. B's post completes within 3 s, and A's next statement errors. This shows the mechanism; the pin holds the values.
- `tests/db/gate-check-role-setting.test.ts` is extended.

**Deploy consequence.**
- **The automatic deploy does not run gate-check.sql.** `infra/ops/lib/deployer.py` `_gate_checks` runs V6 (the Postgres major is unchanged) and V7 (the compose guard), and nothing else. gate-check.sql runs only from `infra/ops/commands/gate_check.py`, by hand, from the installed ops bundle. A staging deploy of this release goes through and applies 0063, so the five triggers become mode A.
- **The role timeouts take effect only after a re-provision.** roles.sql runs only in `provision.sh` (line 701).
- **Until then, a hand-run gate-check prints FAIL.** With the installed bundle (43f9acf5), the old `trig` list wants the five in mode O, and the old step 27 is unchanged, so it prints `FAIL trigger <name> on <tbl>: tgenabled = A, not O` for each of the five. With the new bundle installed (`install.sh`) but no re-provision, it prints the new role-setting lines as FAIL instead. It reads `gate: pass` only after both the bundle install and `polycarpic-ops provision --staging`.
- **Nothing else in the deploy path reads this file or the trigger modes.** The only other reader of roles.sql is `status/07_revokes.py`, which counts its REVOKE EXECUTE signatures. This loop adds none, so its count is unchanged. The drill reads the list from the operator's checkout.

## 3. C7, C8, C9 in 0063

Each is a CREATE OR REPLACE of the latest body: check_manual_line at 0055, ledger_account_lifecycle at 0052. Postcondition counts run with `NO FORCE ROW LEVEL SECURITY` lifted around them, as 0050 and 0052 do. This is a read only, so FORCE goes back without a deferred-trigger conflict. Each count RAISEs P0001 if it is not 0.

**C7. A line in its account's currency, for every source.** In `app.check_manual_line()` (trigger `journal_line_13_manual`, BEFORE INSERT, ALWAYS, definer poly_journal, which already holds SELECT (currency)), add L2a after L1's reversal return and before the hand-source return. Every non-reversal line has `NEW.currency = account.currency`, or it raises `journal entry % has a line outside its account's currency` (23514), the existing L2 text. Hand sources keep L2's base = native and no rate. An import line may carry an fx rate later; only the currency is tied.
- Locks: one read of the account row, no lock. `currency` is not updatable by any role (0034/0036 grants), so the insert-time check is a standing rule.
- Route: none new. `posting/checks.ts` G5 already refuses non-USD ("This transaction is in …; only US dollars post for now.").
- Existing rows: postcondition count of non-reversal lines whose currency ≠ their account's. Staging: 0.

**C8. Invisible characters in account names.** Drop and re-add `ledger_account_name_text_check` with the class widened by `­᠎​⁠﻿`. ZWNJ (200C) and ZWJ (200D) stay allowed. Add it NOT VALID, count first (a readable RAISE: `% account names hold an invisible character`), then `VALIDATE CONSTRAINT`.
- Locks: SHARE UPDATE EXCLUSIVE for the validate scan, which does not block reads or writes. That is fine at 294 rows and at 10⁴.
- Route: `packages/ledger/src/chart.ts` NAME_CONTROLS gains the same five. The message becomes `name takes no control, bidirectional or invisible characters` (code `bad_name`, 422, as every `bad_name` on both account routes).
- `apps/web/src/lib/api/schemas.ts` `custodialText` gains the five, because a custodial name becomes a sub-account name through poly_journal, and otherwise the CHECK would surface as a 500.
- The shared `TEXT_CONTROLS` (descriptions and memos) is **not** widened. Those fields have no uniqueness, so a lookalike gains nothing there.
- Staging: 0 rows.

**C9. No reactivation under an inactive account.** In `app.ledger_account_lifecycle()` (trigger `ledger_account_45_lifecycle`, BEFORE UPDATE OF inactive_at, ALWAYS, definer poly_journal):
- (i) Move L3's `PERFORM 1 FROM public.entity_journal_counter … FOR UPDATE` to the top, after the no-op return, so that it covers every transition.
- (ii) On a reactivation (`OLD.inactive_at IS NOT NULL AND NEW.inactive_at IS NULL`), raise `ledger account % is under an inactive account; it cannot be made active` (23514) when the parent's `inactive_at IS NOT NULL`, read after the lock.

The race. "Deactivate the parent" and "reactivate the child" each check the other's row, so without a common lock both can commit. The counter lock serialises them. The read after it is a new statement with a new snapshot (READ COMMITTED, volatile plpgsql), so it sees the other's commit. The move writer already takes the counter lock first (0061:466), and the shape's P2 rule (0061:169) re-reads the parent, so move-versus-deactivate is serialised by the same lock. One cost: deactivating account P (row lock, then counter) against moving P (counter, then row lock) can deadlock. Postgres detects it in 1 s, and `chart.ts` maps 40P01 to `busy`.
- (iii) The insert path (seceng S6). `app.ledger_account_shape()` is CREATE OR REPLACE from 0061's body, its latest. 0061:84 reads the parent's `inactive_at` with no lock, and 0061:94 re-reads only `number, contra` FOR SHARE. The FOR SHARE re-read now also reads `inactive_at` into `v_pinactive`, which 0061:196's P-rule then uses.
  - Deactivate first: an insert of an active child waits on the deactivation's row lock, re-reads the parent after the commit, and is refused 42501 with the policy's own text, as today.
  - Insert first: the child insert holds FOR SHARE on the parent until it commits. The deactivation's UPDATE waits for that lock, and its trigger's L2 then sees the new child.
  - Locks: no new lock. FOR SHARE on the parent is already taken on this path.
- Route: `setAccountInactive` maps the suffix `is under an inactive account; it cannot be made active` to `LedgerInputError('parent_inactive', …)`, and the route returns 422 `parent_inactive`, as `has_children`. The chart read's `canReactivate` adds "the parent is active".
- Wording, in design-system-spec.md § The actions menu, beside line 872's list: Make active, under an inactive account: "The account above it is inactive. Make that one active first." The refusal after load: "**Not made active** The account above <number> <name> was made inactive after this page loaded. Make that one active first."
- Existing rows: postcondition count of active accounts under an inactive parent = 0 (staging: 0), so the chart needs no new state.
- Tests: tests/db/account-inactive-race.test.ts gains both orders of reactivate against deactivate, each red without (i). It also gains A deactivating P and holding while B inserts an active child; after A commits, B is refused. That case is red without (iii).

## 4. C10, one trigger list for the drill and the gate

- **One list, one file: `infra/backup/always-triggers.txt`.** One entry per line, `<schema>.<table>:<trigger>[@n]`, the current `LEDGER_TRIGGERS` content in its order, plus the five below at `@64`. It is already in the install bundle, since `infra/backup` is a bundle path. `restore-lib.sh` reads it into `LEDGER_TRIGGERS`. Each line is checked against `^(public|app)\.[a-z0-9_]+:[a-z0-9_]+(@[0-9]+)?$`; a bad line or an empty file is a FAIL for L4 (`L4 could not be read`).
- **Gate.** `gate-check.sh` reads the same file, checks each line against the same pattern, strips `@n` (a deployed database runs every migration) and passes the list as `-v always_triggers='…'` (space-joined). An unreadable or empty file prints `gate: error (trigger list unreadable)` and exits 1. `gate-check.sql` replaces step 27 with one step over `string_to_table(:'always_triggers', ' ')`, with the same text: `FAIL trigger <name> on <tbl>: missing` or `…: tgenabled = <x>, not A`. An unset variable is a psql syntax error, so the gate fails closed.
- **A short list is caught at the gate too (seceng S11b).** A second step fails every non-internal trigger on the six ledger tables (journal_entry, journal_line, ledger_account, entity_journal_counter, journal_chain, journal_entry_original) whose mode is not A and whose name is not on the list. The text is `FAIL trigger <name> on <tbl>: not on the list, tgenabled = <x>, not A`. A trigger that is on the list is reported once, by the list step. Every trigger on the six tables is mode A today (static read: the last off-list one was dropped in 0052).
- **The five go ENABLE ALWAYS in 0063, each with a reason.** The five are `app.sign_in_record`: `sign_in_record_05_refuse`, `sign_in_record_10_immutable`, `sign_in_record_no_truncate`; `app.tx_identity`: `tx_identity_no_truncate`; `public.session`: `session_80_sign_in_record`.
  - SECURITY says the record refuses changes "by the owner and a superuser too". That holds only outside replica mode, and ALWAYS makes it true.
  - Against ALWAYS: under logical replication an ALWAYS trigger fires on the subscriber's apply, and `session_80` would write a second record. polycarpic replicates physically (WAL archive), and nothing applies logically.
  - pg_restore creates triggers in post-data, so a restore does not fire them.
  - They leave gate-check's `trig` O-list. The other O-mode auth triggers stay O: they are outside C10, and replica mode is superuser-only.
  - Expect fixture breakage where a db test inserts into `public.session` under `session_replication_role = replica`. Fix the fixture, never the trigger.

## 5. C2 to C5, C11 to C13

- **C2 (D3).** L3's tombstone query adds `OR EXISTS (journal_line of the entity)`; the text is unchanged. `ledger_account` rows of tombstoned entities are counted as information. When n > 0, both line kinds end `; tombstoned entities hold <n> accounts (information)`. An unreadable count is `L3 could not be read`.
- **C3 (D5).** A new L4 part: `L4 a trigger not on the list is on a ledger table: <table>.<trigger> (mode <x>)`, sorted. The scope is every non-internal trigger on journal_entry, journal_line, ledger_account, entity_journal_counter, journal_chain and journal_entry_original, plus every ENABLE ALWAYS trigger in public or app, that is not on the list.
  - It runs only when the instance's migration count equals the checkout's (`packages/db/migrations/NNNN_*.sql`). 0052 dropped two ledger_account triggers, so an older restore would flag them. Otherwise the PASS text adds `; unlisted-trigger check not run (migrations: <m> of <n>)`.
  - Today none are unlisted (unmeasured). The happy run settles it.
- **C4.**
  - Every ledger_check, chain_check and restore_point query starts with a unique tag comment `/* <tag> */`, and the tags are listed in a comment above `LEDGER_TABLES`. The test shim matches the tag, never the query text.
  - T2: each of the other three L3 reads failing.
  - T3, adapted: L4 is one query now, so one row short or malformed gives `L4 could not be read`.
  - T4: the entity and line counts failing, and stderr carries `simulated failure`.
- **C5.** `tests/infra/backup` joins `pnpm lint`'s eslint paths and gets a tsconfig on the tests/db pattern. Type errors found are fixed in the same push.
- **C11 (qa).**
  - An exact set pin of every `pg_policies` row in `public` and `app` (schema, table, name, permissive, cmd, roles, qual, with_check) against a committed fixture (seceng S9). It is red on each of: a dropped policy, a qual widened to `true`, an extra PERMISSIVE policy, and a policy flipped between PERMISSIVE and RESTRICTIVE.
  - The pin also covers the `relrowsecurity` and `relforcerowsecurity` flags of every table that has a policy.
  - A pin of the ruled refusal messages in `pg_proc.prosrc`: the five named in POLY-189, plus check_manual_line, check_manual_entry, ledger_account_lifecycle, and 0063's new texts.
  - Each is shown red on a weakened copy in a rolled-back transaction. The fixture is read from the migrations by hand, never regenerated from the catalog under test.
- **C12.**
  - (a) `apps/worker/src/jobs/ledger-verify.ts`: when any answer is `unknown_entity`, call `verifyTargets()` once more after the loop. An id no longer listed is gone: it is counted in a new `gone` log field, sends no alert, and is left out of `live`. An id still listed stays `unreadable`.
  - (b) `infra/ops/status/10_ledger.py`: with live = 0, `OK ledger <p> no live entities`; with live > 0 and none verified yet, `OK ledger <p> <n> live entities, none verified yet (each under 8 days old)`.
- **C13.** Package-level confinement already exists: `allow` in layers.json lists `mail` for auth, auth-app and worker only, and `check.mjs` refuses an undeclared dependency. Add `tests/layers/mail-importers.test.ts`, pinning that set exactly. It is red when `mail` is added to web's allow. File-level confinement is not ruled.

**ARCH (architect, this loop).** §3 poly_govern: "keyed … through a transaction-local GUC the definer sets itself" becomes "keyed to the signed-in user (`app.current_user_id()`) and the row's own columns". That is what 0003, 0007 and 0009 build.

## 6. Guards this trips, and who builds what

**Guards.**
- `tests/db/drill-trigger-list.test.ts`, `tests/infra/backup/ledger-triggers.ts`, `feed-catalog`, `account-move-catalog` and `contra-catalog`: they read `LEDGER_TRIGGERS='…'` from restore-lib.sh and move to the file. Counts rise by 5.
- `tests/db/feed-gate.test.ts` (step 27's text is kept) and `gate-check.test.ts` (the five leave the O-list).
- `gate-check-role-setting.test.ts`.
- `drill.test.ts`, `drill-dr9.test.ts` and `drill-sc7.test.ts` (L5 cases removed, DR4 text).
- `ledger-read` and `ledger-exists` (tags).
- The migration journal (`meta/_journal.json`, `check-migrations`).
- `tests/ci/backup-shards.test.ts` (partition).
- `tests/infra/image/release-bundle.test.ts`, if it enumerates infra/backup.
- Fixtures that insert sessions under replica mode.
- `tests/layers`.

The matrix and grants do not change.

| Builder | Items | Paths |
|---|---|---|
| backend-lead (POLY-190d) | C6 roles.sql and the `busy` seam on the listed routes; C7, C8, C9 (lifecycle and shape, S6) and the five ALWAYS in 0063; C8 and C9 routes; C12a; C13 test; the design-spec line | `packages/db/migrations/0063_drill_and_db_rules.sql`, `packages/db/migrations/meta/**`, `packages/db/sql/roles.sql`, `packages/ledger/src/chart.ts`, `packages/ledger/src/chart-types.ts`, `packages/ledger/src/manual.ts`, `apps/web/src/lib/server/busy.ts`, `apps/web/src/lib/api/schemas.ts`, `apps/web/src/lib/accounts/**`, the fifteen route files in §2's table, `apps/worker/src/jobs/ledger-verify.ts`, `tests/layers/mail-importers.test.ts`, `docs/DESIGN/design-system-spec.md` |
| devops-engineer (POLY-190e) | C1 heartbeat and DR4; C2, C3, C4; C5; C10 list, drill and gate; C6 gate lines; C12b; INFRA §6.7 and §7.5 text | `infra/backup/always-triggers.txt`, `infra/backup/restore-lib.sh`, `infra/drill.sh`, `infra/backup/systemd/polycarpic-walbeat.{service,timer}`, `infra/provision.sh`, `infra/provision-check.sh`, `infra/postgres/gate-check.{sh,sql}`, `infra/ops/status/10_ledger.py`, `infra/ci/backup-shards.mjs`, `tests/infra/backup/**` (type check and lint), `package.json`, `docs/INFRA/index.html` |
| qa-engineer (POLY-190c) | red tests for every item, the C11 pins, the C14 table, the C1 edges and plants | `tests/db/**`, `tests/infra/backup/**` |
| seceng (POLY-190b) | conditions on this sha; SECURITY R15a (L5 gone, DR4 restore point) and the sign_in_record text | `docs/SECURITY/**` |
| architect | the ARCH poly_govern sentence; the build review | `docs/ARCH/index.html` |

**Size.** The heartbeat is the one new moving part (a unit pair, its provision and check lines, and one test): about two hours of devops work (unmeasured). If it runs larger, it gets its own issue. In that case DR4's restore-point part ships with the heartbeat, never without it, because without it an idle box fails the drill as L5 did. Nothing else here is large.
