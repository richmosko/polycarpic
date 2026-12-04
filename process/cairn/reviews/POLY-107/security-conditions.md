# POLY-107 — security conditions (seceng)

Scope: the database rules POLY-107 creates. Sources: SECURITY C-10, C-13, C-15, C-17, C-21, C-22, C-23, C-24 (counter items only; the chain itself is POLY-109), §4.5 (purge shape), A-5, A-23; ARCH §3.2, §3.3. Where a point is the architect's to rule (names, column types), this file states the security requirement and leaves the form open. Every refusal test asserts the SQLSTATE **and** the message below; every rule has a positive case; every rule that is green on first run is shown red against the mutant named for it.

Names: `ledger_account` stands for the GL table OQ-36 rules on. "Marker" is the `app.tx_identity` row of the current transaction.

## 0. Conditions that apply to every new object

| # | Condition | Test | Mutant it must catch |
|---|---|---|---|
| 0.1 | Every new table is owned by `poly_owner`, has ENABLE **and** FORCE RLS in the migration that creates its policies, and `REVOKE ALL … FROM PUBLIC`. | C-13 probe (already catalog-derived) covers the new tables with no new exemption. | FORCE omitted: the owner, hence any owner-run definer, reads and writes unfiltered. |
| 0.2 | Every new function has `SET search_path = ''`, fully qualified names (`pg_catalog.`, `app.`, `public.`), and `REVOKE EXECUTE … FROM PUBLIC`. | Catalog: `proconfig` contains `search_path=""` for each new function; `has_function_privilege('public', …)` false. | A definer with an open search_path: an object planted earlier on the path runs with the owner's rights. |
| 0.3 | Every SECURITY DEFINER function is owned by `poly_journal` (numbering, counter creation; balance check if built as a definer), is on `packages/db/sql/definers.json` with its exact EXECUTE list (`[]` for trigger functions), and `poly_journal` gets `CREATE` on `app` only for the file that creates them (revoked before the file ends). | The existing definer allowlist test; `has_schema_privilege('poly_journal','app','CREATE')` false after migrate. | A definer owned by `poly_owner` (runs as the table owner); a definer missing from the allowlist. |
| 0.4 | `poly_journal` stays in the hygiene set: NOLOGIN, NOBYPASSRLS, owns no table, member of no role, reachable only from `poly_migrator` WITH INHERIT FALSE (C-10, C-85). | Existing C-10 hygiene test still green, unmodified. | Making `poly_journal` own the counter table "for convenience". |
| 0.5 | No login role (`poly_app`, `poly_worker`, `poly_auth`, `poly_operator`, `poly_backup`) holds TRUNCATE, REFERENCES or TRIGGER on any new table. `poly_worker` holds **no** write on the journal tables in this loop (its auto-post INSERT arrives with POLY-64 under its own conditions). `poly_auth` and `poly_operator` hold nothing on them. | pgTAP privilege matrix both ways: the exact grant set per role per table, so a widened grant fails. | `GRANT ALL` to poly_app; `GRANT INSERT` to poly_worker ahead of POLY-64. |
| 0.6 | No foreign key into or out of a journal table has `ON DELETE CASCADE`, `SET NULL`, `SET DEFAULT` or `ON UPDATE CASCADE`. | Catalog: `pg_constraint.confdeltype` and `confupdtype` = `a` (no action) or `r` for every FK touching the new tables. | A cascade from `ledger_account` or `entity` deletes posted lines as a side effect, outside the purge path. |
| 0.7 | Any new fixed bound (amount precision and scale, the `JE-` display width, any timeout) is named in the ruling, and qa adds a case at each edge. | Edge cases per bound. | — |

## 1. Balanced at commit (C-22, G1)

