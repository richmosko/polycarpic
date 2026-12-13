# POLY-216 security build review (seceng)

Reviewed at exactly `bfc72734`, against `ruling.md` @ `e435c9c9` and `seceng-conditions.md` (SC1–SC13, §4, §7–§16). This is a reading: the functions were diffed mechanically against their latest prior bodies, and the tests are judged from their code. The gate results are qa's (`gate-run.md` @ `b3987baa`, rerun at `bfc72734`) and were not re-run here.

**Verdict: pass, with two test additions due before merge (§4.1, §4.2). No blocker in the product code. The backup drill seed at `50d81d94` is reviewed on top of this sha (§4.3).**

## 1. Migration 0054 (`packages/db/migrations/0054_linked_hand_entries.sql`)

**SC6, the five replaced functions, each diffed against its latest prior body:**

| Function | Prior body | Changed lines | Result |
|---|---|---|---|
| `refuse_custodial_reparent` | `0050` | +3: the system-account and root refusal, after the custodian and tax-tag checks | met |
| `ledger_account_shape` | `0052` | 1: R5's key list gains `'reconciliation_adjustments'` | met |
| `journal_line_postable` | `0052` | 1: `v_bad`'s key list gains `'reconciliation_adjustments'` | met |
| `check_manual_line` | `0053` | L0 and L2 sets gain `'adjustment'`; L5 added; L4 widened by the locked-account branch | met |
| `check_manual_entry` | `0053` | S1, R1 and the hand set gain `'adjustment'`; A1, F2, F1 added; O1 widened by the locked-account branch | met |

No other line changed in any of the five. The locked-account definition is the same text everywhere it appears (L4, L5, O1, A1, F2, `check_import_opening`). For a card it takes the liability without "exactly one", and `ledger_account_custodial_liability_key` holds that at most one exists.

| Item | As built | Result |
|---|---|---|
| SC1 CHECK | `0054:17–18`, exactly the CASE form, `NOT VALID` | met |
| SC3 revokes | `0054:22–28`: the three table INSERTs, `(provider_category)`, and the three `poly_app` insert policies. A table-level REVOKE also removes column grants. The worker's grants and policies are untouched. | met |
| SC13 seed | NO FORCE on three tables for the DO block only, then FORCE back on. It refuses if 3200 is taken. Its postcondition checks number, class, side, parent and exactly one per live entity, and aborts otherwise. No UPDATE or DELETE. | met |
| SC2 / F1 | `0054:461–478`: no feed start, or on or after feed start, or on or after the earliest live non-opening line. It is skipped for a non-custodial account, which keeps POLY-211's opening. | met |
| §15 / F2 | `0054:436–445`: the same feed-start SQL as F1 (`:466–468`). A NULL `v_feed`, including a NULL `v_cust`, refuses. | met |
| L5 / A1 | Per line: at most two lines, exactly one locked, the other on 3200 or the hand predicate. At commit: two lines, one each, opposite signs. An early `SET CONSTRAINTS … IMMEDIATE` before both lines are in is refused by A1. | met |
| R8 definer | `check_import_opening`: `SECURITY DEFINER`, `search_path ''`, EXECUTE revoked from PUBLIC and then from `poly_owner`. The trigger is a deferred constraint trigger, ENABLE ALWAYS. It returns at once unless the marker is `import`. | met |
| Grants | No new grant to any login role. `CREATE ON SCHEMA app` is revoked from `poly_journal` at the end. | met |

## 2. Ledger, routes and page

- **`manual.ts`.** `postAdjustment` and the correction both go through `writeAdjustment` inside `atSavepoint`, so the 42501 re-read and the rollback of the entry and its number hold (SC11, SC12 of POLY-211). `feedStartOf()` is shared by F1 and F2 (§15.1). A NULL feed answers `no_imports`.
- **`POST …/journal-entries`.** One handler for all three kinds: `readCappedBody` at 128 KiB, rate limit `entry`, then the entity id. The log carries exactly `entity_id`, `entry_kind`, `line_count`. The strict body has no marker field (`adjustment-routes.test.ts:210`).
- **`GET …/duplicates`.**
  - The rate limit is applied first.
  - A malformed id gets the one 404, and a bad query gets 400.
  - The read runs through `withSession` as the caller: `duplicateCandidates` reads the role under RLS, with no definer, and filters both `entity_id` and the custodial account.
  - No server log line carries the URL: the hooks never log `event.url`, and Caddy drops the query.
