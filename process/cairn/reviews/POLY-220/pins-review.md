# POLY-220 pins review: assertions a wrong build could pass (architect)

Against the frozen ruling @ `130e9662` and seceng's binding set @ `b5174fbf` (§9a–§13). For qa-220, before the first test lands.

How to read this file:
- **Part A** goes through ruling §8 group by group. Each row names a likely wrong build and the assertion that catches it. A test that checks only the happy path, or only "some 23514", passes every build in the left column.
- **Part B** lists the pins that change, as they are now and as they must be.

**Rules for every assertion:**
- Assert the exact text or SQLSTATE and the exact response body.
- When a refusal must happen at INSERT, assert where it fires: the INSERT, not the COMMIT.
- When nothing should be written, assert that nothing was written: the entry count, the journal counter, and the count and hash of the range rows.

## A. Per §8 group

### A1. Coverage reads the stored ranges, the current versions only (F0, F1; SC1)

| Wrong build | Assertion that catches it |
|---|---|
| A reader still computes the start as `min(posted_date)` (one of the six copies, inventory §1, left alive) | **Plant:** a range starting S, plus a raw row dated S−10 on the mapped provider account (held). Then: a `manual` line at S−5 **commits**, an adjustment at S−5 is refused `before_feed {feedStart: S}`, and the card's and the chart's `feedRanges[0].start` is S. **Source pin:** no `min(` over `posted_date` in `check_manual_entry`'s `prosrc`, nor in `manual.ts`, `chart.ts`, `custodial.ts` or `manual-reads.ts` |
| A reader reads `custodial_feed_range`, not `custodial_feed_current` (superseded versions still count) | **Move earlier** S1→S0: a `manual` line at S0−1 commits and one at S0 is refused. **Move later** S0→S2 (nothing posted in between): a `manual` line at S2−1 **commits**. A reader of the table would refuse it, because the old version still covers that day |
| `feed_start_at` answers "any range" (a min or max over all ranges), not the covering one | T1 gap then refeed: ranges `[D1,E1)` and `[D2,∞)`. A line at E1 (the gap) commits; at D1 and at D2 it is refused. The refusal body names the **covering** range's start (`feedStart = D1` for a line in the first range) |
| The end is read as inclusive | The 32 cells. On an ended range: `manual` at E **commits**, at E−1 is refused; `import` at E−1 posts, at E is refused. An empty range (E = start) covers no day: `manual` at start commits |
| The ended version and the open version are both read | After an end, a hand line at E commits, and `custodial_feed_current` holds exactly one row for that feed |

### A2. The hand rules (H1–H3) and parity (PC11, SC1)

| Wrong build | Assertion |
|---|---|
| L3 has the date term but M1 does not (or the reverse) | **L3 alone:** the refusal comes at the line INSERT. **M1 alone:** drop `journal_line_13_manual` in a rolled-back transaction; the refusal then comes at COMMIT with M1's text. Two separate cases, each red with its own copy removed |
| The TS check alone (`accountFacts`) blocks a route, while the database would admit | Raw SQL as `poly_app` with a manager session: a `manual` entry on a covered day gives 23514 `journal line posts to account % on a day its feed covers`. Not the M1 "takes no postings" text |
| Every custodial sub-account is opened, not only the locked one | A `manual` line on a brokerage's securities sub-account, on an unfed account, is still refused (G7), as is a line on an inactive locked account |
| H2 keeps F1's `v_first` clause for an unfed account | Unfed account: a `manual` line dated D, then an opening dated D+5 **commits** (H2, O1/O2 only). The same with a range present is refused (`v_first`) |
| `no_imports` survives somewhere | `ERROR_CODES` holds no `no_imports`. An adjustment on an unfed account answers 422 `not_adjustable`, body exactly `{code}` |
| An adjustment allowed in a hand gap | An adjustment dated in the gap between ranges gives 409 `before_feed`; one in an ended range commits (A1) |

### A3. Imports (H4; SC3, B1)