- **Refuses:** at commit, any entry whose lines' Σ `base_amount` ≠ 0, or that has fewer than two lines; **including an entry with zero lines** (so the check must also be queued by the INSERT on `journal_entry`, not only by lines); a line with `base_amount` (or `native_amount`, `fx_rate`) that is NULL, `NaN`, `Infinity` or `-Infinity`.
- **Allows:** an entry inserted, then its lines in several later statements of the same transaction, balanced by commit; two balanced entries in one transaction (a correction).
- **Form:** `CONSTRAINT TRIGGER … DEFERRABLE INITIALLY DEFERRED` on `journal_line` (AFTER INSERT) **and** on `journal_entry` (AFTER INSERT). The sum is over **the entry's** lines only. If built as a definer, owner `poly_journal` with a role-targeted SELECT policy; if invoker, it must fail closed when the caller cannot see a line (fewer visible lines than two refuses). Amount columns are `numeric NOT NULL` with a CHECK refusing NaN and ±Infinity.
- **Roles:** no role is exempt, the owner and the superuser included (the superuser is exempt only by disabling triggers, R-1).
- **SQLSTATE / message:** `23514`, `journal entry <id> is not balanced`; `23514`, `journal entry <id> has fewer than two lines`; non-finite amount: `23514` from the CHECK (assert the constraint name).
- **Stops:** a bug or a hostile client posting money that comes from nowhere; one-sided entries that break the trial balance (G2).
- **Looks right, is not — one mutant each:**
  - not deferrable, or `INITIALLY IMMEDIATE` → the multi-statement positive case fails;
  - trigger on `journal_line` only → an entry with no lines commits;
  - sum per transaction or per entity instead of per entry → two entries, `+10/−5` and `+5/−10`, in one transaction commit (each is unbalanced, together they net to zero). **This case is required.**
  - `count(*) >= 2` omitted → a single zero line commits;
  - no NaN/Infinity CHECK → `'NaN'` lines: assert the refusal comes from the CHECK, not by accident from the sum.
  - `SET CONSTRAINTS ALL IMMEDIATE` after the first line: must refuse at that point (fails closed), and a balanced entry posted under IMMEDIATE in one multi-row INSERT still commits (positive).

## 2. No line added to an entry from another transaction (new; closes a gap in C-21)

