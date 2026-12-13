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

---

# Binding conditions against `ruling.md` @ `130e9662`

Read against the ruling @ `130e9662`, the design @ `56721099`, and the tree at `130e9662`. From `5fbc94cb` the ruling changed by E1's added sentence (an unmap is admitted in any connection state, and a provider account on an `unlinking` or `unlinked` connection keeps no range open). It matches PC7, and SC6 tests it. Ids are `SC1…`; the ruling's own ids (F0–V1, S1/S2, E1/E2, P1, A1, §n) are kept. PC1–PC12, T1–T17 and §7–§8 above are folded in here, and this section is what binds. **At `130e9662` B1–B6 are folded into the ruling and checked against its text (§9a); the ruling gates the build. These conditions bind it.**

## 9. Ruling changes required (sent to architect-220 as one list)

**B1 (blocker): H4 can be fired early.** `journal_entry_48_import_feed` fires only on the `journal_entry` insert. A manager with raw SQL as `poly_app` can do the following:
1. insert an `import` entry;
2. run `SET CONSTRAINTS journal_entry_48_import_feed IMMEDIATE`. H4 runs now, over zero drafts, and passes;
3. then `UPDATE draft SET entry_id` for a held row (`poly_app` holds `UPDATE (memo, entry_id)` on `draft`, `0040:13`).

H4 never runs again, and a row dated on a hand-kept day posts (T-114 names exactly this path). `check_import_entry` closes the same gap by also firing on `draft_40_import AFTER UPDATE OF entry_id` (`0040:397`).

*Required:* H4 also fires as `draft_48_import_feed AFTER UPDATE OF entry_id ON public.draft DEFERRABLE INITIALLY DEFERRED FOR EACH ROW`, ENABLE ALWAYS. It is added to `LEDGER_TRIGGERS` (134 → 135).

*Test (SC3):* as `poly_app` with a manager session: the entry, then `SET CONSTRAINTS journal_entry_48_import_feed IMMEDIATE`, then link a draft whose raw row is dated before the start → 23514 with H4's text. Without the draft trigger it is red: the transaction commits.

**B2: `provider_connection` is FORCE RLS (`0037:125`) and has no `poly_journal` policy.** The new column grant alone makes every read as `poly_journal` return zero rows, with no error. E1 would then find no linked connection on any unmap and end the range every time. S1 would refuse every map as `link_unavailable`.

*Required:* `CREATE POLICY provider_connection_journal_select ON public.provider_connection FOR SELECT TO poly_journal USING (true)`, listed in pgTAP `02`.

*Test:* E1's "the unmap of one of two mapped provider accounts writes nothing" (ruling §8). It is red without the policy.

**B3: the order in the map definer.** §2 puts step-up before the role check. For an unmap it reads "whether this ends a range" under the entity lock before the role check. Run as `poly_journal` with `USING (true)`, that read does two things:
- it lets a non-member, or a member of another entity, holding a stale stamp, learn from 403 versus 404 whether a given provider account is the last one feeding its account;
- it lets them take another entity's write-sequence lock.

*Required order for `app.map_provider_account`:*
1. a session user;
2. the role and an unlocked seat on `p_entity`, the provider account in `p_entity`, and `p_custodial` (when not NULL) in `p_entity`, each failing with the one `not_found`;
3. the entity lock;
4. decide whether step-up is needed (it opens or ends a range), then check `step_up_fresh`;
5. the dates.

`app.move_feed_start` keeps step-up first: its step-up is unconditional, so it reveals nothing.

*Test (SC10):* as `poly_app`, with a stale stamp, a session in entity A, calling the definer directly with entity B's provider account that would end a range → P0001 `not_found`, not 42501. As B's manager with a stale stamp → 42501 `step_up_required`.

**B4: the guard holds what a version may supersede.** The FK and `UNIQUE (supersedes_id)` do not tie a version to its own account or feed. A definer bug could supersede another custodial account's range, which removes it from `custodial_feed_current`, or end a range while moving its start.

*Required in `app.guard_feed_range()` on INSERT:*
- `supersedes_id` NULL exactly when `kind IN ('backfilled', 'started')`;
- otherwise, the superseded row is current, open (`ends_on IS NULL`), and has the same `entity_id`, `custodial_account_id` and `feed_id`;
- `moved` keeps `ends_on` NULL;
- `ended` keeps `starts_on` equal to the superseded row's.

*Test (SC2):* as `poly_journal` in a rolled-back transaction, five plants, each → 42501 or 23514 with the guard's text:
- a `moved` row superseding another account's range;
- an `ended` row with a changed start;
- a `started` row with a `supersedes_id`;
- a version superseding an ended row;
- a version superseding a row of another `feed_id`.

