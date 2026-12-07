---
kind: review
issue: POLY-109
author: seceng
base: f9d82150
status: early read of backend-109's row; the verdict waits for the gate's final sha
---
# POLY-109 build review (early read @ f9d82150)

Read: `0042_ledger_chain_rules.sql` in full; `verify-v1.sql`; `packages/db/src/jobs.ts` (verify wrappers); `apps/worker/src/jobs/ledger-verify.ts`; `packages/mail/src/templates.ts` (the two mails); `packages/config/src/check.ts` and `registry.ts`; `packages/ledger/src/chain.ts`; the case lists of `ledger-chain`, `-verify`, `-grants`, `-backfill`, `-text`; `tests/db/helpers/chain-encoder.ts`. I ran nothing: no container suites. devops's row (drill, DR12, status item, provision, compose) is not on origin yet, so R9, R10 as deployed, H32, H33 and H29's status line are still open.

**No MUST fails in backend's row.** Two items wait on hand-offs (below).

## Checked as built

| Item | Result | How |
|---|---|---|
| N2, stamp | pass | The function body was extracted from 0034 and from 0042 and diffed. The only differences are `CREATE OR REPLACE` and the two `normalize(…, NFC)` lines, placed after the counter step and before the forced columns. No check order changed. |
| N2, `refuse_journal_row` | pass | Diffed against 0034, its only earlier definition. The DELETE branch with the `poly_purge` tombstone exception is unchanged, and so is the final append-only refusal. The counter branch carries §4.1's six rules in the ruled order and texts. `journal_chain` uses the same function, so the purge exception reaches it through `OLD.entity_id`. |
| `create_journal_counter` | pass | The only change is the insert of `head_number = 0` and the seed. The `counter_journal_insert` WITH CHECK pins the same seed (H6). |
| H24 | pass | `verify-v1.sql` builds fields with `VALUES` lists and `string_agg` over CTEs, while `chain_entry` uses `unnest(ARRAY[…]) WITH ORDINALITY` over a row variable. They share no function, view or helper, and `verify-v1.sql` calls no `app.` function. The copy embedded in `verify_chain` between the markers is byte-identical to the repository file (extracted and diffed). The vectors come from `tests/db/helpers/chain-encoder.ts`, which uses `node:crypto` only and imports no SQL. |
| R1 | pass | Steps 3–6 run as poly_journal. The temporary `entity (id, purged_at)` read is granted and dropped in this file. The postcondition raises `the chain does not cover the ledger` (23514). The backfill test takes my §14.16 correction: `(counter)` when entries cannot be read, plus two cases that do reach the postcondition (the chain select policy never created, and the backfill trigger disabled). |
| R2 | pass | The lookup is `entity_id = NEW.entity_id AND entry_id = NEW.entry_id`, and `ledger-chain.test.ts:321` asserts 23503 for another entity's chained entry. |
| R3 | pass (on the case list) | `fields-v1.json` is parsed by the encoder; the catalog case is in `ledger-chain-text.test.ts`. |
| R4 | pass | `v_recent_same` and `v_mailed` are both read before any insert. Covered by `-verify:229, 248, 260`. |
| R5 | pass | All three WITH CHECKs are as ruled. `-grants:229–255` inserts each wrong row as poly_verify and asserts 42501 with its text. |
| R6 | pass | The cap is per kind; covered by `-verify:220, 240, 260`. |
| R7 | pass | A regular table, `REVOKE ALL … FROM PUBLIC`, and the `cleanup incomplete` assertion is tested (`-backfill:175`). |
| R8 | pass in code; the figure is open | Every CTE is filtered on `$1` first, and the worker sets REPEATABLE READ with `SET LOCAL statement_timeout = '60s'` (`jobs.ts:68–69`). qa's 5 × 10 000 timing is not recorded yet. |
| Addendum 3(a) | 3 of 4 pass | (1) The pin `-grants:201` holds `user.id` and `user.email` SELECT exactly, and `:264` refuses `name` and UPDATE. (2) `verify_chain` reads `user` only in `JOIN … ON u.id = m.user_id WHERE m.entity_id = p_entity AND m.role = 'owner'`, and the outbox WITH CHECK reads it only by `user_id`. (3) §14.19's refusals are built. **(4) Open:** the build hand-off naming 3(a) is not in POLY-109c/d yet. |
| H5, H6, H8, H9, H12, H17, H18, H19 | pass | As ruled, with the SET clauses on `chain_entry` and both verify functions. |
| H25, H26, H27 | pass | The job counts `unknown_entity` and every throw as unreadable, never as verified. The operator mail carries ids, codes and numbers only. Errors are logged as `{type, code}`, never the message. The owners' mail carries the entity name, the code and the number, with no hash, amount or memo. The canary case is `-verify:301`. |
| H30 | pass | `head()` is one query under the caller's RLS; an unknown id and a non-member get the same null (`ledger-chain.test.ts:171`). |
| §5.5 config | pass | `check.ts:263–269`: forbidden in every service but the worker; `not_set` in staging and production; `invalid` unless it is exactly one address. |

