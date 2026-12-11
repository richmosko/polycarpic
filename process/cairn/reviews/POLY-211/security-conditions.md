# POLY-211 security conditions (seceng)

Against the ruling `ruling.md` @ `d62b25cc`, the inventory @ `d62b25cc`, the design `journal-entry.html` and spec § Journal entries by hand @ `5b486784`. Code and migrations read at `d62b25cc`. Condition ids are `SC1…`; the ruling's 0053 rows keep their own ids (S1, R1, D1, C1, M1, O1, O2). Each condition names the test that proves it. **One blocker (SC1); the rest are build conditions.**

## 1. The permission matrix (SECURITY §4.2.1)

| Action | viewer | manager / owner | non-member, unknown entity, malformed id | member of a locked seat (MFA lock) | step-up |
|---|---|---|---|---|---|
| + New entry (`POST …/journal-entries`, `kind: 'entry'`) | 403 `forbidden` | 201 | 404 `not_found` | 404 `not_found` (seat lock: `app.has_role` and `app.visible_entities` read `app.seat_locked`) | none |
| Set opening balance (same route, `kind: 'opening'`) | 403 | 201 | 404 | 404 | none |
| Correct entry (`POST …/journal-entries/{entryId}/correct`) | 403 | 201 | 404, and the same 404 for an unknown, foreign or malformed `entryId` | 404 | none |
| Posted tab: manual rows, popover, trail (`reviewList`, `manualEntries`) | read; `postedBy: {kind: 'manager'}`, no actor id, `entryAccounts: []` | read with names | the page's existing 404 | 404 | — |
| Chart menu `canEnter` / `canOpen` (`chartTree`) | both false | per the predicate | existing 404 | 404 | — |

- **Step-up: none, agreed.** A hand entry moves no money and touches no credential. It is attributed by the database (`actor_id`, C-23), chained, append-only, and undone only by a visible correction. That is the same exposure as posting an import, which takes no step-up. No new matrix row; the row `Post, Split, Group, + New entry, Correct entry` keeps its cells. Its "Enforced by" text in SECURITY is mine to align after build green, not before.
- **404 never 403 for a locked or foreign entity** holds by the ruling's step 2 (role read under RLS, a locked seat sees no entity). SC6 pins it per route.

## 2. Migration 0053 (`journal_entry_45_manual`)

**Is the marker forgeable from a request?** No. Both route bodies are strict schemas with no `sourceRef` field; the marker is a literal in `manual.ts`. `source_ref` cannot change after insert: `journal_entry_05_refuse` and `_90_append_only` refuse UPDATE (ENABLE ALWAYS), `poly_app` holds no UPDATE grant, and `source_ref` is in the chain hash (`0042:173`), so a superuser edit breaks DR12. The stamp NFC-normalizes `source_ref` (`0042:359`), so `'Manual'` or `'manual '` is simply an unmarked entry, which is Q1's gap, not a forged marker.

**Bypasses inside one transaction, checked against the ruling as written:**

