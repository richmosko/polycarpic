# POLY-220 qa: the full tests/db run on e98cf8bc

192 files, 4694 tests: 97 failed, 4587 passed, 10 skipped, 529 s (the db shard cap is 15 min). 30 files red; none is a feed-set file. Log: `temp/rundb-all.txt` (not durable).

**Disclosure.** I pushed re-pins at 5f98e8a0 before the lead's "findings file first" order reached me. Nothing is merged. Security-file pins in that commit are listed below as "awaiting seceng's read"; if seceng objects to any line I revert that line.

## Class A: a mapped account with no covering range (architect: a fixture matter)

Failing value: `in_hand_range` 409 (expected 200); `not_adjustable` 422 (expected 201); `status needs_review` (expected `posted`); trigger text "raw transaction … is dated on a day its account keeps by hand".

| File | Failing | Fix at 5f98e8a0 |
|---|---|---|
| posting-post | 17 | `fedWorld` wrapper |
| account-postable | 16 | `fedWorld` |
| posting-gates-db | 14 | `fedWorld` |
| posting-list | 9 | `fedWorld` |
| posting-bank-basis | 3 | `fedWorld` |
| adjustment-routes | 3 | maps through the definer: `mappedWorld` (helpers/feeds.ts clears the base world's direct mapping, then `app.map_provider_account` from 2000-01-01); value: `not_adjustable` 422 vs 201 |
| import-policies | 2 | maps through the definer: `postedRow` calls the feeds helper `mapped` (start 2000-01-01) instead of an UPDATE; value: trigger "dated on a day its account keeps by hand" |
| account-suggest, account-routes | 2 each | `fedWorld` |
| posting-slice, posting-save, posting-tables-db, account-remove | 1 each | `fedWorld` |
| import-poll | 1 | maps through `app.map_provider_account` (2000-01-01) |

`fedWorld` (helpers/feeds.ts) plants a backfilled range from 2000-01-01, as 0055's backfill gave every account with bank rows. Per architect, the definer path is preferred where a test is about imports on a mapped account: I keep `fedWorld` only where the range is a precondition and the mapping is incidental. The two that map through the definer are named above; the rest plant a range because the range is the precondition, not the mapping. All unrun since the edits.

## Class B: pins that gain the new objects

| File | Failing | Value (got vs pinned) | Added names | Security file |
|---|---|---|---|---|
| second-step-reset | 3 | snapshot +1 | `poly_govern routine app.audit_feed_range() [EXECUTE]` (new `FEED_GRANTS`) | yes, awaiting seceng |
| second-step-gates | 1 | poly_app functions 31 vs 34 | `app.feed_start_at(uuid,uuid,date)`, `app.map_provider_account(uuid,uuid,uuid,date)`, `app.move_feed_start(uuid,uuid,date,text)` | yes, awaiting seceng |
| per-entity-lock | 2 | visible_entities tables 16 vs 15; `poly_journal:app.seat_locked(uuid, uuid)` executable | `custodial_feed_range` (a locked-probe row is seeded in `seedBooks`); poly_journal EXECUTE on `seat_locked(uuid, uuid)` (ruling §3.5 line 142) | yes, awaiting seceng |
| locked-routes | 1 | "give POST …/feed-start a body" | route `POST /custodial-accounts/[ca]/feed-start`, body `{date, reason}`; `[ca]` filled with the seeded custodial id | yes, awaiting seceng |
| import-grants | 1 | poly_app UPDATE columns `['tracked']` vs pinned `['custodial_account_id','tracked']` | a REMOVAL: `custodial_account_id` leaves poly_app's UPDATE (ruling §3.5; the definer is the one writer) | yes, awaiting seceng |
| import-revoke | 1 | `UPDATE … custodial_account_id` now 42501 | same removal; the test now asserts the 42501 text and keeps `tracked` | yes (grants), awaiting seceng |
| pgtap 11 (and sign-in-controls-pins, which runs it) | 7 | table list +`custodial_feed_current`; column-grant list +`custodial_feed_current`, `custodial_feed_range`; routines +`feed_start_at`, `map_provider_account`, `move_feed_start` | those names | yes, awaiting seceng |
| pgtap 04 | 2 | BEFORE TRUNCATE count 46 vs 45; `seat_locked=>poly_journal` | `custodial_feed_range`'s refuse_truncate; poly_journal on `seat_locked` | yes, awaiting seceng |
| pgtap 07 | 1 | marker readers +`audit_feed_range` (38 to 39) | `audit_feed_range` | yes, awaiting seceng |
| matrix | 1 | rows `move-feed-start`, `preview-feed-move`, `read-held-rows`: `tables is empty exactly when db is false` | not a pin: data in `packages/tenancy/permission-matrix.json` (backend-220); left red | yes |
| ledger-matrix | 1 | `public.custodial_feed_current: in no matrix row, no unlisted entry and not exempt` | data (backend or architect); left red | |
| ledger-chain-grants | 1 | three non-trigger poly_journal functions | `feed_start_at` (invoker, date), `map_provider_account` (definer, void), `move_feed_start` (definer, date) | |
| ledger-numbering | 2 | `feed_start_at secdef: expected 't', got 'f'` | exemption by exact name, with seceng's asserts (see below); the second red (trigger attachments) is not yet read | |
| custodial-tables | 1 | FK list +`custodial_feed_range_custodial_fk` (a, a, s) | that FK | |
| posting-schema | 3 | `draft_48_import_feed` (A) missing from the pinned draft triggers | that trigger | |
| connections-list-route | 1 | account keys +`lastRow` | `lastRow` (ruling §4) | |
| custodial-api | 1 | page-load keys +`secondStep` | `secondStep` (frontend-220's move dialog) | |
| second-step-gates N1 etc. | (above) | | | |

Not yet read (log lines for these were not opened): ledger-numbering's second red, `second-step-reset` 3 of 3 (assumed one cause, the +1 snapshot), `import-poll` beyond the UPDATE line, `sign-in-controls-pins` beyond pgtap 11.

## feed_start_at exemption (seceng-build-review §3 @ 6c146554)

`ledger-numbering.test.ts`: exempt by exact name next to `posting_date_allowed`, plus one test asserting: one overload; prosecdef false; language sql; STABLE; empty search_path; EXECUTE held by exactly poly_app and poly_journal; body reads `custodial_feed_current` and has no insert/update/delete. **The red is owed, not shown**: the plant (`ALTER FUNCTION … SECURITY DEFINER` on a clone, asserted on) has not been run. The next db slot runs ledger-numbering once with the plant and once without, and both count lines go here.