- **`AdjustDialog.svelte`.**
  - `working` is set before the first `await` (`:113–118`), so a double click or a double Enter posts once.
  - The duplicate check runs on `onchange` of date, direction and amount, and at most once per Post press (`:97`, `:237`, `:254`, `:290`), never per keystroke.
  - The no-answer text for an adjustment claims nothing was saved only when it cannot tell (`refusals.ts:34`).
- **Viewer.** The adjust and correct routes answer 403, and the duplicates read answers 403 (`adjustment-routes.test.ts:114, :137, :322`). D12 is held by a test: no step-up on either write (`:362`).

## 3. Conditions against tests (each judged from its code)

| Condition | Test | Shows the fault |
|---|---|---|
| SC1 | `journal-entry-marked.test.ts:64–105`, both modes; the NULL case; the pin; a scratch-table control showing that §2's first form admits NULL | yes |
| SC2 | `linked-opening.test.ts:148–190` | yes |
| SC3 | `import-revoke.test.ts` (every member, the column alone, the catalog, the matrix row), pgTAP 11 | yes |
| SC4 | `adjustment-shape.test.ts:101–210` (L5 at insert, A1 at commit with the line guard dropped, with controls) | yes |
| SC5 | `closed-accounts-markers.test.ts` (four closed accounts × three markers), `adjustment-shape.test.ts:213–250` (3200 for manual and opening, as a parent, made inactive) | yes |
| SC6 | the `prosrc` pins (`adjustment-feed.test.ts:116`, `system-parent-lock.test.ts:93`, `import-opening.test.ts:147`); POLY-211's guard tests unchanged | yes |
| SC7 | `journal-entry-marked-restore.test.ts` (a plain restore, and a `--disable-triggers` restore then an unmarked insert refused) | yes |
| SC8 | `packages/ledger/src/entry-marker.type.test.ts` | yes |
| SC9 | `adjustment-routes.test.ts:189–236` (route and `postAdjustment` direct) | yes |
| SC10 | the read: `adjustment-routes.test.ts:278–345`. The cadence and the log: **no test** (§4.1) | partly |
| SC11 | the role, the one 404 and the matrix: `adjustment-routes.test.ts:112–140, :347–370`. The 413 cap, the exact log keys and the 42501 re-read: **not run for the adjustment kind** (§4.2) | partly |
| SC12 | `import-opening.test.ts:40–150` (both edges, the §14 lock pin, the definer pin), `closed-accounts-markers.test.ts:94` (reverse race) | yes |
| SC13 | `reconciliation-seed.test.ts` (FORCE back on, a new entity holds 3200, the collision refusal) | yes |
| §9 F6 | `manual-entry-guards.test.ts:211–228` (an older unmarked original planted as a restore does, the definition re-pinned) | yes |
| §15 | `adjustment-feed.test.ts` (DB, route, correction, unlinked, unposted row, live read) | yes |
| Parent lock (§12) | `system-parent-lock.test.ts` (42501 at the grant; superuser and replica cases; no-op) | yes |

**Exemptions, against §7, §9–§11 and §13:**
- `withLineGuardOff` is used in exactly the four files ruled (`ledger-tables`, `custodial-service`, `ledger-chain-text`, `posting-gates-db`).
- `HAND_GUARDS_OFF` is used in the two e2e seeds, which run before the first `spawn` (`serve.ts:272–273`; the new `seedLinked` at `:281` uses no guard-off and is also before `:294`).
- The two `adjustment-shape` plants are as ruled. The lifecycle plant is one transaction with an `afterAll` pin. The contra plant is a plain superuser write, and `30_shape` is no longer touched.
- The golden-vector drop is as ruled in §10.