| Bypass | Result as written | Condition |
|---|---|---|
| **Fire the check early, then add lines.** `INSERT` a `manual` entry; `SET CONSTRAINTS public.journal_entry_45_manual IMMEDIATE` (any role may run it); the check runs over zero lines and passes M1 and C1; then insert a balanced pair on a custodial cash account and 3100. `journal_line_12_postable` admits both; balance and chain pass at commit. | **Commits. M1 and C1 are bypassed** (unmeasured: read from the trigger definitions and the H12 tests; SC1's first test measures it). The ruling's "No line trigger: lines cannot join an entry after its own transaction" misses lines added *in* the transaction after an early fire. This is the hole POLY-109 H12 closed for the chain with `journal_line_15_chain_guard` (`tests/db/ledger-chain.test.ts:291–318`). | **SC1 (blocker)** |
| The same for `opening`: two valid lines, fire early, add a second pair (debit another asset, credit 3100). | O1 and O2 ran on two lines and passed; the entry commits as two opening balances, the second unchecked by O2. | SC1 |
| Early fire inside a savepoint that is rolled back. | Postgres un-marks the event, so it fires again at commit (H12(e)). Safe. | test only (SC1) |
| **A reversal as a carrier.** A reversal is exempt from every refusal of `journal_line_12_postable`, and its only content check is `journal_entry_30_mirror`, also an entry-level deferred trigger. Insert the mirror lines, `SET CONSTRAINTS public.journal_entry_30_mirror IMMEDIATE`, then add a balanced pair on any account (custodial, 3100, inactive, a root). | **Commits.** Pre-existing (0034), not made by this ruling, but the correction route makes reversals of hand entries routine and the lead asked about this path. Reachable only by raw SQL as `poly_app` (Q1's reach). | **SC2** |
| A reversal marked `manual` or `opening`. | Not refused. A "reversal" marked `opening` counts as a live opening for O2 (it has no reversal of its own), so it blocks the account's future openings, and `manualEntries` hides it (`reverses_entry_id IS NULL`). | SC3 |
| Marker changed after insert. | Refused (append-only, no grant, chain). | regression test, SC4 list |
| A replacement whose marker differs from its original's. | Ruling S1 says "either way round" but its *Applies to* column reads one way (the original's marker). An unmarked or `import` original replaced by a `manual` entry must also refuse. | SC3 |
| Lines added after commit. | Refused by `journal_line_10_open_entry` and the chain guard. | none |

**Interaction with the chain and append-only triggers.** None harmful. `_45` sorts before `_50_chain`, so at commit the check runs first and a refusal leaves no chain row. If the chain is fired early on its own, `journal_line_15_chain_guard` refuses any later line, which covers the late-line case only when the chain fired; SC1 must not rely on that. 0053 replaces no existing function (the ruling says one `CREATE FUNCTION`); if the build turns any of it into `CREATE OR REPLACE` of an existing guard, its diff against the latest prior body goes in the build review (0052 dropped 0042's rules that way).

**Definer privileges.** `poly_journal` reads `journal_entry`, `journal_line` and `ledger_account` under `USING (true)` policies, so RLS hides nothing from the check. It holds column SELECT on `ledger_account` for `id, entity_id, custodial_account_id, class, nature_class, parent_id, system_key, tax_tag, inactive_at` (not `number`: granted at `0036:93`, revoked at `0036:133`) and **not `currency`**: C1 needs `GRANT SELECT (currency) ON public.ledger_account TO poly_journal` in 0053 (SC5).

## 3. Q1 for the Principal: entries with no marker

**What the gap is.** The new rules guard only entries marked "manual" or "opening". An entry written with no marker gets only the older, looser line check, which lets a line land on a linked bank or card account, on Opening Balance Equity, or on the realized-gains accounts.

**Who could reach it, and how.** No user, through any screen or request: both new routes stamp the marker themselves and the request cannot set it. Two ways remain:
1. **A future coding mistake.** `postEntry` in `@poly/ledger` is exported, takes the marker as optional, and the web app is allowed to import it. A later route that calls it without a marker would open the gap to every manager.
2. **Someone holding the web app's database password and a live session**, writing SQL directly. They already have that manager's full power to post; the gap adds the bank-linked and system accounts to what they can touch.

**What they could do.** Make a bank or card account's ledger balance disagree with the bank, or post to Opening Balance Equity or the gains accounts, so net worth and tax figures are wrong. They cannot hide it: every entry records who posted it, is chained, and cannot be edited or deleted.

**The stronger option** (refuse any new entry that is not a reversal and carries no known marker) — counted at `d62b25cc`: **44 files** name a journal insert or `postEntry` (not 45); **2 are production writers** (`packages/ledger/src/index.ts`, and `packages/posting/src/write.ts`, which marks `'import'`); **34 never name a marker**, mostly through five helpers (`tests/db/helpers/{ledger,posting,export,locked}.ts`, `tests/infra/backup/ledger-seed.ts`) and two e2e fixtures. The real cost is not the count: those fixtures post opening balances **on linked bank and card accounts against Opening Balance Equity** (`apps/web/tests/e2e/custodial-fixtures.ts:46–62`, `export-fixtures.ts:30–45`), which the new rules forbid and no product path allows. Every such fixture needs a new way to seed a bank balance first.

**Middle option (cheap, recommended with the acceptance).** Close way 1 without touching the database: a guard test that fails if any non-test file under `apps/web/src` imports `postEntry`, `postEntries`, `correctEntry` or `reverseEntry` (only `manual.ts` and `posting/write.ts` call them), plus the architect's unit test that each writer the web may call sets its marker. A database default would not help: `postEntry` passes an explicit null.

**Recommendation:** accept the gap for this loop with the middle option (SC11) and 0053's test that an unmarked entry is still governed only by the line trigger; file the database form on POLY-189 with the fixture cost above. The database form gets much cheaper if the Principal decides linked accounts can take an opening balance (see bubble-up), because the fixtures could then use that marker.

## 4. Rate limit, audit, idempotency, disclosure

- **Rate limit:** `entry`, 60 per account per minute, shared by both routes, ahead of the entity lookup: agreed. At 50 lines that is 3,000 lines a minute per person, the same order as `post`. No change.
- **Audit:** the entry is its own audit record (actor stamped by the database, `created_at`, chained, append-only). No `audit_event` row is needed. The log lines carry `entity_id`, `kind`, `line_count` only (SC9).
- **Idempotency:** a correction is idempotent (the second gets 409 `already_corrected`), and so is an opening (409 `opening_exists`). **A New entry is not**: two submits post two entries. And the ruling's no-answer text "The server didn't answer, so nothing was saved. Try again." is false when the commit landed and the answer was lost; following it posts twice. SC7.
- **Disclosure:** error bodies add `line`, `journalNumber`, `by`, `at` to the `{code}`-only rule (POLY-129 S7). Each is data the caller (a manager past step 2) already reads. Conditions in SC8.

## 5. Conditions

**SC1 (blocker) — the hand-entry rules hold whenever a line is inserted, not only at the entry's check.** Add a line-level guard to 0053, either (a) `journal_line_45_manual`: `CONSTRAINT TRIGGER … AFTER INSERT ON public.journal_line DEFERRABLE INITIALLY DEFERRED FOR EACH ROW`, ENABLE ALWAYS, running M1 and C1 for the new line and O1/O2 for its entry when the entry is marked; or (b) a `BEFORE INSERT` line guard that refuses a line for a marked entry whose `_45` check has already run (the chain-guard pattern). Either form goes on `LEDGER_TRIGGERS`, the catalog pins and the prosrc pin. Tests (red against the ruling as written):
  - `INSERT` a `manual` entry; `SET CONSTRAINTS public.journal_entry_45_manual IMMEDIATE`; insert a pair on a custodial cash account and 3100; commit → 23514, the M1 text. Same with a line in EUR → the C1 text.
  - An `opening` entry with its two lines; `SET CONSTRAINTS public.journal_entry_45_manual IMMEDIATE`; add a second asset/3100 pair; commit → 23514 `… is not an opening balance`.
  - The same two with `SET CONSTRAINTS ALL IMMEDIATE` (the chain guard answers first: assert `… is chained`, proving the order) and inside a rolled-back savepoint (refused at commit).

**SC2 — a reversal carries only its mirror.** Fold into 0053 a line-level twin of `journal_entry_30_mirror` (or form (b) of SC1 for reversals), so a line added after an early mirror check is refused. Test: reversal of a `manual` entry with its mirror lines; `SET CONSTRAINTS public.journal_entry_30_mirror IMMEDIATE`; add a balanced pair on a custodial account → 23514 `… does not mirror …`. If the architect keeps this out of the loop, it goes on POLY-189 by name with this test, and the lead brings it to me; it is not dropped.

**SC3 — marker rules are exact, both ways.**
  - A marked entry is never a reversal: `source_ref IN ('manual','opening') AND reverses_entry_id IS NOT NULL` → 23514 with its own text in §3's table (architect names it). Test: a reversal of an opening entry inserted with `source_ref = 'opening'` → refused.
  - S1 reads: when `replaces_entry_id` is set and *either* the original's or this entry's marker is `manual` or `opening`, the two markers are equal. Tests: an unmarked replacement of a `manual` entry; a `manual` replacement of an unmarked entry; a `manual` replacement of an `opening` entry → each refused with the S1 text.

**SC4 — must-fail-first at the database** (each as `poly_app` under a session marker, raw SQL past the package, shown red with the planted fault named, then green):
  1. M1: a `manual` line on a custodial cash account. Fault: M1 copies P1's `WHERE a.custodial_account_id IS NULL`.
  2. M1: lines on 3100, Cash in Transit, 4100, 4200, 7990, an account under 1300, a root. Fault: M1 uses the line trigger's system-key list. (The untagged category is withdrawn because no such account can exist:
     - every income and expense root is a category group, the legacy group included, since it sits under 7000;
     - the shape guard's R3 refuses an untagged account under a group for every inserter (`0052:85–87`);
     - 0052's postcondition left none on live data (`0052:335–346`).

     The other rows still show the fault.)
  3. M1 is written as "no account on the hand predicate for this line" (`NOT EXISTS` over the account row, entity-scoped), never as "an account off it" through an inner join, so an account the definer cannot read refuses rather than passes. Reviewed in the build, no test.
  4. C1 three ways: currency `EUR` on a USD account; `base_amount <> native_amount`; `fx_rate` set.
  5. D1: dated UTC today + 2 refused, today + 1 commits; both dates computed from the database clock in the same transaction.
  6. O1: three lines; two lines neither on 3100; 3100 and an income account; 3100 and a custodial account. O2: a second live opening on the same account (sequential), and the two-connection race (one commits, one refused; both connections held open across it).
  7. O2 after correction: opening, then its reversal and an `opening` replacement in one transaction → commits; then a new opening on the account → refused.
  8. R1: a `manual` replacement with no reversal → refused; the same with `SET CONSTRAINTS … _45 IMMEDIATE` before the reversal → refused (fails closed).
  9. SC1, SC2, SC3 tests above.
  10. Regression, not must-fail-first: `UPDATE journal_entry SET source_ref = NULL` as `poly_app` → refused; an unmarked entry on a custodial account still commits (pins Q1's limit, the ruling's test).
  11. Catalog: `app.check_manual_entry` prosecdef, owner `poly_journal`, no EXECUTE for any login role, each trigger `tgenabled = 'A'`, prosrc carries every text.

**SC5 — grants.** 0053 grants `poly_journal` `SELECT (currency)` on `ledger_account` and nothing wider; `poly_app` gains no grant. Test: the column-grant pin lists exactly the columns above.

**SC6 — one 404, per route.** For both routes, a non-member, an unknown entity, a malformed entity id and a locked seat get byte-identical bodies (`{"code":"not_found"}`); on the correct route so do an unknown `entryId`, another entity's `entryId` and a malformed one. The role is read before the entry. The stamp's 42501 row-policy text mid-request is mapped by re-reading the caller's role under RLS, not by the text: no visible entity → 404, a member below manager → 403. Tests: each case asserting status and exact body; a seat locked between step 2 and the insert → 404.

**SC7 — a New entry posts once.**
  - The Post button and Enter are disabled synchronously on the first activation (before any `await`), until the answer. Test (e2e): a double click and a double Enter each leave exactly one new entry (count by `journal_number`).
  - The no-answer text does not claim nothing was saved. ux-designer rewords it, e.g. "The server didn't answer, so we can't tell whether it was posted. Check Posted before you try again." The same for Correct entry and Set opening balance (their 409s make a retry safe, but the claim is still false).
  - Stronger, offered to the lead, not required: a client request key per dialog open, stored and answered once by the server, so a retry is always safe.

**SC8 — error bodies.** Only the keys the ruling lists: `{code, line}` for `inactive_account` / `not_postable` (no account id, number or name: the page names the account from its own `entryAccounts`); `{code, journalNumber}` for `opening_exists`; `{code, by, at}` for `already_corrected`. `by` is the `PostedBy` shape of the Posted list, read by `correctionOf` under the caller's own `withSession` (no definer); if that read returns nothing, the answer is 409 `{code: 'already_corrected'}` alone. `not_postable` answers the same for an account of another entity and for an unknown id. Tests: each body compared whole (`toEqual`), and a foreign account id at line 2 → `{code: 'not_postable', line: 2}`.

**SC9 — inputs and logs.**
  - The routes read the body with `readCappedBody` (128 KiB). Test: 129 KiB → 413 `too_large`.
  - The 500-character limits are counted on the NFC form (the stamp normalizes, and the column check is `char_length <= 500`), so a 500-character text that grows under NFC is a 400, not a 500. Test: 500 × U+0958 (expands under NFC) → 400.
  - `journal.manual_posted` / `journal.manual_corrected` carry no amount, description, memo, account or user name. Test: capture the log on a 201 and assert its keys exactly.

**SC10 — reads.** `manualEntries`, `manualEntryCount`, `entryAccounts`, `correctionOf` and the `chartTree` additions run as `poly_app` under RLS, never as a definer; `?entry=` on a foreign, unknown or malformed id adds nothing and errors nothing. A viewer's manual rows and trail carry no `actorId` anywhere in the page data (test: serialize the viewer's page data and assert no member user id appears).

