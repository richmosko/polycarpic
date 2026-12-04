# POLY-107 architecture ruling (architect)

Read against branch `feature/poly-107-ledger-core` at a34b2b34. Every claim below cites the tree file it was checked against, or is tagged `(unmeasured)`. Aligned to the form the lead named on POLY-107 at c58ef664; where this file and seceng's differed, that comment decides and §6 records the outcome. SQLSTATEs and messages are seceng's (security-conditions.md), not the tokens written below.

## 1. OQ-36: the GL table

**Ruling: the GL table is `public.ledger_account`.** Same schema as every other tenant table (`public`); no new schema.

Checked against the tree:
- `packages/tenancy/permission-matrix.json` rows `read-books` and `chart-rules-edit` already name `public.ledger_account`, and `tests/db/matrix.test.ts` pins that `read-books` does not name `public.account`. The matrix fix the OQ asked for is already in; nothing to change there for the name.
- ARCH §3.1's table already calls it `ledger_account`. Only the OQ-36 row is stale; it closes in the ARCH edit after green.
- `public.account` is BetterAuth's (migration 0000) and stays on the C-13 exemption list (`tests/db/pgtap/02_rls_catalog.sql`).

**What POLY-107 creates of it, and what it leaves to POLY-108.** The composite FK (criterion 2) needs the table to exist, so POLY-107 creates it with the columns a posting needs; POLY-108 adds `nature_class`, `custodial_account_id`, the default tax tag, the per-entity seed and the "class and currency freeze after first posting" guard, all as nullable or defaulted additions.

```
public.ledger_account
  id           uuid PK DEFAULT gen_random_uuid()
  entity_id    uuid NOT NULL REFERENCES entity(id)            -- NO ACTION; entity rows are tombstoned, never deleted
  created_at   timestamptz NOT NULL DEFAULT now()
  number       text NOT NULL CHECK (char_length(number) BETWEEN 1 AND 20)
  name         text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120)
  parent_id    uuid NULL
  class        text NOT NULL CHECK (class IN ('asset','liability','equity','income','expense'))
  normal_side  text NOT NULL CHECK (normal_side IN ('debit','credit'))
  currency     text NOT NULL CHECK (currency ~ '^[A-Z]{3}$')
  UNIQUE (entity_id, id)                                     -- target of the composite FKs
  UNIQUE (entity_id, number)
  FOREIGN KEY (entity_id, parent_id) REFERENCES ledger_account(entity_id, id)   -- MATCH SIMPLE; a parent is in the same entity
```
Grants (poly_app): SELECT; INSERT (entity_id, number, name, parent_id, class, normal_side, currency); UPDATE (name, parent_id) only. No DELETE for any login role. Policies: SELECT viewer+ (`entity_id = any((select app.visible_entities()))`), INSERT and UPDATE manager+ (`app.has_role(entity_id,'manager')`). Granting UPDATE of only name and parent now is stricter than ARCH's "mutable until first posting"; POLY-108 widens it together with its freeze guard.

DELETE guard (lead's word, from seceng's P3 gap): poly_purge holds SELECT, DELETE under `USING (true)`, so `ledger_account` gets the journal tables' DELETE pair, DELETE only. That is a statement-level BEFORE DELETE trigger that refuses unless `current_user = 'poly_purge'`, and a row-level BEFORE DELETE trigger with the tombstone test (the entity's `purged_at IS NOT NULL`). Both are invoker and `ENABLE ALWAYS`, with seceng's `42501` `journal rows are append-only`. There is no UPDATE refusal and no TRUNCATE exception: poly_app's UPDATE of name and parent_id stays allowed, and the BEFORE TRUNCATE refusal applies as on every table. It breaks no contract: no login role held DELETE, and the only deleter was the purge, which still deletes a tombstoned entity's accounts after its lines (FK order: lines, entries, accounts, counter).

The `chart-rules-edit` and `read-books` rows stay inactive (they also name `rule`, `lot`, `draft`, which do not exist), so ledger_account's read and write cells are covered by qa's own tests, not the matrix runner.

## 2. Contracts

### 2.1 Database objects (one forward-only migration, or two: tables, then rules; builder's choice)

Fixed bounds are named here; each gets an edge case (brief rule).

**`public.entity_journal_counter`**
```
  entity_id    uuid PK REFERENCES entity(id)
  last_number  bigint NOT NULL DEFAULT 0 CHECK (last_number >= 0)
```
The chain columns (`head_number`, `head_hash`) land with POLY-109, which also backfills them for existing rows. The migration **backfills one row at 0 for every existing entity with `purged_at IS NULL`** (staging has entities; a fresh-DB-only test passes without the backfill). Grants: poly_app SELECT only (viewer+ policy). poly_journal: SELECT, INSERT, UPDATE (last_number), each by a policy TO poly_journal; the INSERT policy's check is `last_number = 0`. poly_purge: SELECT, DELETE. No login role holds INSERT, UPDATE, DELETE or TRUNCATE. BEFORE TRUNCATE trigger refuses (battery's `no_truncate_trigger`).

**`app.create_journal_counter()`** — AFTER INSERT ON entity FOR EACH ROW, SECURITY DEFINER, owner poly_journal, `search_path = ''`. Inserts `(NEW.id, 0)`. The only counter INSERT.