- **Refuses:** an INSERT into `journal_line` whose entry was not inserted by the current top-level transaction. Append-only blocks UPDATE and DELETE, but without this rule a manager can add a `+x / −x` pair of lines to a posted entry next week: the entry stays balanced and its content has changed. C-24's late-line trigger (POLY-109) covers the chain case only.
- **Allows:** lines inserted in the entry's own transaction, including after a `SAVEPOINT` / `RELEASE` and after a rolled-back savepoint that did not contain the entry.
- **Form (architect's choice):** e.g. the entry records its creating transaction as `xid8` from `pg_current_xact_id()` set by the BEFORE INSERT trigger (caller value overwritten), and a BEFORE INSERT trigger on `journal_line` compares it with `pg_current_xact_id()`. `xmin` is not acceptable: an entry inserted inside a savepoint carries the subtransaction id.
- **SQLSTATE / message:** `42501`, `journal entry <id> is posted`.
- **Mutant:** the trigger dropped → a second-transaction balanced pair commits. Positive: savepoint case commits.

## 3. Append-only: UPDATE, DELETE, TRUNCATE (C-21), with the purge exception (§4.5)

Tables: `journal_entry`, `journal_line`, `entity_journal_counter` (DELETE and TRUNCATE; its UPDATE is §5), and `ledger_account` if the ruling makes posted-to accounts immutable (architect).

- **Refuses:** every UPDATE of a journal row, by every role (an entry is posted the moment it is inserted; there is no draft state in these tables); every DELETE, except as below; every TRUNCATE, by every role, the owner and the superuser included, and a TRUNCATE reached through `TRUNCATE … CASCADE` on `ledger_account` or `entity`.
- **Allows:** DELETE only when `current_user = 'poly_purge'` **and** `OLD.entity_id = nullif(current_setting('app.purge_entity', true), '')::uuid`. Nothing else: not UPDATE by `poly_purge`, not TRUNCATE by `poly_purge`.
- **Form:** a statement-level `BEFORE UPDATE OR DELETE` trigger (fires even when RLS filters every row away, as `sign_in_record_05_refuse` does) **plus** a row-level `BEFORE UPDATE OR DELETE` trigger that carries the purge test, **plus** a `BEFORE TRUNCATE` statement trigger (`app.refuse_truncate()` is fine). All three are **`ENABLE ALWAYS`**, so `session_replication_role = replica` does not switch them off (the insert-time triggers stay ordinary, so a replica-mode restore keeps stored numbers and actors; see bubble-up B3). The trigger function is **SECURITY INVOKER**. `poly_purge` gets DELETE (no UPDATE) on the tables and `CREATE POLICY … FOR DELETE TO poly_purge USING (entity_id = nullif(current_setting('app.purge_entity', true), '')::uuid)` plus the SELECT policy the DELETE's WHERE needs. `poly_app` has no UPDATE or DELETE grant and no UPDATE or DELETE policy.
- **SQLSTATE / message:** `42501`, `journal rows are append-only`; TRUNCATE `42501`, `TRUNCATE on <table> is not permitted`. A refusal by a missing grant (`42501`, `permission denied for table …`) is a different assertion: the trigger tests must run as a role whose grant would let the statement through (the superuser and `poly_owner`), so they prove the trigger, not the grant.
- **Tests (each red against its mutant; the expected result per role is ruling R1 below):** UPDATE, DELETE, TRUNCATE as superuser, `poly_owner`, `poly_app`, `poly_worker`; superuser under `session_replication_role = replica`; `poly_app` with the GUC set; `poly_purge` (the harness superuser does `SET ROLE poly_purge`; `app.purge_entity` does not exist until C-50) with the GUC = the entity → deletes and leaves 0 rows; GUC = another entity, unset, `''`, and not a uuid → refused; `poly_purge` UPDATE and TRUNCATE → refused; `TRUNCATE ledger_account CASCADE` as superuser → refused.
- **Looks right, is not:**
  - trigger function SECURITY DEFINER → `current_user` inside it is the function owner, so the purge test is always true (owner `poly_purge`) or always false; pin `prosecdef = false` in the catalog;
  - `session_user` or `current_setting('role')` instead of `current_user`;
  - GUC test only, no role test → any role with a DELETE grant and the GUC set deletes;
  - null-unsafe test: `IF NOT (OLD.entity_id = v_guc) THEN RAISE` with the GUC unset evaluates `IF NULL` and does not raise. The unset-GUC case is required;
  - row trigger only → under FORCE RLS with no UPDATE policy the owner's UPDATE touches 0 rows and the row trigger never fires, so the test "passes" without the rule; the statement trigger closes it;
  - TRUNCATE left to "no grant" → the owner and the superuser truncate;
  - triggers left `ENABLE` (origin) → the replica-mode case updates.

## 4. Forced actor (C-23, A-5)

- **Refuses:** an entry with no marker (`42501`, `no user in context`, the message `seat_creator` already uses); in this loop, a marker of any kind other than `session` (`auth`, `signup`, `system:<job>`) → `42501`, `journal entries need a signed-in user`. `rule` and `system` actors arrive with POLY-64 under their own conditions.
- **Allows:** a `session` marker → `actor_kind = 'user'`, `actor_id = app.current_user_id()`, whatever the caller supplied (overwritten; C-23 allows "overwritten or rejected", and overwrite matches the journal number. The ruling names one and the test pins that one).
- **Form:** BEFORE INSERT on `journal_entry`, reading the marker (`app.tx_identity`, `xid = pg_current_xact_id_if_assigned()`), never `app.actor` or any other setting (`app.actor` is settable by every role). `actor_kind`, `actor_id` NOT NULL. Invoker is enough (`poly_app` reads its own marker row).
- **Tests:** caller supplies another user's id and `actor_kind = 'system'` → stored as `user` / the marker's user; no marker → refused; `system:<job>` marker → refused; `app.actor` set to `'system'` by `poly_app` → ignored.
- **Looks right, is not:** `DEFAULT app.current_user_id()` instead of a trigger (a supplied value wins); `coalesce(NEW.actor_id, current_user_id())` (same); reading `app.actor`.

## 5. Gapless journal number and the counter (A-23, C-24 counter items)

- **Refuses:** a caller-chosen `journal_number` (overwritten, never honoured); any INSERT or UPDATE of `entity_journal_counter` by a login role (no grant: `42501` permission denied); a counter row created by anything but the AFTER INSERT trigger on `entity`; a change of `last_number` other than `+1`, or of `entity_id`, on the counter (BEFORE UPDATE trigger on the counter, `42501`, `journal counter moves by one`); an entry for an entity with no counter row (`P0002`, `no journal counter for entity <id>`); a direct call of either trigger function (Postgres `0A000`, `trigger functions can only be called as triggers`).
- **Refuses before touching the counter:** an entry from a caller without manager on `NEW.entity_id`. RLS WITH CHECK runs *after* BEFORE triggers, so without this a non-member's INSERT naming another entity's id first locks (or waits on) that entity's counter: a cross-tenant timing oracle and a way to stall its postings. `42501`, the same message as the RLS refusal the test sees for the non-member, so the two paths cannot be told apart. Test: a non-member's INSERT does not wait while a member holds the counter (statement returns before `lock_timeout`).
- **Allows:** `0, 1, 2, …` per entity with no gap after: a committed posting, a rolled-back posting, a posting rolled back by the deferred balance check, and a posting inside a rolled-back savepoint; two concurrent posters to one entity at READ COMMITTED: the second waits, then gets the next number, no `23505`; two entities never wait on each other; a correction takes two numbers in one transaction.
- **Form:** the numbering function is a definer owned by `poly_journal`, `UPDATE app.entity_journal_counter SET last_number = last_number + 1 WHERE entity_id = NEW.entity_id RETURNING last_number`, setting `NEW.journal_number`. `UNIQUE (entity_id, journal_number)`. `poly_journal` policies on the counter are role-targeted: INSERT `WITH CHECK (last_number = 0)`, UPDATE of `last_number` only (column grant), SELECT. In this loop the counter carries `entity_id` and `last_number` only; POLY-109 adds the head columns and extends the INSERT check to the seed. Backfill and writers: ruling R3.
- **Entity order:** `packages/ledger` takes counters in `entity_id` order when one transaction posts to several entities. This is a liveness property, not a security one: out of order, Postgres detects the deadlock (`40P01`) and aborts one side, so no integrity is lost. Test: two transactions posting to {A, B} in opposite caller order through `packages/ledger` both commit (mutant: the sort removed → `40P01`, made deterministic with an advisory-lock barrier). Under REPEATABLE READ or SERIALIZABLE the second poster gets `40001` and leaves no gap; posting runs at READ COMMITTED, and a test pins that `40001` leaves no gap.
- **Catalog:** each `poly_journal` function is attached as a trigger only to its intended table (`pg_trigger.tgfoid` → `tgrelid`), so a definer cannot be re-attached to another table to borrow its grants (the migration owner could do it; this pin makes it a visible test failure).
- **Looks right, is not:** a sequence (a rolled-back posting burns a number); `max(journal_number) + 1` (concurrent duplicates); `SELECT` then `UPDATE` without the row lock; `IF NEW.journal_number IS NULL THEN …` (caller value kept); counter INSERT granted to `poly_app` "for new entities"; the definer owned by `poly_owner`; the manager pre-check placed after the counter UPDATE.

## 6. Same-entity composite keys (G2)

- **Refuses:** a line whose `account_id` belongs to another entity; a line whose `entity_id` differs from its entry's `entity_id`; `reverses_entry_id` / `replaces_entry_id` naming an entry of another entity. All `23503` (assert the constraint name).
- **Form:** `ledger_account UNIQUE (entity_id, id)`, `journal_entry UNIQUE (entity_id, id)`; on `journal_line`, FK `(entity_id, account_id)` → `ledger_account (entity_id, id)` **and** FK `(entity_id, entry_id)` → `journal_entry (entity_id, id)`; the same pattern for the two entry self-references. Every FK column NOT NULL (or `MATCH FULL` for the nullable self-references).
- **Why the second FK:** `entity_id` is denormalised onto the line and RLS on the line reads it. With only the account FK, a manager of A and B can attach a B-labelled line on a B account to an A entry: A's balance check sums it, A's viewers never see it, B's books show half an entry.
- **Looks right, is not:** FK on `account_id` alone; FK on `entry_id` alone; a nullable column in a composite FK under `MATCH SIMPLE` (NULL skips the check). One test per FK.

## 7. correctEntry() (C-21, G6)

- **Refuses:** a correction whose replacement is unbalanced, cross-entity, or by a non-manager: **nothing** commits, neither reversal nor replacement, and no number is consumed; a second reversal of the same original (`UNIQUE (reverses_entry_id)` → `23505`), including two concurrent corrections; a reversal whose lines are not the exact mirror of the original's (same accounts, currencies and lines, amounts negated) → `23514`, `journal entry <id> does not mirror <original>`.
- **Allows:** reversal then replacement in one transaction, numbers `n` and `n+1`; `reverseEntry()` with an empty replacement (internal); correcting a replacement.
- **Form:** runs as the caller (TypeScript in `packages/ledger` on the caller's transaction, or a SQL function that is **SECURITY INVOKER**). A definer here would bypass G6 and RLS. `posting_date_allowed(entity, date)` is invoker, `search_path = ''`, returns true, and is called by the BEFORE INSERT path on `journal_entry`, refusing on false with `23514`, `posting date not allowed`. Test: the function replaced in the test by one that returns false → the INSERT is refused (mutant: the call removed).
- **Looks right, is not:** reversal and replacement in two transactions (a crash leaves the original reversed with no replacement); the mirror checked only in TypeScript; `correctEntry` as a definer.

## 8. RLS on the new tables (C-13, C-17, matrix)

| Table | poly_app | poly_worker | poly_journal | poly_purge |
|---|---|---|---|---|
| journal_entry, journal_line | SELECT `has_role(entity_id,'viewer')`; INSERT `WITH CHECK has_role(entity_id,'manager')` | SELECT viewer (for the later verifier); no write this loop | SELECT (if the balance check is a definer) | DELETE + SELECT, GUC-scoped |
| entity_journal_counter | SELECT viewer | SELECT viewer | SELECT, INSERT (seed only), UPDATE (named columns) | DELETE + SELECT, GUC-scoped |
| ledger_account | per the architect's ruling and the matrix rows; INSERT manager+ | SELECT viewer | — | DELETE + SELECT, GUC-scoped |

- No policy on these tables applies to PUBLIC; no `poly_app` / `poly_worker` policy is constant-true (C-13 probe, unmodified).
- **Tests:** cross-tenant per table (C-17): a manager of A cannot SELECT B's entries, lines or counter, and cannot INSERT an entry or line labelled B; a viewer of A cannot INSERT; the permission-matrix row `post-split-group-correct` is probed by `matrix.test.ts` (it is `probe: null` today: give it a probe).
- **Looks right, is not:** a line policy that checks the entry's entity by subquery while the composite FK is missing; INSERT policy `viewer`; a SELECT policy on the counter for `poly_app` that is `true`.

## Rulings on the inventory (inventory.md @ d2948aef)

**R1. Refusal, not zero rows; no permissive policy is added (inventory contradiction 3).** The rule is a refusal with a SQLSTATE. It comes from the **statement-level** BEFORE UPDATE OR DELETE trigger of §3, which fires before the scan and regardless of how many rows RLS admits, so no permissive UPDATE or DELETE policy is needed and none is added: a policy that admits `poly_app` would mean granting `poly_app` UPDATE or DELETE, a wider surface guarded by one trigger instead of three layers (grant, policy, trigger). A silent zero-rows result is never an accepted outcome for any role. Expected result per role, the same for UPDATE and DELETE on `journal_entry`, `journal_line` and the counter:

| Role | Result | Which layer refuses |
|---|---|---|
| `poly_app`, `poly_worker` (GUC set or not) | `42501`, `permission denied for table <t>` | grant |
| `poly_owner` (owner, FORCE RLS, no policy) | `42501`, `journal rows are append-only` | statement trigger |
| superuser; superuser under `session_replication_role = replica` | `42501`, `journal rows are append-only` | statement trigger (ENABLE ALWAYS) |
| `poly_purge`, UPDATE | `42501`, `permission denied for table <t>` | grant |
| `poly_purge`, DELETE, GUC unset, `''` or not a uuid | `42501`, `journal rows are append-only` | statement trigger |
| `poly_purge`, DELETE, GUC = A | A's rows deleted; B's untouched (count both) | policy filters B |
| `poly_purge`, DELETE, GUC = A, with a test-only extra policy `TO poly_purge USING (true)` added and rolled back inside the test, deleting a B row | `42501`, `journal rows are append-only` | row trigger |

The last row exists so the row trigger's entity test is proven on its own, not hidden behind the policy. The TRUNCATE rows are as §3 (grant for login roles, the trigger for the owner, the superuser and `poly_purge`). Mutant for the statement trigger: drop it and the `poly_owner` row returns zero rows with no error.

**R2. The purge exception in this loop; the rest goes to POLY-114 (contradiction 2).** This loop builds and proves: the trigger branch (both levels) per R1; `poly_purge`'s grants on the new tables are exactly DELETE and SELECT, under GUC-scoped policies `TO poly_purge`; no login role is a member of `poly_purge` (`pg_has_role(<login role>, 'poly_purge', 'MEMBER')` false for each); a `SET ROLE poly_purge` delete of entity A in dependency order (lines, entries, counter) leaves zero rows for A in each table and every B row intact, with no FK refusal. POLY-114 owns `app.purge_entity`, its eight guards, re-authentication, the export check, the `entity.purged` event and the in-function zero-rows assertion, and it re-runs this loop's purge tests through the function. POLY-114 adds the journal tables to its purgeable list; I will put this in the SECURITY C-50 text when you release the doc edit.

**R3. Backfill and counter writers (contradiction 6).** A backfill in the migration is required for every entity with `purged_at IS NULL`, run under `SET ROLE poly_journal` through its INSERT policy (so it obeys `last_number = 0`), then back to `poly_owner`. A tombstoned entity gets **no** counter row: the purge deletes the counter with the entity, so "no counter" is the tombstone's correct state, and a posting to it then fails closed with `P0002` even if a membership bug let it through RLS. Migration test: exactly one counter row, at 0, per live entity; none per tombstone. Who may ever write a counter row: INSERT, only `poly_journal` (the entity AFTER INSERT trigger and this backfill); UPDATE of `last_number` by +1, only `poly_journal` (the numbering trigger and the R4 lock helper's lock); DELETE, only `poly_purge` under the GUC; no role holds TRUNCATE, and the trigger refuses it for the owner and the superuser.

**R4. The lock-order helper (inventory item 7).** `app.lock_counters(uuid[])` is acceptable as a `poly_journal` definer with EXECUTE `poly_app`, under these conditions: it checks `app.has_role(e, 'manager')` for **every** entity before locking any and refuses the whole call otherwise (`42501`, the same message as the numbering pre-check, §5), so it cannot lock or probe another tenant's counter; it de-duplicates and locks `ORDER BY entity_id FOR UPDATE`; it returns `void`; it refuses an array longer than a named bound (`22023`, `too many entities`; qa tests the bound and bound + 1) and an empty or NULL array; `search_path = ''`, on the allowlist. Tests: a non-member's call is refused and does not wait on a held counter; the two-transaction crossing test of §5 commits both.

**R5. Corrections (inventory item 9).** A second correction of the same original is refused by `UNIQUE (reverses_entry_id)` (`23505`), concurrent attempts included. An entry that is itself a reversal cannot be corrected or reversed (`23514`, `a reversal cannot be corrected`): re-reversing restores the original through a path the UI never shows. Correcting a replacement is allowed.

**R6. Non-user actor kinds (inventory item 5).** As §4: in this loop only a `session` marker posts; every other kind and no marker are refused, overwrite for the supplied values. POLY-64 opens `rule` under its own conditions.

**R7. `fast-check` (inventory item 10).** Approved as a **devDependency only** of the package that holds the property test, exact version pinned, lockfile integrity hash committed; it must not appear in any runtime dependency list or in a built bundle. Its one transitive dependency (`pure-rand`) is pinned by the lockfile the same way. The test seeds are logged so a failing run reproduces.

**R8. Counter columns (contradiction 5).** Confirmed: `last_number` only this loop (see §5). No other contradiction in the list is a security question.

## Bubble-up for the lead

- **B1.** §2 (no line on an entry from another transaction) is not written in ARCH or SECURITY today; without it, append-only does not make a posted entry unchangeable. I hold it as a condition of this loop. If the architect places it in POLY-109 instead, that is a crossing for you to name.
- **B2.** §5's manager pre-check before the counter lock is also new: it follows from RLS running after BEFORE triggers.
- **B3.** `ENABLE ALWAYS` on the append-only triggers is new. It changes nothing for a normal `pg_restore` (restore inserts, and `--disable-triggers` still disables ALWAYS triggers), but devops should confirm the INFRA restore drill does not rely on `session_replication_role` to UPDATE or DELETE journal rows.
- **B4.** Open for the architect: whether a line with `base_amount = 0` is allowed (two zero lines balance trivially). Not a security condition; I raise it so the ruling names it.