| Wrong build | Assertion |
|---|---|
| H4 fires only on the `journal_entry` insert | B1's case: `SET CONSTRAINTS journal_entry_48_import_feed IMMEDIATE`, then link a held row's draft. The COMMIT must fail with H4's text |
| H4 checks the custodial account the row was ingested under, not the one it is mapped to now | Remap provider account P from C1 to C2, where C2's range covers the row's date and C1's did not. The row posts. The reverse is refused |
| The route checks but the database does not, or the reverse | Route: 409 `in_hand_range {feedStart}` (or `{feedEnd}`), body keys exact. Raw SQL: 23514 at commit. Bulk: `[posted, needs_review G3 in_hand_range, posted]`, and the batch goes on |
| A row in an ended range is refused | After an unlink, a row dated E−1 (still mapped, unposted) **posts** |

### A4. The map, S1 (SC4, B3)

| Wrong build | Assertion |
|---|---|
| The floor is ≥ instead of > | A start equal to the latest hand line's date gives 409 `hand_entry_after {date, journalNumber}`; the next day commits. The body's `date` and `journalNumber` are those of the planted line |
| The floor counts adjustments, or skips the opening | The floor is set by an opening alone: refused at its date. An adjustment inside an earlier ended range does not raise the floor beyond that range's end |
| The previous end is compared with > | A start equal to the last end **commits**; the day before is `feed_overlap` |
| A map into an open range joins it | 409 `feed_open`; the range rows are unchanged (count and hash) |
| A map on a connection that is not linked opens a range | `unlinking` and `unlinked` connections each give 409 `link_unavailable` |
| The definer reads the provider or custodial account through RLS | A direct call as `poly_app` with another entity's provider account gives the one `not_found` (P0001); the same with another entity's custodial account |
| The oracle (B3) | Stale stamp, entity A's session, entity B's provider account that would end a range: P0001 `not_found`, never 42501 |
| Step-up checked on every map (too strict) | Stale stamp: a map or unmap that changes no range **commits** |
| Step-up checked at the route only | Stale stamp, the definer called directly as `poly_app`: a map that opens a range, an unmap that ends one and a remap that ends one each give 42501 `step_up_required` |
| `tracked` not set by the definer | After a map, `tracked = true`; after an unmap, `false`. The PATCH body with a `tracked` key gives 400 (strict) |
| The cap is off by one or taken in local time | A start of today UTC + 1 commits; today UTC + 2 gives 422 `future_date`. The test fixes the clock or derives "today" from `statement_timestamp() AT TIME ZONE 'UTC'` |

### A5. The end, E1 and E2 (SC6, PC7)

| Wrong build | Assertion |
|---|---|
| E is computed after the leaving provider account's mapping changes | The leaving provider account's own raw row is the latest: E counts it |
| E ignores import lines from a provider account unmapped earlier | T11's case: E = D+8 |
| E ignores adjustments, or unposted rows | E = D+6 for an adjustment; E = D+4 for a row with status `new` |
| "Last provider account" is tested as "the last one on this connection" (seceng 2(b)) | C mapped by P1 (connection X, `unlinking`) and P2 (connection Y, `linked`). Unmapping P2 **ends** the range: P1 on an unlinking connection keeps nothing open |
| The unlink trigger fires on `unlinking → unlinked` as well | `finish_unlink`, the revoke job, a `link_health` change, an ingest, deleting an unposted row and a `tracked` change each leave the range rows identical (count and hash) |
| The end moves the start | The `ended` version's `starts_on` equals the superseded row's (also held by the guard) |
| The trigger does not lock first | SC5's ingest-against-unlink race: after both commit, the row is counted in E, or it is held and listed. It is never both posted and outside every range |

### A6. The move, S2 (SC7, B5, B6)