**`public.journal_entry`**
```
  id                 uuid PK DEFAULT gen_random_uuid()
  entity_id          uuid NOT NULL REFERENCES entity(id)
  journal_number     bigint NOT NULL CHECK (journal_number >= 1)
  posting_date       date NOT NULL CHECK (isfinite(posting_date))        -- 'infinity' is a valid date otherwise
  description        text NOT NULL CHECK (char_length(description) <= 500)
  actor_kind         text NOT NULL CHECK (actor_kind IN ('user','rule','system'))
  actor_id           uuid NOT NULL REFERENCES "user"(id)                  -- ON DELETE NO ACTION (ARCH §3.1)
  reverses_entry_id  uuid NULL
  replaces_entry_id  uuid NULL
  source_ref         text NULL CHECK (char_length(source_ref) <= 200)
  created_txid       xid8 NOT NULL                                        -- forced by trigger; see late lines
  created_at         timestamptz NOT NULL DEFAULT now()
  UNIQUE (entity_id, journal_number)
  UNIQUE (entity_id, id)
  FOREIGN KEY (entity_id, reverses_entry_id) REFERENCES journal_entry(entity_id, id)   -- MATCH SIMPLE
  FOREIGN KEY (entity_id, replaces_entry_id) REFERENCES journal_entry(entity_id, id)   -- MATCH SIMPLE
  CHECK (num_nonnulls(reverses_entry_id, replaces_entry_id) <= 1)
  CHECK (reverses_entry_id <> id AND replaces_entry_id <> id)
  UNIQUE (reverses_entry_id)   -- partial or plain (NULLs distinct): an entry is reversed at most once
  UNIQUE (replaces_entry_id)   -- and replaced at most once
```
**Composite keys with a nullable member are MATCH SIMPLE.** There are three: `(entity_id, parent_id)` on ledger_account, and `(entity_id, reverses_entry_id)` and `(entity_id, replaces_entry_id)` on journal_entry. MATCH FULL refuses a half-null pair. `entity_id` is NOT NULL and the link is null on every account without a parent and every ordinary entry, so under MATCH FULL each of those inserts fails. MATCH SIMPLE skips the check only when some member is null. With `entity_id` NOT NULL, it skips exactly when the link is null (no link, nothing to check) and checks the whole pair whenever the link is set. A half-null pair that hides a link cannot exist. The safety rests on `entity_id` being NOT NULL, so that is pinned with the match type. journal_line's two composite keys have no nullable member, so their match type does not matter.

poly_app INSERT columns: entity_id, posting_date, description, reverses_entry_id, replaces_entry_id, source_ref. **Not** id, journal_number, actor_kind, actor_id, created_txid, created_at. poly_app SELECT: every column except created_txid (column grant). These insert columns join `pg_temp.col_allow()` in 02_rls_catalog.sql, which needs seceng's review of that diff.

**`public.journal_line`**
```
  id             uuid PK DEFAULT gen_random_uuid()
  entry_id       uuid NOT NULL
  entity_id      uuid NOT NULL
  line_no        integer NOT NULL CHECK (line_no BETWEEN 1 AND 500)
  account_id     uuid NOT NULL
  currency       text NOT NULL CHECK (currency ~ '^[A-Z]{3}$')
  native_amount  numeric(20,4) NOT NULL CHECK (native_amount <> 'NaN' AND native_amount <> 0)
  base_amount    numeric(20,4) NOT NULL CHECK (base_amount <> 'NaN')
  fx_rate        numeric(20,10) NULL CHECK (fx_rate > 0 AND fx_rate <> 'NaN')
  memo           text NULL CHECK (char_length(memo) <= 500)
  UNIQUE (entry_id, line_no)
  FOREIGN KEY (entity_id, entry_id)   REFERENCES journal_entry(entity_id, id)
  FOREIGN KEY (entity_id, account_id) REFERENCES ledger_account(entity_id, id)
```
The two composite FKs share `entity_id`, which is what makes G2 hold: the line, its entry and its account are one entity. `numeric(p,s)` refuses Infinity but **accepts NaN**, hence the explicit checks. `line_no` exists now because the POLY-109 canonical encoding needs a stable line order and an append-only table cannot be backfilled by UPDATE later. Category and tax-treatment tag are nullable additions for their own issues. poly_app INSERT columns: entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount, fx_rate, memo; SELECT all.

**RLS (both journal tables):** ENABLE + FORCE. Per-command policies, roles named: SELECT TO poly_app viewer+; INSERT TO poly_app WITH CHECK `app.has_role(entity_id,'manager')`; SELECT TO poly_journal USING (true); SELECT and DELETE TO poly_purge USING (true). **poly_worker gets nothing in this issue**: auto-post and the verifier bring their own grants (POLY-64, POLY-109), so no `system:*` marker can post yet.

