# POLY-220 security build review (seceng)

Read at origin `6bbf0782`. Migration 0055 is unchanged since `a8216975` (838 lines). Checked against the ruling @ `130e9662`, Addenda 1–6, and `seceng-conditions.md` SC1–SC16. The db side is green per `qa-run11-findings.md` @ `e77e7eb2`; I read the code and ran nothing. The verdict waits for `pnpm pre-pr` and the lead's final sha, which gets a delta read.

**No finding needs a migration change.**

## 0. Verdict

**PASS at `cfda8a3b`**, subject to the lead's `pnpm pre-pr`. Any code that run forces comes back to me as a delta.

What the delta read from `6bbf0782` checked:
- **N2, built at `29c5364c`:** the session-kind check is in both definers, exactly as given (§1, N2).
- **The migration's SQL is unchanged since then.** `git diff 29c5364c cfda8a3b -- packages/db/migrations` touches only `meta/0055_snapshot.json`.
- **The definer-body plant** in `feed-identity.test.ts` meets all four of §3's changes:
  - `finally` on each plant connection;
  - the catalogue snapshot (body, `prosecdef`, owner, `proacl`) taken in `beforeAll` and compared after both plants;
  - the behavioural recheck for both definers;
  - no `.concurrent`, and it is logged in `qa-fixture-changes.md`.

  qa-run13 saw it red on the stripped bodies and green after.
- **`before_feed` carries `bound`** (`7183151f`). The value is TypeScript-computed and sits beside a `feedStart` the body already gave. `entry` says the date is the account's first live hand line. Any member already reads that line on the account, and reads the feed ranges on the card. **It tells the caller nothing it could not already read**, and the adjustment path always sends `feed`. **Met.**
- **A viewer's `moves.by`** (`89297213`) is `{kind: 'manager'}`, with no actor id. **Met** (Addendum 6 correction).
- **The refusal bodies.**
  - `in_feed_range` is `{code, feedStart}`.
  - Posting's `in_hand_range` maps by code, through `refusals.ts`.
  - **Met.**
- **The rest of the delta** is page, CSS, e2e, design and CI-list changes, with no new grant, route or log key. The CI list's `feed-opening-bound` is a DB area.

- **qa's race-test change at `e98cf8bc` keeps the PASS.** The delta from `cfda8a3b` touches no migration, `src` or route file. It changes docs, `process/`, two tests and one CI path (`gate-check.sql` now runs the tenancy area).
  - *The guard locks for itself* (`feed-races.test.ts`) is unchanged apart from a diagnostic dump. It still proves a guard that takes no lock goes red, through `lock_timeout` and its 55P03.
  - In `feed-races-owed`'s move-first test, a post that takes no lock settles inside 600 ms, so the test goes red. If it did not settle, it would also commit, and the `IMPORT_HELD` assertion would go red.
  - A blocked post cannot settle before the move commits: it has no `lock_timeout`. So a slow runner gives no false red.
  - The one false green needs a lock-free post that is still running 600 ms later and runs its deferred check after the move's commit. That is narrow. The deterministic lock proof is the test above, so the file need not move to SERIAL.

**Closing line: PASS at `1354ed53`.**
- **Nothing outside tests and process has changed since `cfda8a3b`** apart from what I have read: `git diff --stat cfda8a3b 1354ed53 -- packages apps infra scripts` lists three files.
  - `permission-matrix.json` (read @ `22da09b2`).
  - `infra/ci/changes.mjs`: the `gate-check.sql` path.
  - `apps/web/tests/e2e/review-fixtures.ts`, a test fixture.

  There is no migration, `src` or route change. `docs/SECURITY` has no commit since mine at `c1979694`.
- **The test delta since `1b09ee51` changes no security pin**, and no assertion is loosened.
  - Every new range plant writes through the armed guard, as `poly_journal` (`review-fixtures`, `helpers/matrix`, `posting-*`, `adjustment-routes`).
  - `export-page` tightens: its counts are now compared by name.
  - `feed-hand` adds two held-row cases: in the gap between ranges, and after an end. Each gives a 409 `in_hand_range` with nothing posted.
