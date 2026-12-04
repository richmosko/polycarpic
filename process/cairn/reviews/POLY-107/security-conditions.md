# POLY-107 — security conditions (seceng)

Aligned to the form named in the POLY-107 issue comment @ c58ef664 (crossings X1–X7); where this file and arch-ruling.md differ on a point that comment did not name, this file's SQLSTATEs and messages hold (arch-ruling §6).

Scope: the database rules POLY-107 creates. Sources: SECURITY C-10, C-13, C-15, C-17, C-21, C-22, C-23, C-24 (counter items only; the chain itself is POLY-109), §4.5 (purge shape), A-5, A-23; ARCH §3.2, §3.3. Where a point is the architect's to rule (names, column types), this file states the security requirement and leaves the form open. Every refusal test asserts the SQLSTATE **and** the message below; every rule has a positive case; every rule that is green on first run is shown red against the mutant named for it.

Names: the GL table is `public.ledger_account`; the counter is `public.entity_journal_counter`. "Marker" is the `app.tx_identity` row of the current transaction.

## 0. Conditions that apply to every new object

| # | Condition | Test | Mutant it must catch |
|---|---|---|---|
| 0.1 | Every new table is owned by `poly_owner`, has ENABLE **and** FORCE RLS in the migration that creates its policies, and `REVOKE ALL … FROM PUBLIC`. | C-13 probe (already catalog-derived) covers the new tables with no new exemption. | FORCE omitted: the owner, hence any owner-run definer, reads and writes unfiltered. |
| 0.2 | Every new function has `SET search_path = ''`, fully qualified names (`pg_catalog.`, `app.`, `public.`), and `REVOKE EXECUTE … FROM PUBLIC`. | Catalog: `proconfig` contains `search_path=""` for each new function; `has_function_privilege('public', …)` false. | A definer with an open search_path: an object planted earlier on the path runs with the owner's rights. |
| 0.3 | Every SECURITY DEFINER function is owned by `poly_journal` (the entry stamp trigger, counter creation; the balance and mirror checks if built as definers), is on `packages/db/sql/definers.json` with its exact EXECUTE list (`[]` for trigger functions), and `poly_journal` gets `CREATE` on `app` only for the file that creates them (revoked before the file ends). | The existing definer allowlist test; `has_schema_privilege('poly_journal','app','CREATE')` false after migrate. | A definer owned by `poly_owner` (runs as the table owner); a definer missing from the allowlist. |
| 0.4 | `poly_journal` stays in the hygiene set: NOLOGIN, NOBYPASSRLS, owns no table, member of no role, reachable only from `poly_migrator` WITH INHERIT FALSE (C-10, C-85). | Existing C-10 hygiene test still green, unmodified. | Making `poly_journal` own the counter table "for convenience". |
| 0.5 | No login role (`poly_app`, `poly_worker`, `poly_auth`, `poly_operator`, `poly_backup`) holds TRUNCATE, REFERENCES or TRIGGER on any new table. `poly_worker` holds **nothing** on the journal tables or the counter in this loop (X6: its SELECT arrives with POLY-109's verifier, its INSERT with POLY-64, each under its own conditions). `poly_app` keeps exactly its ten app functions: nothing in this loop grants it EXECUTE. `poly_auth` and `poly_operator` hold nothing on them. | pgTAP privilege matrix both ways: the exact grant set per role per table, so a widened grant fails. | `GRANT ALL` to poly_app; any grant to poly_worker ahead of POLY-109 / POLY-64. |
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
- **Allows (X1):** DELETE only when `current_user = 'poly_purge'` **and** `OLD.entity_id`'s entity row is tombstoned, tested positively: `EXISTS (SELECT 1 FROM public.entity e WHERE e.id = OLD.entity_id AND e.purged_at IS NOT NULL)`. No setting is read. Nothing else: not UPDATE by `poly_purge`, not TRUNCATE by `poly_purge`, not DELETE of a live entity's rows.
- **Form:** a statement-level `BEFORE UPDATE OR DELETE` trigger (fires even when RLS filters every row away, as `sign_in_record_05_refuse` does) **plus** a row-level `BEFORE UPDATE OR DELETE` trigger that carries the purge test, **plus** a `BEFORE TRUNCATE` statement trigger (`app.refuse_truncate()` is fine). All three are **`ENABLE ALWAYS`**, so `session_replication_role = replica` does not switch them off (the insert-time triggers stay ordinary, so a replica-mode restore keeps stored numbers and actors; see bubble-up B3). The trigger function is **SECURITY INVOKER**. `poly_purge` gets SELECT and DELETE (no UPDATE) on the journal tables, the counter and `ledger_account` under policies `TO poly_purge USING (true)`, so the row trigger is the guard that keeps live entities' rows. To read the tombstone, `poly_purge` gets `SELECT (id, purged_at)` on `public.entity` under a policy `TO poly_purge USING (purged_at IS NOT NULL)`: it sees tombstones only, so a live entity is invisible to it and the positive `EXISTS` fails closed. `poly_app` has no UPDATE or DELETE grant and no UPDATE or DELETE policy.
- **SQLSTATE / message:** `42501`, `journal rows are append-only`; TRUNCATE `42501`, `TRUNCATE on <table> is not permitted`. A refusal by a missing grant (`42501`, `permission denied for table …`) is a different assertion: the trigger tests must run as a role whose grant would let the statement through (the superuser and `poly_owner`), so they prove the trigger, not the grant.
- **Tests (each red against its mutant; the expected result per role is ruling R1 below):** UPDATE, DELETE, TRUNCATE as superuser, `poly_owner`, `poly_app`, `poly_worker`; superuser under `session_replication_role = replica`; `poly_purge` (the harness superuser does `SET ROLE poly_purge`; `app.purge_entity` does not exist until POLY-114) deleting a tombstoned entity's rows → deletes them, and a live entity's rows → refused; `poly_purge` UPDATE and TRUNCATE → refused; `TRUNCATE ledger_account CASCADE` as superuser → refused.
- **Looks right, is not:**
  - trigger function SECURITY DEFINER → `current_user` inside it is the function owner, so the purge test is always true (owner `poly_purge`) or always false; pin `prosecdef = false` in the catalog;
  - `session_user` or `current_setting('role')` instead of `current_user`;
  - tombstone test only, no role test → the owner or the superuser deletes a tombstoned entity's rows outside the purge;
  - tombstone tested negatively (`NOT EXISTS (… purged_at IS NULL)`) → an entity row `poly_purge` cannot see counts as tombstoned, and a live entity's rows go. The positive form and the live-entity case are required;
  - `poly_purge`'s entity policy `USING (true)` → the negative-form mutant is no longer caught by visibility; pin the policy qual;
  - row trigger only → under FORCE RLS with no UPDATE policy the owner's UPDATE touches 0 rows and the row trigger never fires, so the test "passes" without the rule; the statement trigger closes it;
  - TRUNCATE left to "no grant" → the owner and the superuser truncate;
  - triggers left `ENABLE` (origin) → the replica-mode case updates.

## 4. Forced actor (C-23, A-5)

- **Refuses:** an entry with no marker (`42501`, `no user in context`, the message `seat_creator` already uses); in this loop, a marker of any kind other than `session` (`auth`, `signup`, `system:<job>`) → `42501`, `journal entries need a signed-in user`. `rule` and `system` actors arrive with POLY-64 under their own conditions.
- **Allows:** a `session` marker → `actor_kind = 'user'`, `actor_id = app.current_user_id()`, whatever the caller supplied: refused by the missing column grant for `poly_app`, overwritten for a role that holds the columns (owner, superuser); both cases are tested, as for the journal number.
- **Form:** step 1 of the `poly_journal` definer stamp trigger (BEFORE INSERT on `journal_entry`), reading the marker (`app.tx_identity`, `xid = pg_current_xact_id_if_assigned()`), never `app.actor` or any other setting (`app.actor` is settable by every role). `actor_kind`, `actor_id` NOT NULL.
- **Tests:** caller supplies another user's id and `actor_kind = 'system'` → stored as `user` / the marker's user; no marker → refused; `system:<job>` marker → refused; `app.actor` set to `'system'` by `poly_app` → ignored.
- **Looks right, is not:** `DEFAULT app.current_user_id()` instead of a trigger (a supplied value wins); `coalesce(NEW.actor_id, current_user_id())` (same); reading `app.actor`.

## 5. Gapless journal number and the counter (A-23, C-24 counter items)

- **Refuses:** a caller-chosen `journal_number` (`poly_app`: no column grant, `42501` permission denied; a role holding the column: overwritten, never honoured); any INSERT or UPDATE of `entity_journal_counter` by a login role (no grant: `42501` permission denied); a counter row created by anything but the AFTER INSERT trigger on `entity`; a change of `last_number` other than `+1`, or of `entity_id`, on the counter (BEFORE UPDATE trigger on the counter, `42501`, `journal counter moves by one`); an entry for an entity with no counter row (`P0002`, `no journal counter for entity <id>`); a direct call of either trigger function (Postgres `0A000`, `trigger functions can only be called as triggers`).
- **Refuses before touching the counter:** in the stamp trigger's order (marker, then manager, then `posting_date_allowed`, then the counter), an entry from a caller without manager on `NEW.entity_id`. RLS WITH CHECK runs *after* BEFORE triggers, so without this a non-member's INSERT naming another entity's id first locks (or waits on) that entity's counter: a cross-tenant timing oracle and a way to stall its postings. `42501`, `new row violates row-level security policy for table "journal_entry"` (the RLS refusal's own text, so the two paths cannot be told apart). Test: a non-member's INSERT does not wait while a member holds the counter (statement returns before `lock_timeout`).
- **Allows:** `0, 1, 2, …` per entity with no gap after: a committed posting, a rolled-back posting, a posting rolled back by the deferred balance check, and a posting inside a rolled-back savepoint; two concurrent posters to one entity at READ COMMITTED: the second waits, then gets the next number, no `23505`; two entities never wait on each other; a correction takes two numbers in one transaction.
- **Form:** the stamp trigger is a definer owned by `poly_journal`, `UPDATE public.entity_journal_counter SET last_number = last_number + 1 WHERE entity_id = NEW.entity_id RETURNING last_number`, setting `NEW.journal_number`. `UNIQUE (entity_id, journal_number)`. `poly_journal` policies on the counter are role-targeted: INSERT `WITH CHECK (last_number = 0)`, UPDATE of `last_number` only (column grant), SELECT. In this loop the counter carries `entity_id` and `last_number` only; POLY-109 adds the head columns and extends the INSERT check to the seed. Backfill and writers: ruling R3.
- **Entity order (X4):** no lock helper. `postEntries` inserts in ascending `entity_id` order and the stamp trigger takes each counter lock at that entity's first insert, after that entity's manager check. This is a liveness property, not a security one: out of order, Postgres detects the deadlock (`40P01`) and aborts one side, so no integrity is lost. Tests: two transactions posting to {A, B} in opposite caller order through `packages/ledger` both commit (mutant: the sort removed → `40P01`, made deterministic with an advisory-lock barrier); a caller who manages A but not B is refused at B, and B's counter is not locked (a member's B posting in a second session does not wait). Under REPEATABLE READ or SERIALIZABLE the second poster gets `40001` and leaves no gap; posting runs at READ COMMITTED, and a test pins that `40001` leaves no gap.
- **Catalog:** each `poly_journal` function is attached as a trigger only to its intended table (`pg_trigger.tgfoid` → `tgrelid`), so a definer cannot be re-attached to another table to borrow its grants (the migration owner could do it; this pin makes it a visible test failure).
- **Looks right, is not:** a sequence (a rolled-back posting burns a number); `max(journal_number) + 1` (concurrent duplicates); `SELECT` then `UPDATE` without the row lock; `IF NEW.journal_number IS NULL THEN …` (caller value kept); counter INSERT granted to `poly_app` "for new entities"; the definer owned by `poly_owner`; the manager pre-check placed after the counter UPDATE.

## 6. Same-entity composite keys (G2)

- **Refuses:** a line whose `account_id` belongs to another entity; a line whose `entity_id` differs from its entry's `entity_id`; `reverses_entry_id` / `replaces_entry_id` naming an entry of another entity. All `23503` (assert the constraint name).
- **Form:** `ledger_account UNIQUE (entity_id, id)`, `journal_entry UNIQUE (entity_id, id)`; on `journal_line`, FK `(entity_id, account_id)` → `ledger_account (entity_id, id)` **and** FK `(entity_id, entry_id)` → `journal_entry (entity_id, id)`; the same pattern for the two entry self-references. Every FK column NOT NULL, except the optional link in `(entity_id, parent_id)`, `(entity_id, reverses_entry_id)` and `(entity_id, replaces_entry_id)`: those three are `MATCH SIMPLE` with `entity_id NOT NULL` (arch-ruling @ af5c9195, confirmed). `MATCH FULL` would refuse every parentless account and every ordinary entry. Under `MATCH SIMPLE` the pair is checked in full exactly when the link is set, because `entity_id` is never null. Guard: arch §5 13(c), a catalog pin of `confmatchtype = 's'` plus `attnotnull` on `entity_id`, and a cross-entity link refused with `23503`.
- **Why the second FK:** `entity_id` is denormalised onto the line and RLS on the line reads it. With only the account FK, a manager of A and B can attach a B-labelled line on a B account to an A entry: A's balance check sums it, A's viewers never see it, B's books show half an entry.
- **Looks right, is not:** FK on `account_id` alone; FK on `entry_id` alone; `entity_id` nullable in a `MATCH SIMPLE` composite FK (a NULL entity_id skips the whole check). One test per FK.

## 7. correctEntry() (C-21, G6)

- **Refuses:** a correction whose replacement is unbalanced, cross-entity, or by a non-manager: **nothing** commits, neither reversal nor replacement, and no number is consumed; a second reversal of the same original (`UNIQUE (reverses_entry_id)` → `23505`), including two concurrent corrections; a reversal whose lines are not the exact mirror of the original's (same accounts, currencies and lines, amounts negated) → `23514`, `journal entry <id> does not mirror <original>`.
- **Allows:** reversal then replacement in one transaction, numbers `n` and `n+1`; `reverseEntry()` with an empty replacement (internal); correcting a replacement.
- **Form:** runs as the caller (TypeScript in `packages/ledger` on the caller's transaction, or a SQL function that is **SECURITY INVOKER**). A definer here would bypass G6 and RLS. `app.posting_date_allowed(entity, date)` (X3) has `search_path = ''`, returns true, EXECUTE `poly_journal` only, and is called by step 3 of the stamp trigger, refusing on false with `23514`, `posting date not allowed`. Test: the function replaced in the test by one that returns false → the INSERT is refused (mutant: the call removed).
- **Mirror check (X2):** a `DEFERRABLE INITIALLY DEFERRED` constraint trigger queued by the reversal's insert compares, at commit, the reversal's lines with the original's: same count, and line for line the same account, currency and line number with every amount negated. A reversal of a reversal is refused at insert (R5). Tests: a reversal with one amount changed, one line dropped, one line added, or one account swapped → `23514` with the message above; the exact mirror commits (positive).
- **Looks right, is not:** reversal and replacement in two transactions (a crash leaves the original reversed with no replacement); the mirror checked only in TypeScript; the mirror check not deferred (the reversal's lines do not exist when its entry row is inserted, so an immediate check refuses every correction, or is written to pass on zero lines); `correctEntry` as a definer.

## 8. RLS on the new tables (C-13, C-17, matrix)

| Table | poly_app | poly_worker | poly_journal | poly_purge |
|---|---|---|---|---|
| journal_entry, journal_line | SELECT `has_role(entity_id,'viewer')`; INSERT `WITH CHECK has_role(entity_id,'manager')` | nothing | SELECT `USING (true)` | SELECT, DELETE `USING (true)`; the row trigger admits tombstoned entities only |
| entity_journal_counter | SELECT viewer | nothing | SELECT, INSERT `WITH CHECK (last_number = 0)`, UPDATE (`last_number`) | SELECT, DELETE, as above |
| ledger_account | per arch-ruling §3.1; INSERT manager+ | nothing | — | SELECT, DELETE, as above |
| entity (existing) | unchanged | unchanged | unchanged | new: `SELECT (id, purged_at)`, `USING (purged_at IS NOT NULL)` |

- No policy on these tables applies to PUBLIC; no `poly_app` / `poly_worker` policy is constant-true (C-13 probe, unmodified).
- **Tests:** cross-tenant per table (C-17): a manager of A cannot SELECT B's entries, lines or counter, and cannot INSERT an entry or line labelled B; a viewer of A cannot INSERT; the permission-matrix row `post-split-group-correct` goes active with a probe, and the counter gets its own row (R9).
- **Looks right, is not:** a line policy that checks the entry's entity by subquery while the composite FK is missing; INSERT policy `viewer`; a SELECT policy on the counter for `poly_app` that is `true`.

## Rulings on the inventory (inventory.md @ d2948aef)

**R1. Refusal, not zero rows; no permissive policy is added (inventory contradiction 3).** The rule is a refusal with a SQLSTATE. It comes from the **statement-level** BEFORE UPDATE OR DELETE trigger of §3, which fires before the scan and regardless of how many rows RLS admits, so no permissive UPDATE or DELETE policy is needed and none is added: a policy that admits `poly_app` would mean granting `poly_app` UPDATE or DELETE, a wider surface guarded by one trigger instead of three layers (grant, policy, trigger). A silent zero-rows result is never an accepted outcome for any role. Expected result per role, the same for UPDATE and DELETE on `journal_entry`, `journal_line` and the counter (the counter's UPDATE, which `poly_journal` alone may make, is ruled in full in R13):

| Role | Result | Which layer refuses |
|---|---|---|
| `poly_app`, `poly_worker` | `42501`, `permission denied for table <t>` | grant |
| `poly_owner` (owner, FORCE RLS, no policy) | `42501`, `journal rows are append-only` | statement trigger |
| superuser; superuser under `session_replication_role = replica` | `42501`, `journal rows are append-only` | statement trigger (ENABLE ALWAYS) |
| `poly_purge`, UPDATE | `42501`, `permission denied for table <t>` | grant |
| `poly_purge`, DELETE of tombstoned entity A's rows | A's rows deleted, zero remain; live entity B's rows untouched (count both) | — |
| `poly_purge`, DELETE naming live entity B's rows | `42501`, `journal rows are append-only` | row trigger (the DELETE policy is `USING (true)`) |

The last row proves the row trigger directly, since no policy stands in front of it for `poly_purge`. The TRUNCATE rows are as §3 (the grant for login roles and `poly_purge`, which holds no TRUNCATE; the trigger for the owner and the superuser). Mutant for the statement trigger: drop it and the `poly_owner` row returns zero rows with no error.

**R2. The purge exception in this loop; the rest goes to POLY-114 (contradiction 2).** This loop builds and proves: the trigger branch (both levels) per R1; `poly_purge`'s grants on the new tables are exactly DELETE and SELECT, and on `entity` exactly `SELECT (id, purged_at)` under the tombstone-only policy; no login role is a member of `poly_purge` (`pg_has_role(<login role>, 'poly_purge', 'MEMBER')` false for each); a `SET ROLE poly_purge` delete of tombstoned entity A in dependency order (lines, entries, counter, accounts) leaves zero rows for A in each table and every row of live entity B intact, with no FK refusal (the test tombstones A as the superuser). POLY-114 owns `app.purge_entity`, its eight guards, re-authentication, the export check, the `entity.purged` event and the in-function zero-rows assertion, and it re-runs this loop's purge tests through the function. POLY-114 carries two conditions from X1: its tombstone UPDATE on `entity` is one-way (a trigger refuses any change to `purged_at` once set, NULL included), and the function tombstones before its first delete, in the same transaction. POLY-114 adds the journal tables to its purgeable list; I will put this in the SECURITY C-50 text when you release the doc edit.

**R3. Backfill and counter writers (contradiction 6).** A backfill in the migration is required for every entity with `purged_at IS NULL`, run under `SET ROLE poly_journal` through its INSERT policy (so it obeys `last_number = 0`), then back to `poly_owner`. A tombstoned entity gets **no** counter row: the purge deletes the counter with the entity, so "no counter" is the tombstone's correct state, and a posting to it then fails closed with `P0002` even if a membership bug let it through RLS. Migration test: exactly one counter row, at 0, per live entity; none per tombstone. Who may ever write a counter row: INSERT, only `poly_journal` (the entity AFTER INSERT trigger and this backfill); UPDATE of `last_number` by +1, only `poly_journal` (the stamp trigger); DELETE, only `poly_purge`, for a tombstoned entity; no role holds TRUNCATE, and the trigger refuses it for the owner and the superuser.

**R4. Lock order (X4).** No helper is built; §5 "Entity order" holds.

**R5. Corrections (inventory item 9).** A second correction of the same original is refused by `UNIQUE (reverses_entry_id)` (`23505`), concurrent attempts included. An entry that is itself a reversal cannot be corrected or reversed (`23514`, `a reversal cannot be corrected`): re-reversing restores the original through a path the UI never shows. Correcting a replacement is allowed.

**R6. Non-user actor kinds (inventory item 5).** As §4: in this loop only a `session` marker posts (X5; the kinds are `signup`, `auth`, `session`, `system:<job>` since 0017); every other kind and no marker are refused, overwrite for the supplied values. POLY-64 opens `rule` under its own conditions.

**R7. `fast-check` (inventory item 10).** Approved as a **devDependency only** of the package that holds the property test, exact version pinned, lockfile integrity hash committed; it must not appear in any runtime dependency list or in a built bundle. Its one transitive dependency (`pure-rand`) is pinned by the lockfile the same way. The test seeds are logged so a failing run reproduces.

**R7 check of e0ce9208 (fast-check 4.11.0, root devDependency): passed.** Run in the seceng worktree at 5f56e97c; no container.
- **Integrity matches the registry.** `pnpm view fast-check@4.11.0 dist.integrity` → `sha512-V4Uc238rhQOdQlc+Gz7JG6SGBtrWnWL8d/6RyiBeCMcNKMhF6DZ0KkAVHJSyNV5r4lA0PmIpZ6iRpTVoz4qjoA==`, equal to the lockfile's `fast-check@4.11.0` resolution. `pnpm view pure-rand@8.4.2 dist.integrity` → `sha512-vvuOGgcuPJAirlHvuQw1TrOiw7ptaIXXmIbNuiNOY6lNGJJH49PQ1Kj4nd783nPdQhQdicgOjVI2yI/9BD6/Ng==`, equal to the lockfile's `pure-rand@8.4.2` resolution.
- **Frozen install accepts it and changes nothing.** `pnpm install --frozen-lockfile` → `Done in 830ms using pnpm v12.18.0`, exit 0. A second run printed `✓ Lockfile passes supply-chain policies (verified 1m ago)` and `Lockfile is up to date, resolution step is skipped`. `git status --short` afterwards was empty, and `node_modules/.pnpm` holds `fast-check@4.11.0` and `pure-rand@8.4.2`.
- **Nothing else moved.** `git diff --stat origin/main...HEAD -- pnpm-lock.yaml package.json` → `2 files changed, 17 insertions(+)`, with 0 removed lines in the lockfile. The 16 added lockfile lines are the importer entry (`specifier: 4.11.0`, `version: 4.11.0`), the two `packages:` resolution blocks and the two `snapshots:` blocks (`fast-check@4.11.0` → `pure-rand: 8.4.2`). `package.json` gains only `"fast-check": "4.11.0"`. pure-rand 8.4.2 satisfies fast-check's declared `"pure-rand": "^8.0.0"`.
- **Publish dates and maintainers.** `pnpm view fast-check time` → `"4.11.0": "2026-11-21T22:44:30.307Z"`; `pnpm view pure-rand time` → `"8.4.2": "2026-07-10T07:55:10.896Z"`. The only maintainer of each is `ndubien` (the fast-check author), the same account for both. Neither is a release from the last few days.
- **No install script.** Neither version's `scripts` has `preinstall`, `install`, `postinstall` or `prepare`; both list only build, test, bench and format scripts, which pnpm never runs for a dependency.
- **The three moderate advisories are on main and not new.** `pnpm audit` → `3 vulnerabilities found`, `Severity: 3 moderate`:
  - esbuild `<=0.24.2` (dev-server request read), path `packages__db>drizzle-kit>@esbuild-kit/esm-loader>@esbuild-kit/core-utils>esbuild`;
  - minimatch `>=7.0.0 <11.0.1` (globparts denial of service), and minimatch `>=7.4.0 <=11.0.7` (`escape()` output), both by the path `.>typescript-eslint>@typescript-eslint/utils>@typescript-eslint/typescript-estree>minimatch`.

  None runs through fast-check or pure-rand, and the lockfile diff only adds lines, so all three are on main. All three are dev-tool paths. The esbuild path is the one POLY-86 keeps out of the production graph and image (`infra/ci/image.sh` checks for `@esbuild-kit`), and esbuild's build script is declined (DECISIONS: `allowBuilds: { esbuild: false }`). CI's gate is `pnpm audit --audit-level high`, so moderates do not fail it. No record names the two minimatch advisories; they are lint-time only, and I leave them to devops' next dependency sweep rather than this loop.

**R8. Counter columns (contradiction 5).** Confirmed: `last_number` only this loop (see §5). No other contradiction in the list is a security question.

**R9. The counter's matrix row (X7).** A new row in `packages/tenancy/permission-matrix.json`:
- `id`: `journal-counter-read`; `action`: `Read the journal number counter`; `tables`: `["public.entity_journal_counter"]`;
- `cells`: viewer `allow`, manager `allow`, owner `allow`;
- `probe`: SELECT, run as a member at each role (sees exactly its entity's row) and as a non-member (sees none);
- `note`: `enforced by: SELECT policy app.has_role(entity_id,'viewer') TO poly_app. No login role holds INSERT, UPDATE, DELETE or TRUNCATE; the only writers are the poly_journal definers (A-23) and the purge for a tombstoned entity (C-21).`

There is no write row: no user action writes the counter, and its write refusals are tested under §5 and R1, not by the matrix runner. It is not `unlisted`, since its read is role-scoped.

**R10. X1 checked against the tree (c58ef664).** No login role can set or clear `purged_at` today: `poly_app` holds `INSERT (type_id, name, tax_classification, self_user_id)` and `UPDATE (name, tax_classification)` on `entity`; `poly_govern` holds `INSERT (type_id, name, self_user_id)` and `UPDATE (founding_owner_user_id)` under a `WITH CHECK (false)` policy; and the tombstone CHECK ties `purged_at` to a nulled name, type and classification. Only the owner and the superuser can write it (R-1). A pgTAP pin is a condition of this loop: no role other than `poly_owner` holds INSERT or UPDATE on `entity.purged_at` (column privileges, both ways), so the grant POLY-114 adds to `poly_purge` is a visible, reviewed change.

**R11. The backfill's temporary entity read (arch-ruling Q2, 441af7fe): accepted, with conditions.** `migrate.ts` applies every pending migration in one transaction, so the grant and the policy exist only inside it; no other session ever sees them. The alternative, the owner writing the rows, is worse: under FORCE RLS `poly_owner` would need a permanent INSERT policy on the counter, which is a second INSERT path that stays. Conditions:
- the grant is column-exact, `SELECT (id, purged_at) ON public.entity TO poly_journal`, and the policy is `FOR SELECT TO poly_journal USING (purged_at IS NULL)`, not `USING (true)`;
- the backfill is one `INSERT … SELECT id, 0 FROM public.entity WHERE purged_at IS NULL` under `SET ROLE poly_journal`, through the counter's INSERT policy, with **no `ON CONFLICT`**: no counter row can exist before this file, so a conflict means something is wrong and must fail the migration;
- the policy is dropped and the grant revoked in the same file, before it ends, and the file ends on `poly_owner`; the migration file check passes unmodified;
- the migration test asserts the end state: `has_column_privilege('poly_journal', 'public.entity', c, 'SELECT')` false for every column, no policy on `public.entity` names `poly_journal`, and exactly one counter row at 0 per live entity and none per tombstone. Mutant: the REVOKE or the DROP POLICY removed → red.

The counter-creation trigger `ENABLE ALWAYS` and the `P0002` refusal for a missing counter match R3. One consequence to keep in view: a data-only restore run without `--disable-triggers` would make counter rows from the entity COPY and then collide on the counter COPY (`23505`). That fails loudly, which is the right failure; devops covers it with B3.

**R12. EXECUTE on `app.has_role(uuid, text)` for `poly_journal`: accepted; no invoker pre-trigger.** `has_role` is a `poly_authz` definer that reads the caller from the transaction's marker (`app.current_user_id()`), not from `current_user`. Called from inside the `poly_journal` stamp trigger, it therefore answers for the signed-in human who posts, which is the check we want. `poly_journal` is NOLOGIN and reachable only through its own trigger functions, so the grant opens no new path for any login role. The tree already has the same pattern (`app.own_person_exempt` and `app.second_step_needed`, owned by `poly_authz`, EXECUTE `poly_govern`). The invoker pre-trigger alternative is weaker: it puts "check before lock" in the firing order of two triggers, which hangs on their names, where one rename or a new trigger silently reorders them. Inside the one definer, the order is the order of statements in one function body. Conditions:
- 0034 grants `EXECUTE ON FUNCTION app.has_role(uuid, text) TO poly_journal` under `SET ROLE poly_authz` and returns to `poly_owner`. It grants nothing else to `poly_journal` on `visible_entities` or `owner_count`.
- The stamp trigger calls `app.has_role(NEW.entity_id, 'manager')` before the counter UPDATE, as §5 orders it. It does not re-implement the role test. Test (the pattern of `entity-members.test.ts` S3): with `has_role` replaced inside a rolled-back transaction by one that answers false, a real manager's posting is refused with §5's message. Red if: the trigger has its own membership join.
- §5's test that a non-member does not wait on a held counter stays the mutant for "check after lock".

Pins that name `has_role`'s grantees, read at 5541862d:
| Pin | Reads today | Must read afterwards |
|---|---|---|
| `packages/db/sql/definers.json`, entry `app.has_role(uuid, text)` (checked exactly, both ways, by `tests/db/pgtap.test.ts` through `tests/db/helpers/definers.ts`) | `execute: ["poly_app", "poly_worker"]` | `execute: ["poly_app", "poly_journal", "poly_worker"]`; this is the one pin that goes red, and qa reviews it as-was against as-now |
| `infra/postgres/gate-check.sql` check 9, `app_execute` | poly_app's exact EXECUTE set, `has_role` included | unchanged (it pins poly_app only) |
| `tests/db/second-step-gates.test.ts` N1 | poly_app's exact EXECUTE set | unchanged |
| `tests/db/auth-service-grants.test.ts` (poly_app still executes `has_role`) | poly_app holds it | unchanged |
| `tests/db/pgtap/08_poly_auth_grants.sql` lines 96–97 | poly_auth does not hold `has_role` | unchanged |

Anything else that turns red on this grant comes to the lead before it is changed.

**R13. UPDATE on `entity_journal_counter`: a loud refusal for every role but `poly_journal`.** Zero rows is not acceptable for the owner here, for the same reason as on the journal tables. The owner's path is the migration path, and a migration that "moves" a counter and silently changes nothing hides the mistake. A test also cannot tell a present guard from an absent one when both answer zero rows. The counter differs from the journal tables only in having one permitted updater.
- **Form:** one statement-level `BEFORE UPDATE OR DELETE` trigger on the counter, **SECURITY INVOKER**, `ENABLE ALWAYS`, `search_path = ''`. It raises unless (`TG_OP = 'UPDATE'` and `current_user = 'poly_journal'`) or (`TG_OP = 'DELETE'` and `current_user = 'poly_purge'`). Inside the stamp definer `current_user` is `poly_journal`, so the numbering UPDATE passes. Behind it sits the row-level `BEFORE UPDATE` trigger of §5 (`last_number = OLD.last_number + 1` and `entity_id` unchanged, else refused), also `ENABLE ALWAYS`, which binds `poly_journal` too. The row-level DELETE tombstone test of §3 stays as it is.
- **SQLSTATE / message:** the statement refusal is `42501`, `journal rows are append-only` (R1's text, so qa's assertions do not fork). The row refusal is `42501`, `journal counter moves by one`.

| Role, UPDATE on the counter | Result | Layer |
|---|---|---|
| `poly_journal` inside the stamp trigger (`last_number + 1`) | succeeds | — |
| `poly_journal` by `SET ROLE` from the harness superuser, `last_number + 2` or `- 1` | `42501`, `journal counter moves by one` | row trigger |
| `poly_journal` by `SET ROLE`, `entity_id` changed | `42501`, `permission denied for table entity_journal_counter` | grant (`poly_journal` holds UPDATE on `last_number` only; the grant is not widened) |
| `poly_journal` by `SET ROLE`, `entity_id` changed, after a test-only `GRANT UPDATE (entity_id) … TO poly_journal` made and rolled back inside the test | `42501`, `journal counter moves by one` | row trigger (second layer) |
| `poly_journal` by `SET ROLE`, `last_number + 1` | succeeds (positive case for the row trigger) | — |
| `poly_owner` | `42501`, `journal rows are append-only` | statement trigger |
| superuser | `42501`, `journal rows are append-only` | statement trigger |
| superuser under `session_replication_role = replica` | `42501`, `journal rows are append-only` | statement trigger (ALWAYS) |
| `poly_app`, `poly_worker` | `42501`, `permission denied for table entity_journal_counter` | grant |
| `poly_purge` | `42501`, `permission denied for table entity_journal_counter` | grant (DELETE and SELECT only) |

- **Looks right, is not:**
  - the statement trigger as SECURITY DEFINER, so `current_user` is its owner and the test is always true or always false: pin `prosecdef = false`;
  - `session_user` in place of `current_user`, which is never `poly_journal` because that role is NOLOGIN, so every posting fails: the stamp's positive case catches it;
  - the statement trigger left `ENABLE` (origin): the replica row goes silent;
  - the statement trigger dropped: the `poly_owner` row returns zero rows with no error;
  - the row trigger dropped: the `+ 2` row succeeds.
- **`entity_id` unchanged stays in the row trigger as a second layer.** Today the column grant refuses first, and nobody can reach the trigger's check: the superuser is stopped by the statement trigger, and `SET ROLE poly_journal` leaves only `poly_journal`'s grant. The check costs one comparison, and it holds if a later migration widens `poly_journal`'s UPDATE. That is why the row above plants the grant and asserts the trigger's message. Mutant: the `entity_id` comparison removed → that row succeeds.
- A superuser can still `SET ROLE poly_journal` and move a counter by one. That is R-1 (the superuser is unbound) and is out of scope here; POLY-109's chain makes a skipped number visible.

## Pin changes

Each value below comes from these rulings and from arch-ruling.md §1 and §2.1 (read at 68980511), not from the build. A grant the build makes beyond them shows up as a red pin. Only qa-107 edits these files; the builder edits none of them. "Extended" means the pin's inventory grows by the ruled objects and its rule is unchanged. "Rule changed" means what the pin asserts is different. No pin is loosened beyond the ruled grants.

**P1. `tests/db/pgtap/11_poly_app_grants.sql`: extended.**
- `want_tbl` gains exactly `('public.entity_journal_counter','SELECT')`, `('public.journal_line','SELECT')`, `('public.ledger_account','SELECT')`. `journal_entry` gets no table-level row, because its SELECT is column-exact.
- `want_col` gains exactly:
  - `public.journal_entry` SELECT: `id`, `entity_id`, `journal_number`, `posting_date`, `description`, `actor_kind`, `actor_id`, `reverses_entry_id`, `replaces_entry_id`, `source_ref`, `created_at` (11; **not** `created_txid`);
  - `public.journal_entry` INSERT: `entity_id`, `posting_date`, `description`, `reverses_entry_id`, `replaces_entry_id`, `source_ref` (6; **not** `id`, `journal_number`, `actor_kind`, `actor_id`, `created_txid`, `created_at`);
  - `public.journal_line` INSERT: `entry_id`, `entity_id`, `line_no`, `account_id`, `currency`, `native_amount`, `base_amount`, `fx_rate`, `memo` (9; **not** `id`);
  - `public.ledger_account` INSERT: `entity_id`, `number`, `name`, `parent_id`, `class`, `normal_side`, `currency` (7; **not** `id`, `created_at`);
  - `public.ledger_account` UPDATE: `name`, `parent_id` (2).
- The `role_table_grants` array (the "table grants name only…" case) becomes `app.tx_identity, drizzle.__drizzle_migrations, public.audit_event, public.entity, public.entity_journal_counter, public.journal_line, public.ledger_account, public.membership, public.notification`.
- The `role_column_grants` case's `NOT IN` list gains the three tables that hold a table-level grant (`public.entity_journal_counter`, `public.journal_line`, `public.ledger_account`). Its expected array becomes `public.entity_type, public.invitation, public.journal_entry`.
- The function cases (`fn_extra`, the twelve, `routine_privileges`) are **unchanged**: `poly_app` gains no EXECUTE (0.5, X3, X4).
- No UPDATE, DELETE, TRUNCATE, REFERENCES or TRIGGER for `poly_app` on any of the four tables. That follows from the lists above, since `tbl_extra` and `col_extra` fail on any extra privilege.

**P2. `tests/db/sign-in-controls-pins.test.ts`, the 11 control: unchanged.** It is red only because 11 is red, and it goes green when P1 lands. Add (a tightening) three plants that must each turn 11 red: `GRANT UPDATE ON public.journal_entry TO poly_app`; `GRANT INSERT (journal_number) ON public.journal_entry TO poly_app`; `GRANT INSERT ON public.entity_journal_counter TO poly_app`.

**P3. `tests/db/pgtap/02_rls_catalog.sql`: extended.**
- `pg_temp.col_allow()` gains exactly the `insert:` and `update:` entries for the P1 INSERT and UPDATE columns: 6 on `journal_entry`, 9 on `journal_line`, 7 INSERT and 2 UPDATE on `ledger_account`, 24 in all, each spelled `insert:public.<table>.<column>` or `update:public.<table>.<column>`. Nothing for `poly_worker` (X6), and nothing on the counter.
- `no_truncate_trigger` gets **no** exemption. All four new tables carry a BEFORE TRUNCATE trigger (§3), so those failures (tests 21 and 96) go green from the build, not from a pin edit.
- `exemptions()` and `reason_exemptions()` are unchanged. `raw_context_read`, `policy_public` and `policy_trivial_for_app` stay as they are: no new policy reads a setting (X1), and the `USING (true)` policies name only `poly_journal` and `poly_purge`.

**P4. `tests/db/pgtap/04_tenancy.sql`.**
- Test 10, the has_role / visible_entities / owner_count grantees: **extended**. The array becomes `has_role=>poly_app, has_role=>poly_journal, has_role=>poly_worker, owner_count=>poly_app, owner_count=>poly_worker, visible_entities=>poly_app, visible_entities=>poly_worker` (R12: `has_role` only).
- Test 18, the `refuse_truncate` count: **extended**, from 21 to **25**. All four new tables (`journal_entry`, `journal_line`, `ledger_account`, `entity_journal_counter`) use `app.refuse_truncate()`, so the message is §3's `TRUNCATE on <table> is not permitted`. This is not a table-specific "append_only" TRUNCATE function. 22 is the wrong value; it would mean three tables lack the trigger or use another function.
- Add (a tightening) one assertion: the four new tables' `refuse_truncate` triggers have `tgenabled = 'A'` (§3, ENABLE ALWAYS). The existing 21 keep their present state.

**P5. `tests/db/pgtap/07_identity_marker.sql` test 82 (R8): extended.** The function list becomes 23 names, with `journal_entry_stamp` between `enter_session` and `my_second_step`. No other ledger function may read `tx_identity` directly. The balance and mirror checks use the lines only. The open-entry check (security-review F1) needs the user, and reads it only through `app.current_user_id()`, whose source already mentions `tx_identity` and is on the list. So the open-entry function's own source never names the table, and the list stays at exactly 23. A 24th name (`journal_line_open_entry` reading the table itself) is a build error, not a pin edit.

**P6. `packages/db/sql/definers.json`: extended** (checked by `tests/db/pgtap.test.ts`).
- The `app.has_role(uuid, text)` entry's `execute` becomes `["poly_app", "poly_journal", "poly_worker"]` (R12).
- New entries, each owned by `poly_journal` with `execute: []`: the stamp (`app.journal_entry_stamp()`), counter creation (`app.create_journal_counter()`), balance (`app.check_entry_balanced()`), mirror (`app.check_reversal_mirror()`) and open-entry trigger functions, under their built signatures.
- `poly_owner` holds EXECUTE on none of them after the file ends. The builder's note shows this was the run-1 defect, so the revoke is done by the grantor.
- `app.posting_date_allowed(uuid, date)` is not a definer and is not listed. Its EXECUTE is `poly_journal` only (X3). The invoker guard functions (append-only, counter guard) are not listed either.

**P7. Matrix: `tests/db/matrix.test.ts` and `tests/db/ledger-matrix.test.ts`: extended** (as qa set them at 9375249a). There are eight active ids, including `post-split-group-correct` and `journal-counter-read`. This needs R9's row in `packages/tenancy/permission-matrix.json`, which the architect owns; it is not in the file at 68980511. `tests/db/tenancy.test.ts`'s matrix describe needs no id edit if it iterates over the active rows.

**P8. Unchanged:** `infra/postgres/gate-check.sql` (check 9 and the membership set); `second-step-gates.test.ts` N1; `auth-service-grants.test.ts`; `pgtap/08_poly_auth_grants.sql`; `pgtap/12_sign_in_controls.sql` (no new setting reader). If any of these goes red, the build is wrong, not the pin. `step-up-reauth.test.ts` T2 is not ruled here: if it is still red on the quiet run, it comes to the lead.

**Gap found while deriving P3 (a condition, not a pin):** `ledger_account` gets `SELECT, DELETE TO poly_purge USING (true)` (§8) but no row-level DELETE guard. A `poly_purge` DELETE would then remove a **live** entity's accounts that have no lines; the FK from `journal_line` protects only accounts that have been posted to. `ledger_account` therefore gets the same pair as the journal tables, restricted to DELETE: the statement-level BEFORE DELETE trigger (`42501`, `journal rows are append-only`, unless `current_user = 'poly_purge'`) and the row-level tombstone test of §3, both invoker and ENABLE ALWAYS. Its UPDATE of `name` and `parent_id` by `poly_app` stays allowed. Test: `poly_purge` deleting an unposted account of a live entity → `42501`, `journal rows are append-only`; of a tombstoned entity → deleted.

**R14. Where Postgres answers before the rule: the expected results.**

1. **TRUNCATE of a table another table references (`journal_entry`, `ledger_account`).** Postgres checks, in order: the privilege on each table, then the foreign keys, and only then fires BEFORE TRUNCATE triggers, in the order the tables appear (named tables first, cascaded ones after). Expected results:
   - superuser or `poly_owner`, plain `TRUNCATE public.journal_entry` (and plain `TRUNCATE public.ledger_account`): `0A000`, `cannot truncate a table referenced in a foreign key constraint`. That is a refusal, and an acceptable one, but it proves nothing about the trigger;
   - superuser or `poly_owner`, `TRUNCATE public.journal_entry CASCADE`, and `TRUNCATE public.journal_entry, public.journal_line`: `42501`, `TRUNCATE on journal_entry is not permitted` (the first table's trigger fires first). Likewise `TRUNCATE public.ledger_account CASCADE`: `42501`, `TRUNCATE on ledger_account is not permitted`;
   - plain `TRUNCATE public.journal_line` and plain `TRUNCATE public.entity_journal_counter` (nothing references them): `42501`, `TRUNCATE on <table> is not permitted`;
   - a login role holding no TRUNCATE (`poly_app`, `poly_worker`, `poly_purge` by `SET ROLE`), any form: `42501`, `permission denied for table <first table>`.
   - **Mutant for `journal_entry`'s own trigger:** drop it in the test. The CASCADE form is then refused by `journal_line`'s trigger, so the message changes to `TRUNCATE on journal_line is not permitted`, and the exact-message assertion goes red. Dropping `journal_line`'s trigger instead leaves the CASCADE message unchanged but turns the plain `journal_line` case red. The P4 catalog count (25, `tgenabled = 'A'`) pins all four regardless.
   - **Every role, TRUNCATE of each new table, any form (plain, CASCADE, two tables).** No role is dropped from the refusal loop. Postgres checks the schema first, then the privilege on each named table in statement order, then the foreign keys. So for a role without TRUNCATE the message names the **first table in the statement**, and the foreign-key `0A000` is never reached. `roles.sql` revokes `public` from PUBLIC and grants USAGE back only to the roles marked "yes" below:

     | Role (by `SET ROLE` from the harness superuser unless noted) | USAGE on `public` | Expected |
     |---|---|---|
     | `poly_app`, `poly_auth`, `poly_worker` | yes | `42501`, `permission denied for table <first table>` |
     | `poly_purge`, `poly_journal`, `poly_govern`, `poly_authz`, `poly_rollup`, `poly_graph`, `poly_stake` | yes | `42501`, `permission denied for table <first table>` (`poly_journal`'s counter grants hold no TRUNCATE) |
     | `poly_operator`, `poly_migrator` (without `SET ROLE poly_owner`) | no | `42501`, `permission denied for schema public` (item 2) |
     | `poly_backup` by `SET ROLE` | through `pg_read_all_data` | `42501`, `permission denied for table <first table>` |
     | `poly_backup` logged in as itself (its role setting `default_transaction_read_only = on` applies) | — | `25006`, `cannot execute TRUNCATE TABLE in a read-only transaction` |
     | `poly_owner`, superuser | owner / bypass | the rows above: `0A000` for a plain referenced table, otherwise `42501`, `TRUNCATE on <first table> is not permitted` |

     Mutant for the login-role rows: a test-only `GRANT TRUNCATE ON public.journal_line TO <role>` (rolled back) moves that role to the trigger's message. The exact-message assertion goes red, which shows the grant layer is what refuses.
2. **`poly_operator`, `TRUNCATE public.journal_line`:** `42501`, `permission denied for schema public` is the expected result. `poly_operator` holds CONNECT, USAGE on `app` and EXECUTE on one function, and no USAGE on `public` (roles.sql grants `public` USAGE to the others only). The outermost refusal is the right one. If that schema grant appears, the case must go red, so assert the message exactly, not only the code.
3. **R10's `purged_at` pin, restated.** It runs over every role in `pg_roles`, by name and not by pattern:
   - (a) the set of roles `r` with `NOT r.rolsuper` and `has_column_privilege(r.oid, 'public.entity', 'purged_at', 'INSERT')` or `… 'UPDATE')` equals exactly `{poly_owner, pg_write_all_data}`. `pg_write_all_data` is named as the one built-in; no other `pg_*` role is excused. `has_column_privilege` counts inherited membership, so a login role granted `pg_write_all_data`, or any role granted the column, appears in the set and turns (a) red by itself;
   - (b) `pg_write_all_data` has no members: `count(*) FROM pg_auth_members WHERE roleid = 'pg_write_all_data'::regrole` = 0. This states the reason (a) may list it;
   - (c) superusers are left out by the `rolsuper` attribute, not by name. A second assertion pins the superuser set to the bootstrap superuser alone (`SELECT array_agg(rolname) FROM pg_roles WHERE rolsuper` = the harness's bootstrap name), so a role made superuser cannot slip past (a).
   - **Mutants and controls, none of them a role-membership grant.** `tests/ci/db-harness` C5 forbids membership DDL outside the serial project. C5 is right: role membership is cluster state that every parallel test database shares. C5 is not loosened and gets no exemption.
     - (a) mutant: a test-only `GRANT UPDATE (purged_at) ON public.entity TO poly_purge` (rolled back) adds `poly_purge` to the set, so (a) goes red.
     - (a) inherited-membership control: the same query, run with privilege `SELECT` in place of INSERT/UPDATE, must list `poly_backup`. `poly_backup` holds that read only through its membership in `pg_read_all_data` (roles.sql). So the control proves the query counts inherited membership, which is the path a login role granted `pg_write_all_data` would take. A query that reads only direct grants fails it.
     - (b) control: the same member count, run for `pg_read_all_data`, must be at least 1 (`poly_backup`). This proves the count can see a member.
     - The planted `GRANT pg_write_all_data TO poly_app` is dropped from `tests/db/ledger-append-only.test.ts`. A login role granted the built-in is still covered twice. First, (a) itself, as the control above proves. Second, the membership set in `infra/postgres/gate-check.sql`, where `member_have` lists every membership of a login role and `member_want` holds none to `pg_write_all_data`. `tests/db/gate-check-membership.test.ts`, in the serial project, already plants exactly `GRANT pg_write_all_data TO poly_worker` against it.

**R15. DR9 of the restore drill (`infra/drill.sh`) once the ledger exists.** INFRA's DR9 names three things: every entity's trial balance is zero, the C-24 chain verifier passes, and the newest journal entry is within 20 minutes of the drill's start. As of this loop: the trial balance becomes a real check, and the chain moves to its own id so its absence is visible. The newest-entry test stays in DR9 as sub-check L5 (R15a).

*DR9: restored ledger integrity.* It runs on **each** restored instance (dump and base) as `postgres`, so RLS does not hide rows. It writes **one result line per instance**, `DR9 "dump: …"` and `DR9 "base: …"`, as DR5 and DR6 do; F6 needs two DR9 lines. Each line is PASS only if every sub-check passes on that instance, and a FAIL line names the instance and every failing sub-check. An instance that was not restored (DR4 or DR8 already FAILs) still gets its line: `FAIL DR9 "<instance>: no restored instance to check"`. The sub-checks, in order:
- **L0 present:** `public.journal_entry`, `public.journal_line`, `public.ledger_account` and `public.entity_journal_counter` all exist. A missing one → `FAIL DR9 "<instance>: the restored database has no <tables>, so there is nothing to check"`. This is DR8's rule: a check with nothing to check fails.
- **L1 every entry balances:** no entry has `Σ base_amount <> 0` or fewer than two lines. FAIL text: `<n> entries do not balance or have fewer than two lines`. The count goes to stdout and the entry ids to stderr.
- **L2 trial balance:** `Σ base_amount` over every line of each entity = 0. FAIL text: `<n> entities have a non-zero trial balance`.
- **L3 numbering in step:** for each entity with entries, `min(journal_number) = 1` and `max = count`, so the numbers are 1..n with no gap. Every live entity (`purged_at IS NULL`) has exactly one counter row, and its `last_number` equals that entity's `max(journal_number)` (0 with no entries). A tombstoned entity has no counter row and no journal rows. FAIL text names which of these fails and the entity count.
- **L4 guards armed:** every ledger trigger exists in the restored schema with `tgenabled = 'A'`, with no other class. That is eighteen triggers: the `_05`, `_90` and `_91` triggers of the four tables; `entity_90_journal_counter`; `journal_entry_10_stamp`, `journal_entry_20_lines`, `journal_entry_30_mirror`; `journal_line_10_open_entry` and `journal_line_20_balanced`. The list is fixed in the drill, not read from the restored catalog, so a dropped trigger is a FAIL, not a shorter list. A restore that brings the ledger back writable, unnoticed, is exactly what a drill must catch. FAIL text names each trigger whose mode is not `A`, with the mode letter found (`O`, `D` or `R`), and each missing trigger as `absent`. The PASS text says `18 ledger triggers armed`.
- **PASS text:** `<instance>: <e> entities, <n> entries, <l> lines; every entry balances, every trial balance is zero, numbers are gapless and counters in step, <k> ledger triggers armed; newest entry <created_at or none>`, plus L5's window on the base instance (R15a). An empty ledger (0 entries) passes with its counts, as DR8 passes with 0 sessions, because L0, L3's counter rows and L4 still bite.
- **No ledger table at all** on either instance (a `--before` cutoff older than this migration): `SKIP DR9` on each instance's line, as today. If one instance has a ledger table and the other has none, the one without gets `FAIL DR9 "<instance>: the restored database has no <tables>, so there is nothing to check"` (L0). The instances must agree.

*DR12: hash chain (C-24).* A new id, so the chain is never folded into a DR9 PASS:
- while `to_regclass('public.journal_chain') IS NULL`: `SKIP DR12 "no hash chain yet (C-24, POLY-109): the restored ledger's history is not verified; DR9 checks balance and numbering only, which a consistent superuser edit passes"`;
- once that table exists: `FAIL DR12 "a hash-chain table exists but the chain verifier is not in this drill"` (today's DR9 tripwire, moved), until POLY-109 replaces it with the verifier.
- Effect: after this loop, a clean drill ends `DRILL INCOMPLETE: not checked: DR12`, exit 3, which is the same exit as today. POLY-116's first drill gate accepts exit 0 only, so that gate cannot pass before POLY-109. That is correct: the gate's ledger assurance is the chain.

*Newest entry within 20 minutes: kept in DR9 as sub-check L5, see R15a.* Removing it is an open question for the Principal (R15a), not a ruling.

**R15a. DR9 sub-check L5: newest entry within 20 minutes (INFRA's DR9 wording, kept).** L5 runs after L4, on the **base** instance only. That is the instance recovered through the WAL to the newest point. The dump instance is a nightly snapshot, up to a day old by design, so L5 would fail there every run. The dump instance's DR9 result line still states its newest entry's time as information.
- **Reference time `T`:** the drill's start in UTC, or the `--before` cutoff when one is given, since the restore then aims at that cutoff. The result line names which.
- **Newest entry:** `max(created_at)` over `public.journal_entry`, read as `postgres`. `created_at` is outside `poly_app`'s INSERT grant (`0034:21`), so it is always the transaction time the database set, never a caller's value.
- **Case 1, entries exist and `T − 20 min ≤ newest ≤ T + 5 min`:** L5 passes. The DR9 PASS line ends `newest entry <newest, UTC> (<m> min before <T>)`.
- **Case 2, entries exist and `newest < T − 20 min`:** `FAIL DR9 "base: L5 newest entry <newest, UTC> is <m> min before <T> (drill start | --before), beyond the 20-minute window"`. This fails on a quiet day. That is the cost of keeping the check as worded, and it is stated, never hidden.
- **Case 2b, `newest > T + 5 min`:** `FAIL DR9 "base: L5 newest entry <newest, UTC> is <m> min after <T>"`. An entry from the future means a wrong clock or a forged row. The 5 minutes allow for clock skew between the box and the drill host.
- **Case 3, no entries at all:** `FAIL DR9 "base: L5 no journal entries, so the 20-minute window cannot be checked (newest entry none)"`. This is DR8's rule: a check with nothing to check fails. An empty ledger therefore fails DR9 through L5 alone, while L0–L4 still report their own results on the same line.
- **The result line always states the newest entry's time or `none`,** pass or fail, on both instances.
- **No SKIP for L5.** A SKIP of DR9 is accepted only when no ledger table exists (R15, F8).
- **Planted faults** (`tests/infra/backup/drill.test.ts`), each with its own case:
  - the happy run seeds its last entry just before the backup → PASS with `newest entry <ts>`;
  - every entry's `created_at` back-dated so that the newest is 21 minutes before `T` (on the restored base instance; the harness superuser names the triggers it disables, as R15's other plants do) → base `FAIL DR9`, **L5 case 2 only**. Back-dating only the newest entry would let the next one pass. The dump line is PASS;
  - a seeded ledger with accounts and counters but no entries → base `FAIL DR9`, **L5 case 3 only**, `none`. L1 to L3 hold vacuously, since the counters are at 0. The dump line is PASS with `newest entry none`;
  - one entry's `created_at` set 10 minutes after `T` (base) → base `FAIL DR9`, **L5 case 2b only**. The dump line is PASS;
  - mutant: L5 removed, or run on the dump instance only → the back-dated case passes, so the test is red.

*Open question for the Principal (seceng recommends moving L5's purpose; not ruled).*
- **Keep L5 as worded:** it catches a restore that silently lost recent WAL, provided someone posted in the last 20 minutes. It misses that loss on any quiet day, and it fails every drill run after 20 quiet minutes, so a red drill stops meaning a broken restore.
- **Move it to devops' restore-point check** (DR4: the newest WAL replayed is the newest listed, plus the replayed end time is within the archive timeout of `T`): it catches lost WAL every run, whether or not anyone posted. It misses an archive that is complete but empty of ledger writes, which DR9's L1–L4 do not need anyway.

*F8, changed.* The SKIP exemption is no longer "DR9 unconditionally". The final loop re-checks the dump instance's catalog. `SKIP DR9` is accepted only if no ledger table exists there, and `SKIP DR12` only if `public.journal_chain` does not exist there. Any other SKIP with no FAIL in the run is `FAIL <id> "<id> skipped without a failure"`, DR9 and DR12 included. The `for id in …` list gains DR12, with one result line needed. Mutant: a drill whose DR9 block always prints SKIP, on a run where a ledger exists, must end `DRILL FAILED: DR9`.

*Planted faults that must turn the drill red.* Each is a `tests/infra/backup/drill.test.ts` case. **Where they are planted:** in the restored scratch instance after the restore (both instances, as the DR8 mutants do), by the harness superuser naming each trigger it disables (`ALTER TABLE … DISABLE TRIGGER <name>`; replica mode no longer skips them), and setting it back to `ENABLE ALWAYS` afterwards unless the mode is the fault. These cases prove that each check catches its fault. What the dump and the base backup carry is proven by real backups: the happy run (a seeded source with a correction and a tombstone, last entry just before the backup) must PASS L0 to L5 through both restore paths, which proves the rows, the counters, `created_at` and all eighteen `'A'` modes survive both. **One fault must be source-side:** `journal_entry_90_append_only` disabled in the source before the backup → `FAIL DR9` L4 on **both** instance lines, naming it with mode `D`. That proves a non-default mode travels through the dump's post-data and the base backup, so a scratch plant is a fair stand-in for the rest. The faults (scratch-side unless marked):
Each row names every sub-check that must fire, and only those: a case asserts the listed parts and no other `L<n>` part. A scratch plant goes on both restored instances, so both DR9 lines carry the listed parts unless the row says otherwise. Every plant is on a live entity, leaves `created_at` alone, and touches neither the newest entry nor any entry another entry reverses or replaces, so L5 and the FKs are not involved.
- one line deleted from a two-line entry whose lines have non-zero `base_amount` → `FAIL DR9`, **L1 and L2**. The entry is short and unbalanced, and the entity's trial balance moves by the deleted amount. L3 does not fire, because the entry and its number remain;
- one line's `base_amount` changed by 0.0001 → `FAIL DR9`, **L1 and L2**;
- a balanced entry and all its lines deleted from the middle of an entity's numbers → `FAIL DR9`, **L3 gap only**. No other entry is unbalanced, the trial balance is unchanged, and the counter still equals the max;
- a counter's `last_number` set one behind the entity's max → `FAIL DR9`, **L3 counter-not-in-step only**;
- a live entity's counter row deleted → `FAIL DR9`, **L3 live-entity-without-counter only**. The in-step part compares existing counter rows, so an absent counter is reported once, not twice;
- **source-side:** `journal_entry_90_append_only` disabled in the source before the backup → `FAIL DR9` **L4 only**, on **both** instance lines, naming it with mode `D`;
- `journal_entry_30_mirror` set to `ENABLE` (origin) → `FAIL DR9` **L4 only**, naming it with mode `O`;
- `journal_line_20_balanced` dropped → `FAIL DR9` **L4 only**, naming it as `absent`;
- `public.journal_chain` created (empty) → `FAIL DR12`, the tripwire. Both DR9 lines stay PASS;
- the dump instance not restored → `FAIL DR9 dump: no restored instance to check`, beside DR8's FAIL. The base DR9 line is PASS;
- the F8 mutant above (DR9 always SKIP on a run with a ledger) → both DR9 lines SKIP, F8's `FAIL DR9 DR9 skipped without a failure`, and `DRILL FAILED: DR9`;
- the happy run is a seeded ledger (two entities, a correction, one tombstoned entity with no rows), its last entry posted just before the backup. Its DR9 is PASS on both instance lines with the counts above, and the run ends `DRILL INCOMPLETE: not checked: DR12`, exit 3. To keep L5 independent of the suite's wall clock, the harness may pass `--before` a fixed offset after the seed (R15a's `T`), provided the test asserts that the run still selects the planted set and recovers the base through its WAL. Cases that cannot use that `--before` may FAIL DR9 by L5 only if they assert nothing about DR9.

Every drill case on a stack with the ledger tables needs that seed; without it, L5 case 3 fails the case.

*Restore form (a consequence, not a check).* `pg_dump` puts triggers in post-data, so a full restore loads rows before the stamp and counter-creation triggers exist, and nothing renumbers. A data-only restore into a migrated schema would fire the stamp and fail with `42501`, `no user in context`. That is a loud failure, and the drill never restores data-only (DR8 notes the same).

*Result texts, exact (DR9).* devops-107's texts are adopted as written, with one addition (item 6). These are wording only, except item 6, which carries out R15a's rule that a line names its reference.
1. **Line form.** One `res` line per instance, id `DR9`. The text is unquoted, like every other drill line; the quotes in R15 are notation only. A FAIL text is `<inst>: <part>[; <part>…]; newest entry <ts|none>`, every failing sub-check its own part, in order L1 to L5. L0 stands alone: `<inst>: the restored database has no <public.x, public.y>, so there is nothing to check`. A missing instance gives `<inst>: no restored instance to check`.
2. **Label.** Every part except L0 begins with its sub-check label, `L1 ` to `L5 `.
3. **L3.** Four parts, each printed when its condition holds, so several can appear:
   - `L3 numbers are not 1..n without a gap in <n> entities`
   - `L3 <n> live entities have no counter row`
   - `L3 the counter is not in step with the newest number in <n> entities`
   - `L3 <n> tombstoned entities hold a counter row or journal rows`
4. **L4.** `L4 a ledger trigger is missing or not ENABLE ALWAYS: <table>.<trigger> (mode <D|O|R|absent>)`, with further triggers separated by `, `, in the drill's fixed list order. There are 18 triggers, and the PASS text says `18 ledger triggers armed`.
5. **`<e> entities`** in the PASS text counts **live** entities (`purged_at IS NULL`). Tombstoned entities are not counted there; L3's last part covers them.
6. **L5 and `T`.** Every base line that mentions `T` names its source as `(drill start)` or `(--before)`:
   - PASS suffix: `newest entry <ts> (<m> min before <T>, <why>)`;
   - the three L5 parts exactly as devops wrote them, plus `(<why>)` after `<T>` in the after-`T` case: `L5 newest entry <ts> is <m> min after <T> (<why>)`.

   `<ts>` and `<T>` are UTC with an explicit `Z` or `+00`. `<m>` is whole minutes.
6a. **The window and its edges.** Both edges are inclusive: `T − 20 min ≤ newest ≤ T + 5 min` passes. The comparison uses the full timestamps (microseconds), never the rounded minutes. For qa's edge cases:
   - exactly 20 min before → PASS;
   - 20 min and 1 s before → FAIL, L5 case 2;
   - exactly 5 min after → PASS;
   - 5 min and 1 s after → FAIL, L5 case 2b.

   An entry at or after `T` within the window passes with `newest entry <ts> (<m> min after <T>, <why>)`; an entry exactly at `T` prints `0 min after`. `<m>` is never negative. In a PASS text it is the difference rounded down; in a FAIL text it is rounded up. So the edge cases print, in order:
   - `20 min before`;
   - `21 min before … beyond the 20-minute window`;
   - `5 min after`;
   - `6 min after`.
6b. **A query that cannot be read (security-review D1).** devops' wording is adopted. An unreadable result is never read as a pass, a zero or an empty set.
   - The tables check (L0) unreadable → the line is `<inst>: L0 could not be read; newest entry unknown`, and it stands alone, as L0's missing-tables text does: nothing after it runs on that instance. It **carries the label `L0`**, because it reports a failed read, not the ruled missing-tables finding, and the two must be told apart.
   - Any L1, L2, L3 or L4 query unreadable → the part `L<n> could not be read`, once per sub-check, in place of that sub-check's other parts. For L4 that means the whole part, not a per-trigger mode.
   - The newest-entry query unreadable → the part `L5 could not be read`, on **both** instances. The dump line has no L5 window, but its PASS text must state the newest entry, so it cannot pass without one. The line ends `; newest entry unknown`.
   - The PASS summary counts (entities, entries, lines) unreadable → the part `L0 could not be read`, here not standing alone.
   - `ledger_exists` unreadable counts as "ledger present", never as "no ledger". So it can never produce a SKIP, and the instance goes on to `ledger_check`, whose own reads then FAIL. F8 already treats an unreadable catalog the same way.
   - **End state for the D1 test**, with a query failing mid-check on one instance:
     - that instance's DR9 line is FAIL with the part above;
     - the other instance's DR9 line is present with its own result;
     - DR10, DR11 and DR12 still print their lines, and F6 runs;
     - the last line is `DRILL FAILED: DR9`, or DR9 among other ids that fail for their own reasons;
     - the exit is 1, and the report is written when `--report` is given.

     The drill never stops early on a ledger read.
7. qa asserts each full text, not fragments: the label, the count and the trigger names with modes as given here.

## Bubble-up for the lead

- **B1.** §2 and §5's manager pre-check are new to ARCH and SECURITY; both go into the docs when you release the doc edits.
- **B3.** `ENABLE ALWAYS` on the append-only triggers is new. It changes nothing for a normal `pg_restore` (restore inserts, and `--disable-triggers` still disables ALWAYS triggers), but devops should confirm the INFRA restore drill does not rely on `session_replication_role` to UPDATE or DELETE journal rows.
- **B4.** Settled by arch-ruling §6: a zero `base_amount` is allowed, a zero `native_amount` is not.