**Triggers on `journal_entry`** (names carry the firing order, as `membership_03_*` does):
- `journal_entry_10_stamp` BEFORE INSERT, `app.journal_entry_stamp()`, SECURITY DEFINER owner poly_journal, `search_path = ''`. In this order, and **every refusal before the counter is touched**: (1) read the marker; no marker, or kind other than `session` (written by `app.enter_session`, 0015; the kind check's last form is 0017 line 26: `signup`, `auth`, `session`, `system:<job>`) → 42501 `no_actor`; (2) `app.has_role(NEW.entity_id,'manager')` false → 42501 `not_allowed`; (3) `app.posting_date_allowed(NEW.entity_id, NEW.posting_date)` false → refused (seceng's 23514 message); (3a) `reverses_entry_id` or `replaces_entry_id` names an entry that is itself a reversal → 23514 (seceng R5); (4) force `actor_kind = 'user'`, `actor_id = marker user`, `created_txid = pg_current_xact_id()` (top-level id, also in a savepoint); (5) `UPDATE entity_journal_counter SET last_number = last_number + 1 WHERE entity_id = NEW.entity_id RETURNING last_number INTO NEW.journal_number`; no row → 42501 `no_counter`. Step 2 before step 5 is the point: a viewer's refused insert must not hold the counter lock in an aborted, open transaction. The role check is the stamp's own call to `app.has_role` (no own membership join), inside the one definer body, so check-before-lock is statement order in one function, not trigger-name order; there is no separate role pre-trigger (X8). 0034 grants `EXECUTE ON FUNCTION app.has_role(uuid, text) TO poly_journal` under `SET ROLE poly_authz`, nothing on `visible_entities` or `owner_count`, and returns to `poly_owner`; the one pin that moves is the `app.has_role` entry of `packages/db/sql/definers.json` (seceng R12). poly_journal also gets EXECUTE on `app.posting_date_allowed`.
- `journal_entry_20_lines` AFTER INSERT, CONSTRAINT trigger DEFERRABLE INITIALLY DEFERRED, `app.check_entry_balanced()`: the entry has ≥ 2 lines and Σ base_amount = 0, else 23514 `too_few_lines` / `unbalanced_entry`. **This one is not in ARCH §3.2.1**, which puts the trigger on journal_line only: an entry with zero lines never fires a line trigger and would commit.
- `journal_entry_30_mirror` AFTER INSERT, CONSTRAINT trigger DEFERRABLE INITIALLY DEFERRED, `app.check_reversal_mirror()`, SECURITY DEFINER owner poly_journal, `search_path = ''`. Only when `NEW.reverses_entry_id IS NOT NULL`: at commit, the reversal's lines must equal the original's as a set of `(line_no, account_id, currency, -native_amount, -base_amount, fx_rate)`, same count, no extra line on either side; memo is not compared. Else 23514 `journal entry <id> does not mirror <original>`. The entity is equal by the composite FK. Deferred because the reversal's lines are inserted after the entry.
- `journal_entry_90_append_only` BEFORE UPDATE OR DELETE FOR EACH ROW, `app.refuse_posted_change()`, **invoker**, owner poly_owner (so `current_user` is the caller). UPDATE: always 42501 `append_only`, every role. DELETE: allowed only for the purge exception (below), else 42501 `append_only`.
- `journal_entry_91_no_truncate` BEFORE TRUNCATE FOR EACH STATEMENT: always 42501 `append_only`, poly_purge included. TRUNCATE revoked from every login role.

**Triggers on `journal_line`:**
- `journal_line_10_open_entry` BEFORE INSERT, poly_journal definer: the entry's `created_txid = pg_current_xact_id()`, else 42501 `entry_closed`. **Not in ARCH §3.2.** Without it, a manager can append a balanced pair of lines to a committed entry in a later transaction: no UPDATE, no DELETE, balance still zero, entry changed. POLY-109's late-line trigger covers it only once every entry has a chain row.
- `journal_line_20_balanced` AFTER INSERT, CONSTRAINT trigger DEFERRABLE INITIALLY DEFERRED, `app.check_entry_balanced()` (same function, per NEW.entry_id).
- `journal_line_90_append_only`, `journal_line_91_no_truncate`: as on the entry.

`app.check_entry_balanced()` is SECURITY DEFINER owner poly_journal (it already holds SELECT on both tables, ARCH §3.2.9) so RLS can never hide a line from the sum. This adds the stamp, balance, mirror and open-entry functions to poly_journal's list in ARCH §3.3; the alternative (invoker) depends on the inserting role seeing every line.

**Purge exception.** ARCH §3.2.2 names "the entity named in `app.purge_entity`", a setting. The tree forbids it: `tests/db/pgtap/12_sign_in_controls.sql` lines 96–98 pin that no function reads a setting other than `app.actor`, `poly.client_ip`, `poly.user_agent` and `role`, and ARCH §3.3 says the same. My position: DELETE passes iff `current_user = 'poly_purge'` **and** `public.entity.purged_at IS NOT NULL` for `OLD.entity_id`, i.e. the purge tombstones the entity before its first delete. Database state, not a setting, and no existing pin loosened. poly_purge then needs SELECT (id, purged_at) on entity. The criterion's "for the GUC entity" wording is replaced by "for a tombstoned entity". Named at c58ef664 (X1).

**`app.posting_date_allowed(uuid, date) RETURNS boolean`**: SQL, STABLE, returns true. EXECUTE to poly_journal only. **Not** to poly_app: `tests/db/pgtap` pins poly_app at exactly ten app functions (ARCH §3.3).

**Numbering, stated as a contract:** gapless per entity under rollback and savepoint rollback; the counter row lock is held to commit, so a second posting on the same entity waits; different entities never contend. A caller-supplied `journal_number` is **refused for poly_app (42501, no column grant)** and **overwritten** for any role that does hold the column (owner, superuser): both are tested. That splits criterion 3's single word "overwritten" into its two real cases.

### 2.2 `packages/ledger`

Layer map: unchanged — `layers.json` `ledger`: layer 3, no subpaths, allow `["db", "tenancy"]`; ARCH §2's `data-consumes="db tenancy"` matches. Importers: `posting`, `securities`, `reports`, `tax`, `portfolio`, `web` (as `layers.json` already allows). `worker` does not import it. Nothing is confined; no reserved literal is added (the package calls no definer by name; the triggers do the work).