**SC11 — the unmarked writers stay out of the web.** The guard test of §3's middle option, shown red by planting an import of `postEntry` in a route file. Plus the architect's unit test that `postManualEntry`, `postOpeningBalance` and `correctManualEntry` each write their marker.

**SC12 — a refusal uses no number.** Every step-5 refusal rolls back the entry row: after any refused request the entity's next post takes the next number with no gap (L3 holds). Test: refuse one at step 5, then post → number n+1.

## 6. SECURITY after green (mine)

§4.2.1 row text aligned with the ruling's matrix note; a control for the hand-entry rules at commit (0053, SC1–SC3); T-21/T-108's neighbours gain the early-fire case; Q1's outcome as the Principal rules it. Not before the build is green.

## 7. Against the ruling's addendum 1 (`ruling.md` @ `fe853229`)

All twelve conditions are met by the ruling as amended.
- **SC1:** no ordering gets a line past `journal_line_13_manual`. A line cannot precede its entry: `journal_line_entry_fk` is not deferrable, and `poly_app` cannot choose an entry id (no INSERT grant on `id`). The marker cannot be set after the lines: the entry is insert-only. An early `_45` fire leaves O1 to refuse an entry with fewer than two lines, and L4 refuses any line after two.
- **Fallback over 1.05:** it does not weaken the guard, provided three things hold, each checked in the build review:
  1. `journal_line_open_entry`'s latest body is 0034's (no later replacement at `fe853229`), and the diff keeps both of its refusals.
  2. The call is made on the path where the entry is found, before `RETURN NEW`.
  3. The SC1/SC2/SC3 tests run unchanged against it and assert the same texts.
