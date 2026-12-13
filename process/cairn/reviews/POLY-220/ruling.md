# POLY-220 ruling: custodial accounts without a feed (architect)

**Read against:**
- the design @ `56721099` (`docs/DESIGN/styled-screens/custodial-feeds.html`, 50 states);
- the Principal's picks P1–P5 and the lead's A1–A3, D1–D3 and U1, on POLY-220.md @ `3f6b58c0`;
- U2–U7 as answered in `open-points.md` @ `4c56c998`;
- seceng's conditions PC1–PC12, §7 and §8 @ `ac530df2`, and its ruling changes B1–B6 (§9 @ `fe861d6d`) (`seceng-conditions.md`).

Seceng writes its binding SC set against this file's sha. POLY-216's ruling (`reviews/POLY-216/ruling.md`) and POLY-211's stand wherever this file is silent. Error codes and database texts here are exact, and tests take them from here.

**Counts** are read at the tree `ac530df2`:
- `ERROR_CODES` 49; registry operations 38 (by `method:` count); `definers.json` 132; `LEDGER_TRIGGERS` 126;
- the latest migration is 0054; the export's `exported` list has 15 tables.

## 0. In one paragraph

A custodial account's **locked account** (a card's one liability account, or the cash sub-account of a checking, savings or brokerage account) is kept by hand on every day no feed covers. Each feed is a stored, half-open date range `[start, end)` (industry term: the import cut-over and cut-off dates), recorded in an insert-only table.

- **Start:** picked by a manager at the map that opens the feed (with step-up), after every live hand line on the account. A manager may move it, with step-up and a reason.
- **End:** written automatically, with step-up, when a manager's unmap or unlink leaves the account with no provider account mapped on a linked connection. It is the day after the latest bank row, import or adjustment.
- **The invariant:** no day of one locked account holds both a live hand line (`manual` or `opening`) and a bank transaction, posted or postable.
  - Adjustments live inside ranges.
  - Bank rows outside every range are kept, listed with why, and never posted.