Exports from `src/index.ts`, nothing else:
```ts
type Decimal = string;                       // ^-?\d{1,16}(\.\d{1,4})?$ ; never a JS number
interface LineInput   { accountId: string; currency: string; nativeAmount: Decimal; baseAmount: Decimal; fxRate?: string; memo?: string }
interface EntryInput  { entityId: string; postingDate: string /* YYYY-MM-DD */; description: string; sourceRef?: string; lines: LineInput[] }
interface PostedEntry { id: string; entityId: string; journalNumber: string /* bigint as text */; postingDate: string;
                        actorKind: 'user'|'rule'|'system'; actorId: string; reversesEntryId: string|null; replacesEntryId: string|null }
postEntry(tx: Tx, e: EntryInput): Promise<PostedEntry>
postEntries(tx: Tx, es: EntryInput[]): Promise<PostedEntry[]>            // inserts in ascending entityId order, returns in input order
correctEntry(tx: Tx, originalId: string, replacement: Omit<EntryInput,'entityId'> | null): Promise<{ reversal: PostedEntry; replacement: PostedEntry | null }>
balances(tx: Tx, entityId: string, asOf: string): Promise<{ accountId: string; balance: Decimal }[]>
formatJournalId(n: string): string                                       // 'JE-000214'; six digits minimum, more when needed
class LedgerInputError extends Error { code: 'too_few_lines'|'unbalanced'|'bad_amount'|'bad_date'|'too_many_lines'|'already_corrected'|'is_reversal' }
```
- Every function takes the caller's `Tx` (from `withSession`); the package opens no connection and sets nothing. Identity, role and numbering come from the database.
- App-side checks mirror the database for error messages only (≥ 2 lines, ≤ 500 lines, Σ base = 0, amount pattern): sums in scaled `bigint` (×10⁴), never `Number`. No new dependency.
- `correctEntry`: one call, inside the caller's transaction. Refuses (`is_reversal`) when the original is itself a reversal, and (`already_corrected`) when it is already reversed; the database's unique `reverses_entry_id` is the backstop under concurrency (23505). Writes the reversal first (every line negated, same accounts, currencies, line_no; `reverses_entry_id = original`; **posting_date = the original's**, so balances as of any date reflect the corrected books; `posting_date_allowed` is where a later period lock refuses that), then the replacement (`replaces_entry_id = original`, the caller's date). `replacement = null` writes the reversal only; `reverseEntry` is not exported.
- `balances` sums `base_amount` per account for `posting_date <= asOf`, in SQL.

**Not enforced by the database (app + tests only):** that a replacement's original is reversed in the same transaction; the multi-entity lock order (X4: `postEntries` sorts; no helper function). The mirror is enforced by `journal_entry_30_mirror` (X2).

## 3. ARCH §3.2 against the tree

1. §3.2.2 purge exception reads a setting (`app.purge_entity`); the tree's settings pin (pgTAP 12, ARCH §3.3) forbids it. Position in §2.1.
2. §3.2.1 puts the balance trigger on journal_line only; an entry with no lines commits. Needs the entry-side trigger.
3. §3.2.2 makes posted rows append-only but not closed to new lines; only §3.2.9 (POLY-109) closes them. Needs `journal_line_10_open_entry` now.
4. §3.2.7 / criterion 3 "a caller-supplied number is overwritten": for poly_app the battery's column-grant allowlist (pgTAP 02 `col_allow`) means the column is not granted, so it is refused, not overwritten.
5. §3.3 poly_journal's function list will grow by the stamp, balance and open-entry functions; poly_journal needs EXECUTE on `app.has_role` and `app.posting_date_allowed`.
6. OQ-36 is already settled in §3.1 and the matrix; the OQ row is stale.
7. §3.1's counter row describes `head_number` / `head_hash` as present; they land with POLY-109.
8. Out of scope, noted: matrix row `map-linked-account` names `public.linked_account`; ARCH §3.1 calls the table `provider_account`. For POLY-108 or POLY-64.

## 4. Matrix and test plumbing this issue triggers

- `post-split-group-correct` names only journal_entry and journal_line, so it **becomes active** when they land and needs a probe, or `matrix.test.ts` fails "table landed without its matrix probe". `ACTIVE_AFTER_POLY_62` in `tests/db/matrix.test.ts` grows from six to seven ids. That is a pinned test edit (a tightening); the lead approves it.
- `entity_journal_counter` is in no row: reverse coverage fails. A new row (seceng rules its form; this is the shape I proposed) `journal-counter-read` (tables `[public.entity_journal_counter]`, cells allow/allow/allow, select probe); it is role-scoped (viewer+), so not `unlisted`. A new row is a SECURITY §4.2.1 change, seceng's.
- New `tests/db` file(s) join the **tenancy** area in `DB_AREAS` (infra/ci/changes.mjs); no new area (the KEYS list is pinned).
- Property test: `tests/db/ledger-property.test.ts` with `fast-check`, an exact-pinned root devDependency (seceng R7); seeds logged.

## 5. Assertions that would pass a wrong build (for qa)