## Findings

None that block. One note for the record:

- **F1 (note).** The worker counts an `unknown_entity` answer as unreadable and sends the operator a SEV1 mail. An entity tombstoned between `verify_targets()` and its `verify_chain` call therefore produces a false alert. That direction is safe and the event is rare, so no change is needed.

## Still to read at the final sha

- devops: `restore-lib.sh` (56 entries, schema-qualified), `drill.sh` DR12, which must prepare `verify-v1.sql` from the checkout and give the R9 missing-file line; `10_ledger.py` (H29: five forms, counts only); `provision.sh --alert-email`; compose `env_file` with `required: true` (R10); addendum 2's four failure texts in `docs/INFRA`.
- qa: the R8 timing figure; that `drill-trigger-list.test.ts` compares the two sets in both directions; and that each new security test was shown red first (the red-run notes).
- backend: the hand-off naming addendum 3(a).

## The four pins changed outside ruling §13 (qa 0854fb05, 4f6d2871)

All four still guard what they guarded before. None is loosened beyond the new field or the new importer it names.

- **`packages/config/src/loader.test.ts`: still guards.** The production fixture gives `OPERATOR_ALERT_EMAIL` to the worker only (`...(svc === 'worker' ? {...} : {})`, line 42). The other services' fixtures stay without it, so the "forbidden outside the worker" refusal in `check.ts:265` is still exercised wherever the fixture would otherwise leak it. The refusals themselves (`forbidden`, `not_set`, `invalid`) are pinned in `tests/config/check-config.test.ts`.
- **`log.test.ts` and `log-seceng.test.ts` (C-33): still guard.** `log.schema.json` gains `live`, `ok`, `broken` and `unreadable`, each `integer`, minimum 0, maximum 1 000 000. An integer field cannot carry text, so no ledger content can ride on them. The declared-key test is still an exact sorted list, so any other new key still fails. The `ledger_verify.target` line uses `entity_id`, which is already declared with the uuid pattern. Its `err` is `{type, code}` through the existing lift, never a message. The no-free-text filters are unchanged.
- **`tests/layers/mail-137.test.ts`: still guards, and it is tighter for the new names.**
  - `packages/db/src/jobs.ts` stays confined to an exact importer list; the change adds `apps/worker/src/jobs/ledger-verify.ts` and nothing else. Any other file importing it still fails.
  - `verify_targets` and `verify_chain` join the reserved definer literals, so those names may appear only in `jobs.ts`. That is a new restriction, not a relaxation.
  - Note, outside this loop: `@poly/mail` itself has no importer confinement (`layers.json:7`). `ledger-verify.ts` sends the operator mail directly, as `mail.ts` sends the outbox. That was true before this loop and is not changed by it.

## devops's row (read at the tip including c1ff15bf)

| Item | Result | How |
|---|---|---|
| H32 | pass (on text) | `LEDGER_TRIGGERS` holds 56 entries in the form `<schema>.<table>:<trigger>`. Set equality with `pg_trigger` is `drill-trigger-list.test.ts`, whose run is still to be read. |
| H33, R9 | pass | `chain_check` reads `verify-v1.sql` from this checkout and checks the file before any psql call: `FAIL … (verifier file missing)`. It runs as postgres with `default_transaction_read_only = on` and `search_path = ''`, so nothing in the restored database can stand in for a built-in, and it never calls the restored `app.verify_chain`. It checks the entity ids against the uuid pattern before splicing them in. Any row it cannot parse, or a row count different from the live count, is FAIL, never a pass. The line carries counts and codes only. |
| H29 | pass | `10_ledger.py`: freshness comes from `ledger.chain_verified` only, and an entity whose newest event is a break is RED first. Any other output from psql is RED `could not be read`; postgres down is WAIT. No id or name leaves the database. |
| R10 | pass | `{path: /etc/polycarpic/<project>-alert.env, required: true}` is on the worker only, in staging and prod. `provision.sh --alert-email` refuses anything but one address (`[A-Za-z0-9._+-]+@…`), so nothing can be injected into the env file. It writes `OPERATOR_ALERT_EMAIL` alone, mode 0644; the address is not secret. Without the flag no file is written, so the render stops, which matches addendum 2. |

Still open for the verdict: qa's R8 timing figure and red-first record; backend's hand-off naming 3(a); the final sha's green gate.

## `journal_chain:pk_not_uuid` reason exemption (backend-109's question; C-18)

**Accepted** as the sixth entry on pgTAP 02's per-reason list. The reason: ruling §2 keys the chain by `(entity_id, journal_number)`, and the key has to reflect the chain's order.