| Wrong build | Assertion |
|---|---|
| Move-later counts lines of earlier ranges (B6) | An ended range holding imports, and an open range from S. A move to S+3 with nothing in `[S, S+3)` **commits** |
| Move-later ignores adjustments | An adjustment at S+1, then a move to S+2 gives 409 `import_posted {date: S+1}` |
| Move-earlier ignores openings | An opening at S−3, then a move to S−3 gives `hand_entry_after` |
| The reason is checked in TS only | A direct call with U+202E gives 22023; with U+0085 (C1) gives 22023; with 501 code points gives 22023. A reason in NFD form is refused, and its NFC form commits. The route answers 400 `invalid` |
| An ended range can be moved | A move on an account whose only range is ended gives 404 `not_found` |
| The move writes no audit, or writes the reason into it | Exactly one `moved` version and one `audit_event`, whose payload keys are exactly `{custodial_account_id, range_id, from, to}` |
| The preview counts the wrong rows | Preview numbers are exact: rows of another custodial account, of an unmapped provider account and of a posted row are excluded. `offered` and `stopped` are each checked in a direction where the other one is 0 |

### A7. The guard and the table (SC2, B4)

| Wrong build | Assertion |
|---|---|
| The writer is tested with `session_user` or a role membership | A superuser inserting directly is refused with the text `feed ranges are written by their definers`, not just any 42501. A superuser after `SET ROLE poly_journal` is admitted to the rules, which seceng's lock test uses |
| The guard is a definer (then `current_user` is always its owner) | `prosecdef = false` and `tgenabled = 'A'` are pinned |
| The overlap check counts the row being superseded | The happy move and the happy end both commit |
| B4's version rules are missing | seceng's five plants, each with the guard's text |
| The lock takes no row and passes silently | Delete the entity's `entity_write_seq` row (superuser, rolled back), then call the move: XX000 `entity % has no write sequence` |
| CHECK constraints pass on NULL | `kind = 'moved'` with `reason` NULL is refused. `backfilled` with an actor, and `started` without one, are each refused. Each is asserted as a refusal, never as "no error" |

### A8. The backfill (SC13, D3)

| Wrong build | Assertion |
|---|---|
| A postcondition count is read under FORCE RLS as a role that sees nothing (it then passes with 0) | Each of the five plants makes the migration **refuse**, with the check's number in the text. A green migration alone proves nothing |
| An open range is decided by "any mapped provider account" instead of "mapped on a linked connection" | Seeded world: a fed account on an `unlinked` connection is backfilled **ended** at E1's date; a fed account on a linked connection is open; an unfed account gets no range; a two-provider account gets one range |
| The start ignores posted imports from earlier provider accounts | **Plant:** a posted import dated before the mapped provider account's earliest row. S equals the import's date |

### A9. Routes, logs, counts (SC10, SC14, SC16)

| Wrong build | Assertion |
|---|---|
| A refusal body carries extra keys | Each body is compared whole: `{code}`, plus only the named keys |
| A viewer is refused the held rows, or a non-member reads them | A viewer gets 200 on `GET …/held`. A non-member, a foreign `ca` and a malformed `ca` each get the one 404 |
| The preview date or the held cursor is logged | Log capture on a 200 shows neither value |
| A count moves but its list is wrong | `drill-trigger-list` compares the sets: the 9 new names exactly. `definers.json` gains the 5 entries with their owners and EXECUTE, against the catalog. `EXPORT_TABLES` gains exactly `public.custodial_feed_range` |
| The gate's overlap query never fires | SC16: plant an overlap with the guard disabled, in a rolled-back superuser transaction on a clone. The gate prints FAIL |

## B. Pins that change