1. **Zero-line entry.** Testing balance only with 1+ lines passes a line-only trigger. Insert an entry with no lines, COMMIT → 23514 `too_few_lines`.
2. **Not deferred.** One multi-row `INSERT … VALUES (l1),(l2)` passes a non-deferred row trigger (it fires at statement end). Insert lines in **separate statements**; assert the error is raised by COMMIT; catalog: `condeferrable` and `condeferred` true on both constraint triggers.
3. **Appending to a committed entry.** Commit a balanced entry; in a new transaction insert +X/−X lines on it → 42501 `entry_closed`. Positive case: lines in the entry's own transaction, including inside a savepoint.
4. **Append-only tested as poly_app.** poly_app holds no UPDATE/DELETE/TRUNCATE, so it gets 42501 from privileges with no trigger at all. Run UPDATE, DELETE and TRUNCATE as **poly_owner** (and as superuser for TRUNCATE) and assert the message `append_only`; mutant: trigger dropped → the owner's UPDATE succeeds.
5. **Purge exception tested only positively.** poly_purge DELETE on a tombstoned entity's rows passes; poly_purge DELETE on a live entity → `append_only`; poly_purge UPDATE → `append_only`; poly_purge TRUNCATE → refused.
5a. **ledger_account DELETE tested only through the FK.** A posted-to account is protected by `journal_line`'s FK even with no guard. Use an **unposted** account. poly_purge on a live entity → `42501` `journal rows are append-only`; on a tombstoned entity → deleted, and a live entity's accounts are untouched (count both). poly_owner DELETE → refused by the statement trigger. poly_app UPDATE of name and of parent_id → passes (positive case). Mutants: dropping the row trigger lets the live-entity delete through; dropping the statement trigger lets poly_owner's delete return zero rows with no error.
6. **Actor tested with a default.** A column DEFAULT passes "actor is me". Insert as a role holding the columns, in a transaction with a `session` marker for user A, supplying actor_kind `system` and actor_id B → stored `user` / A. As poly_app supplying them → 42501. No marker → 42501 `no_actor`.
7. **Number tested as poly_app.** Refused by grants even with no trigger. Supply `journal_number = 999` as a column-holding role → stored is counter+1.
8. **Sequence-backed number.** Unique-and-increasing passes a sequence. Post, ROLLBACK, post → same number; post, unbalanced → COMMIT fails → next post reuses it; savepoint rollback likewise.
9. **max()+1 numbering.** Passes every sequential test. Two connections, same entity: the second blocks (`pg_locks` shows it waiting) until the first commits, then gets n+1; if the first rolls back, the second gets n.
10. **Viewer holds the lock.** A viewer's refused insert in a transaction left open (aborted) must not block a manager posting on another connection (`lock_timeout = '1s'`, no 55P03). Mutants: `has_role` stubbed to false inside a rolled-back transaction (a real manager is refused with §5's message), or the check moved after the counter lock inside the stamp (the non-member blocks).
11. **Lock order by input.** A test that always posts A then B passes an unsorted `postEntries`. Run `postEntries([B, A])` and `postEntries([A, B])` concurrently with a barrier → no 40P01; and assert insert order is ascending entityId whatever the input order (mutant: the sort removed → 40P01, made deterministic with a barrier).
11a. **Partial manager, X4.** A caller who manages A but not B: `postEntries` over both, in both input orders and with B's id both below and above A's, is refused (42501) and nothing commits; and B's counter is never touched. Proof: while the refused transaction is still open, a manager of B posts on another connection with `lock_timeout = '1s'` and gets no 55P03, and B's `last_number` is unchanged. Mutants: `has_role` stubbed to false, or the check moved after the counter lock inside the stamp; each turns this red.
12. **Fresh-DB-only counter.** Migrate to 0032, create an entity, migrate to head → its counter row exists at 0; a purged entity gets none.
13. **Composite FK one way only.** (a) line entity = entry's entity, account from another entity → 23503 naming the account FK; (b) line entity = the other entity, its own account, entry of the first → 23503 naming the entry FK. Positive case: same entity passes. (c) Nullable keys: an ordinary entry (no links) and an account with no parent insert; a reversal, a replacement or a parent naming another entity's row → 23503 naming that FK. Catalog: `confmatchtype = 's'` on the three keys, and `attnotnull` on `entity_id` of ledger_account and journal_entry. A MATCH FULL build fails the first positive case; a nullable `entity_id` fails the catalog pin.
14. **NaN and Infinity.** `'NaN'` base or native amount → 23514; `'Infinity'` → refused by the typmod (22003); `posting_date = 'infinity'` → 23514. Scale 5 (`0.00001`) is rounded by numeric(20,4) silently: the package must refuse it (`bad_amount`) before the database sees it.
15. **Float sums in TS.** `0.1 + 0.2 − 0.3` lines must post (a float sum refuses them); `0.0001` and `−0.0001` post; 16 integer digits post, 17 are refused.
16. **correctEntry counted, not checked.** Assert the reversal's lines are the exact negation (account, currency, line_no, amounts), `reverses_entry_id` and `replaces_entry_id` set, numbers n+1 then n+2, reversal dated as the original. Unbalanced replacement → neither entry persists and the counter is unchanged. Second correction of the same original → `already_corrected` and, through raw SQL, 23505. Correcting a reversal → `is_reversal` in TypeScript, and through raw SQL (bypassing the package) → 23514 from the stamp trigger.
16a. **Mirror checked in TypeScript only (X2).** `correctEntry` always writes a true mirror, so its tests pass with no database check. Through raw SQL as a manager, insert a reversal of a committed entry whose lines are balanced but differ: one amount changed (+10/−10 against an original of +7/−7), one account swapped, one line missing (three-line original, two-line reversal), one extra line. Each gets 23514 with the mirror message, raised at COMMIT. Positive case: an exact mirror commits, and so does a mirror inserted line by line in separate statements. Mutant: the mirror trigger dropped makes each case commit. Catalog: `condeferrable` and `condeferred` are true.
17. **posting_date_allowed only called, never wired.** Replace it in the test database with one returning false → posting refused `posting_date_not_allowed`. Returns true by default. poly_app has no EXECUTE on it; the ten-function pin is unchanged.
18. **Trial balance trivially zero.** A `balances()` returning nothing passes "Σ = 0". Over ≥ 200 random postings across ≥ 2 entities, including corrections and refused unbalanced attempts: per entity Σ balances = 0, at least one balance non-zero, and each balance equals an independent SQL sum as superuser.
19. **Catalog.** Each poly_journal function is attached only to its intended table (pg_trigger.tgfoid → tgrelid); a direct call fails; the stamp, balance, mirror and open-entry functions are SECURITY DEFINER owned by poly_journal with `search_path = ''`; the append-only function is invoker.
20. **Matrix.** `post-split-group-correct` active with a probe: manager/owner insert allowed, viewer/outsider denied; the active pin is seven ids.
21. **Bounds.** description 500/501, source_ref 200/201, memo 500/501, account number 20/21, name 120/121, line_no 500/501 (and 500/501 lines in the package), currency `USD` / `usd` / `USDX`.