R-47 closes when this is built (P6, the Principal's, at the build review).

## 1. The rules

| # | Rule |
|---|---|
| F0 Range | A row of `custodial_feed_range` is one version of one feed. The **current** ranges of a custodial account are its versions that no later version supersedes (`custodial_feed_current`, §3.2). `[starts_on, ends_on)`, where `ends_on` NULL is open. A custodial account has at most one open range. No two current ranges of one account overlap. An empty range (`ends_on = starts_on`) is allowed and covers no day. |
| F1 Covered | Day D of custodial C is **covered** when a current range of C has `starts_on <= D AND (ends_on IS NULL OR D < ends_on)`. One SQL function answers it: `app.feed_start_at(entity, custodial, D) → date`, the covering range's start, or NULL (§3.3). Every rule below reads it, and no reader recomputes it. |
| H1 `manual` | A `manual` line may name C's locked account when it is active and the entry's `posting_date` is **not covered**. Other custodial sub-accounts stay closed. |
| H2 `opening` | POLY-211's rules hold (two lines, one on 3100, one live opening per account). On a locked account: when C has any current range, the opening is dated **before the earliest current `starts_on`** and before the earliest live non-opening line on the account (POLY-216 F1's two clauses, the first now reading the stored start). With no range it is a hand-kept account's opening (O1, O2 only). |
| H3 `adjustment` | POLY-216 R1–R6 and R12 hold. The date must be **covered** (A1: an ended range counts). With no current range the refusal is `not_adjustable` (A2). With a range, a date outside it is `before_feed`. Offset: 3200 or the non-custodial hand predicate (A3). |
| H4 Import | An `import` entry is refused at commit when any raw row it consumes is dated on a day **not covered** for the custodial account its provider account is mapped to now. R10 (`check_import_opening`) is unchanged. |
| S1 Start at the map | P1: every map of a provider account to a custodial account **with no open range** opens a range. It needs a start: `start <= today UTC + 1` (D1's bound) and `start >=` the end of C's latest current range. It must also be **later than** every live `manual` or `opening` line on C's locked account. A map into an account with an open range is refused (`feed_open`, U7). So a map never joins a range at runtime; joins exist only from the backfill (§3.7). The provider account's connection must be `linked`. |
| S2 Move | Any manager or owner (P4), either direction, on the **open** range only (an ended range's start is not movable; its days are corrected by reversing what sits in them). A move needs a reason: 1 to 500 code points of its NFC form, no control or bidirectional character (POLY-216 R5's rule). **Earlier** to S′: refused when a live `manual` or `opening` line is dated on or after S′ (`hand_entry_after`), or S′ is before the end of the previous current range (`feed_overlap`). **Later** to S′: refused when a live `import` or `adjustment` line on the locked account is dated **on or after the current start and before S′** (`import_posted`; seceng B6), or S′ > today UTC + 1 (`future_date`). A move never changes an end. |
| E1 Automatic end | P3: when a manager's action leaves C with an open range and **no provider account mapped to C on a `linked` connection**, the range ends in that transaction. Such an action is an unmap of the last such provider account, a remap of it away, or `app.unlink_connection` on its connection. `ends_on` = 1 + the greatest of three, read under the entity lock (PC7): every raw row, any status, of the provider accounts mapped to C; every live `import` line on C's locked account; every live `adjustment` line on it. It is never below `starts_on`. An unmap is admitted whatever the connection's state, so a feed whose connection has gone quiet can always be ended. A provider account mapped on an `unlinking` or `unlinked` connection does not keep a range open. |
| E2 What never moves a range | Revocation by the provider, the worker's `unlinking → unlinked`, the `connection_revoke` job, an ingest, a `tracked` change, deleting an unposted raw row, or an unmap or unlink that leaves another mapped provider account on a linked connection (PC5). The worker writes no range. |
| P1 Step-up (the Principal's P2) | Enforced in the database (`app.step_up_fresh()`, the text `step_up_required`, 42501) on: a map that opens a range, an unmap or remap that ends one (E1), and a move. Unlinking keeps its own. A map or unmap that changes no range needs none. |
| A1 Record (P5) | Every range write inserts a version row: `kind` (`backfilled`, `started`, `moved`, `ended`), the dates, `actor_user_id`, `created_at`, a required `reason` on `moved`. An `audit_event` is written in the same transaction (`custodial_feed.started`, `.moved`, `.ended`; payload `custodial_account_id`, `range_id`, `from`, `to`; no reason, no amounts). Every move is listed on the card, newest first. No mail. |
| V1 Held rows | A raw row whose provider account is mapped to C and whose date is not covered is **held**. It is listed on For review with why and no Review (U1). The account card counts it and lists it read-only for every member (PC8). Rows of an unmapped provider account keep today's behaviour (refused `has no custodial account`). |

## 2. Who may do what

| Action | Path | viewer | manager | owner | step-up |
|---|---|---|---|---|---|
| Hand entry, opening or adjustment on a locked account | `POST …/journal-entries` | 403 | ✓ | ✓ | none |
| Map that opens a range | `PATCH …/provider-accounts/{pa}` → `app.map_provider_account` | 404 | ✓ | ✓ | **yes** |
| Unmap or remap that ends a range | same | 404 | ✓ | ✓ | **yes** |
| Unmap or remap that changes no range | same | 404 | ✓ | ✓ | none |
| Unlink a connection (may end ranges) | existing route → `app.unlink_connection` | as today | own links | any | yes (existing) |
| Move a feed start | `POST …/custodial-accounts/{ca}/feed-start` → `app.move_feed_start` | 403 | ✓ | ✓ | **yes** |
| Preview a move | `GET …/custodial-accounts/{ca}/feed-start?date=` | 403 | ✓ | ✓ | none |
| Read ranges, moves, held rows | card read; `GET …/custodial-accounts/{ca}/held` | ✓ | ✓ | ✓ | none |

A non-member, an unknown or malformed entity or id, a foreign custodial or provider account, and a locked seat all get one identical 404 (C-96).

**The order in `app.map_provider_account`** (seceng B3):
1. a session user;
2. the role and an unlocked seat on `p_entity`; the provider account in `p_entity`; `p_custodial`, when not NULL, in `p_entity`. Each fails with the one `not_found`, and each is filtered by `p_entity` in the definer, never through RLS;
3. the entity lock;
4. whether the call opens or ends a range, then `step_up_fresh` when it does;
5. the dates.

**The order in `app.move_feed_start`:** step-up first (it is unconditional, so it reveals nothing), then the order above from step 1.

## 3. Migration 0055 (`0055_custodial_feeds.sql`, custom, one file)

Order: the table, view, grants, policies and FORCE as `poly_owner`; the helper and definers as their owners; the triggers; the backfill and its postcondition as `poly_journal` (the read names its role; `poly_journal`'s policies are `USING (true)`, so FORCE does not hide rows, as POLY-109 H31 asks); `CREATE` on `app` revoked from each owner at the end, as in 0053/0054.

### 3.1 The table `public.custodial_feed_range`

| Column | Type and rule |
|---|---|
| `id` | uuid PK, `gen_random_uuid()` |
| `entity_id` | uuid NOT NULL |
| `custodial_account_id` | uuid NOT NULL; FK `(entity_id, custodial_account_id)` → `custodial_account (entity_id, id)` |
| `feed_id` | uuid NOT NULL: the first version's `id` (one feed, all its versions) |
| `supersedes_id` | uuid NULL, UNIQUE; FK `(entity_id, supersedes_id)` → this table `(entity_id, id)` (a `UNIQUE (entity_id, id)` is added for it) |
| `kind` | text NOT NULL, `CHECK (kind IN ('backfilled', 'started', 'moved', 'ended'))` |
| `starts_on` | date NOT NULL |
| `ends_on` | date NULL; `CHECK (ends_on IS NULL OR ends_on >= starts_on)` |
| `connection_id`, `provider_account_id` | uuid NULL, both or neither: the provider account the feed was opened with (the card's "fed by"). FK `(entity_id, connection_id, provider_account_id)` → `provider_account (entity_id, connection_id, id)`. NULL on a backfilled range with no mapped provider account |
| `reason` | text NULL, `CHECK (reason IS NULL OR char_length(reason) BETWEEN 1 AND 500)`, plus `CHECK (kind <> 'moved' OR reason IS NOT NULL)`. Both are non-NULL booleans on every row (the NULL-passing trap, POLY-216 SC1) |
| `actor_user_id` | uuid NULL (NULL only on `backfilled`); `CHECK ((kind = 'backfilled') = (actor_user_id IS NULL))` |
| `created_at` | timestamptz NOT NULL default `now()` |

Grants and policies:
- `poly_app`: SELECT, policy `entity_id = any(app.visible_entities())`. No INSERT, UPDATE or DELETE.
- `poly_journal`: SELECT, INSERT, policies `USING (true)` / `WITH CHECK (true)`.
- `poly_purge`: DELETE, as other journal tables.
- `poly_worker`: nothing.
- ENABLE and FORCE ROW LEVEL SECURITY.

### 3.2 The view `public.custodial_feed_current`
- **Definition:** `WITH (security_invoker = true)`, `SELECT r.* FROM public.custodial_feed_range r WHERE NOT EXISTS (SELECT 1 FROM public.custodial_feed_range s WHERE s.entity_id = r.entity_id AND s.supersedes_id = r.id)`.
- **Grants:** SELECT to `poly_app` and `poly_journal`.
- **Export:** none. The export reads tables only (`relkind IN ('r','p')`), so the view is not exported.

### 3.3 `app.feed_start_at(p_entity uuid, p_custodial uuid, p_day date) RETURNS date`
- **Form:** `LANGUAGE sql STABLE`, SECURITY INVOKER, `SET search_path = ''`, owner `poly_journal`.
- **Body:** `SELECT c.starts_on FROM public.custodial_feed_current c WHERE c.entity_id = p_entity AND c.custodial_account_id = p_custodial AND c.starts_on <= p_day AND (c.ends_on IS NULL OR p_day < c.ends_on)`. F0 guarantees at most one row.
- **EXECUTE:** `poly_app`, `poly_journal`.
- **One text, three callers:** L3/M1 (as `poly_journal`), and `accountFacts` and the reads (as `poly_app` under RLS) all call it. The hand predicate's date term is this one text, pinned in `prosrc` (PC2, PC11).

### 3.4 The guard `app.guard_feed_range()`
- **Form:** INVOKER, owner `poly_owner`. It is invoker so `current_user` names the writer. It is not in `definers.json`, which lists definers only. seceng §7.2's pin is carried by `tgenabled`, `LEDGER_TRIGGERS` and `gate-check.sql`.
- **Trigger:** `custodial_feed_range_10_guard BEFORE INSERT OR UPDATE OR DELETE FOR EACH ROW`, ENABLE ALWAYS.

| Operation | Rule |
|---|---|
| UPDATE | refused `feed ranges are append-only` (42501) |
| DELETE | admitted only for `poly_purge` on a purged entity (`refuse_journal_row`'s test); otherwise the same refusal |
| INSERT | Refused `feed ranges are written by their definers` (42501) unless `current_user = 'poly_journal'`. Then, **first**, `SELECT 1 FROM app.entity_write_seq WHERE entity_id = NEW.entity_id FOR UPDATE`, and when no row is found it raises `entity % has no write sequence` (XX000) (seceng §7.1, SC2). Then **the version rules** (seceng B4), each refused `custodial account % feed version is not valid` (23514): `supersedes_id` is NULL exactly when `kind IN ('backfilled', 'started')`; otherwise the superseded row is current and open (`ends_on IS NULL`) and has the same `entity_id`, `custodial_account_id` and `feed_id`; a `moved` version keeps `ends_on` NULL; an `ended` version keeps `starts_on` equal to the superseded row's. Then refused `custodial account % feed ranges overlap` (23514) when NEW overlaps a current range of the same account other than the one it supersedes, or would leave two open ranges |

- **Grant:** `poly_journal` holds `UPDATE` on `app.entity_write_seq` today (the bump), and `FOR UPDATE` needs only that.

### 3.5 The definers (owner `poly_journal` unless named; `SET search_path = ''`)

| Function | Called by | Does |
|---|---|---|
| `app.map_provider_account(p_entity uuid, p_pa uuid, p_custodial uuid, p_start date) RETURNS void` | `poly_app` (EXECUTE) | Follows §2's order (B3). Locks `entity_write_seq` and asserts `FOUND` (XX000 `entity % has no write sequence`), then the provider account row `FOR UPDATE`. (a) Ends C₀'s open range by E1 when the provider account leaves custodial C₀ and no other provider account mapped to C₀ is on a `linked` connection. E is computed **before** the leaving provider account's `custodial_account_id` changes, so its own rows count (SC6). Step-up is required for this. (b) When `p_custodial` is not NULL, applies S1. `p_start` NULL is refused `feed start is required` (22023). Inserts a `started` version, and step-up is required. (c) Sets `custodial_account_id = p_custodial`, `tracked = (p_custodial IS NOT NULL)`. `provider_account_50_audit` fires as today. A call that changes nothing is a no-op |
| `app.move_feed_start(p_entity uuid, p_custodial uuid, p_start date, p_reason text) RETURNS date` | `poly_app` | Follows §2's order: step-up first. The reason is checked in the definer (seceng B5): refused `feed move reason is not valid` (22023) unless it is in NFC form (`p_reason IS NFC NORMALIZED`), 1 to 500 code points, and holds no character of `[[:cntrl:]]` or U+061C, U+200E, U+200F, U+202A–U+202E, U+2066–U+2069. The route answers 400 `invalid`, POLY-211's mapping of `bad_text`. Then S2. Inserts a `moved` version that supersedes the open one, keeping `feed_id`, `ends_on` NULL and the provider. Returns the new start. A custodial account with no open range is refused `not_found` (P0001; route 404) |
| `app.end_connection_feeds() RETURNS trigger` | trigger `provider_connection_46_feed_end AFTER UPDATE OF state … FOR EACH ROW WHEN (OLD.state = 'linked' AND NEW.state = 'unlinking')`, ENABLE ALWAYS | Locks `entity_write_seq` first and asserts `FOUND` (the AFTER row trigger runs before the statement's write-sequence bump, so it does not hold that lock yet). For each custodial account with an open range and no provider account mapped on a `linked` connection now, writes an `ended` version by E1. `actor_user_id` is `app.current_user_id()`, the unlinking manager; `unlink_connection` already refused any other caller |
| `app.check_import_feed() RETURNS trigger` | `journal_entry_48_import_feed AFTER INSERT ON journal_entry DEFERRABLE INITIALLY DEFERRED FOR EACH ROW`, and **`draft_48_import_feed AFTER UPDATE OF entry_id ON public.draft DEFERRABLE INITIALLY DEFERRED FOR EACH ROW`** (seceng B1, the pair `check_import_entry` uses at `0040:397–400`), both ENABLE ALWAYS | The entry is `NEW.id` on `journal_entry` and `NEW.entry_id` on `draft` (NULL returns). Returns at once unless `source_ref = 'import'`. H4: refuses `raw transaction % is dated on a day its account keeps by hand` (23514), naming the earliest such row |
| `app.audit_feed_range() RETURNS trigger`, owner **`poly_govern`** | `custodial_feed_range_50_audit AFTER INSERT FOR EACH ROW`, ENABLE ALWAYS | Inserts the `audit_event` of A1. `backfilled` writes none. The actor follows `audit_provider_account_mapped`'s pattern |

**Refusal texts** (23514 unless named):
- `custodial account % has an entry by hand dated on or after %` → `hand_entry_after`;
- `custodial account % already has an open feed` → `feed_open`;
- `custodial account % feed start reaches into an earlier feed` → `feed_overlap`;
- `custodial account % has an import or adjustment dated before %` → `import_posted` (counted only on or after the current start, B6);
- `feed move reason is not valid` (22023) → 400 `invalid`;
- `feed start % is after today` → `future_date`;
- `provider account % is not on a linked connection` → `link_unavailable`;
- `step_up_required` (42501) → 403 `step_up_required`;
- `not_found` (P0001) → 404.

**New grants:**
- to `poly_journal`: `EXECUTE` on `app.step_up_fresh()` and `app.seat_locked(uuid, uuid)`; `SELECT (id, entity_id, state)` on `provider_connection`, with `CREATE POLICY provider_connection_journal_select ON public.provider_connection FOR SELECT TO poly_journal USING (true)` (the table is FORCE RLS: without the policy every read returns zero rows; seceng B2); `SELECT (connection_id)` on `provider_account` (beside its `id, entity_id, custodial_account_id`); `UPDATE (custodial_account_id, tracked)` on `provider_account`, with a `poly_journal` UPDATE policy `USING (true)`;
- to `poly_govern`: INSERT on `audit_event`, as it already holds.

**Revoked:** `poly_app`'s `UPDATE (custodial_account_id)` on `provider_account` (`0038:62`). `poly_app` keeps `UPDATE (tracked)` alone (seceng §7, D1).

### 3.6 Replaced functions (2), each diffed against its 0054 body

**`app.check_manual_line()`:**
- **L3 widens:** the hand predicate, or the locked account (the `check_import_entry` definition) with `inactive_at IS NULL AND app.feed_start_at(NEW.entity_id, a.custodial_account_id, <entry posting_date>) IS NULL`. The entry's `posting_date` is read with its `source_ref` (the entry row exists before its lines).
- **New text** when the locked account fails only on the date: `journal line posts to account % on a day its feed covers`.

**`app.check_manual_entry()`:**
- **M1:** the same widening and text.
- **F1:** `v_feed` reads `min(starts_on)` from `custodial_feed_current`. With no current range, the F1 block is skipped (H2). The `v_first` clause and the text stay.
- **F2:** refused with POLY-216's text when no current range exists, or when `app.feed_start_at(...)` is NULL for the date.

Nothing else changes. Every POLY-211 and POLY-216 text stays in the `prosrc` pin (SC6). `check_import_entry` and `check_import_opening` are **not** replaced: H4 is a new deferred check beside them.

### 3.7 The backfill (D3) and its postcondition

As `poly_journal`, for each custodial account C of a live entity:
- **The start S** is the least of:
  - `min(raw_transaction.posted_date)` over the provider accounts mapped to C now (today's computed start);
  - the earliest live `import` line on C's locked account;
  - the earliest live `adjustment` line on it.

  When S is NULL, there is no range.
- **The range:** one `backfilled` version `[S, E)`, with `feed_id = id`. Its provider is the mapped provider account with the earliest row, or NULL when none is mapped.
- **The end E:** NULL when any provider account mapped to C is on a `linked` connection. Otherwise E1's formula, so the range is ended.

**Postcondition** (one `DO` block). It raises `POLY-220: backfill check % failed` naming the failing check, and nothing is committed. Each count must be 0:
1. live `adjustment` lines on a locked account whose date is not covered;
2. live `import` entries consuming a raw row whose date is not covered for its mapped custodial account;
3. live `manual` or `opening` lines on a locked account whose date is covered;
4. custodial accounts with two current open ranges, or with overlapping current ranges;
5. custodial accounts with a raw row on a mapped provider account and no range.

qa plants each failing case on a clone and shows the migration refusing it (D3, PC9).

**The lead's read-only staging check before merge**, expecting rows only where stated:
- `SELECT custodial_account_id, count(*) FROM public.provider_account WHERE custodial_account_id IS NOT NULL GROUP BY 1 HAVING count(*) > 1;` (a two-provider account backfills as a joined range; expected empty or named);
- the five postcondition counts run before the migration.

### 3.8 Write sequence, export, purge

- **Write sequence:** `custodial_feed_range_95_write_seq_ins`, `_upd` and `_del` (`app.bump_write_seq()`, ENABLE ALWAYS; 0044's form) (PC10).
- **Export:** `packages/ledger/export/lists.json` `exported` 15 → 16, every column. `tests/db/helpers/export.ts` `EXPORT_TABLES` follows.
- **Purge:** it deletes the rows. The guard admits `poly_purge`, and qa adds a range row to the purge fixture.

### 3.9 What moves with it

| Item | Change |
|---|---|
| `definers.json` | 132 → **137**: `map_provider_account`, `move_feed_start`, `end_connection_feeds`, `check_import_feed` (`poly_journal`), `audit_feed_range` (`poly_govern`). The first two have EXECUTE `poly_app`; the rest have none |
| `LEDGER_TRIGGERS` | 126 → **135**: `custodial_feed_range` `_10_guard`, `_50_audit`, `_91_no_truncate` (`app.refuse_truncate()`), `_95_write_seq_ins`, `_upd`, `_del`; `provider_connection:provider_connection_46_feed_end`; `journal_entry:journal_entry_48_import_feed`; `draft:draft_48_import_feed` |
| `gate-check.sql` | `forced` gains `public.custodial_feed_range`. `definers` gains the five. `def137` gains map and move (`poly_journal`, `poly_app`). `app_execute` gains both plus `app.feed_start_at(uuid,uuid,date)`. `trig` gains the guard. A new check returns FAIL on any current-range overlap or second open range per custodial account (seceng §7.3) |
| `infra/backup/restore-lib.sh` | `LEDGER_TRIGGERS`, and the same overlap query in the drill's checks |
| pgTAP `11_poly_app_grants.sql` | `poly_app` on `provider_account`: UPDATE `(tracked)` only; SELECT on `custodial_feed_range`, nothing else |
| pgTAP `02_rls_catalog.sql` | the new table's policies; `provider_connection_journal_select`; the `poly_journal` UPDATE policy on `provider_account` |
| `prosrc` pin (`tests/db/helpers/manual.ts`) | the 2 replaced functions, plus `feed_start_at`, the guard and the five definers |
| migration journal and snapshot | `0055` |

## 4. `@poly/ledger`, `@poly/import`, `@poly/posting`

**Feeds module** (`packages/ledger/src/feeds.ts`, new; the journal-SQL lint keeps the SQL in `@poly/ledger`):
- `mapProviderAccount(tx, entityId, providerAccountId, {custodialAccountId, feedStart})` calls the definer. `@poly/import`'s `mapAccount` calls it, and its bare UPDATE goes.
- `moveFeedStart(tx, entityId, custodialId, {date, reason})`: `reason` passes POLY-216 R5's check in TS (`bad_text`) before the call.
- `feedPreview(tx, entityId, custodialId, date)` → `{offered, stopped}`:
  - `offered`: held rows that the new start would cover;
  - `stopped`: unposted rows that it would uncover.
- `heldRows(tx, entityId, custodialId, {before?})` → at most 25 rows `{rawTransactionId, date, payee, amount}`, newest first.
- Refusals map by exact text to `LedgerInputError` codes `hand_entry_after`, `feed_open`, `feed_overlap`, `import_posted`, `future_date` and `link_unavailable`, and `step_up_required` maps as `unlink.ts:29` does.
- On `hand_entry_after` and `import_posted`, after the rollback to the savepoint, the writer reads the date (and, for `hand_entry_after`, the Journal ID) that the refusal names. This is POLY-216 §8's re-read pattern.

**Hand writes** (`manual.ts`):
- `accountFacts` gains `feedStart: app.feed_start_at(entity, custodial, postingDate)` for a locked account.
- `refuseLine` admits a locked account for `manual` when `feedStart` is NULL; otherwise it raises `in_feed_range` with `feedStart`.
- `checkFeed` (opening) and `writeAdjustment` read the stored ranges. `feedStartOf` is deleted.
- An adjustment with no range is `not_adjustable`. Dated outside a range, it is `before_feed`, where `feedStart` is the open range's start, else the latest range's start.
- `no_imports` is deleted (U6).

**Reads:**
- `entryAccounts`: a locked, active account is `takes = 'yes'` and carries `feedRanges: {start, end | null}[]`. Other custodial sub-accounts stay `custodial`. The order is custodial (non-locked), inactive, securities, yes, kept.
- `chartTree`: `canEnter` true for a locked, active account under manager. `canOpen` is unchanged in form. `canAdjust` requires a current range. `feedStart` becomes `feedRanges`.
- Card read (`linkedInfo`): `ranges: {id, start, end | null, provider: {name, mask, institution, unlinkedAt | null} | null}[]`; `latestHand: {date, journalNumber} | null` and `handCount`; `firstPostedImport` (open range); `held: {count}` for every member; `moves: {from, to, by, at, reason}[]` newest first (`by` from `app.my_entity_members()`); `canMove`. The `custodial.ts:406`, `chart.ts:331` and `manual-reads.ts:204` copies of the computed start are deleted.
- The connections page load gains, per target custodial account, `openRange` (the "(fed)" mark), `latestHand` and `lastEnd`, and per mapped provider account `lastRow`, for the end text in `#change-untrack` and `#unlink-confirm`.

**Posting** (`list.ts`, `write.ts`, `checks.ts`, `refusals.ts`):
- The For review row gains `held: {feedStart: string} | {feedEnd: string} | null`:
  - `feedStart` is the next range's start after the row's date;
  - `feedEnd` is the end of the range just before it, when no later range exists.
- A held row offers no Review.
- Single and bulk posting refuse a held row before writing, with G3 `in_hand_range`, and the database's H4 text maps to the same code. `CHECK_CODES` gains `in_hand_range`.

## 5. Routes (`ERROR_CODES` 49 → 54; operations 38 → 41)

**`ERROR_CODES` changes:**
- **Added (6):** `in_feed_range`, `hand_entry_after`, `import_posted`, `in_hand_range`, `feed_overlap`, `feed_open`.
- **Removed (1):** `no_imports`.

**Route changes:**

| Route | Change |
|---|---|
| `PATCH …/provider-accounts/{pa}` | Body `{custodialAccountId: uuid \| null, feedStart?: date}` (strict). `feedStart` is required when the map opens a range, else it is refused. `tracked` leaves the body. Answers: 200 the mapped account; 400 `invalid`; 403 `step_up_required`; 404 `not_found` (as today); 409 `hand_entry_after {date, journalNumber}`, `feed_open`, `link_unavailable`; 422 `future_date`. Rate limit `map` |
| `POST …/custodial-accounts/{ca}/feed-start` (new) | `{date, reason}` → 200 `{feedStart}`. 400 `invalid` / `bad_text` mapping per POLY-211; 403 viewer or `step_up_required`; 404; 409 `hand_entry_after {date, journalNumber}`, `import_posted {date}`, `feed_overlap`; 422 `future_date`. Rate limit `map` |
| `GET …/custodial-accounts/{ca}/feed-start?date=` (new) | manager 200 `{offered, stopped}`; viewer 403; else the one 404. Rate limit `entry`; the date appears in no log line. The page calls it once per date commit |
| `GET …/custodial-accounts/{ca}/held?before=` (new) | any member 200 `{rows, more}`; else the one 404. Rate limit `entry` |
| `POST …/journal-entries`, `…/{entryId}/correct` | 409 `in_feed_range {feedStart}` (a `manual` or opening line on a covered day); `before_feed` unchanged; `no_imports` → `not_adjustable` 422 |
| `POST …/drafts/post` | 409 `in_hand_range {feedStart}` (or `{feedEnd}`) |
| `POST …/drafts/post-selected` | the refused row `{status: 'needs_review', gate: 'G3', code: 'in_hand_range'}`; the batch goes on |

**Other moves:**
- **Logs:** `provider_account.mapped` and `custodial_feed.moved` carry `{outcome, entity_id}` only; `packages/config/log.schema.json` gains the event.
- **`permission-matrix.json`:** the map row is rewritten with step-up per §2, and three rows are new (move, preview, held).
- **openapi:** `openapi.json` is regenerated.

## 6. Every drawn state → route and data (50 states @ `56721099`)

| States | Source |
|---|---|
| `#cards`, `#menu-fed`, `#menu-unfed`, `#menu-new`, `#menu-ended`, `#card-moved`, `#card-after-unlink`, `#card-held`, `#viewer`, `#ca-empty` | card read (§4); `#card-held` pages through `GET …/held` |
| `#link-map`, `#link-map-empty`, `#link-map-error`, `#link-map-future`, `#link-map-none`, `#change-ended` | connections page load (§4); the client applies the floor (`latestHand`, `lastEnd`) and the cap (today) |
| `#link-map-refused` | PATCH 409 `hand_entry_after` (one PATCH per provider account: "the other choices were saved") |
| `#change-mfa`, `#change-untrack-mfa` | PATCH 403 `step_up_required`, then Confirm it's you and retry |
| `#change-untrack` | PATCH `{custodialAccountId: null}`; the text reads `lastRow` |
| `#unlink-confirm`, `#unlinked` | the existing unlink route (the end is written by `provider_connection_46_feed_end`); the text reads `lastRow` |
| `#move`, `#move-earlier`, `#move-later`, `#move-nothing-held` | card read plus `GET …/feed-start?date=` |
| `#move-earlier-blocked`, `#move-later-blocked`, `#move-no-reason` | client, from `latestHand`, the previous `end` and `firstPostedImport` (and the first live adjustment: S2) |
| `#move-mfa`, `#move-moving`, `#moved` | 403 `step_up_required`, in flight, 200 |
| `#move-refused-hand`, `#move-refused-posted`, `#move-refused-role`, `#move-refused-network` | 409 `hand_entry_after`, 409 `import_posted` (the text says "an import or adjustment", U5), 403/404, no answer |
| `#je-fed`, `#je-fed-date-error`, `#je-unfed`, `#je-picker`, `#je-line-in-feed` | `entryAccounts` `feedRanges` |
| `#je-fed-refused`, `#je-linked-meanwhile` | 409 `in_feed_range {feedStart}` |
| `#opening-unfed` | POST `{kind: 'opening'}` (H2, no range) |
| `#fr-held`, `#fr-refused-row` | For review row `held` |
| `#fr-refused-review`, `#fr-post-selected` | 409 `in_hand_range`; the bulk row `needs_review` G3 |
| `#add-held-yes`, `#added-custodial` | copy (`HELD_COPY.yesBody`); the existing custodial create |

Every state has a source. **Edit for ux-220 before frontend builds:** `linked-entries.html`'s three `no_imports` states go (U6); the spec's § Entries on linked accounts says so.

## 7. Who builds what

| Sub-issue | Owner | Builds | Paths |
|---|---|---|---|
| POLY-220c | ux-220 | the §6 edit (U6) | `docs/DESIGN/**` |
| POLY-220b | seceng-220 | the SC set against this sha; the 0055 review (2 replaced functions diffed against 0054, the guard, 5 definers, the grants and the revoke, the backfill); SECURITY C-96, §4.2.1 (map, move, preview, held, unlink rows), R-47's closure text for P6 | `docs/SECURITY/**`, `process/cairn/reviews/POLY-220/**` |
| qa | qa | §8, red first; the seam (§4 DTOs and §5 bodies) first | `tests/**`, `packages/*/src/*.test.ts`, `apps/web/src/**/*.test.ts`, `apps/web/tests/e2e/**` |
| backend | backend | 0055 + meta; `packages/ledger/src/{feeds.ts, manual.ts, manual-reads.ts, custodial.ts, chart.ts, chart-types.ts, review-reads.ts, errors.ts, index.ts}`; `packages/ledger/export/lists.json`; `packages/import/src/link.ts`; `packages/posting/src/{list.ts, write.ts, checks.ts, refusals.ts}`; `apps/web/src/routes/api/v1/entities/[id]/provider-accounts/[pa]/+server.ts`; the three new route files under `custodial-accounts/[ca]/`; `apps/web/src/lib/server/journal.ts`; `apps/web/src/lib/api/{schemas.ts, registry.ts}`; `apps/web/openapi/openapi.json`; `packages/config/log.schema.json`; `packages/db/sql/definers.json`; `infra/postgres/gate-check.sql`; `infra/backup/restore-lib.sh`; `packages/tenancy/permission-matrix.json` | as listed |
| frontend | frontend | the card details and menus, Move feed start and its preview, the held list, the map's Feed start field and its refusals, the unmap and unlink texts, the step-up retries, the New entry and opening dialogs' day rules, For review's held rows, the Add account copy | `apps/web/src/**` except backend's files |
| POLY-220a | architect | the pins review, the build review, and ARCH after green: §3.2 hand entries (feeds, F0–H4), the import path, §4.2a, the data model | `docs/ARCH/**` |

## 8. Tests (qa; each refusal asserts status, code and the exact text or SQLSTATE above; each shown red on its fault)

- **seceng's T1–T17** (`seceng-conditions.md` §5 at `ac530df2`), with PC5's and PC7's revised cases, and §7's lock and overlap tests.
- **H1–H3 boundary cells.** For `manual`, `opening`, `adjustment` and `import`: the day before the start, the start, the day before the end and the end, on an open and on an ended range (32 cells). Plus an unfed account (no range): `manual` and `opening` commit, `adjustment` is `not_adjustable`, `import` is refused.
- **S1:**
  - a map with start equal to the latest hand line's date is refused, and the next day commits;
  - a start before the end of the last range is refused (`feed_overlap`);
  - into an open range: `feed_open`;
  - a connection that is not linked: `link_unavailable`;
  - `feedStart` missing: 400.
- **E1:**
  - the unmap of one of two mapped provider accounts writes nothing;
  - the second writes `ended`, with E as PC7's tests set;
  - an unlink writes it from the trigger, and `finish_unlink` writes nothing;
  - a provider-side `link_health` change writes nothing.
- **Parity (PC11):** `feed_start_at` is called by L3, M1 and `accountFacts` (a `prosrc` and source-text pin). The predicate tests are re-run with a date argument.
- **Backfill:** the five postcondition cases planted on a clone, each refusing. A seeded world of one fed and linked account (open range), one fed and unlinked account (ended), one unfed account (none), and one two-provider account (one joined range).
- **Routes:** POLY-211's route cases, parametrised over the map, the move, the preview and held rows. The one-404 rule. A step-up stamp 301 s old → 403 from the definer when called directly as `poly_app`.
- **Re-pinned** (inventory §7): `adjustment-feed`, `linked-opening`, `manual-entry-guards` SC1/SC2, `manual-entry-reads`, `import-link*`, `locked-routes`, `posting-bulk`, `chart-routes`, `closed-accounts-markers`, `manual-entry-routes`, `helpers/adjust.ts`, the web unit tests that read `feedStart`, and `linked-entries.spec.ts`, `linked-fixtures.ts`, `connections.spec.ts`.
  - Fixtures that created a feed start with a superuser raw row now open a range through `app.map_provider_account` (seceng §6: a fixture, not an exemption).
- **e2e:**
  - map with a start, then New entry before it commits and after it shows `in_feed_range`;
  - Move feed start earlier with a reason, then the card lists the move;
  - unlink, then the card shows the ended range and a hand entry on the end day commits;
  - a viewer sees ranges and held rows and no control.

  The whole e2e suite runs once locally (new pages).

## 9. Standing guards this trips

- `tests/layers/journal-sql.test.ts`: every new SQL read is in `packages/ledger/src`.
- `tests/layers/poly-211-unmarked-writers.test.ts`: unchanged and green.
- `definers.json` (137), `gate-check.sql`, `restore-lib.sh` + `tests/db/drill-trigger-list.test.ts` (135).
- pgTAP `02`, `11`, `15` (if it lists ledger triggers).
- `permission-matrix.json` and its test.
- `apps/web/src/lib/api/registry.test.ts` (41, openapi), `ERROR_CODES` (54), `manual-contract.test.ts`, `packages/config/src/log.test.ts`.
- `tests/db/export-write-seq.test.ts` (one more table), `export-lists.test.ts` (16), the purge tests.