| Pin | Now | After |
|---|---|---|
| `apps/web/src/lib/api/manual-contract.test.ts:51` | `ERROR_CODES` length 49 | 54: +`in_feed_range`, `hand_entry_after`, `import_posted`, `in_hand_range`, `feed_overlap`, `feed_open`; −`no_imports` |
| `tests/db/export-write-seq.test.ts:157`, `packages/ledger/export/lists.json` | `EXPORT_TABLES` 15 | 16 (+`public.custodial_feed_range`, every column); a new bump case for it (insert; a move; an end) |
| `tests/db/adjustment-feed.test.ts:116–121` (source pin) | counts `min(posted_date)` **or** a feed-start name ≥ 2. **This passes a wrong build:** it is green whether F2 reads the stored ranges or still computes the minimum | names `feed_start_at` or `custodial_feed_current` in both the F1 and F2 branches, **and** has no `min(` over `posted_date` |
| `tests/db/adjustment-feed.test.ts:59, 138, 155`; `tests/db/helpers/adjust.ts:53` | no raw row gives `no_imports` / the F2 text | no range gives 422 `not_adjustable`; `noImports` is removed from the helper |
| `tests/db/adjustment-feed.test.ts:107` | the only provider account unmapped gives the F2 text | the unmap ends the range at E; an adjustment dated in `[S, E)` commits (A1); one dated E gives `before_feed` |
| `tests/db/linked-opening.test.ts:83–102` | the opening gives 422 `no_imports` before the first import | on an unfed account the opening commits (H2) |
| `tests/db/linked-opening.test.ts:54, 64, 161` | the feed start is the earliest raw row of any provider account | the stored start. The fixture opens a range through `app.map_provider_account`; the earliest raw row no longer decides anything (A1's first row) |
| `tests/db/linked-opening.test.ts:110` | a `manual` line on the locked account before the feed start is refused (M1) | it **commits**; one on or after the start is refused with the new text |
| `tests/db/manual-entry-guards.test.ts:123, 169` (SC1, SC2) | a custodial account paired with 3100 is refused with M1 / L1 | the pair names a securities sub-account, or a locked account on a covered day, so the refusal still has a cause. The text is unchanged for the securities case and new for the covered day |
| `tests/db/manual-entry-reads.test.ts:52` | `takes` order custodial, inactive, securities, yes, kept; locked = `custodial` | a locked, active account is `yes` with `feedRanges`; the rest keep their order |
| `tests/db/helpers/manual.ts:92` (`prosrc` pin) | 0053/0054 texts, 6 functions | + `feed_start_at`, `guard_feed_range`, the 5 definers. L3/M1 carry `journal line posts to account % on a day its feed covers`; every POLY-211/216 text stays |
| `tests/db/pgtap/11_poly_app_grants.sql:82–83` | `provider_account` UPDATE `custodial_account_id`, `tracked` | `tracked` only; SELECT on `custodial_feed_range` |
| `tests/db/pgtap/02_rls_catalog.sql` | — | + the new table's policies, `provider_connection_journal_select`, the `poly_journal` UPDATE policy on `provider_account` |
| `restore-lib.sh` `LEDGER_TRIGGERS` / `drill-trigger-list` | 126 names | 135 |
| `definers.json` / its catalog tests | 132 | 137 |
| `gate-check.sql` + `tests/db/gate-check.test.ts` | — | `forced`, `definers`, `def137`, `app_execute`, `trig` and the overlap check (ruling §3.9) |
| `tests/db/import-link*.test.ts`, `locked-routes`, `posting-bulk`, `tests/db/helpers/web-api.ts`, `apps/web/tests/e2e/connections.spec.ts` | PATCH `{custodialAccountId, tracked}` | `{custodialAccountId, feedStart?}`, with a fresh step-up stamp where the map opens or ends a range |
| `tests/db/chart-routes.test.ts`, `closed-accounts-markers.test.ts`, `manual-entry-routes.test.ts` | `feedStart`, `canOpen`/`canAdjust` read the computed start | `feedRanges`; `canAdjust` needs a range |
| web unit tests (`accounts/view`, `custodial/linked`, `journal/adjust`, `journal/posted`, `transactions/rows.ssr`) | `feedStart: string \| null` | the ruling §4 DTOs |
| `apps/web/tests/e2e/linked-entries.spec.ts`, `linked-fixtures.ts` | the feed start comes from superuser raw rows | a range opened through the definer (a fixture, not an exemption: seceng §12) |
| `permission-matrix.json` + test | map row: no step-up | the map row with step-up per ruling §2; +3 rows (move, preview, held) |