## 6. Against security-conditions.md (read at 19efbaf0)

**Adopted; these override §2 and §5 where they differ:**
- Every SQLSTATE and message in security-conditions §1–§7 replaces the tokens in §2.1 (`too_few_lines`, `append_only`, `entry_closed`, `no_actor`, `no_counter`, …). qa asserts seceng's texts. Exception: `posting_date_allowed`'s message is seceng's, its caller is as in crossing X3.
- Append-only form per seceng §3 / R1: statement-level and row-level BEFORE UPDATE OR DELETE plus BEFORE TRUNCATE, all `ENABLE ALWAYS`, invoker; the counter gets the DELETE/TRUNCATE refusal and the BEFORE UPDATE "moves by one" trigger (§5). The per-role result table in R1 is the test plan.
- The two-entry `+10/−5`, `+5/−10` case (§1), `MATCH SIMPLE` (not seceng §6's MATCH FULL) on the three composite keys with a nullable member, no cascading FK (0.6), the backfill under `SET ROLE poly_journal` (R3), refusal of correcting a reversal (R5).
- `fast-check` as a pinned devDependency (R7) instead of my seeded PRNG.
- poly_purge also gets SELECT + DELETE on `ledger_account` (§8 table).
- B4: a zero `base_amount` is allowed (an FX line can round to zero); a zero `native_amount` is not (§2.1 CHECK), so two all-zero lines cannot form an entry.

**Named by the lead at c58ef664 (frozen for the build):**
- X1 purge exception: the tombstone form (§2.1). No setting is read, so pgTAP 12 and pgTAP 02 `raw_context_read` stand unmodified.
- X2 mirror: the database refuses a reversal that is not a mirror, through the deferred trigger `journal_entry_30_mirror` (§2.1). Assertion 16a.
- X3 `posting_date_allowed`: called from the poly_journal stamp trigger; EXECUTE for poly_journal only.
- X4 lock order: there is no helper; `postEntries` sorts the entities. Assertions 11 and 11a.
- X5 the marker kind is `session` (corrected at bd2940ac; `web` was dropped by 0017).
- X6 poly_worker gets no grant on the journal tables or the counter in this loop.
- X8 the role check: the stamp definer calls `app.has_role` itself; poly_journal gets EXECUTE on it only; no `journal_entry_05_role` trigger (d7415c12).
- X7 the counter is `public.entity_journal_counter`, and it gets a matrix row whose form seceng rules. The active-row pin moves from 6 to 7 after qa reviews it as-was against as-now.

## 7. Answers to the inventory and the lead's questions

**Q1 OQ-36.** The ruling stands as §1: `public.ledger_account`, the minimal schema. **The stale document is ARCH**: OQ-36's text says the matrix names `public.account`. The matrix (`read-books`, `chart-rules-edit`) and ARCH §3.1 already name `public.ledger_account`, and `matrix.test.ts` pins it. OQ-36 closes in the ARCH edit after green.

**Q2 Counter backfill and creation.**
- *Where:* in the rules migration (below), never in a trigger at first use. Contract: after migrate there is exactly one counter row, at `last_number = 0`, per entity with `purged_at IS NULL`, and none per tombstone. A purged entity's counter is gone with its rows, and a posting to it fails closed.
- *How:* the migration's backfill runs under `SET ROLE poly_journal` through its INSERT policy (seceng R3). The entity table is under FORCE RLS, so poly_journal needs a read of `entity (id, purged_at)` for that one statement. The migration grants SELECT (id, purged_at) plus a policy `TO poly_journal USING (purged_at IS NULL)`, runs the INSERT … SELECT, then **drops the policy and revokes the grant in the same file**, and returns to `poly_owner`. End state: poly_journal holds no read on entity (the AFTER INSERT trigger uses `NEW.id` only). Exact conditions and the end-state test are seceng R11: column-exact grant, `USING (purged_at IS NULL)`, one `INSERT … SELECT` with **no `ON CONFLICT`** (a conflict fails the migration), policy dropped and grant revoked in the same file.
- *Replica-mode entities (the e2e fixture at passkey-fixtures.ts:37):* **the counter-creation trigger is `ENABLE ALWAYS`**, like seceng's append-only triggers. Every entity row, however inserted, then gets its counter. The fixture keeps its replica mode, which it uses on purpose to skip `seat_creator`, and is not changed.
- *Rejected: a counter created on first use.* It would be a second INSERT path into the counter, run on behalf of whoever posts. That undoes "the AFTER INSERT trigger is the only counter INSERT, so no caller can pre-seed a head", which POLY-109 depends on.
- *Restore:* no script sets replica mode (lead's grep). A data-only `pg_restore --disable-triggers` also disables ALWAYS triggers, so a restored counter row never collides with a trigger-made one. devops confirms against the INFRA restore drill (seceng B3).
- *A posting to an entity with no counter row:* refused. seceng's code and message: `P0002`, `no journal counter for entity <id>`. It is never auto-created.

**Q3 Two migrations.** `0033_ledger_tables.sql` is generated by drizzle from `packages/db/src/schema/ledger.ts`. It holds the four tables, their keys, CHECKs and FKs, ENABLE + FORCE RLS, and `REVOKE ALL … FROM PUBLIC`; no grant to any login role. `0034_ledger_rules.sql` is custom. It holds the functions under `SET ROLE poly_journal` (CREATE on `app` granted and revoked inside the file), the triggers (ALWAYS where ruled), the policies, the grants, the backfill, and it ends on `poly_owner`. This follows the tree's pattern (0002/0003, 0012/0013, 0020/0021).
- It costs nothing in safety: `packages/db/src/migrate.ts` applies every pending migration in one transaction, so staging never sits between the two files.
- It costs nothing in test time: the whole `tests/db` folder runs for one new migration or two.
- If drizzle cannot express a FORCE or a composite FK, those statements move to 0034. Nothing in 0033 grants anything.

**Q4 Property-test library.** `fast-check` is **not** in `pnpm-lock.yaml` (grep: no `fast-check`, no `pure-rand`), so it is a new dependency.
- Acceptable as seceng R7 words it: an exact-version root devDependency, with the lockfile integrity hash committed.
- The test is `tests/db/ledger-property.test.ts`, at the repository root. It needs the real triggers, so it cannot run as a package unit test, and `tests/db` is run from the root package. It joins the **tenancy** area in `DB_AREAS`.
- `packages/ledger` unit tests (decimal sums, sort order, input checks) use plain cases and take no dependency.

**Seceng §2 (no line on a posted entry): agreed, this loop**, in the form of §2.1. The entry carries `created_txid xid8`, forced by the stamp trigger to `pg_current_xact_id()`, which is the top-level id even inside a savepoint. A BEFORE INSERT trigger on `journal_line` compares it. Not `xmin`. It does not belong in POLY-109: until every committed entry has a chain row, the late-line trigger there does not cover entries posted before it lands.

**Seceng §5 (role check before the counter): agreed**, and it is §2.1 step 2. RLS WITH CHECK runs after BEFORE triggers, so without the check a refused insert would still lock the counter. The non-member case must return before `lock_timeout` (assertion 10).

**Seceng's other items against ARCH §3.2 and §2:**
- Statement plus row append-only triggers: adopted (§6). This also answers inventory contradiction 3. The statement trigger fires before RLS filters any row, so the refusal is a SQLSTATE, never zero rows, and no permissive DELETE policy is added.
- Both composite keys on the line, no cascading key, no journal write for poly_worker, and the balance check queued from journal_entry too: each agrees with §2.1.
- The only contradictions with ARCH §3.2 are the ones already listed in §3 (items 1–4). Each is an ARCH edit after green.

**Inventory contradictions 2, 4, 5, 7:**
- 2: the purge exception is built and tested here; the purge function is POLY-114 (seceng R2). The form is X1 (tombstone).
- 4: only the two journal tables become append-only here.
- 5: the counter carries `last_number` only.
- 7: agreed, the counter-creation function is a poly_journal definer.

**Inventory item 7 (lock order):** X4, no helper; `postEntries` sorts. Item 10: Q4 above.

## 8. Build review (architect, at e1dafb65)

I read `packages/db/migrations/0033_ledger_tables.sql`, `0034_ledger_rules.sql`, `packages/ledger/src/index.ts`, `packages/db/sql/definers.json`, the matrix rows and the `tests/db/ledger-*.test.ts` titles, against §1, §2, §5 and the lead's comments. I ran nothing: the run of record is the lead's, on e1dafb65. A test cited below as covering an assertion is cited by file and title; its pass is the lead's run, not mine.

**Contracts**

| Contract | Result | Where |
|---|---|---|
| `ledger_account` columns, CHECKs, `UNIQUE (entity_id, id)` and `(entity_id, number)`, parent key | met | 0033:57–76, 85 |
| `journal_entry` columns, bounds, links, unique reverses/replaces, one-link and not-self CHECKs | met | 0033:8–32, 80–81 |
| `journal_line` columns, `numeric(20,4)`, NaN and zero-native CHECKs, `line_no` 1–500, both composite FKs | met | 0033:35–54, 82–83 |
| counter: `last_number` only, CHECK ≥ 0 | met | 0033:1–5 |
| Composite keys with a nullable member are MATCH SIMPLE; `entity_id` NOT NULL | met (default match type) | 0033:80–81, 85 |
| No cascading key | met | 0033:77–85 |
| FORCE RLS, REVOKE PUBLIC, poly_app column grants as ruled, no poly_worker grant (X6) | met | 0034:9–22 |
| Policies: viewer+ read, manager+ insert, poly_journal and poly_purge role-targeted | met | 0034:24–60 |
| Append-only: statement and row triggers, BEFORE TRUNCATE, invoker, ENABLE ALWAYS, on four tables (ledger_account DELETE only) | met | 0034:64–114 |
| Purge exception in the tombstone form (X1) | met | 0034:80–82 |
| has_role EXECUTE for poly_journal under SET ROLE poly_authz (X8) | met | 0034:117–119 |
| Stamp order: marker → `session` kind → has_role → posting_date_allowed → reversal-of-reversal → counter UPDATE → force actor, number and created_txid | met | 0034:145–184 |
| `posting_date_allowed` returns true, EXECUTE poly_journal only (X3) | met | 0034:126–130 |
| Counter created by an ENABLE ALWAYS AFTER INSERT trigger on entity; P0002 when absent | met | 0034:133–141, 262–264, 175–176 |
| Line only in its entry's transaction (created_txid, not xmin) | met | 0034:214–227, 267–268 |
| Balance: deferred constraint triggers on entry and line, per entry, definer | met | 0034:231–254, 269–274 |
| Mirror (X2): deferred, both-way EXCEPT over the ruled tuple, memo excluded | met | 0034:188–210, 271–272 |
| Backfill per R11 (column-exact, live only, no ON CONFLICT, cleaned up) | met | 0034:278–284 |
| Ends on poly_owner, CREATE on app revoked | met | 0034:289–290 |
| Definer allowlist: five poly_journal functions with `execute: []`, has_role gains poly_journal | met | definers.json diff |
| `packages/ledger` exports exactly §2.2's | met | index.ts:9–47, 56, 129, 141, 154, 186 |
| Amounts as scaled bigint, no Number; bounds 16.4 digits, 500 lines, fx 10.10 | met | index.ts:50–87 |
| `postEntries` inserts in ascending entity_id, returns in input order (X4) | met, follow-up F1 | index.ts:141–147 |
| `correctEntry`: refusals first, replacement validated before any insert, reversal (negated, original's date) then replacement | met | index.ts:154–183 |
| `balances` in SQL, `posting_date <= asOf` | met | index.ts:186–194 |
| `formatJournalId` | met | index.ts:56–58 |
| Layer map unchanged; `fast-check` exact-pinned root devDependency | met | layers.json (no diff), package.json |
| Matrix: `journal-counter-read` and the two `post-split-group-correct` probes, which run | met | permission-matrix.json; ledger-matrix.test.ts |

**§5 assertions:** each has a test.

| # | Test file — title |
|---|---|
| 1 | ledger-tables — "an entry with no lines is refused at commit" |
| 2 | ledger-tables — "separate statements, balanced by commit" + "unbalanced … refused at commit"; deferral catalog pin |
| 3 | ledger-rules — "a balanced pair added to a committed entry in a later transaction is refused" + savepoint positive |
| 4 | ledger-append-only — R1 per-role rows (owner, superuser, replica) |
| 5, 5a | ledger-append-only — X1/R2 describe, incl. "UNPOSTED account of a live entity" and the row-trigger-layer case |
| 6 | ledger-rules — "a role holding the columns … is overwritten"; "poly_app supplying … 42501" |
| 7, 8 | ledger-numbering — "999 is overwritten"; ROLLBACK, COMMIT-refusal and savepoint reuse |
| 9 | ledger-numbering — concurrency describe |
| 10 | ledger-rules — "a viewer's refused insert, its transaction left open, does not block" + "refused at once while a manager holds the counter lock" + has_role stub |
| 11, 11a | ledger-posting — X4 describe |
| 12 | ledger-migration — "exactly one counter row, at 0, per live entity, and none for the tombstone" |
| 13, 13(c) | ledger-rules — composite-key describe incl. the MATCH SIMPLE / NOT NULL catalog pin |
| 14 | ledger-tables (NaN, Infinity) + ledger-bounds (infinity date, fifth decimal) |
| 15 | packages/ledger input.test.ts — amounts describe |
| 16, 16a | ledger-posting — correctEntry describe; ledger-mirror — eight refusals + two positives |
| 17 | ledger-mirror — posting_date_allowed describe, incl. "counter is unchanged after it" |
| 18 | ledger-posting — balances "not trivially zero"; ledger-property — 200+ operations |
| 19 | ledger-numbering — poly_journal functions describe; ledger-append-only catalog pins |
| 20 | ledger-matrix |
| 21 | ledger-bounds |

**Drift from the ruling:** none that changes a contract.
- FORCE RLS and `REVOKE … FROM PUBLIC` are in 0034, not 0033 as §7 Q3 said. Harmless: both files apply in one transaction, and nothing is granted before them.
- Trigger names not ruled in §2.1: `*_05_refuse` (statement) and `entity_90_journal_counter`.
- `posting_date_allowed` is owned by poly_journal, which §2.1 did not specify.

None needs a change.

**Findings**

- **Must-fix:** none.
- **F1 (follow-up, POLY-64):** `postEntries` sorts ids by JS string order (index.ts:143). Postgres orders uuids by byte value, which matches only for lower-case input. A caller passing upper-case ids could take two entities' locks in the opposite order to another caller. The cost is liveness only: a deadlock is detected (40P01) and one side aborts, losing no integrity. Fix: compare `entityId.toLowerCase()`. Land it with POLY-64, the first multi-entity caller.
- **F2 (follow-up):** the balance trigger fires once per line and sums the whole entry each time, so a 500-line entry does about 125,000 line reads at commit (unmeasured). Measure the cost of the 500-line bound before POLY-64's grouped posting uses it.
- **F3 (open, qa):** red-run.md records the "own membership join, not has_role" mutant as invalid on its first run, with the corrected mutant waiting on a re-run. Assertion 10's has_role-stub test covers the same contract, so this does not block my review; qa closes it.
- **F4 (follow-up):** `packages/ledger/src/index.test.ts` is still the stub "ledger stub loads". Remove it, or replace it with an export-set pin naming §2.2's exports, so an added export becomes a visible change.
- **F5 (note):** the reversal's description is `Reversal of <uuid>` (index.ts:171). This is user-visible text; the ux-designer should word it before the "Correct entry" screen ships (DESIGN).