C-18 exists for T-17: an attacker probes for another tenant's rows through foreign-key checks on sequential ids. That threat does not reach this key:
- No table references `journal_chain`, so no foreign-key check can be aimed at it.
- The key's first column is the entity's uuid, so a probe has to know the entity before the bigint means anything.
- The bigint is the entity's own Journal ID (`JE-000214`), which its members already see. It is not an id handed out across tenants.

Conditions for the test edit (qa-109):
- The entry's comment names POLY-109 ruling §2 and this review.
- The cardinality assertion moves from 5 to 6.
- A new assertion pins the reason the exemption holds: no foreign key references `public.journal_chain` (`pg_constraint` with `contype = 'f'` and `confrelid = 'public.journal_chain'::regclass` is empty). A later table that points at the chain then turns the test red, and the exemption has to be argued again.

**Superseded by the architect's fix, which I prefer.** Make `entry_id` the primary key: it is already uuid, NOT NULL and unique. Keep `UNIQUE (entity_id, journal_number)` as the chain's order key. With that, no exemption is needed, the per-reason list stays at five, and pgTAP 02 is not edited. That is better than a reasoned exception: every public ledger table stays uuid-keyed, and nothing has to be re-argued if a foreign key is added later.

The security conditions are unchanged otherwise:
- The `(entity_id, journal_number)` uniqueness remains, so two links can never share a number.
- The composite foreign key `(entity_id, entry_id)` to `journal_entry` remains.
- `journal_chain_entry_id_key` becomes redundant with the primary key and may go.
- Encoding, vectors, `verify-v1.sql` and `head()`, which joins on `(entity_id, head_number)`, are untouched.

Withdrawn: the sixth exemption entry and its no-foreign-key assertion.

## Final read @ 16737fbc

**Verdict: pass at 16737fbc, conditional only on the gate (qa's container run) and CI run 47790361156 ending green on this sha.** No security finding is open.

- **Rekey (19e1da59, 90e62840, addendum 6).** `journal_chain` now has `entry_id uuid PRIMARY KEY` and `journal_chain_entity_number_key UNIQUE (entity_id, journal_number)`. The composite foreign key to `journal_entry` and the one to `entity` are unchanged. No C-18 exemption was added, and pgTAP 02 stays at five. The diff from f9d82150 to 16737fbc makes no change to `0042` or `verify-v1.sql`, so my earlier pass on them stands.
- **R8.** One `verify_chain` call on the 5 × 10 000 ledger took 0.45 s, against a 60 s limit. Pass.
- **Red first.** qa's red commits come before each build row: 915e30bb (thin slice); 88ce673a (counter, order, rollback, late line); e736d0a3 (grants, poly_verify, vectors, catalog, verifier text); 0976e17a (verifier, backfill, head, job, config); 3f58e9be, 44774c99 and 4b8b41c3 (drill, status, compose, provision). c5f756c6 records that `app.posting_date_allowed` (POLY-107's period-lock seam) is the one poly_journal function that is not a trigger. It existed before this loop and is not new reach; H7's "no new non-trigger function" holds.
- **The "not on §13" pins (78bf3c7e), was / now / still guards:**
  - **pgTAP 07, `poly_verify` holding USAGE on plpgsql: acceptable.** That privilege lets a role create plpgsql functions and run `DO` blocks. It does not let a role run plpgsql functions, which needs no USAGE. poly_verify uses it only while 0042 creates `verify_chain`. Afterwards CREATE on `app` is revoked from it (0042), so it has no schema to create a function in. It is NOLOGIN and reachable only through `poly_migrator`'s explicit `SET ROLE`. This is the same footing as the other eight definer owners, and the pin is still an exact list.
  - **second-step-reset `BASE_GRANTS`: still guards.** `CHAIN_GRANTS` adds exactly two lines, poly_worker EXECUTE on `verify_targets` and `verify_chain`. Any other added grant still fails the diff.
  - **The `journal-chain-read` matrix row: correct.** Viewer, manager and owner are allowed through `journal_chain_select`, and an outsider is denied. The note states that no login role writes the table.
  - **`tenancy.test` seeded entry:** a fixture only. Entity E holds one posting so the chain row exists to probe. No assertion changed.
- **Backup fixtures (16737fbc, 17 reds): all fixtures, none a weakened assertion. I checked each.**
  - `ledger-check`: the `gap` fault now deletes the chain row first, because its foreign key would otherwise block the delete. The `tombstone` fault inserts the counter's new NOT NULL head columns. `l5none` clears the chain with the ledger. The labels and texts asserted are unchanged.
  - `chainFault` now reads every armed trigger on the named tables from the catalog and re-arms them as ENABLE ALWAYS, instead of using a hand-typed list. That is stronger: a trigger added later cannot be left disarmed by a fault.
  - `ledger-read` `lr_dup` drops the key outside the fault, then edits through `chainFault`.
  - In the drill case, a chain row deleted in the dump copy only still asserts `FAIL DR12` on dump and `PASS` on base. It now also expects DR7, because the two copies hold different row counts. That is DR7 doing its job, and it adds to what the test catches.
