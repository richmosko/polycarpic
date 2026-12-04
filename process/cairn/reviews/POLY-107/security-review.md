# POLY-107 — security review of the build (seceng)

Reviewed at e1dafb65: `packages/db/migrations/0033_ledger_tables.sql`, `0034_ledger_rules.sql`, `packages/ledger/src/index.ts`, `packages/db/sql/definers.json`, `packages/tenancy/permission-matrix.json`, the pgTAP and pin edits, `infra/ci/changes.mjs`, and the `tests/db/ledger-*.test.ts` files, all read against `security-conditions.md`. Nothing was run; the run of record is the lead's (88 files, 2488 passed, 1 skipped). No container.

**Verdict: two must-fix findings (F1, F2), both small and in 0034. Everything else is met. Four follow-ups.**

## Findings

**F1 (must-fix). The open-entry trigger tells a caller whether an entry of another entity exists.** `0034:214–227`. `app.journal_line_open_entry()` is a `poly_journal` definer that reads `journal_entry` with `USING (true)`, by `NEW.entry_id` alone, and it fires before RLS `WITH CHECK` and before the foreign key. A line naming an existing entry of an entity the caller cannot see gets `42501`, `journal entry <id> is posted`. A line naming an id that does not exist gets the RLS text (an outsider) or `23503` (a manager of the line's entity). So any signed-in user holding a ledger UUID learns whether it exists in another tenant. That is the cross-tenant signal §5 rules out ("the two paths cannot be told apart").
- **Fix (frozen; this replaces two earlier forms).** The first form ("return `NEW` unless manager") let a caller with no user in context through, and the superuser bypasses RLS. The second ran an unscoped lookup for marker-less callers, which a marker-less `poly_app` connection (code execution in web, no `enter_session`) could use as the existence signal. Both are withdrawn. The trigger never looks anything up for a caller who is not a manager of the line's entity:
  1. `v_user := app.current_user_id()`: the invoker reader, never `app.tx_identity` directly, and never any setting.
  2. `v_user IS NULL` → **raise** `42501`, `no user in context` (the stamp's step 1, same text), before any lookup. This covers every marker-less caller alike: `poly_app` without `enter_session`, `poly_owner`, the superuser, replica mode. A line without a marker has no legitimate use: an entry cannot be created without one (the stamp refuses), and a line can only join an entry of its own transaction (§2). So there is no lookup, no catalog read of `rolsuper` or `rolbypassrls`, no read of `session_user` or of the `role` setting, and so nothing for a role test to get wrong.
  3. `v_user` set and not `coalesce(app.has_role(NEW.entity_id, 'manager'), false)` → **raise** `42501`, `new row violates row-level security policy for table "journal_line"`, before any lookup. A superuser holding a non-manager's marker is refused too.
  4. A manager of the line's entity: look up `WHERE e.id = NEW.entry_id AND e.entity_id = NEW.entity_id`. A committed entry → `42501`, `journal entry <id> is posted`. Not found → `RETURN NEW`, and the FK decides.
  5. **`ENABLE ALWAYS`**, as the append-only triggers are (R1). A full restore is unaffected (triggers are post-data, R15). A test fixture that plants lines must disable the trigger by name (`ALTER TABLE … DISABLE TRIGGER`, which works on ALWAYS triggers), not rely on replica mode.
- **Per caller: a line on E's entry P, committed in an earlier transaction:**

  | Caller | Line labelled | Expected |
  |---|---|---|
  | manager of E (`poly_app`, session marker) | E | `42501`, `journal entry <P> is posted` |
  | viewer of E | E | `42501`, `new row violates row-level security policy for table "journal_line"` |
  | outsider (signed in, no role on E) | E | `42501`, the same journal_line RLS text |
  | manager of F, not a member of E | F | `23503` on `journal_line_entry_fk` (the scoped lookup finds nothing in F) |
  | manager of F, not a member of E | E | `42501`, the journal_line RLS text |
  | `poly_app` with **no marker** (no `enter_session`) | E | `42501`, `no user in context` |
  | `poly_worker`, no marker | E | `42501`, `permission denied for table journal_line` (no INSERT grant; the privilege check runs before any trigger) |
  | `poly_owner` (no marker; FORCE RLS would refuse it too) | E | `42501`, `no user in context` |
  | superuser, no marker | E | `42501`, `no user in context` |
  | superuser, no marker, `session_replication_role = replica` | E | `42501`, `no user in context` (ALWAYS) |
  | superuser holding a **viewer's** marker | E | `42501`, the journal_line RLS text (raised by the trigger; RLS is bypassed) |

  Controls: every row above, with P replaced by a random uuid that names no entry, must give the same result, except the two manager rows, which give `23503` (the FK). That sameness is the proof that the signal is closed for every caller who is not a manager of the entity. The later-transaction case (`ledger-rules.test.ts:236`, a manager, `is posted`) and the savepoint positives stay as they are.
- **Mutants, each red against the table:**
  - step 2 as a lookup, any form, or as `RETURN NEW` → the marker-less `poly_app` row reads `is posted` or commits; the superuser rows commit;
  - step 3 as `RETURN NEW` → the superuser-with-viewer-marker row commits;
  - step 4 without `AND e.entity_id = NEW.entity_id` → the manager-of-F (labelled F) row reads `is posted`;
  - the trigger left `ENABLE` (origin) → the replica row commits;
  - `app.tx_identity` read directly in the function → pgTAP 07 R8 (23 names) goes red, see P5.
- **Catalog:** add `journal_line_10_open_entry` to the `tgenabled = 'A'` pins, and keep it on the definer allowlist (`execute: []`). `poly_journal` already holds EXECUTE on `app.current_user_id()` (0001) and `app.has_role` (R12).
- **F2 has a different shape and stands as ruled.** The stamp refuses a missing marker at step 1 and a non-manager at step 2, both before the reversal lookup, so no caller without a user, and no non-manager, reaches the lookup. Scoping it with `AND o.entity_id = NEW.entity_id` closes the signal and opens nothing. A superuser in replica mode does not fire the stamp at all and can write any entry with its own column values. That is R-1, unchanged by F2, and it is why C-24's chain exists.

**F2 (must-fix). The stamp's reversal check reads other entities.** `0034:168–172`. The R5 check selects `journal_entry o WHERE o.id IN (NEW.reverses_entry_id, NEW.replaces_entry_id)` with no entity condition. It runs after the manager check, so a manager of E who names an entry of F that is itself a reversal gets `23514`, `a reversal cannot be corrected`; any other F entry gets `23503`. That shows whether an F entry is a reversal.
- Fix: add `AND o.entity_id = NEW.entity_id`.
- Test: a manager of E naming, as `reverses_entry_id`, an entry of F that is a reversal → `23503`, not `23514`. Today's `ledger-rules.test.ts:218` names an ordinary F entry, so it cannot see this. Mutant: the condition removed → `23514`.

Both findings need a known UUID (random v4), so the exposure is narrow. Both fixes are one condition each and close a cross-tenant signal the conditions explicitly rule out, so I hold them as must-fix.

**Follow-ups (not blocking):**
- **U1.** `postEntries` (`packages/ledger/src/index.ts:143`) sorts the `entityId` strings as given. Postgres orders `uuid` by bytes, which is lowercase-hex order. A caller passing upper or mixed case can take the locks in a different order from another caller: that is a `40P01`, a liveness issue, not integrity. Lower-case the ids before sorting, with a unit test. (POLY-64, the first multi-entity caller.)
- **U2.** A replacement needs no reversal in the database. A raw `INSERT … replaces_entry_id = X` with no reversal of X commits; only `correctEntry` pairs them. No ruling made this a database rule, and a manager can post any balanced entry anyway. The cost is a badge in the UI that can claim "replacement" without a struck-through original. A deferred check (a replacement's original has a reversal in the same transaction) belongs with the UI badge issue.
- **U3.** The `journal-counter-read` matrix note says "SELECT policy `app.has_role(entity_id,'viewer')`", but the policy (`0034:35–36`) is `entity_id = any(app.visible_entities())`. The two are equivalent for the three roles, and other read rows already use that form. Align the note's text with the policy (the architect's file).
- **U5. Lock order under raw SQL (X4's residual).** Here is the residual, plainly:
  - *Who reaches raw SQL as `poly_app`:* only server code running in the web container on the `poly_app` pool, inside `withSession` (`packages/db/src/context.ts`, entered from `apps/web/src/hooks.server.ts`). No user sends SQL. So an out-of-order poster is either a bug in our own code or an attacker who already runs code in web, and that attacker has far worse options than a deadlock.
  - *No lint keeps journal inserts inside `packages/ledger`:* `layers.json`, `eslint.config.js` and `scripts/layers/` have no journal rule (grep for `journal`: no hit). The order is a convention of `postEntries` (index.ts:141–147).
  - *What a manager of two entities can do to another household:* nothing, from the code. Each lock is one entity's counter row (0034:173–174), and the stamp takes it only after `app.has_role(NEW.entity_id, 'manager')` passes (0034:162–164). A member therefore locks only counters of entities they manage, and two transactions can deadlock only on counters they both lock. The other party must be posting to an entity the member co-manages. There the member can already post any balanced entry, so delaying that entity's postings is within their role. `ledger-rules.test.ts:87` and `:99` pin that a refused poster never waits on, or holds, another entity's counter.
  - *What bounds the wait:* the deadlock detector. Neither `postgresql.prod.conf` nor `postgresql.staging.conf` sets `deadlock_timeout`, so the default 1 s applies. One side gets `40P01` and is rolled back whole, its numbers with it, so neither entity has a gap. `lock_timeout` is unset for `poly_app` (it waits indefinitely), so a lock held by a transaction that stays open blocks that one entity's postings until the transaction ends. `poly_app` has no `idle_in_transaction_session_timeout` either (only `poly_auth` has one, 15 s, `roles.sql:42`).
  - *My call: a follow-up, not must-fix.* Integrity holds in every order, and availability is lost only inside entities the actor manages. Two items: (a) a layers/lint rule that refuses SQL text naming `journal_entry` or `journal_line` outside `packages/ledger`, so ordering cannot be bypassed by accident; (b) devops and the architect weigh an `idle_in_transaction_session_timeout` for `poly_app`, as `poly_auth` has, so an abandoned transaction cannot hold an entity's counter indefinitely. qa's pinned outcome (one `40P01` within a bounded time, the other commits, no gap) is the right test of the residual.
- **U4.** DR9 / DR12 (R15) are not in this build, by the lead's hold. Merging leaves `infra/drill.sh`'s DR9 tripwire red until the Principal's scope decision is built.

## Rulings, met or not

| Ruling | Met | Where |
|---|---|---|
| 0.1 owner, ENABLE + FORCE, nothing to PUBLIC | met | 0033:7,34,56,76; 0034:9–13 |
| 0.2 `search_path = ''`, PUBLIC EXECUTE revoked | met | every new function (0034:66,76,128,135,147,190,216,233); revokes 0034:95,130,255 |
| 0.3 definers owned by `poly_journal`, on the allowlist with `execute: []`, CREATE on `app` revoked | met | definers.json (5 new entries); 0034:122,290; owner EXECUTE taken back 0034:286–288 |
| 0.4 `poly_journal` owns no table | met | tables are created in 0033 as `poly_owner` |
| 0.5 no TRUNCATE/REFERENCES/TRIGGER for login roles; nothing for `poly_worker`; `poly_app` gains no EXECUTE | met | 0034:13–22 grant only what P1 lists |
| 0.6 no cascading FK | met | 0033:77–85, all `no action` |
| 0.7 bounds named | met | list below |
| §1 balanced at commit, entry and line triggers, per entry, NaN refused | met | 0034:229–254, 269–274; 0033:49–51; numeric(20,4) refuses ±Infinity |
| §2 no line after the entry's transaction | met, but see **F1** | 0034:214–227, 267 |
| §3 / R1 append-only: statement + row + TRUNCATE, ALWAYS, invoker | met | 0034:62–114 |
| X1 / R2 purge: `poly_purge` and a tombstone, tested positively | met | 0034:79–84; entity read 0034:51–52 (tombstones only) |
| §4 / R6 / X5 forced actor, kind `session` only, `app.actor` never read | met | 0034:154–161, 179–180 |
| §5 numbering: manager check before the counter, RLS text, P0002, created_txid forced | met | 0034:162–181 |
| R3 / R11 backfill: column-exact, live-only policy, no ON CONFLICT, dropped and revoked, ends on `poly_owner` | met | 0034:276–284, 289 |
| R12 `has_role` for `poly_journal`, under `poly_authz` | met | 0034:117–119 |
| R13 counter UPDATE only by `poly_journal`, by one, `entity_id` checked as a second layer | met | 0034:69–70, 86–91; grant 0034:41 |
| §6 composite keys, MATCH SIMPLE with `entity_id NOT NULL` | met | 0033:80–85 |
| §7 / X2 mirror at commit, `23514`, line for line | met | 0034:186–210, 271 |
| R5 a reversal cannot be corrected, reversed once | met, but see **F2** | 0034:168–172; 0033:23–24 |
| X3 `posting_date_allowed`: EXECUTE `poly_journal` only, called from the stamp | met | 0034:126–130, 165 |
| X4 ordered posting, no helper | met, see **U1** | index.ts:141–147 |
| X6 no `poly_worker` grant | met | — |
| X7 / R9 counter in `public`, matrix row | met | permission-matrix.json; see **U3** |
| Ledger-account DELETE guard (Pin changes, gap) | met | 0034:106–109, 114 |
| P1–P6 pins | met, values as ruled | pgTAP 02, 04, 07, 11, sign-in pins, definers.json |
| R14 TRUNCATE per role, R14.3 pin without a membership grant | met | ledger-append-only.test.ts:49–100, 282–300 |
| R7 fast-check | met | checked at 603b5b98 |
| `infra/ci/changes.mjs` | met | `packages/ledger/` joins the tenancy tests and the db job. It only widens what runs |

## Fixed bounds in the new code

Each has a case at its edge in `ledger-bounds.test.ts` or `packages/ledger/src/input.test.ts`, which I checked by name:
- Lines per entry: 2 minimum, 500 maximum (`MAX_LINES`, `line_no BETWEEN 1 AND 500`).
- Amounts: `numeric(20,4)`, i.e. 16 integer digits and 4 places (package regex `^-?\d{1,16}(\.\d{1,4})?$`). A fifth place is refused by the package, and rounded rather than refused by the database (the test notes it). `native_amount <> 0`.
- `fx_rate`: `numeric(20,10)`, `> 0` (package regex 10.10).
- Text lengths: `description` ≤ 500, `source_ref` ≤ 200, `memo` ≤ 500, account `number` 1–20, `name` 1–120.
- `currency` is `^[A-Z]{3}$`; `posting_date` must be finite; `journal_number` ≥ 1 (bigint).
- `JE-` display: 6 digits minimum, unbounded above.

## What the build does that no ruling covers

- `balances()` (index.ts:186) sums under the caller's RLS, so a non-member gets an empty list, not an error. Acceptable.
- `correctEntry` copies the original's memo into the reversal. Same entity, so acceptable.
- An index on `journal_line (entity_id, account_id)` (0033:86). No security effect.

## Tests weaker than the ruling

- **F1** and **F2** above: no case names a **committed** entry of another entity on the open-entry path, and none names a **reversal** of another entity on the stamp's path.
- Nothing else found. The R1 per-role table, the R13 table with its second layer, the R14 per-role TRUNCATE table and the 0A000 cases, X1's live-entity refusal and the row-trigger-alone case, the §5 no-wait cases (`lock_timeout` 1s), the `has_role` stub, `app.actor` ignored, the two offsetting entries, the savepoint cases, the catalog pins (`prosecdef`, `tgfoid`, `confmatchtype`, `confdeltype`, `tgenabled = 'A'`) and the R14.3 controls are each asserted with SQLSTATE and message as ruled.

## Fix review (d907873a)

Read: f2c5ba3a (F2), c2797334 (F1), 55f72f49 and d907873a (U1), against F1 as frozen at ee01ad53, F2 and U1. Nothing run; qa runs the mutants and the whole folder.

| Finding | Met | Where |
|---|---|---|
| F2: the stamp's reversal lookup is scoped to the entry's entity | met | `0034:168–171`, `AND o.entity_id = NEW.entity_id`; it still runs after the marker check (`0034:156–161`) and the manager check (`0034:162–164`) |
| F1 step 2: no user in context → `42501` `no user in context` before any lookup | met | `0034:223–225` |
| F1 step 3: a signed-in non-manager → the journal_line RLS text before any lookup | met | `0034:228–230` |
| F1 step 4: a manager's lookup is scoped by `e.entity_id = NEW.entity_id` | met | `0034:231` |
| F1 step 5: `ENABLE ALWAYS` | met | `0034:279`, after the trigger's creation at `0034:277` |
| F1: the user only through `app.current_user_id()`; no role and no setting read | met | the function's body names neither `tx_identity` nor `session_user`, `rolsuper`, `current_setting` or `current_user`. In 0034, `tx_identity` appears only in the stamp (`0034:155`), so pgTAP 07 R8 stays at 23 |
| No grant added | met | none of the four commits adds a `GRANT`, `REVOKE` or policy. The open-entry function uses `app.current_user_id()` (EXECUTE for `poly_journal` since 0001) and `app.has_role` (R12) |
| U1: `postEntries` sorts lower-cased ids | met | `packages/ledger/src/index.ts`, `key = … .toLowerCase()`. For the canonical hyphenated form, lower-case text order is Postgres's byte order |
| U1 (added by the builder): a malformed `entityId` is refused `bad_id` before anything is sent, in `postEntry` and `postEntries` | met; stricter than ruled | the `UUID` regex accepts only the 8-4-4-4-12 hex form. Postgres also accepts braced and unhyphenated forms, which the package now refuses. That is acceptable and keeps the sort key canonical |

**What the fixes open: nothing found.**
- The new refusals all come before the lookup and are constant per caller class, so they carry no signal.
- `ENABLE ALWAYS` on the open-entry trigger has one consequence: a fixture that plants lines (the R15 drill faults) must disable that trigger by name, not rely on replica mode. This is already said in F1 step 5.
- The trigger now refuses a marker-less superuser even on its own open entry. That is harmless, since the stamp already refuses a marker-less entry.

**For the record (qa's reds, worse than F1 first described).** Before c2797334 the open-entry trigger was `tgenabled = 'O'`. A superuser in replica mode could therefore add a line to a posted entry, and it committed, because the deferred balance triggers are origin-enabled as well. F1 step 5 closes it.

The superuser remains unbound by R-1. It can still `ALTER TABLE … DISABLE TRIGGER`, and in replica mode it can insert a whole new entry with its own column values (the stamp is origin-enabled). Detection of both rests on C-24's chain (POLY-109), which DR12 (R15) reports as not yet verified.

**Verdict: F1, F2 and U1 are met.** No must-fix remains in this review. Follow-ups U2, U3, U4 and U5 stand as written.

## Replica mode: the triggers that are still origin-only

**Origin-only today** (`0034:275–285`, created with plain `CREATE [CONSTRAINT] TRIGGER`, so `tgenabled = 'O'`):
- `journal_entry_10_stamp`: the marker, the manager check, the posting date, the reversal check, the counter, and the forced number, actor and `created_txid`.
- `journal_entry_20_lines`: at least two lines.
- `journal_entry_30_mirror`: a reversal mirrors its original.
- `journal_line_20_balanced`: the entry balances at commit.

**Why origin-only.** No ruling asked for more. R1 put the refusals (append-only, TRUNCATE, the counter) on ALWAYS, and F1 step 5 added the open-entry check. The stamp and the commit checks were left at Postgres's default.

**What this leaves open.** A superuser who sets `session_replication_role = replica` can, in one transaction and with nothing but that one setting:
- insert a `journal_entry` with its own `journal_number` (including a gap or a duplicate of a burned number, within the unique key), `actor_id`, `actor_kind`, `created_txid` and `posting_date`, without a marker;
- give it lines that do not balance, or a single line;
- write a "reversal" that does not mirror its original.

The open-entry trigger (ALWAYS) still fires for the lines but refuses them, since there is no marker. That superuser has to set a forged marker first, which is possible because the superuser writes `app.tx_identity` freely. Detection today is DR9 L1/L2 at the next drill (unbalanced or short entries) and C-24's chain once POLY-109 lands.

**What ENABLE ALWAYS on all four would close.** It closes the one-setting path. Replica mode is a setting that restore tools, ETL scripts and copy-paste runbooks set routinely, so a mistake or a careless script would then meet the same refusals as a direct insert. The stamp would also force the number, actor and `created_txid` in replica mode, so the counter stays gapless.

**What it would not close.** A deliberate superuser can still:
- `ALTER TABLE … DISABLE TRIGGER <name>`, or `DISABLE TRIGGER ALL`;
- `CREATE OR REPLACE` the function;
- forge a marker row;
- write the counter directly with the trigger disabled.

That is R-1, the accepted operator risk, unchanged. The difference is that every one of those is DDL, and DDL is logged (`log_statement = 'ddl'`, `postgresql.prod.conf:11`, checked by `infra/provision-check.sh`). A replica-mode `SET` plus `INSERT` is not logged.

**Cost and breakage, checked:**
- **Normal operation:** none. ALWAYS fires in origin mode exactly as origin-only does.
- **Full restore (`pg_restore` of a full dump):** none. Triggers are created in post-data, after the rows are loaded, so they never fire on restored rows (R15).
- **Data-only restore with `--disable-triggers`:** none. It emits `ALTER TABLE … DISABLE TRIGGER ALL`, which disables ALWAYS triggers too. It needs a superuser, as today.
- **Data-only restore *without* `--disable-triggers`:** it would now fail on the first entry with `no user in context`. Today that path silently re-numbers every entry through the stamp (the counter is restored as data too), so failing is better than corrupting. INFRA's runbooks use full restores.
- **Logical replication:** none in use. `wal_level` is not set in either conf, so it is the default `replica`, which cannot decode logically. The two slots are for physical streaming and base backups, and physical replay fires no triggers. If logical replication is ever adopted, ALWAYS triggers fire on the subscriber's apply worker, which holds no marker. The stamp and the open-entry check would then refuse every replicated row. The open-entry check (ALWAYS since F1) already has that property, as do the append-only triggers for a replicated purge. So adopting logical replication needs its own design whether or not this change is made.
- **Test fixtures:** none of the ledger tests plants journal rows in replica mode. `ledger-migration.test.ts:38` seeds pre-0033 data, and `ledger-numbering.test.ts:193` inserts an entity, whose counter trigger is already ALWAYS. The drill's planted DR9 faults (R15, not yet built) must disable the named trigger in a rolled-back transaction, as F1 step 5 already requires.
- **Build cost:** two `ALTER TABLE … ENABLE ALWAYS TRIGGER` statements in 0034. Four rows join the `tgenabled = 'A'` catalog pin. Four replica-mode refusal rows: the stamp → `no user in context`; and, with a forged marker plus the stamp disabled by name in a rolled-back transaction, unbalanced → `23514` `journal entry <id> is not balanced`, one line → `has fewer than two lines`, a non-mirror reversal → `does not mirror`. Each comes with its mutant (the trigger left `O` → commits).

**Recommendation: do it in this loop.** It is the same argument F1 step 5 made for the open-entry check, applied to the invariant this loop exists to guarantee (balanced, numbered without gaps). The change costs two statements and four test rows, and breaks nothing in use. Leaving it means the ledger's core invariants yield to one unlogged setting, while UPDATE and DELETE do not. If the Principal prefers to close the loop as it stands, file it as a P2 follow-up under POLY-109 (the chain work, which reasons about the same superuser), and record replica-mode insertion in Open Risks under R-1. It should not be left as an unstated part of R-1.

## Fix review (98f41622)

Met. `0034` gains `ENABLE ALWAYS` for `journal_entry_10_stamp`, `journal_entry_20_lines` and `journal_entry_30_mirror` (one `ALTER TABLE` on `journal_entry`), and for `journal_line_20_balanced`. Every ledger trigger is now `'A'`, which is the eighteen R15 L4 lists.
- Nothing else changed: no grant, no function body, no policy.
- It opens nothing. Origin-mode behaviour is identical. `--disable-triggers` and a full restore are unaffected, as the Replica-mode note says.
- A data-only restore without `--disable-triggers` now fails on the first entry with `no user in context`, instead of renumbering.
- The replica-mode path in that note is closed. What remains of R-1 is DDL (logged) or a forged marker, and C-24's chain (POLY-109) detects both.

## Drill review (8be6325d)

Read: `infra/backup/restore-lib.sh` (`ledger_exists`, `ledger_check`) and `infra/drill.sh` (DR9, DR12, F6/F8) at 8be6325d (5a959350 + 8be6325d), against R15 and R15a as frozen. I read the SQL of every sub-check. Nothing was run; qa runs the suite and mutants on this sha.

**Must-fix**

- **D1. A query error inside `ledger_check` stops the whole drill instead of failing DR9.** `drill.sh` runs under `set -euo pipefail` (line 3, and `set -e` is back on at line 89 for this block). Inside `ledger_check`:
  - every `n=$(q …)` is a plain assignment, which takes the command substitution's exit status;
  - L5 is `IFS='|' read … < <(q …)`, and `read` returns 1 on an empty stream;
  - `hasl_dump=$(ledger_exists …)` (`drill.sh:183–184`) fails under `pipefail` if `docker exec` fails.

  So a psql or docker error mid-check (an instance that died, a statement timeout, a column missing from a partial restore) exits the script at that line:
  - no DR9 line for that instance, no DR10–DR12, no F6 pass, no final `DRILL …` line and no report;
  - the exit code is psql's or docker's. psql gives 2 on a connection failure, which the header (line 8) defines as a **usage error**.

  It never passes, but it breaks F6's guarantee that every check has a line, and it can misreport a broken restore as a usage error. Fix:
  - `q` never fails the shell: `q() { docker exec … -c "$1" || echo "?ERR"; }`, or the same done with `set +e` around the block, as DR10 does;
  - every consumer treats a non-numeric result as its own FAIL part, `L<n> could not be read`. The counts already compare with `!= 0`, so an empty count already FAILs; the L4 mode already FAILs as `mode ?ERR`;
  - the L5 `case` gains `*) bad="…L5 could not be read"`. Today an unrecognised `verdict` adds no part, so in a shell without `set -e` (a test harness that sources the lib) L5 silently passes on the base;
  - `drill.sh:183–184` gets `|| echo 1`, as F8's own call already has.

  Test: with `q` replaced by one that fails on its Nth call (or with the container stopped before L5), the drill ends `DRILL FAILED: DR9` with both DR9 lines present and exit 1. Mutant: the old `q` → the drill exits without its final line.

**Met (no finding)**

- **L0:** the four tables are named by `to_regclass`, and a missing one gives the ruled text and returns.
- **L1:** the `LEFT JOIN` from `journal_entry` catches an entry with zero lines (`count = 0`, `sum` null, so the `HAVING` holds through the `OR`) as well as short and unbalanced entries. `NaN <> 0` is true. Ids go to stderr only, as ruled.
- **L2:** grouped over `journal_line` by entity, so lines whose entry is missing still count.
- **L3:**
  - the four parts as ruled;
  - the in-step part reads only existing counters of live entities, so a deleted counter is reported once;
  - live and tombstoned are told apart by `purged_at`.
- **L4:** a fixed list of 18, read per trigger from `pg_trigger` with `NOT tgisinternal`. Constraint triggers are not internal, so they are found. Missing → `absent`; any other mode → its letter.
- **L5:**
  - base only, with the window inclusive on full timestamps (`<` and `>`);
  - `<m>` from whole seconds, rounded down in a PASS and up in a FAIL;
  - at `T` it prints `0 min after`;
  - `T` is either `START` (from `date -u`) or `--before`, which `drill.sh:38` validates against `^…Z$` before it reaches SQL.
- **One line per instance:** a missing instance gets `FAIL DR9 <inst>: no restored instance to check`. SKIP happens only when both restored catalogs lack every ledger table, and one with and one without goes to `ledger_check`, whose L0 FAILs.
- **F8 tied to the catalog:**
  - the exemption needs both instances present, and reads each catalog with `|| echo 1`, so an unreadable catalog gives no exemption;
  - DR12 is handled the same way;
  - `need=2` for DR9;
  - a SKIP alongside another FAIL is fallout, and the drill is FAILED anyway, so nothing passes.
- **DR12:** a `to_regclass` that cannot be read counts as "chain present", so it FAILs rather than SKIPs.
- **Reads and prints:** the new code reads only counts, sums compared with zero, trigger modes and `max(created_at)`. It prints counts, the newest timestamp and trigger names, plus failing entry ids to stderr. No amount, description, memo or account name is read out or printed.

**Follow-ups (not blocking)**

- **D2.** The L3 gap test (`min = 1 AND max = count`) misses a duplicate number that hides a gap (`1, 3, 3`). That cannot happen while the restored unique key `(entity_id, journal_number)` exists. Add `count(DISTINCT journal_number) <> count(*)` to the gap test so it does not lean on the key.
- **D3.** The tombstone part checks the counter and `journal_entry`, but not `journal_line` or `ledger_account`. R15 says "no counter row and no journal rows". Lines without entries cannot survive the composite FK, so this is defence in depth: add `journal_line`, and, as information rather than a ruled failure, `ledger_account`.
- **D4.** The minute count truncates to whole seconds before rounding up. An entry 20 min 0.4 s before `T` FAILs (the comparison is exact) but prints `20 min before … beyond the 20-minute window`. Round up from the untruncated difference in FAIL texts. This is cosmetic.
- **D5.** L4 does not report a trigger that is not on the list (an extra trigger planted on a ledger table). No ruling asked for it. Worth a line when POLY-109 adds the chain triggers and the list changes anyway.

## Drill fix review (bc6dd813)

Read: `git diff 8be6325d bc6dd813 -- infra` (`restore-lib.sh`, `drill.sh`, `infra/README.md`) against D1, D2 and R15 6b @ 640d44e9, and qa's `tests/infra/backup/ledger-read.test.ts` @ 2e45fad0. Nothing was run.

**D1: met.**
- **`q` cannot fail the shell.** `… -c "$1" || echo '?ERR'`. With a single `-c` statement, psql prints no rows before an error, so the value is exactly `?ERR` or the real result.
- **No unreadable value reads as a pass, a zero or an empty set:**
  - **L0 tables:** `?ERR` → `<inst>: L0 could not be read; newest entry unknown`, standalone, then `return`.
  - **L1 to L3:** through `chk`, where `''` or any non-digit → `unread`, only `0` passes, and digits → the ruled part. A `5` followed by `?ERR` on a new line is non-digit, so unread.
  - **L3:** the four queries share `U3`, so any one unreadable gives `L3 could not be read` once, in place of every L3 part.
  - **L4:** only `A` counts as armed. `D`, `O`, `R` and `absent` list the trigger; anything else (`?ERR`, empty) → `unread 4`, never a listed mode.
  - **Summary counts:** the `e/entries/lines` pattern catches a non-digit and any empty field (`*/`, `*//*`, `/*`) → `L0 could not be read` as a part.
  - **L5:** `read … || true`, then any verdict other than `ok|old|future|none` → `unread 5` and `newest=unknown`, on both instances (the check sits outside the `base` branch), as 6b requires.
- **No path left that stops the drill under `set -e`.** Inside `ledger_check` every assignment takes `q` (which cannot fail), `k=$((…))` is an assignment, and `read` is guarded. `ledger_exists` assigns with `|| { echo 1; return; }`, and `drill.sh:183–184` add `|| echo 1`. So the block always reaches both DR9 lines, DR10–DR12, F6 and the verdict.
- **`ledger_exists` unreadable → `1` (present).** Only an exact `0` reads as "no ledger". An error therefore never earns a SKIP; the instance goes to `ledger_check`, whose own reads FAIL. F8's call already had `|| echo 1`.
- **The operator still sees the error.** `q` leaves stderr alone, so psql's or docker's own message reaches the drill's stderr. Only the result line carries the generic `could not be read`. `?ERR` never reaches a result line: every consumer maps it to the ruled text. Nothing new is printed beyond 6b.

**D2: met.** The gap query adds `count(distinct journal_number) <> count(*)`.

**qa's tests at 2e45fad0: they would catch most wrong builds, with four gaps.**
- What they cover:
  - every read once, with and without `set -e`, on both instances;
  - a shim that proves it fired;
  - exact texts;
  - exactly one DR9 line per call;
  - a real drill run with the end state as ruled (`FAIL`/`PASS`, DR10–DR12 printed, report written, `DRILL FAILED: DR9`, exit 1, not 2).
- The failure hook lives in the test's docker shim only. Nothing in `infra/` reads `POLY107_FAIL_*`.
- A wrong build that would still pass:
  - **T1, before the merge, since it is the SKIP path 6b exists to close:** `ledger_exists` returning `0` on an unreadable catalog. No case fails `ledger_exists`. Add: shim-fail the `pg_class … relkind` call on both instances in a real drill, or call `ledger_exists` directly. Expect `1`, never a `SKIP DR9`.
  - **T2, follow-up:** a build that honours only the first L3 query's failure. Fail each of the other three L3 queries once.
  - **T3, follow-up:** a build that treats L4 as unreadable only when all 18 mode reads fail. Today the shim fails every `pg_trigger` call. Fail one trigger's read, for example a `failOn` naming `journal_entry_30_mirror`, and expect `L4 could not be read`.
  - **T4, follow-up:** the entity and line counts. Only the entries count is failed. Also assert that `r.err` contains `simulated failure`, which pins that stderr still carries the underlying message.

**Verdict:** the build at bc6dd813 meets D1 and D2. I hold **T1** as must-fix for the tests before the merge; T2 to T4 are follow-ups.

**T1 closed (f066e738).** `tests/infra/backup/ledger-exists.test.ts` closes it.
- Controls: the seeded database gives `1` and a database with no ledger gives `0`, and the shim does not fire.
- The catalog read failing, with and without `set -e`, gives `1` and exit 0, **including for a database that truly has no ledger**.
- A real drill with the ledger tables dropped on both copies and the first catalog read failing gives `FAIL, FAIL` on DR9, no `SKIP DR9`, `DRILL FAILED: … DR9` and exit 1. The "returns 0 on a read failure" mutant turns three of them red.
- What it still lets through: the real-drill case asserts the kinds, not the DR9 texts. A build that reached `ledger_check` by another route would also pass. That is harmless here, because the unit cases pin `ledger_exists` itself.

## Sign-off (seceng)

- **Ledger:** reviewed through **98f41622**: 0033, 0034, `packages/ledger/src`, the definer allowlist, the pins and the ledger tests, with the F1, F2 and U1 fixes and every trigger `ENABLE ALWAYS`. Every ruling (§0–§8, R1–R15, X1–X7, P1–P8) is met. No must-fix is open.
- **Drill:** scripts reviewed at **bc6dd813** (`infra/drill.sh`, `infra/backup/restore-lib.sh`), with tests at **f066e738**. DR9 L0–L5 per instance, DR12, F8 tied to the catalog, and D1 and D2 are met, and T1 is closed. No must-fix is open.
- **SECURITY:** 1.36.0 at a9407220 states the built controls.
- **Open follow-ups**, none blocking:
  - U2: a replacement needs no reversal in the database;
  - U5: lock order under raw SQL, a lint for journal SQL outside `packages/ledger`, and an idle-in-transaction timeout for `poly_app`;
  - D3: tombstone lines and accounts;
  - D4: sub-second rounding in the L5 FAIL text;
  - D5: unlisted triggers;
  - T2: the other three L3 reads;
  - T3: one of the 18 trigger reads failing;
  - T4: the entity and line counts, plus stderr carrying psql's message.
- **Held for the Principal:** R15a's L5. Keep the "newest entry within 20 minutes" check in DR9 as worded, which fails every drill after 20 quiet minutes and on an empty ledger. Or move its purpose to DR4's restore-point check, which catches lost WAL on every run whether or not anyone posted.