## 4. Findings

1. **Before merge: SC10's two tests.** The code meets SC10, but nothing would go red if it stopped.
   - (a) A log-capture test on a 200 from `GET …/duplicates` that asserts the amount and the date are absent from every log line.
   - (b) An e2e or component test: typing an amount character by character sends no duplicates request, and one change, or one Post press with no check yet, sends exactly one. Count the requests with `page.on('request')`.
2. **Before merge: SC11 for the adjustment kind.** The handler is shared, so the behaviour holds today. The parametrised cases SC11 asked for are not there:
   - a 129 KiB adjustment body gets 413;
   - the log keys on an adjustment 201 are exactly `entity_id`, `entry_kind = 'adjustment'`, `line_count = 2`, with no amount or reason;
   - a 42501 raised inside `postAdjustment` gets the one 404 or 403 after the re-read.

   Three cases in `adjustment-routes.test.ts`.
3. **The backup drill seed: met at `50d81d94`, and no exemption is involved. I agree.** `tests/infra/backup/ledger-seed.ts` now marks every non-reversal entry `'manual'` and leaves the reversal unmarked. Each of its entries passes every guard, armed:
   - L3/M1: the lines are on Suspense, a tagged income category and a tagged investment-expense category, all three on the hand predicate.
   - L2/C1: USD, with base equal to native.
   - D1: dated 2026-03-02.
   - S1/R1: the replacement is `manual` of a `manual` original, reversed in the same transaction.
   - L0/L1 and the CHECK's reversal branch: the reversal carries no marker and mirrors its original.

   The drill's fault plants (`chainFault`, `ledger-check.test.ts`, `global-setup.ts`) only UPDATE or DELETE seeded rows, and never `source_ref`. A NOT VALID CHECK still binds an UPDATE, so those updates pass because the seeded rows are marked. `chainFault` disables triggers only, never the CHECK. An older unmarked row in a restore is covered separately by `tests/db/journal-entry-marked-restore.test.ts` (SC7). The drill seed is CI-only and was not run here.
4. **Nit, not blocking:** two internal error messages in `manual.ts` read backwards (§15). Users do not see them.

## 5. R-46: recommendation to the lead (closing it is the Principal's decision)

**I recommend closing R-46.** Both paths it names are closed at the database, for every role:
- **No marker.** `journal_entry_marked` refuses a non-reversal with no marker, or with a marker outside the four, for any inserter, superuser and replica mode included. It cannot be switched off by `DISABLE TRIGGER`. Only dropping the constraint, which needs the owner, removes it.
- **A forged import.** `poly_app` can no longer write a bank row, a batch or a payload (`0054:22–28`). An `import` entry is therefore bound to bank rows that only the worker, under a job grant for its own connection, or the owner can write.
- **The code path.** `EntryInput.sourceRef` is required and typed, and the layer test keeps the unmarked writers out of `apps/web`.

What stays open is outside R-46: the worker's database credential and the owner's, which SECURITY's secret-management and host controls cover. File import (POLY-77) reopens the bank-row path by design and carries its own provenance criterion.

## 6. For the Principal to accept or refuse: a relink can lower the adjustment date floor

**Mechanism.** F2 bounds an adjustment's date from below by the account's feed start. The feed start is computed live as the earliest bank row on any provider account *currently linked* to the custodial account. A manager can link a further provider account to that custodial account on the map route (`poly_app` keeps `UPDATE (custodial_account_id)` on `provider_account`, `0038:62`). If that provider account carries older rows, the feed start moves earlier. Adjustments can then be dated back to it, and they stay valid after the provider account is unlinked again: posted entries are never re-checked.

**Reach.** One manager of that entity, through the product, with no SQL. Each move is recorded by `provider_account_50_audit`. Each adjustment it admits is attributed (C-23), chained, shown on Posted and counted on the account's card.

**Effect.** Itemised history dated before the account's real feed can be entered as adjustments. A later backfill of that period would count it twice. This is the case F2 exists to stop. No other entity is reached, and no money moves.