- **devops's `edge.env` test (3047e8fe):** `--alert-email` alone leaves every other env file byte for byte. This is a positive guard that the new flag touches only its own file.

## `downgrade` (H21): accepted as unreachable until a second version exists

I read the branch itself, at `verify-v1.sql:77` and `:91`:
- `alg_before` is the maximum `alg_version` over the strictly earlier links (`ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING`, ordered by `link_number`). It is NULL for link 1, so the comparison there is NULL and flags nothing.
- `downgrade` fires on a link whose version is lower than any earlier link's. The logic is correct.

It cannot be the verdict while version 1 is the only known version. A downgrade needs an earlier link above version 1. That link is `unknown_alg` (`:89`, `alg_version <> 1`) at a lower journal number, and the verdict is the lowest number. So `unknown_alg` always reports first. Nothing is hidden by this: any link that is not version 1 is already a break, and SEV1 follows.

**Accepted**, with the test due in the loop that adds alg_version 2 (the lead files it). That loop must:
- change `:89` to the set of known versions;
- add a downgrade test (links 1, 2, 1 gives `downgrade` at 3) and a test that a mixed 1 → 2 chain gives `ok`;
- show the downgrade test red with `:91` removed.

Not required now. If the lead wants the branch exercised today, the one way is a test that loads `verify-v1.sql`, removes the `unknown_alg` line by an exact string replace (asserting the replace happened), and runs the result on planted links 1, 2, 1, expecting `downgrade` at 3. I do not ask for it: it would test a query that never ships.

## Read @ 6f7beb6a: the one-query L4 and red-first for H1–H4

**Verdict: pass at 6f7beb6a, conditional only on the gate and CI ending green on it.**

**Red-first for H1–H4: satisfied.** The grant tests (e736d0a3) landed after the guards (85fcf583), so their first red was not before the build. The requirement exists to prove that each test fails on the fault it guards, and qa has now shown that against 0042 with the faults planted and then reverted:
- the three `journal_chain` triggers disabled: 11 of 34 red, which covers H3 and H4 (the purge's live-entity refusal sits in that row trigger);
- `GRANT INSERT` on `journal_chain` to poly_app: 2 of 34 red, which covers H1 and H2.

Condition: qa's gate record keeps both fault runs (the fault, its count, which cases went red), so the proof outlives the session.

**The one-query L4 (`git diff 16737fbc..6f7beb6a -- infra/backup/restore-lib.sh`):**
1. **No bad answer counts as armed.** Each listed trigger reads one line and must match `"$t|"` exactly at its own position in the list (the pattern is quoted, so the names match literally), and the rest must be exactly `A`, `D`, `O`, `R` or `absent`.
   - A failed query (`?ERR`), an empty answer, a short one (the missing lines read empty), a reordered one (the prefix does not match), a garbled mode or a trailing `A|x` all give `unread 4`.
   - A line beyond the list gives `unread 4` through the final `read`. The here-string adds a single trailing newline, so a clean answer has no spurious extra line.
   - The `{ … } <<<` group runs in the current shell, not a subshell, so `U4`, `k` and `missing` all survive it.
   - Repeated `unread 4` only sets `U4=1` again, so it is idempotent. At assembly, an unreadable L4 replaces all of L4's parts with "L4 could not be read", so a partial "missing" list cannot stand in for it, and the result is FAIL.
2. **Missing table and wrong mode are unchanged.** `to_regclass(v.tb)` is NULL for a missing table, so the subquery finds nothing and the line reads `absent`. Every trigger in `D`, `O` or `R` mode, or absent, is still named as `table.trigger (mode X)`.
3. **The quoted literals are safe.** The names come from `LEDGER_TRIGGERS`, a constant in the repository's own sourced library. They are not read from the restored database, the environment or the command line. Changing them takes a commit, and `drill-trigger-list.test.ts` holds the list equal to `pg_trigger`, both ways, so every entry is a real `[a-z0-9_.]` name. A quote slipped in by a commit would break the query, and the drill would fail closed with "could not be read".
4. **The `from pg_trigger` subquery is right on its own merits.** The correlated scalar subquery is the natural way to turn "no row" into `absent`. It cannot return two rows, because `(tgrelid, tgname)` is unique in `pg_trigger`. The two `L4 unreadable` cases (with and without `set -e`) still fire: their shim fails any call containing `from pg_trigger`, which is now the single L4 query and no other check's. Each case asserts `r.fired`, so a shim that never fails would turn them red rather than pass silently.