- **SC7:** met without the request key: a double click or a double Enter posts once. What a person who retries after the no-answer text can still get wrong:
  - **(a) A late commit.** The server can commit after the connection drops. A Posted check made in the meantime shows nothing, so the retry posts a second entry.
  - **(b) A back-dated entry is not shown.** It can sort below the first 100 Posted rows.
  - **(c) The reload fails.** Posted then shows the stale list.

  The duplicate stays visible and attributed. It cannot be removed cleanly: there is no reverse-only action, so Correct entry must replace it with a balanced entry of its own. The request key (Q5) closes all three cases.
- **Addendum 2 (`ruling.md` @ `d8747ede`): the conditions are still met.**
  - **The new fields disclose nothing new.** `normalSide` and `inactive` are facts every member already reads from the chart: the side follows the class, and the inactive flag is in §4.2.1's chart row. Neither carries an actor id (SC10). The error bodies are unchanged (SC8).
  - **Signing from `normal_side` opens nothing.**
    - The column is NOT NULL and fixed to the class by `ledger_account_30_shape` for every inserter.
    - `poly_app` holds no UPDATE grant on it (only `name`, `parent_id`, `inactive_at`).
    - O1/L4 never checked the opening's side, so the database's reach is unchanged.
  - **Disabling the guard in a test is contained, if the helper meets three conditions.** It has none at `d8747ede`; these bind the one that lands.
    1. `ALTER TABLE … DISABLE TRIGGER` runs as superuser inside an explicit `BEGIN`. The planted account and the `poly_app` call (`SET ROLE` plus a session marker) share that transaction. It always ends in `ROLLBACK` from a `finally`, and nothing is committed: the guard is BEFORE INSERT, so a committed credit-side asset would outlive the re-enable.
    2. The test sits in the serial group. The ACCESS EXCLUSIVE lock would block parallel files; it would not leak to them.
    3. An `afterAll` asserts `tgenabled = 'A'` for `ledger_account_30_shape` (and for `journal_line_13_manual`, pins-review F7), and that no asset or expense account has `normal_side = 'credit'`.