**Stronger option.** Store the feed start once, at the first link, and never move it (`custodial_account.feed_start`, set once and guarded). That is POLY-220's design. Building it here is a new column, a guard and a change to F1 and F2.

**Recommendation.** Accept it until POLY-220, which is filed next after this loop. The lead puts it to the Principal; if accepted, the lead writes the R- entry with the Principal's reason. If refused, the stored feed start is built before merge.

## 7. After the review sha: `bfc72734..c4b46ae2`

**The pass stands at `c4b46ae2`, and §4.1 and §4.2 are now met.**
- **The two moved reads are unchanged.** `adjustmentMatches` and `openingsBefore` were moved from `packages/posting/src/list.ts` to `packages/ledger/src/review-reads.ts`. Their SQL is byte-identical: the same joins, the same `entity_id` filter, the same live-entry and reversal conditions, the same ordering. Only the return type is now named. They still run on the caller's `tx` under RLS, with no definer.
- **The wider export opens nothing new.** `@poly/ledger` now exports two read functions. Each reads journal rows of one entity under the caller's session, so `apps/web` can see nothing through them that RLS does not already show the caller. The banned writers (`postEntry`, `postEntries`, `correctEntry`, `reverseEntry`) are untouched, so `poly-211-unmarked-writers.test.ts` holds. `index.test.ts` pins the export list with both names.
- **§4.1 met.**
  - (a) `adjustment-routes.test.ts`: a 200 from `GET …/duplicates` leaves no amount, date or direction in the raw log.
  - (b) `linked-entries.spec.ts`: typing `1500.00` sends no request, and the Tab commit sends exactly one.
- **§4.2 met** (`adjustment-routes.test.ts`):
  - a 129 KiB adjustment body gets 413 and writes nothing;
  - the 201 log line keys are exactly `entity_id`, `entry_kind = 'adjustment'`, `line_count = 2`, and the amount, reason and account ids are absent from the raw log;
  - a seat locked mid-request gets `LedgerRefused` (404), and a role lowered to viewer mid-request gets `LedgerForbidden` (403), with nothing written in either case. The wrapper covers `transaction` as well as `execute`, and a control case shows the same call posting.
- **`d038fa70` is test-only:** a bidi character spelled as an escape in `adjust.test.ts`, with no change in meaning.

**Verdict at `c4b46ae2`: pass. Nothing is due before merge.** R-46's closure (§5) and the relink risk (§6) are still the Principal's.

## 8. After the review sha: `c4b46ae2..1effd086` (the Posted row's read contract)

**The pass stands at `1effd086`.**
- **Caller's session and RLS: yes.** The widened read in `manualEntries` (`manual-reads.ts`) runs on the caller's `tx`, with no definer. Its joins are `journal_line`, `ledger_account` and `custodial_account`, and its subquery reads `raw_transaction` and `provider_account`. Each of those tables' `poly_app` SELECT policy is `entity_id = any(app.visible_entities())` (`0036:13`, `0038:63, :79`), and the query also filters `entity_id` and the entry ids. The new `WHERE` keeps only the locked-account line, so the read is narrower than before: an entry's other custodial lines are no longer picked up.
- **Nothing new for any role.**
  - A viewer could already read every added field through RLS. The custodial account's `name`, `institution`, `number_mask` and `account_type` are also on the card.
  - **The feed start (a correction to my first reading).** The card withholds it from a viewer (`apps/web/src/lib/custodial/linked.ts:38`). That is a display choice: the viewer's card offers no action that needs the date. It is not an access rule. The value is the minimum `posted_date` of the custodial account's raw rows, and a viewer reads those rows under RLS (`raw_transaction_select`, `0038:79`). Giving it to a viewer on Posted is therefore **acceptable**: it adds nothing to what a viewer can read. For consistency it could be nulled for viewers as the card does. That is the architect's and ux's choice, not a security condition.
  - The opening's `signedAmount` is that entry's own line, and Posted already shows its amount.
  - No actor id is added, so SC10 of POLY-211 holds.