**B5: the move's reason is checked in the definer, not only in TS.** `app.move_feed_start` is called by `poly_app`, and with raw SQL the TS check is skipped. Reasons are shown to every member, viewers included (the card's `moves`).

*Required:* the definer refuses a reason that is not 1–500 code points in NFC form, or that contains a control or bidirectional character (POLY-216 R5's set, as `regexp` classes), with 22023 → 400 `invalid` (POLY-211's mapping of `bad_text`, `journal.ts:17`; accepted at `130e9662`).

*Test (SC9):* direct calls with U+0007, U+0085 (a C1 control), U+202E, U+2066, and a non-NFC string (`e` followed by U+0301) → 22023 `feed move reason is not valid`; 0 and 501 code points → 22023; the same at the route → 400 `invalid`. Red on the fault: `[[:cntrl:]]` read under a ctype that leaves C1 out, which U+0085 catches. If it does, the definer names the ranges `\x00-\x1F\x7F-\x9F` itself.

**B6 (correctness, not security, raised since it is in S2's text): the move-later refusal is too wide.** As written ("a live `import` or `adjustment` line dated before S′"), it also counts the lines of earlier, ended ranges. Any account that was fed before could then never move a later start. It should read "dated **on or after the current start** and before S′".

*Test:* an account with an ended range holding imports and an open range starting at S; move later to S+3 with nothing in `[S, S+3)` → commits.

## 9a. B1–B6 against the ruling @ `130e9662` (diff from `2f1e12ca`, read whole)

**Pass. The ruling gates the build.**

| B | Where in the ruling | Met |
|---|---|---|
| B1 | §3.5 `check_import_feed`: `draft_48_import_feed AFTER UPDATE OF entry_id`, deferred, ENABLE ALWAYS; `LEDGER_TRIGGERS` 135 | yes |
| B2 | §3.5 new grants: `provider_connection_journal_select … USING (true)`; pgTAP `02` lists it | yes |
| B3 | §2: role, seat and target filtered by `p_entity`, then the lock, then the conditional step-up; the move puts step-up first | yes |
| B4 | §3.4 INSERT: the four version rules, text `custodial account % feed version is not valid`, plus the FOUND assert | yes |
| B5 | §3.5 move: `IS NFC NORMALIZED`, 1–500, `[[:cntrl:]]` plus the bidi list, 22023 → 400 `invalid` | yes, with SC9's C1 test |
| B6 | S2: "on or after the current start and before S′" | yes |

- **400 `invalid` instead of `bad_text`: accepted.** `bad_text` is a `LedgerInputError` code that POLY-211's route already maps to 400 `invalid` (`journal.ts:17`). A distinct code would only tell a caller which of their own fields was wrong. SC9's test asserts 400 `invalid`.
- **Also met in the diff:** `end_connection_feeds` locks first and asserts FOUND, with the reason (the AFTER row trigger runs before the statement's bump). E is computed before the leaving provider account changes (SC6).

## 10. Binding conditions

**SC1. Ranges, F0 and F1.** A table of version rows, `custodial_feed_current`, and `app.feed_start_at` as the one reader. Its text is pinned in `prosrc` and called by L3, M1 and `accountFacts` (PC2, PC11).

*Tests:*
- T1: gap then refeed, then a `manual` line dated inside the old range → 23514. **Plant:** feed `[D1, E1)` ended, a hand line at E1, a new range from D2.
- T3: ruling §8's 32 boundary cells, plus the unfed row.
- T15: parity. **Plant:** the `prosrc` of `check_manual_line`, `check_manual_entry` and the TS source each name `feed_start_at`; drop it from one and the pin goes red.

**SC2. The guard (§3.4 with B4).** An INVOKER guard is accepted (the architect's point 1). `current_user` must name the writer, and a definer guard would name its owner. It is pinned by:
- `prosecdef = false` and `tgenabled = 'A'`;
- `LEDGER_TRIGGERS` and `gate-check.sql`'s `trig`;
- its body in the `prosrc` pin.

It is not in `definers.json`, which is right. §7.1 holds: the guard locks first. After the lock it **asserts `FOUND`** and raises `entity % has no write sequence` (XX000) otherwise, because a lock that matches zero rows gives no order at all.

*Tests:*
- T2: superuser and replica-mode inserts of an overlapping range → 42501 (not `poly_journal`). A `poly_journal` insert of an overlap, and of a second open range → 23514.
- T10: `poly_app` and `poly_worker` INSERT, UPDATE and DELETE → 42501 at the grant.
- §7.1's lock test: superuser `SET ROLE poly_journal`, insert while a definer call holds the lock → 55P03.
- B4's five plants.
- **Plant for FOUND:** delete the entity's `entity_write_seq` row in a rolled-back superuser transaction, then call the move → XX000.

**SC3. H4 (with B1).** Both triggers are deferred, definers with no EXECUTE, and ENABLE ALWAYS.

*Tests:*
- T4: a held row posted by the route → 409 `in_hand_range`; by raw SQL → 23514 with H4's text at commit.
- B1's early-fire test.
- A row covered at posting, after a move later that would uncover it, is refused by S2 (`import_posted`) and is never re-checked.

**SC4. S1, the map that opens a range.** As the ruling's §1, and §3.5 with B3's order. The definer filters the provider account and the custodial account by `p_entity` itself, never through RLS.

*Tests:*
- T5 and ruling §8's S1 list.
- A foreign provider account or custodial account called directly → the one `not_found`.
- **Plant:** a hand line dated D, then a map with start D → 409 `hand_entry_after {date, journalNumber}`.

**SC5. Locks and races (PC4).** The guard, `map_provider_account`, `move_feed_start` and `end_connection_feeds` each take `FOR UPDATE` on `app.entity_write_seq` as their first read, and assert `FOUND`.

*Tests (T6):* two connections, both orders, each with `lock_timeout = '500ms'`:
- a hand entry against a map;
- a hand entry against a move earlier;
- an import post against a move later;
- an ingest inserting a raw row against an ending unmap. After both commit, E counts the row, or the row is held.

Plus one pair under `REPEATABLE READ` → refused or 40001, never two commits.

**SC6. E1 and E2 (PC5, PC7).**
- E is computed **before** the leaving provider account's `custodial_account_id` changes.
- `end_connection_feeds` fires only on `linked → unlinking`.

*Tests:*
- T7: each item in E2 leaves `custodial_feed_range` unchanged: the row count, and a hash of the rows.
- T11: E = D+4 (a raw row of status `new`), D+6 (an adjustment), D+8 (a posted import from a provider account unmapped earlier).
- **Plant:** the leaving provider account's own row as the latest → E counts it.
- `finish_unlink` and a `link_health` change write nothing.
- An empty range (E = start) is accepted and covers no day.
- E1's any-state sentence:
  - the unmap of a provider account whose connection is `unlinked` commits. With a fresh stamp it ends the range if it is the last one; with a stale stamp, refused only when it ends one;
  - a range whose only other mapped provider account is on an `unlinking` connection ends at the unmap of its last `linked` one. **Plant:** two provider accounts, one connection set `unlinking` by `app.unlink_connection`, then unmap the other → `ended`.

**SC7. S2, the move (with B5 and B6).** P4 lets any manager or owner move a start, on the open range only.

*Tests:*
- T9: earlier over a hand line → `hand_entry_after`; into the previous range → `feed_overlap`; later over an import or adjustment in `[S, S′)` → `import_posted`; later than today UTC + 1 → `future_date`; on an ended range → `not_found`.
- B6's case.
- Each commit writes one `moved` version and one `audit_event`, with no reason in the payload.

**SC8. Step-up, the Principal's P2 (P1 in the ruling).** Enforced by `app.step_up_fresh()` inside the definers. `poly_journal` gains EXECUTE on `step_up_fresh` and `seat_locked` (the architect's point 2, accepted: both read only the caller's own session and seat).

*Tests (T16):* with a stamp 301 s old, called directly as `poly_app`:
- a map that opens a range → 42501;
- an unmap or remap that ends one → 42501;
- a move → 42501;
- a map or unmap that changes no range → commits.

The routes answer 403 `step_up_required`. **Red on the fault:** a route-only check.

**SC9. The record (A1).**
- Versions are insert-only; UPDATE is refused by the guard.
- The `audit_event` payload is exactly `{custodial_account_id, range_id, from, to}`.
- The reason rule is checked in the definer (B5).

*Tests:*
- a superuser UPDATE of a version → 42501 (guard);
- the payload's keys compared whole;
- B5's bidi case.
- Addendum 1 (`addendum-1.md` @ `b5800c84`), checked: `poly_govern` gets no new read. `moved_from` is held by the CHECK and by the guard under its lock. The audit's `prosrc` names `custodial_feed_range` nowhere. Its four tests join this condition.

**SC10. Routes and §4.2.1 (PC12).** Every drawn action against the matrix:

| Action (states) | Route | viewer | manager / owner | non-member, unknown, foreign, locked seat | step-up |
|---|---|---|---|---|---|
| Map that opens a range (`#link-map*`, `#change-mfa`) | PATCH `…/provider-accounts/{pa}` | 404 (as today) | 200 | one 404 | yes, in the database |
| Unmap or remap that ends a range (`#change-untrack*`) | same | 404 | 200 | one 404 | yes |
| Unmap or remap that ends nothing | same | 404 | 200 | one 404 | none |
| Unlink (`#unlink-confirm`, `#unlinked`) | existing | as today | own links / any | as today | yes (existing) |
| Move (`#move*`) | POST `…/feed-start` | 403 | 200 | one 404 | yes |
| Preview (`#move-earlier`, `#move-later`) | GET `…/feed-start?date=` | 403 | 200 | one 404 | none |
| Held rows (`#card-held`, `#fr-held`) | GET `…/held` | 200 | 200 | one 404 | — |
| Hand entry, opening on a locked account (`#je-*`, `#opening-unfed`) | POST `…/journal-entries` | 403 | 201 / 409 `in_feed_range` | one 404 | none |
| Add account (`#add-held-yes`) | existing | as today | as today | as today | none |

Error bodies: `{code}` plus only `date`, `journalNumber` or `feedStart`/`feedEnd`, all dates or numbers the manager already reads on the card or Posted. The preview's `date` and held's `before` appear in no log line. Log events carry `{outcome, entity_id}` only.

*Tests:*
- the matrix test, a probe per row;
- B3's oracle test;
- log capture on a preview 200, asserting the date is absent (POLY-216 SC10's form, which asserts no `dropped` key).

**SC11. Grants (the architect's point 2).**
- `poly_app` loses `UPDATE (custodial_account_id)` and keeps `UPDATE (tracked)` alone.
- `poly_journal` gains `UPDATE (custodial_account_id, tracked)` on `provider_account` with a `USING (true)` policy. This is accepted, on two conditions:
  - only `app.map_provider_account` writes it. A `prosrc` scan of every `poly_journal`-owned function finds `UPDATE public.provider_account` in that one function alone;
  - `provider_account_50_audit` still fires, with the session user as actor.
- B2's policy on `provider_connection`.

*Tests:*
- pgTAP `11` lists `poly_app` exactly: `(tracked)` on `provider_account`, SELECT only on `custodial_feed_range`;
- pgTAP `02` lists the new policies;
- a manager's direct `UPDATE … SET custodial_account_id` → 42501.

**SC12. Held rows stay visible (V1, PC8).**

*Test (T12):* after an end at E, a raw row dated E is in the card's `held.count` and in `GET …/held` for a viewer. Red on the fault: it is in no list.

**SC13. Backfill (§3.7, PC9).** It runs as `poly_journal`, with the role named. The postcondition raises on any of its five counts.

*Test (T13):* qa plants each of the five on a clone, and the migration refuses each one. The seeded world in §8. The lead's staging read before merge.

**SC14. Write sequence and export (PC10).**

*Test (T14):* a move and an end each raise `entity_write_seq`. `export-lists` 16. The purge fixture holds a range row, and the purge deletes it (the guard admits `poly_purge` only on a purged entity: a `poly_purge` DELETE on a live entity → 42501).

**SC15. Replaced functions (POLY-216 SC6).** `check_manual_line` and `check_manual_entry` are diffed in the build review against their 0054 bodies. Only these may change:
- L3/M1's locked-account branch, with `feed_start_at` and the new text;
- F1's `v_feed` read;
- F2's range read.

Every POLY-211 and POLY-216 text stays in the `prosrc` pin.

*Test (T17):* POLY-211's and POLY-216's guard tests run unchanged and green, apart from the re-pins ruling §8 lists, each of which I see in the build review.

**SC16. Gate and drill (§7.3).** `gate-check.sql` and `restore-lib.sh` run the overlap and two-open query, expecting zero.

*Test:* `drill-trigger-list` 134 (135 with B1), plus a gate-check run on a clone where a superuser has planted an overlap with the guard disabled → FAIL.

## 11. POLY-216 conditions, as reopened

As §4 above, now pointed at the ruling:
- SC2/F1 → H2;
- §15 F2 → H3, with `no_imports` gone (U6) and `not_adjustable` for no range;
- SC4/SC5 → SC1's cells;
- SC6 → SC15;
- SC11 → SC10;
- SC12/§14 → SC5.

SC1, SC3, SC7–SC10 and SC13 of POLY-216 stand. pgTAP `11` must still list `poly_app` with no INSERT on `raw_transaction`, `import_batch` or `raw_transaction_payload`.

## 12. Guard exemptions

None ruled yet. POLY-216 §4.1 and §7 carry over. Fixtures open ranges through `app.map_provider_account` (ruling §8). Planting an overlap for SC16 means disabling `custodial_feed_range_10_guard` in a superuser transaction on a per-file clone that ends in `ROLLBACK`. The gate-check run happens inside that transaction. That is §4.1's form, accepted here. Any other guard-off use comes to me before it is committed.

## 13. R-47

Closes at the build review if SC1, SC3, SC4 and SC7 are green and the T8 case (an older provider account mapped in leaves the start unchanged) passes. The closure is P6, the Principal's.
