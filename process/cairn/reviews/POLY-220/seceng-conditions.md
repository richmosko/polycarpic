# POLY-220 security conditions (seceng) — preliminary, before the ruling

Against the tree at `6a56ddc6`, the issue, the lead's brief, SECURITY C-96 / R-47 / §4.2.1, and POLY-216's `seceng-conditions.md`, `security-build-review.md` §6 and `architect-points.md` §6. Ids are `PC1…` (preliminary). They become binding `SC…` against the architect's ruling sha. Each one names the test that shows it red on the fault. Nothing here accepts a risk.

## 0. Facts from the tree that shape the conditions

- **Two different "links".** Linking a *connection* (`POST …/connections`, `provider_connection` insert policy) needs step-up, in the database. *Mapping* a provider account to a custodial account (`PATCH …/provider-accounts/{pa}`, `poly_app`'s `UPDATE (custodial_account_id, tracked)` at `0038:62`, policy `0038:66–67`) does **not**. The feed start is picked when an account is mapped, so the step-up question is about the map route, not the connection link.
- **Unlinking a connection** (`app.unlink_connection`, `0046:190`) needs step-up. It narrows the grant and queues a revoke. It does not clear `provider_account.custodial_account_id`. **Unmapping** a provider account (map route, `custodial_account_id` set to NULL) needs no step-up.
- **An import's date is the bank row's date.** `check_import_entry` refuses an import whose `posting_date` differs from its raw rows' `posted_date` (`0052` ~l.218). It reads the provider account's mapping *at post time*. So "which account does a bank row land on, and on what date" is fixed at the post, and that is where the feed check belongs.
- **Unposted raw rows can be deleted. Posted ones cannot** (`raw_transaction_90_frozen`, `0038:342`). A computed feed start can therefore also move *later*, not only earlier (R-47's other half).
- **The serialising lock.** Every write to `journal_entry`, `raw_transaction`, `provider_account` and `custodial_account` bumps `app.entity_write_seq` and takes `FOR UPDATE` on the entity's row (`0044`). That lock is taken in an **AFTER … FOR EACH STATEMENT** trigger. So a `BEFORE` row trigger on the same statement runs *before* the lock is held.

## 1. What a stored, movable feed start must guarantee

**The invariant:** on one custodial account's locked account, no date is covered by both a live hand line (`manual` or `opening`) and a bank transaction, whether posted or postable.

**PC1. The feed is stored as date ranges, every range kept.** One start date and one end date per account are not enough. After a feed ends and a later one starts (criterion 4), the account has fed range 1, a hand-kept gap, then fed range 2. If only the latest start is stored, a `manual` line "before the start" can be dated inside range 1, over bank data already posted there. Required: every feed range of the account is stored, half-open `[start, end)` with `end` NULL while open, and the ranges of one account never overlap. The database must refuse an overlap, for example with an exclusion constraint on `daterange` per custodial account, not an application check.
- *Test (red on the fault):* feed `[D1, E1)` ended, hand entries after `E1`, a new feed linked at `D2 > E1`. A `manual` line dated inside `[D1, E1)` → 23514. With a single-column model this commits.
- *Test:* insert two overlapping ranges for one account → refused by the constraint, as superuser and in replica mode.

**PC2. Every rule reads the stored ranges, the same way.** These rules must all read the same ranges, through one shared helper or identical text, pinned by `prosrc`:
- `manual` and `opening` lines on a locked account: only on a date in no range. The opening also stays before the first range and before every live line (POLY-216 SC2).
- `adjustment` lines: only on a date inside a range.
- import posting (`check_import_entry` or a new deferred check): every raw row's `posted_date` inside a range of the custodial account it posts to *now*. A row outside every range is kept and never posted (POLY-210 Q6).
- `check_import_opening` (R8): unchanged in meaning.

*Tests:* the day before the start, the start, the day before the end, and the end itself, for each of `manual`, `opening`, `adjustment` and `import` → each refused or admitted per the half-open rule (16 cells). An import of a raw row dated before the start, posted on a currently mapped account → 23514 at commit (red today: no rule bounds imports by a feed start).

**PC3. Linking can't land on dates that already hold hand entries.** When a provider account is mapped to a custodial account, or another range is opened, the new start must be later than every live `manual` or `opening` line on that locked account dated on or after the previous range's end. The database refuses this, not the route.
- *Test:* a hand line dated D on an account with no feed; map with start D → refused; start D+1 → commits.

**PC4. Concurrent hand post and link: the guard reads only once it holds the entity lock.** Because the write-sequence lock is taken in an AFTER statement trigger, a `BEFORE UPDATE` guard on `provider_account` reads before it waits. A hand entry that commits while the link waits is then never seen. Required: the guard that checks a new or moved range either (a) takes `FOR UPDATE` on `app.entity_write_seq` for the entity as its first statement, before it reads, or (b) runs as a deferred constraint trigger at commit. The same applies the other way round: the hand-line check reads ranges at a line insert or at commit, which already runs after the `journal_entry` insert has taken the lock.
- *Test (two connections, both orders, as in POLY-216 §14):* A opens a hand entry dated D and holds. B maps with start D and sets `lock_timeout = '500ms'` → 55P03. A commits; B retries → refused. Then the reverse: B's map commits first; A's line dated D → 23514. Red on the fault: a `BEFORE` guard without the explicit lock lets B commit once A commits.
- *Test:* the same pair under `REPEATABLE READ` ends in a refusal or 40001, never two commits.

**PC5. Only a manager's action changes a range, and never its start as a side effect** (revised for the Principal's P3). Three things change ranges:
- a move (PC6);
- the automatic end (PC7), written only in the transaction of the manager's action that stops the feed;
- a map that opens or joins a range (PC3).

Nothing else changes a range: not the worker (its `unlinking → unlinked` step, the `connection_revoke` job, an ingest), not a provider-side revoke, not deleting unposted raw rows, not an unmap or unlink that leaves another provider account on a linked connection still mapped, and not remapping a provider account away from a custodial account that keeps another such provider account. An end never moves a start. A provider-side revoke changes no `provider_connection.state` today (`0045:19`, the only states are `linked`, `unlinking` and `unlinked`, and a manager's unlink is the only way into `unlinking`). The range therefore stays open, and the account stays locked from its start, until a manager unlinks or unmaps. That fails closed.
- *Tests:*
  - For each of: the worker's `unlinking → unlinked`, the revoke job, an ingest, deleting an unposted raw row, and an unmap or unlink that leaves another mapped provider account on a linked connection, assert the ranges are byte-identical before and after. Then a `manual` line dated inside the open range → 23514.
  - As `poly_worker`, an insert into the ranges table → 42501.
- *Test (R-47 closed):* map a second provider account whose raw rows are older than the start → the start is unchanged; an adjustment dated before the start → 23514; that provider account's old rows → never posted.

**PC6. A move is one path, with its own checks.** The ranges are written only by `poly_journal`-owned definers, with EXECUTE for `poly_app`, and a guard trigger (ENABLE ALWAYS) refuses every other writer. `poly_app` gets no INSERT, UPDATE or DELETE on the ranges table (pgTAP `11_poly_app_grants`). The move definer checks, in this order: a session user, step-up if the Principal picks it (§3), the manager or owner role, an unlocked seat, then the entity lock, then the dates.
- **Earlier** (`S → S' < S`): refused if any live `manual` or `opening` line falls in `[S', S)`, or if `S'` reaches back into the previous range.
- **Later** (`S → S' > S`): refused if any live `import` or `adjustment` line falls in `[S, S')`. Those lines must first be reversed through Correct entry, which is visible.
- Every move writes its audit record in the same transaction (§3, decision 1).
- *Tests:* each refusal case → 23514; each happy case commits and writes exactly one audit row; as `poly_app`, a direct `UPDATE`/`INSERT`/`DELETE` on the ranges table → 42501; as superuser, a write outside the definer → refused by the guard trigger, replica mode included.

**PC7. The automatic end (the Principal's P3).** A feed ends, in the same transaction, when a manager's action leaves the custodial account with no mapped provider account on a `linked` connection. That action is the unmap of the last such provider account, a remap of it away, or `app.unlink_connection` on its connection.
- **The end date `E`** is the day after the greatest of three dates, over the account at that moment:
  - every raw row, of any status, of every provider account mapped to it;
  - every live `import` line on its locked account;
  - every live `adjustment` line on its locked account.

  A provider account unmapped earlier can have posted rows on the account, and an adjustment can be dated after the last bank row. Without the last two, either one could end up outside every range.
- **E is read after the entity lock is held** (PC4 a). A raw-row insert from an ingest already running then either counts in E, or commits after it, dated on or after E, and is never posted (PC8).
- **That action carries step-up in the database.** An unmap that ends a feed checks `app.step_up_fresh()` inside the definer, and an unmap that ends nothing does not. `app.unlink_connection` already checks it.
- **Unmapping stays available for a provider account on a connection in any state,** so a manager can always end a feed whose connection has gone quiet.
- *Tests:*
  - A posted import dated D and a raw row of status `new` dated D+3 → the unmap writes E = D+4.
  - The same with an adjustment dated D+5 → E = D+6.
  - An earlier-unmapped provider account's posted import dated D+7 → E = D+8.
  - Race: an ingest holds a raw-row insert dated D+9 open while the unmap waits on the lock → after both commit, E counts it, or the row is outside every range and listed.
  - An unmap that ends a feed with a stale stamp → 403 `step_up_required` from the definer. An unmap that ends nothing with a stale stamp → commits.
  - After the end, a raw row dated E → never posted (23514 at commit), and a `manual` line dated E → commits.

**PC8. Rows a range leaves out stay visible.** Today a bank row that is not posted shows on For review. A row kept "but never offered" because a move or an end put it outside every range would otherwise disappear from view. This matters because a move or an end could be used to hide a real bank transaction. Required: such rows are counted, and listed read-only, on the account card for every member who reads the account.
- *Test (page data or route):* after an end at E, a raw row dated E+1 appears in the account's "not counted" count. Red on the fault: it is in no list.

**PC9. The backfill.** Accounts already fed get their first range from today's computed start (min `posted_date`, any status). The read names its role under FORCE RLS (POLY-109 H31). A postcondition counts custodial accounts with raw rows against the ranges written and aborts the migration on any difference. It also aborts if any live `manual` or `opening` line falls inside a backfilled range.
- *Test:* migrate a seeded database with two fed accounts and one unfed one → two ranges, zero on the unfed one. Seed an overlapping hand line → the migration aborts.

**PC10. Writes to the ranges bump the write sequence.** The export fingerprint (POLY-110) must see a move or an end, and the PC4 lock depends on it. *Test:* a move changes `app.entity_write_seq`.

**PC11. The hand predicate stays equal in its three copies** (`entryAccounts`, L3, M1), now widened by "or a locked account, on a date in no range". *Test:* the parity test, extended with the date argument. A `manual` line on a fed account's locked account inside a range → refused at the line (`_13`) and at commit (`_45`, with `_13` dropped in a rolled-back transaction).

## 2. Every drawn or implied action against SECURITY §4.2.1

| Action | Route / path | viewer | manager | owner | step-up today | step-up after |
|---|---|---|---|---|---|---|
| Add account, "held at a bank?" Yes or No | `POST …/accounts` / custodial create | ✗ 404 | ✓ | ✓ | none | none (no feed, no credential) |
| Hand entry, opening or adjustment on an unfed custodial account | `POST …/journal-entries` | ✗ 403 | ✓ | ✓ | none | none (C-96 as today) |
| Link a connection | `POST …/connections` | ✗ | ✓ | ✓ | **yes, database** | unchanged |
| Map a provider account and pick the first start (the "link" of criterion 2) | `PATCH …/provider-accounts/{pa}` | ✗ 404 | ✓ | ✓ | **none** | **decision 2** |
| Unmap or remap a provider account that ends nothing | definer (D1) | ✗ | ✓ | ✓ | none | none (PC5) |
| Unlink a connection | `app.unlink_connection` | ✗ | own links | any | **yes, database** | unchanged; changes no range (PC5) |
| Move a feed start | new definer + route | ✗ | decision 1 | decision 1 | — | **decision 2** |
| Stop a feed: unmap or remap the last mapped provider account, or unlink its connection (automatic end, PC7) | map definer / `app.unlink_connection` | ✗ | ✓ (unlink: own links) | ✓ | unlink only | **step-up, in the database (P2)** |
| Read ranges, the history, and rows left out | page load | read | read | read | — | — |

**PC12. The route rules carry over from POLY-194 and POLY-211.** For each new route:
- a viewer, a non-member, an unknown or malformed entity, a locked seat, and an unknown or foreign custodial or provider account all get one identical 404, or 403 for a viewer where the existing rows say so;
- if step-up is picked, it is enforced in the definer (`app.step_up_fresh()` / `recent_auth_ok()`), with 403 `step_up_required`, before any target is read;
- refusal bodies are `{code}`, plus only the dates the caller already reads on the card;
- log keys come from an allowlist, with no dates or amounts;
- a rate limit is set.

`permission-matrix.json` gains one row for each new action.
- *Test:* the matrix test probes each row. The step-up cases run with a session stamped 301 s ago → 403 at the database, not only at the route. Red on the fault: a route-only check bypassed by calling the definer directly as `poly_app`.

## 3. The Principal's three decisions (mechanism, reach, stronger option, recommendation)

**Who can do what.** Any manager can already post, correct and reverse any entry without step-up. What a feed move or end adds is the ability to take a stretch of dates *away from the bank* and make it hand-kept. In that stretch, real bank transactions stop counting, and figures typed by hand count instead. That is the one new kind of harm this loop brings: **hiding bank activity in an entity other people share** (a trust, a business, a household). The reach is one entity's books, by a member who is already a manager, or by someone holding that manager's signed-in session. Nothing reaches another entity, and no money moves.

**Decision 1 — who may move a feed start, in which direction, and the record it leaves.**
- *Option A:* any manager, either direction, with an audit event.
- *Option B (stronger):* owners only.
- *Option C:* any manager, but every owner is also told (a notice or mail).
- *Record, in every option:* the ranges table keeps every version (insert-only, never edited). Each row stores who made the change, when, the old and new dates, and a required reason (1–500 characters, the same rules as an adjustment's reason). An `audit_event` is written in the same transaction.
- *Daily cost:* none for A or C. B means a manager who keeps the books must ask an owner every time.
- **Recommendation: A, both directions, with PC6's checks and PC8's visibility.** The dates rules alone keep the invariant safe. Moving the start later than posted bank data already requires visible reversals first. The people who keep the books need to fix a start they picked wrong. If the Principal wants protection against a co-member, C is the cheaper extra, not B.

**Decision 2 — step-up on mapping, unlinking, moving or ending.**
- *Mechanism:* step-up means re-entering the password or passkey within the last 5 minutes. It protects against a stolen or unattended signed-in session. It does nothing against a member acting in bad faith.
- *Options:* no step-up on any of the four; step-up on move and end only; step-up on all four.
- *Daily cost:* mapping happens right after linking a connection, which already asks for step-up, and the 5-minute window usually covers it. So step-up on mapping costs nothing in the normal flow. Moving and ending are rare. Unlinking already has step-up.
- **Recommendation: step-up on all four, enforced in the database:**
  - mapping that opens or joins a feed range;
  - unlinking (already the case);
  - moving a start;
  - setting an end.

  Unmapping alone needs none, because it moves no dates (PC5). This is the stronger option, and it costs almost nothing.

**Decision 3 — how a feed's end date is set.**
- *Option A:* automatic. The day after the latest bank row of any status, set when the last mapped provider account's connection is unlinked. Nobody picks it.
- *Option B:* the manager picks it, no earlier than the day after the latest *posted* bank line (PC7).
- *Option C (stronger B):* the manager picks it, no earlier than the day after the latest bank row of **any status**. This way an end can never push a bank row the app has already fetched out of the books. An end can be set only once no provider account mapped to the custodial account belongs to a connection that is still linked.
- *Attacker's reach under B:* a manager, or a hijacked session, sets an end just after the last posted line. Unposted bank rows after it stop being offered, and hand figures can replace them. PC8 keeps those rows visible, but they no longer count.
- **Recommendation: C, with step-up (decision 2).** A wrong end can be corrected by a later move. Under C, an end can never remove a bank row the app already holds.

**R-47.** It closes when PC1, PC2 and PC5 are built and their tests are green. I recommend closing it at the build review. The closure is the Principal's decision.

## 4. POLY-216 conditions this loop reopens

| POLY-216 | Why reopened | What changes |
|---|---|---|
| SC2 / F1 (opening before the feed and before every live line) | the start is stored, not computed | F1 reads the first range. SC2's live-line clause **stays** as a backstop. Its test is re-run. |
| §15 F2 conditions 1–3 | "one feed-start read" and "a NULL start fails closed" | One *stored* read (PC2). NULL now means "never fed". Then a `manual` line is admitted, but an `import` is **refused** (no range covers it). An `adjustment` follows the ruling, which I review. Tests: a NULL-range account takes no import post; the unlinked-provider case stays refused for imports. |
| SC4 (adjustment shape) | locked-account branch now also date-bound by ranges | shape tests unchanged, plus PC2's date cells |
| SC5 (marker × account matrix) | `manual` on a locked account is now admitted outside a range | the matrix gains a date column; Cash in Transit, 3100, 3200, 4100 and 4200 are unchanged |
| SC6 (replaced functions keep every rule) | `check_manual_line`, `check_manual_entry`, `check_import_entry`, `check_import_opening`, and possibly `check_postable` are replaced again | each `CREATE OR REPLACE` is diffed against its **latest** body (0054, or 0052 for `check_import_entry`). Only the range reads and the PC2 rules may change. Every POLY-211 and POLY-216 refusal text stays in the `prosrc` pin. |
| SC11 (route answers) | `before_feed` carries `feedStart`; new answers for the map, move and end routes | PC12 |
| SC12 / §8 / §14 (races) | a new race: hand post against map, move or end | PC4. The §14 lock pin stays and is extended to the ranges table. |
| §4.2.1 map row | it now sets a feed range | the row is rewritten. R-47's sentence goes when R-47 closes. |

SC1, SC3, SC7–SC10 and SC13 are not reopened, provided that `poly_app` gains no grant on `raw_transaction`, `import_batch` or `raw_transaction_payload` (the pgTAP list stays exact).

## 5. Tests I will require (summary; each must be shown red on its fault before green)

| # | Test | Fault it catches |
|---|---|---|
| T1 | gap-then-refeed: a `manual` line inside an old range → 23514 | single start/end columns (PC1) |
| T2 | overlap insert refused, as superuser and in replica mode | an overlap check in the application only (PC1) |
| T3 | 16 boundary cells, 4 markers × 4 dates | off-by-one; half-open broken (PC2) |
| T4 | import of a raw row before the start → refused at commit | no import-side bound (PC2) |
| T5 | map with start ≤ the latest hand line → refused | no link guard (PC3) |
| T6 | two-connection race in both orders, plus REPEATABLE READ | a BEFORE guard reading before the lock (PC4) |
| T7 | unlink, revoke, unmap, remap and delete-unposted each leave the ranges unchanged | a side-effect move (PC5) |
| T8 | an older provider account mapped in leaves the start unchanged | R-47 (PC5) |
| T9 | move earlier over a hand line, and later over an import or adjustment → refused | an unbounded move (PC6) |
| T10 | direct write by `poly_app` → 42501; by superuser outside the definer → refused | a back door around the move path (PC6) |
| T11 | automatic end = day after the greatest raw row (any status), live import or adjustment; race with an ingest; step-up only on an ending unmap | a low end, a wrong scope, or a missing step-up (PC7) |
| T12 | rows left out are counted on the card | silent hiding (PC8) |
| T13 | the backfill postcondition aborts on a mismatch | a silent zero-row backfill (PC9) |
| T14 | a move bumps `entity_write_seq` | the fingerprint is blind to it, and PC4 loses its lock (PC10) |
| T15 | three-copy parity with dates | predicate drift (PC11) |
| T16 | matrix probes; step-up enforced in the definer | a route-only check (PC12) |
| T17 | POLY-211 and POLY-216 guard tests re-run unchanged and green | a replaced function dropped a branch (SC6) |

## 6. Guard exemptions

None proposed yet. POLY-216's accepted forms (§4.1 and §7 of its conditions) carry over unchanged. E2E and db fixtures that used a superuser raw row to *create* a feed start must now open a range through the definer. That is a fixture, not an exemption. Any new guard-off use comes to me for a ruling before it is committed.

## 7. D2: no overlap held by a trigger, not `btree_gist` (architect-220's question)

**Accepted: an ENABLE ALWAYS guard trigger is enough. `btree_gist` is not needed.** T2's "as superuser" means a superuser writing with the triggers armed, replica mode included. It does not mean surviving `DISABLE TRIGGER`. The owner and superusers are outside this threat model, as with POLY-216's parent lock (its §12). Three conditions, each to be carried in the ruling:

1. **The guard locks for itself.** The guard trigger takes `FOR UPDATE` on `app.entity_write_seq` for the entity before it reads. It must not count on the definer having taken the lock, so that a write made outside the definer is put in order too. *Test:* a superuser inserts an overlapping range while a definer call holds the lock → 55P03 under `lock_timeout`; after that call commits, the same insert → refused.
2. **It is pinned.** `tgenabled = 'A'`. The trigger is listed in `LEDGER_TRIGGERS`, `gate-check.sql` and `definers.json`.
3. **Overlaps are caught after the fact.** `gate-check.sql`, and the restore drill's checks, run a query for overlapping ranges per custodial account and expect zero. That catches a disabled trigger or a `--disable-triggers` restore after the fact, which is the gap a constraint would have closed.

**D1** (revoke `poly_app`'s `UPDATE (custodial_account_id)`; the map goes through a definer): agreed. pgTAP `11_poly_app_grants` lists `poly_app`'s `UPDATE` columns on `provider_account` as exactly `(tracked)`. *Test:* a manager's direct `UPDATE … SET custodial_account_id` → 42501.

## 8. The automatic end (the Principal's P3) against my option C

**It leaves no reach that C would have closed. It is narrower than C.** Under C a manager picked an end at or above a floor. Here there is no pick at all: the end is that floor, so the end date gives a manager nothing to choose. C's other limit, "only once no mapped provider account is on a linked connection", is exactly the trigger for the automatic end (PC7).

**What remains, the same under every option:** a manager can stop a feed at E, enter hand entries from E, then map again with a start X > E. Bank rows dated in `[E, X)` then never count. This is "move a start later" done in two steps. It is the reach the Principal's P4/P5 already accepted, under the same controls:
- step-up on both steps (P2);
- the range history and an `audit_event` for each step;
- the rows left out listed on For review with a reason line (U1 / PC8).

No new reach, so nothing to carry to the Principal.

**A provider-side revoke does not end a feed** (agreeing with the lead). The worker writes no range, and the range stays open, which fails closed: the account takes no hand entry from its start until a manager unlinks or unmaps it, with step-up (PC5, PC7).