- **Logs: nothing new.** No log call changed, and neither route is touched.
- `packages/posting/src/checks.ts` changes the `ManualRow` type only.

## 9. SC10(a) strengthened at `9a736e93`

**§4.1(a) is met at `9a736e93`. The test I accepted earlier could not catch the fault it named.**
- **Why the old test could not fail.** The logger's allowlist (`packages/config/src/log.ts:1–6`, `sanitize`) drops any key that `log.schema.json` does not declare. It records only a `dropped` count, never the key or the value. So a log call of `{amount, date}` printed nothing that the raw-log string check could see.
- **What the new line pins.** It asserts that no log line of the request carries `dropped`. That catches every attempt to log the query under an undeclared key, and qa has shown it red on that plant.
- **The remaining hole: a declared key whose pattern the value passes.** I checked every key in `log.schema.json`.
  - **No string key can carry the amount or the date.**
    - Each one is a UUID, a hex string, an enum, or a lowercase identifier.
    - `route`'s pattern refuses any four digits in a row (`^(?!.*\d{4})`), so a path or query string carrying `2026-…` is dropped and counted.
    - `ts` matches only the logger's own full timestamp format, and the logger sets it, never a caller.
  - **Integer keys can carry it.** Keys such as `count` (no maximum), `ms`, `latency_ms`, `live` or `sent` could take an amount in cents or a date written as a number, for example `count: 123456`.
  - **Nothing automated covers that today.** Two things cover it in practice:
    - It needs a deliberate wrong-key log call. The accidental case of logging the query object is now caught.
    - Every log call and every `log.schema.json` change goes through code review and the seceng gate (C-33).
  - **Not a merge condition.** The reach is one manager's own figures, written to server logs that only the operator reads.
  - **Optional pin that would close it.** Assert the exact key set of each log line of the duplicates request, in the same form §4.2 uses for `journal.manual_posted`. Any new key would then go red, declared or not. It is qa's to take or leave.

**The pass stands.**

## 10. The `before_opening` answer at `277829b1` (`1effd086..277829b1`)

**The pass stands at `277829b1`.**
- **The match is on the exact text and nothing looser.**
  - The new `BY_MESSAGE` row (`packages/ledger/src/errors.ts`) requires both SQLSTATE `23514` and `whole(...)`.
  - `whole` anchors `^…$` and lets `%` stand for a 36-character UUID only.
  - The text is byte-equal to 0054's `RAISE` (`0054:517`, `$m$raw transaction % is dated on or before its account's opening balance$m$`).
  - `refusals.test.ts` shows three cases mapping to nothing: other text, another SQLSTATE, and an id that is not a UUID.
- **No other refusal changes its answer.**
  - `refusalOf` adds one branch, keyed on `journal.code === 'before_opening'`. Every other journal code takes the same path as before (`already_posted`, `invalid_account`, or else `gate_failed`).
  - The new row sits among the 23514 rows. No earlier row's text matches A2's, so the order changes nothing.
- **The 409 carries only the code.**
  - `answerRefusal` (`apps/web/src/lib/api/posting.ts:24`) sends `{code}` for every code except `gate_failed`. There is no gate, raw id, opening number, date or database text.
  - The page shows the static `CHECK_TEXT.before_opening` sentence, which names no figure.
- **The log gains nothing new.**
  - A single post logs the existing `posting.gate_failed`, with `{entity_id, gate: 'G3', draft_count}`. Every key is declared, and `gate` is an enum.
  - The bulk route is unchanged. It reports the row as `needs_review`, with `gate: 'G3'` and `code: 'before_opening'` (`packages/posting/src/selected.ts:71`, through `refusal.gate`), and logs its existing counts.
- **The rest of the range is UI and generated files.** The picker's lead-first order, dialog copy, styles and `openapi.json` adds no rendered-HTML sink, no new fetch and no storage.
- **Still to come.** qa-216's four route cases (ruling §8) are being written against this sha. The mapping is pinned at unit level today, and those cases will pin the route answer.