- **Runs, as you report them:** every `tests/db` file gives 4695 passed, with 1 opt-in skip, and e2e gives 407 with none failed. That stands subject to the lead's `pnpm pre-pr` on this sha.

**SECURITY doc** (v1.51.0, in this commit):
- §4.2.1: the map row is rewritten for the definer; new rows for move, preview and held; the unlink row gains the automatic end.
- C-96:
  - new feed-range, no-double-day and import bullets, replacing the computed feed start;
  - the manual-line, opening and adjustment rules;
  - the definers and grants, the answers (`in_feed_range`, `bound`, `no_imports` gone), Lives at and Tested by.
- R-47 is rewritten to the residual that remains (§6), and stays open until the Principal rules.
  - **If the Principal closes it, the row is deleted, and nothing else in the doc names R-47.**
  - If the Principal keeps it open, the row stands as written.

## 1. Migration 0055, line by line

| Area | Lines | Against | Result |
|---|---|---|---|
| Table and CHECKs | 13–40 | §3.1, A1, Addendum 1 | Met. Each CHECK is a non-NULL boolean on every row (`kind` NOT NULL; `moved_from` CHECK; actor CHECK; provider pair). The `supersedes` FK is same-entity, with UNIQUE. |
| RLS and grants on the table | 42–53 | §3.1, Addendum 4 | Met. ENABLE + FORCE. `poly_app` SELECT under `visible_entities()`. `poly_journal` SELECT, INSERT (`USING/WITH CHECK (true)`). `poly_purge` `SELECT (entity_id), DELETE`, with both a SELECT and a DELETE policy. No UPDATE or DELETE for any login role. |
| View | 56–60 | §3.2 | Met. `security_invoker = true`; SELECT for `poly_app` and `poly_journal` only. |
| Guard | 63–126 | §3.4, SC2, B4, Addendum 1 | Met. INVOKER, owner `poly_owner`, `search_path = ''`. UPDATE is refused. DELETE only for `poly_purge` on a purged entity. INSERT only as `poly_journal`. Then the lock first with a FOUND assert (XX000). Then B4's rules: the supersede pairing; superseded row open, current, same account and feed; `moved` keeps the end NULL and `moved_from` equals the old start; `ended` keeps the start. Then overlap and two-open, excluding empty ranges. ENABLE ALWAYS. |
| No-truncate, write-seq | 127–140 | SC14, Addendum 4 | Met. `bump_write_seq` EXECUTE goes to `poly_owner` from `poly_journal` and is taken back by `poly_journal` around the three triggers (0050:744–751's form). All ENABLE ALWAYS. |
| New grants | 143–156 | §3.5, B2, SC11, Addendum 5 §8 | Met. `step_up_fresh` comes from `poly_govern` and `seat_locked` from `poly_authz`, both to `poly_journal`. `provider_connection_journal_select` is present (B2). `poly_journal` gets `SELECT (connection_id, tracked)` and `UPDATE (custodial_account_id, tracked)` on `provider_account`, with an UPDATE policy. **`poly_app`'s `UPDATE (custodial_account_id)` is revoked (D1).** The backfill's temporary entity read is granted at 155–156 and dropped at 834–835. See note N1. |
| `feed_start_at` | 161–169 | §3.3, SC1 | Met. `sql STABLE`, INVOKER, `search_path = ''`, owner `poly_journal`, EXECUTE `poly_app` and `poly_journal`. It reads the current view only. |
| `map_provider_account` | 172–282 | §2 B3, S1, E1, SC4–SC6, SC8, Addendum 5 §6 | Met. Owner `poly_journal`, definer, `search_path = ''`, EXECUTE `poly_app` only. The order is B3's: session user, role, seat and both targets filtered by `p_entity` (one P0001), then the lock with FOUND, then the provider account row `FOR UPDATE`. Next, `feed_open` before step-up (this is after the role check, so it is no oracle). Step-up only when the call opens or ends a range. **E is computed before the provider account's row changes** (234–250); it counts raw rows of any status, live imports and live adjustments, and is never below the start. S1: the connection is `linked`, a start is required, it is no later than tomorrow UTC, at or after the last end, and later than every live `manual` or `opening` line. A tracked-only change writes no range and needs no step-up. See note N2. |
| `move_feed_start` | 285–356 | S2, B5, B6, SC7–SC9, Addendum 2 row 3 | Met. Step-up first, then role, seat and target, then the lock with FOUND, then the open range (else `not_found`). Then the **reason in the database**: NFC, 1–500 code points, and the character class `\x01-\x1F \x7F-\x9F` plus U+061C, U+200E, U+200F, U+202A–U+202E and U+2066–U+2069. That names C1 explicitly, so SC9's U+0085 case is held whatever the ctype. A no-op comes only after all of those. Moving earlier: refused over live hand lines dated on or after S′, and over the previous end. Moving later: the future cap, then B6's `[current start, S′)` window. It writes `moved_from` (Addendum 1). |
| `end_connection_feeds` | 360–398 | E1, Addendum 2 row 2, SC5 | Met. It locks first with FOUND. It considers only accounts this connection's provider accounts are mapped to, and ends each one left with no provider account on a `linked` connection. E is the same three-way maximum. The actor is the unlinking manager, and a NULL actor fails the actor CHECK, so a non-session writer fails closed. Its EXECUTE goes to `poly_owner` only for the duration of trigger creation (434–446). |
| `check_import_feed` and two triggers | 401–446 | H4, B1, SC3 | Met. One function on the `journal_entry` insert **and** on the `draft` `entry_id` update, both deferred and ENABLE ALWAYS. The draft branch checks the row being linked, which closes the early-fire path. A provider account that is not mapped is left to `check_import_entry` (`has no custodial account`). |
| Replaced `check_manual_line` and `check_manual_entry` | 449–678 | SC15 (diff against 0054) | Met. The diff against the 0054 bodies (run whole) changes only these: L3 and M1 gain the locked-account branch with `feed_start_at` and the new text; F2 reads `feed_start_at`; F1 reads `min(starts_on)` from the current view and skips when there is no range (H2). Every POLY-211 and POLY-216 text is still present. The rest of the changes are comments. |
| `audit_feed_range` | 683–718 | A1, Addendum 1, SC9 | Met. Owner `poly_govern`, definer. It reads `NEW` and `tx_identity` only, never `custodial_feed_range`. The payload keys are exactly `{custodial_account_id, range_id, from, to}`, with no reason. `backfilled` writes nothing. Its EXECUTE goes to `poly_owner` only around trigger creation. |
| Backfill | 721–770 | §3.7, D3, Addendum 2 §7 (d), SC13 | Met. It runs as `poly_journal`, with the role named, over live entities only. The start is the least of the raw-row minimum, import minimum and adjustment minimum, else the connection's UTC creation date for case (d). The range ends unless a mapped provider account is on a `linked` connection. |
| Postconditions | 772–830 | SC13, Addendum 2 §6 (6) and §7 | Met. All six counts each raise `POLY-220: backfill check N failed`, and the file rolls back. Check 3 also catches any live hand line on a case-(d) account. Check 6 catches an open range with no linked provider account. |
| Close | 833–838 | — | The backfill's entity policy and grant are dropped. CREATE on `app` is revoked from `poly_journal` and `poly_govern`. |

**Notes, none blocking:**
- **N1.** `poly_journal` keeps `SELECT (created_at)` on `provider_connection` after the backfill (line 148). Addendum 2 §7 (d) gives it that column, for case (d)'s start. It is a non-sensitive timestamp that `poly_app` already reads (`0038:53`). **Stands as a note.** pgTAP's whole-list compare includes it, so that any later widening shows.
- **N2. Required at the lead's direction: the stronger form now.** `map_provider_account` and `move_feed_start` each refuse a transaction whose identity is not a session. This is `unlink_connection`'s form and position (`0046:205–208`), and it is each definer's first check, before step-up and before any read:
  ```
  v_kind text;  -- in DECLARE
  SELECT t.kind INTO v_kind FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned();
  IF v_user IS NULL OR v_kind IS DISTINCT FROM 'session' THEN
    RAISE EXCEPTION 'no user in context' USING ERRCODE = '42501';
  END IF;
  ```
  - In `map_provider_account` it replaces the `v_user IS NULL` term of step 1. In `move_feed_start` it goes before `step_up_fresh()`, and `v_user IS NULL` leaves the role check.
  - `poly_journal` already reads its own `tx_identity` row (`0011:16`, policy `tx_identity_own` at `0011:20`, widened at `0014:19`), so no grant changes.
  - The route maps nothing for it. `refusal()` returns null, so the route answers a logged 500, as `unlink.ts` does. A `poly_app` request always carries a session, so the product cannot reach it.
  - **`end_connection_feeds` needs no check of its own: its caller covers it.** It fires only on `linked → unlinking`. `poly_authz` alone holds `UPDATE (state)` (`0046:15`). `app.unlink_connection` makes that move, and it runs this check first. A writer that is not a session also gets a NULL `app.current_user_id()`, which the `ended` row's actor CHECK refuses.
  - **Test (qa):** in a transaction, enter a non-session identity (for example the worker's job context, kind `system:import_poll`), then `SET LOCAL ROLE poly_app` and call each definer directly. Each must give 42501 `no user in context`.
    - For the map, use a call that changes no range (a tracked-only write, or an unmap that ends nothing). It is red on the body without the check: the call commits.
    - For the move, assert the exact message. Without the check it is `step_up_required`, which is red against `no user in context`.
  - **Built at `29c5364c`: matches.** The 0055 diff from `a8216975` is exactly the two checks, in the stated positions, with no other line changed. qa's dedicated test is not yet on origin.
- **N3.** Lock order. `unlink_connection` locks the connection row and then the entity (now inside `end_connection_feeds`). That order already held before 0055, through the statement-level write-seq bump on `provider_connection`. A deadlock against a path that takes the opposite order aborts one side with 40P01. That fails closed, and nothing here is new.

## 2. `@poly/ledger` feeds module and the routes

- **The definers have one caller each.** `map_provider_account` and `move_feed_start` are called only from `packages/ledger/src/feeds.ts` (grep over `packages/*/src` and `apps/web/src`), per Addendum 2's `reservedLiterals`.
- **PATCH `…/provider-accounts/{pa}`** (`provider-accounts/[pa]/+server.ts`):
  - the body is strict (`mapBody`), and the rate limit is `map`;
  - `LedgerRefused` → 404; `step_up_required` → 403; the dates go through `answerJournalRefusal`;
  - a viewer gets the definer's `not_found` → 404 (ruling §2);
  - the log line is `provider_account.mapped {outcome, entity_id}`;
  - **met.**
- **POST `…/feed-start`:**
  - `requireStanding(manager = true)` makes a viewer 403 `forbidden` and a non-member or foreign account the one 404;
  - the definer then takes step-up first;
  - the reason is checked in TS as well as in the database (400 `invalid` via `bad_text`), and the rate limit is `map`;
  - the log line is `custodial_feed.moved {outcome, entity_id}`;
  - **met.**
- **GET `…/feed-start?date=`:** manager standing; it logs nothing; the rate limit is `entry`; the answer is counts and a date range (Addendum 5 §5). **Met.**
- **GET `…/held`:**
  - any member's standing (viewers read raw rows already, K17);
  - the cursor is checked against `^date_uuid$`, any other value is 400;
  - it logs nothing;
  - it reads under RLS as `poly_app`, filtered by entity and account, with `status = 'unposted'` (the value `0039:75` allows);
  - **met.**
- **Card read** (`custodial.ts` `linkedInfo`):
  - `moves.by` is `{kind: 'manager'}` for a non-manager; there is no actor id in the type, and `my_entity_members()` is not widened (Addendum 6 correction);
  - `handSpans` and `held.count` are read as `poly_app` under RLS, with no definer;
  - **met.**

## 3. Test plants that switch guards off

- **`tests/db/feed-gate.test.ts`** is SC16's plant. It disables `custodial_feed_range_10_guard` inside `BEGIN … ROLLBACK`, on a per-file `cloneMigrated()`, and runs the gate inside the same transaction. An `afterEach` asserts `tgenabled = 'A'`. This is §12's form. **Accepted.**
- **`tests/db/helpers/feeds.ts` `plantRange`** writes through the guard with `SET LOCAL ROLE poly_journal`, so the guard stays armed. It is a fixture, not an exemption.
- **`tests/db/feed-hand.test.ts:107`** plants an inactive locked account with `ledger_account_45_lifecycle` off. It runs in one transaction and re-arms with ENABLE ALWAYS, which is POLY-216 §11's accepted form.
- **None of these can run outside tests.** No guard-off statement appears under `packages/*/src`, `apps/*/src`, `infra/` or `scripts/`. Every one is under `tests/` or `apps/web/tests/e2e/`, and none is in a built artefact.
  - The e2e seeds in `apps/web/tests/e2e/*-fixtures.ts` are unchanged in form. POLY-216 §9's condition (guard-off seeds before the first `spawn` in `serve.ts`) is re-checked at the delta read.

- **`tests/db/feed-identity.test.ts` @ `df72f59f`, N2's fault test (replacing a definer's body): accepted, with four changes.**

  The form:
  - it runs as superuser on a per-file `cloneMigrated()`;
  - `withoutTheCheck` re-creates `map_provider_account` and `move_feed_start` from `pg_get_functiondef`, with the session term replaced by `false`, inside `open()`'s `BEGIN`;
  - it never calls `commit()`, and `end()` issues `ROLLBACK`;
  - `CREATE OR REPLACE` keeps the owner and ACL, and the DDL rolls back with the transaction;
  - it raises if the term is not found, so the plant cannot silently do nothing.

  Required:
  1. **Every plant connection ends in `finally`.** A failed `expect` between `withoutTheCheck` and `end()` must still roll back. Otherwise an open transaction holds the replaced definers' locks for the rest of the file.
  2. **The restore assert reads the catalogue.** After both plant connections end, a fresh superuser read checks, for each of the two definers:
     - `pg_get_functiondef` contains `v_kind IS DISTINCT FROM 'session'`;
     - `prosecdef` is true;
     - the owner is `poly_journal`;
     - `proacl` is equal to a snapshot taken in `beforeAll`.

     The existing behavioural check (the move under a job identity → `no user in context`) stays, and gains the same check for the map.
  3. **No `.concurrent` in the file.** Its clone is used by no other file, as now.
  4. **Logged in `qa-fixture-changes.md`** as a definer-body plant, naming both definers and this ruling.

- **`ledger-numbering.test.ts:237` may exempt `feed_start_at` from the SECURITY DEFINER rule: accepted.** It is INVOKER by ruling §3.3, so that `poly_app`'s reads stay under RLS. It is exempt alongside `posting_date_allowed`, by exact name, and no other name is exempt. In exchange, the test asserts for `app.feed_start_at`:
  - exactly one overload, `(uuid, uuid, date)`;
  - `prosecdef` false, `prolang` sql and `provolatile` `s`;
  - an empty `search_path`, as the loop already checks;
  - a `proacl` whose EXECUTE holders are exactly `poly_journal` (the owner) and `poly_app`, so not PUBLIC;
  - a body that reads `public.custodial_feed_current` and contains no INSERT, UPDATE or DELETE.

  The test is shown red with `prosecdef` set true.

- **qa's re-pins at `5f98e8a0`: every pin adds the new objects by name, with the grants the ruling gives them. None loosens an existing assertion, and nothing is to be reverted.** One change is required.
  - **`import-grants`: tightens.** `poly_app`'s UPDATE on `provider_account` is now exactly `['tracked']`, which is D1.
  - **`per-entity-lock`: met.**
    - T1's count of tables with a `visible_entities` policy goes from 15 to 16. The new table must still show rows for the enrolled twin and none for each locked role.
    - T22's exact list gains only `poly_journal:app.seat_locked(uuid, uuid)` (ruling §3.5, SC8). The planted-grant case still finds the plant.
    - *Required:* T22's title still says it is false for `poly_journal`. It must name the one ruled exception.
  - **`second-step-gates` and `second-step-reset`: met.** The same exact lists gain the same one entry.
  - **`locked-routes` and `helpers/locked.ts`: met, and coverage widens.** The `[ca]` route gets a probe, with a valid move body so the answer comes from the lock rather than the body check.
  - **`ledger-chain-grants` and `helpers/grants.ts`: met.**
    - `FEED_GRANTS` holds only `poly_govern`'s owner EXECUTE on `audit_feed_range`.
    - The function catalogue pins `feed_start_at` as an invoker returning `date`, and both definers exactly, with no dynamic SQL and nothing for PUBLIC.
    - Every other function keeps the trigger-shape rule.
  - **pgTAP `04`, `07` and `11`: met.**
    - The truncate-trigger count goes from 45 to 46.
    - `seat_locked=>poly_journal` is added.
    - `audit_feed_range` joins the definer list.
    - `poly_app` SELECT on `custodial_feed_current` matches §3.2.
    - The view and the table leave only the column-grant exclusion list, because their grants are table-level and pinned whole elsewhere.
    - `poly_app`'s exact EXECUTE list gains exactly `feed_start_at`, `map_provider_account` and `move_feed_start`.
  - **`ledger-numbering`: the bare exemption only. It does not yet meet the terms at `6c146554`.** The ledger-chain-grants pin covers part of them (invoker, return type, no PUBLIC). Still owed, in `ledger-numbering` or beside the catalogue pin:
    - one overload;
    - `prolang` sql and `provolatile` `s`;
    - EXECUTE for exactly `poly_journal` and `poly_app`;
    - a body that reads only `custodial_feed_current` and does not write;
    - the test seen red with `prosecdef` set true.

- **`permission-matrix.json` at `10093f98`: met, with one text fix.**
  - The three `db: false` rows drop their table lists, as the validator requires.
  - `read-feed-ranges` is new.
    - It covers the table and the `security_invoker` view.
    - Viewer, manager and owner are allowed, with a select probe on each, so every member reads the card data.
    - Its note matches 0055: `poly_app` SELECT only, the purge's grants, and the three `poly_journal` writers.
  - *Required:* the `map-provider-account` and `move-feed-start` notes list the definers' checks but leave out the first one. Both must begin with "a session identity, else 42501 `no user in context`" (N2).
  - **Fixed at `2f7b0843`: met.** Both notes name the session-kind check first. `matrix.test.ts` adds `read-feed-ranges` to the exact list of active rows, which comes to twenty-two.

- **`ledger-numbering` at `f1930aed`: met.**
  - `feedReader` pins `app.feed_start_at` whole: one overload (the count runs over the signature or the name), `prosecdef` false, sql, `provolatile` `s`, the empty `search_path`, EXECUTE grantees exactly `poly_app,poly_journal`, a body that reads `custodial_feed_current`, and no INSERT, UPDATE or DELETE.
  - The test checks itself on its own throwaway clone:
    - a `SECURITY DEFINER` plant must read `t`;
    - a PUBLIC grant must change the grantee list.

    No shared database is touched.
  - My line on its red waits for the run's counts in `qa-run-full-findings.md`.
- **`per-entity-lock` T22 at `48152098`: met.** The title names the one ruled exception, `seat_locked(uuid, uuid)` for `poly_journal`, and keeps the rest.

- **The second run's security re-pins at `23752619`: all four files are met, and nothing is to revert.**
  - **`import-grants`:** EXECUTE on `step_up_fresh` gains exactly `poly_journal` (`0055:144`, §3.5). The red cases are kept.
  - **`import-policies`: tightens.** A manager's UPDATE now sets `tracked` only, and a new assertion requires `poly_app`'s UPDATE of `custodial_account_id` to be denied (D1, `0055:153`).
  - **pgTAP `07`:** the marker readers gain exactly `map_provider_account` and `move_feed_start`. Each reads `app.tx_identity` for N2's check, so 39 becomes 41.
  - **`posting-schema`:** I checked the added names against 0055.
    - Four policies (26 to 30): `custodial_feed_range_journal_select` and `_journal_insert` (`:50–51`), `provider_connection_journal_select` (`:149`), and `provider_account_journal_update` (`:152`). The backfill's `entity_feeds_backfill` is dropped at `:844` and rightly absent.
    - Grants (26 to 31):
      - view SELECT (`:60`);
      - table SELECT and INSERT (`:46`);
      - `provider_account` SELECT, where `(connection_id, tracked)` (`:150`) merges into the existing three-column grant to make five;
      - `provider_account` UPDATE `(custodial_account_id, tracked)` (`:151`);
      - `provider_connection` SELECT `(created_at, entity_id, id, state)` (`:148`). That includes N1's `created_at`, as I required.

      The widened row adds only `0055`'s two columns.
- **The `feed_start_at` exemption's red is shown** (`qa-run-full-findings.md` §2). With the pin pointed at a `SECURITY DEFINER` clone, the result was 19 passed and 1 failed, on `'t'` against `'f'`. **Met.**

## 4. Gate and drill (SC16)

- **`gate-check.sql`:**
  - `forced` gains the table;
  - `def137` gains map and move;
  - `definers` gains the three triggers' functions;
  - `app_execute` gains map, move and `feed_start_at`;
  - line 27 checks the five feed triggers for `A`;
  - line 28 checks that the guard is INVOKER and owned by `poly_owner`;
  - line 29: no login role but `poly_app` (SELECT only) holds any privilege on the table;
  - line 26 is the overlap and two-open count;
  - **met.**
- **`restore-lib.sh`:** `LEDGER_TRIGGERS` gains the nine triggers, and `ledger_check` runs the same overlap query as L4. A dump from before 0055 has no view, and the check skips it. **Met.**

## 5. Still to read at the final sha

- The delta from `6bbf0782`.
- The `pnpm pre-pr` result.
- The journal-entries routes' `in_feed_range` body, and posting's `in_hand_range`. I will check each is `{code}` plus the one date, and that the refusal maps by exact text.
- The SECURITY doc sections in my sub-issue: C-96, §4.2.1's map, move, preview, held and unlink rows, R-47.
- qa's test list against SC1–SC16 and T1–T17, each shown red on its fault.

## 6. R-47: what I would tell the Principal

R-47 says a manager could lower the date floor for balance adjustments, by linking a bank account with older history. That was possible because the feed start was worked out afresh on every read, from whichever bank accounts were linked at that moment.

In this build the feed start is stored, and nothing moves it except two things:
- a manager's deliberate move, which needs a fresh second step, a written reason, a kept history and an audit record;
- the automatic end when a feed is stopped.

Linking a second bank account with older transactions no longer changes the start. Those older transactions are held, shown on the account, and never posted. Moving a start later is refused while any bank import or adjustment sits in the dates it would give up.

**My recommendation, once the delta read passes: close R-47.** What remains is a manager deliberately moving a start, and you already accepted that, with its controls.