- **Ruling tip `061abf5a`:** the conditions are still met. Its two backend points carry no security weight. The `Reversal of JE-…` text names only the caller's own entity's journal number. A memo of `""` is refused with 400 `invalid`, and its body is `{code}` alone (SC8).
- **Addendum 3 (`ruling.md` @ `08d86a28`): the conditions are still met.** `entity_id`, `entry_kind` and `line_count` carry no amount, text, account or person, so SC9 holds. Who posted an entry is answered by the journal alone. `actor_id` is stamped by the database, and `created_at` and `journal_number` sit in the chained, append-only row. The log is only a timing signal, joined to the journal by entity and time, and attribution never depends on it.
- **SC6, the mid-request lock: the substitute is accepted with a seam that needs no product hook.**
  1. **Mapping unit test.** A 42501 raised after step 2, keyed on the SQLSTATE and never on the text (it can come from the stamp's `journal_entry` text or from `journal_line_10_open_entry`'s `journal_line` text), triggers the role re-read under RLS.
     - No visible entity → 404, the body byte-identical to SC6's other 404s.
     - A member below manager → 403 `forbidden`.
     - Both outcomes are asserted.
  2. **Database-level test at the package (qa's).** It passes the ledger function a wrapper around the `tx` it already takes as a parameter.
     - The wrapper forwards the role read (step 2).
     - On the next statement it first commits `app.seat_locked` for the caller from a separate superuser connection, then forwards.
     - Under READ COMMITTED, that insert sees the lock and gets 42501.
     - The test asserts the error the function throws is the one the mapping turns into 404. This is dependency injection in the test, not a hook in `apps/web` or `packages/*/src`.
  - A test-only branch in product code is not acceptable.
- **SC6, the locked-seat row that got 201.** That row is valid only once the fixture is shown to lock: before the request, `app.visible_entities()` read as that user excludes the entity.
  - If the lock holds and the route still answers 201, that is a build failure and blocks the gate: step 2 must refuse a locked seat.
  - If the fixture never locked, fix the fixture; the row stands as written.
- **SC6 seam (`ruling.md` @ `48cf85c2`) matches the SC6 ruling above.** It keys on the SQLSTATE and re-reads under RLS, and the route holds no SQLSTATE logic.
  - **Nothing is half-written.** The rollback to the savepoint undoes the entry row, its lines and the counter step, so no number is used (SC12). The error then aborts the outer transaction.
  - **Nothing leaks.**
    - The re-read is step 2's own RLS read, so it answers only what step 2 would.
    - "Still a manager" rethrows as a 500 with the generic body, and the log keeps `{type, code}` only.
  - **One fix to qa's wrapper at `97aefeda`.** The proxy wraps `execute` only, and `transaction` is bound to the unwrapped `tx`. The writer's savepoint callback therefore gets an unwrapped `tx`, `mutate` never fires, and the two tests fail red against a correct build.
    - The wrapper must also wrap `transaction`, so the savepoint's `tx` is proxied.
    - The control test stays.
- **SC5, the required set:** after 0053, `poly_journal` holds exactly these ten SELECT columns on `ledger_account`: `class, currency, custodial_account_id, entity_id, id, inactive_at, nature_class, parent_id, system_key, tax_tag`. No `number`: neither 0053 function reads it. This is the set qa pins at `8de9faef`.
