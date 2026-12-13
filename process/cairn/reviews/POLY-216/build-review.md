# POLY-216 build and pins review (architect), at `bfc72734` against `ruling.md` @ `e435c9c9`

**Verdict: the build matches the ruling. 0 blocking deviations, 5 accepted deviations (D1–D5), 2 ruling-text errors found (T1–T2), and none of them changes behaviour.** Each row was read in the tree at `bfc72734`; my worktree differs from it only in `architect-points.md`.

## 1. Ruling rows

| Row | Result | Evidence at `bfc72734` |
|---|---|---|
| R1 marker set | match | 0054 l.292, 307, 387, 391, 397: `'adjustment'` joins every hand set; D1 l.403, C1 l.407 |
| R2 3200 seed | match | 0054 l.41–61: collision refusal text exact, one per live entity under `equity`, postcondition. USD as every base-template row (`0050:336`) |
| R3 shape (L5, A1) | match | L5 l.325–342 (two lines; locked + 3200 or hand; not two locked; not two others); A1 l.426–435 (2 lines, 1 locked, 1 other, signs opposite). Inactive locked: `journal_line_postable` `v_inactive` |
| R4 direction | match | `manual.ts` `writeAdjustment`: `lockedDebit = (direction = increase) = (normalSide = debit)`; red on the contra cell (`adjustment-shape.test.ts`) |
| R5 reason | match | `checkAdjustment` → `checkField(reason, true)` (POLY-211 A9) |
| R7 feed start | match | one SQL in both branches (0054 l.440–442 and l.466–468, identical text, pinned by `adjustment-feed.test.ts:116`); the ledger reads it in one helper, `feedStartOf` |
| R8 F1 | match | l.464–477: no row, `>= feed`, `>= first live non-opening line`; one text |
| R9 F2 | match | l.436–445 after A1; `v_feed IS NULL` refuses; text exact. Ledger: `no_imports`, then `before_feed` with `feedStart`, at step 5 for both post and correction |
| R10 import before opening | match | `check_import_opening` l.495–520: definer, `search_path = ''`, EXECUTE for no login role; a deferred constraint trigger, ENABLE ALWAYS |
| R12 duplicates | match | `duplicateCandidates`: manager 403/404 order, ±1 day, `unposted`/`posted`, the signed amount equal to the locked line (the import rule ties a locked line to the raw amount, `0052:225–243`), nearest first, review first, at most 3. Route: limit first, bad ids 404, bad query 400 |
| R13 not in this loop | match | no resolve, no Match to that entry, no badge or Dismiss |
| R15 who | match | `checkCaller`; matrix rows `upload-csv-ofx` (deny), the hand-entry row, `adjust-duplicates-read` |
| R16 correction | match | `correctManualEntry` `kind: 'adjustment'`: custodial from the original's custodial line, F2 at step 5 |
| §2 CHECK | match | l.17–18, exactly the ruled expression, NOT VALID |
| §2 revokes | match | l.22–28: 4 revokes, 3 policies dropped |
| §2 type | match | `EntryMarker` required; `EntryHead.sourceRef: null` only from `writeReversal` |
| §3 SC6 diff rule | match | measured with difflib against each latest prior body. `ledger_account_shape` and `journal_line_postable`: one key-list line each. `refuse_custodial_reparent`: +3 lines (the third clause, after the tax-tag check, invoker). `check_manual_line` and `check_manual_entry`: the removed lines are only the old set lists and the L4/O1 predicates; the added lines are the sets, L4/O1 locked branch, L5, A1, F1, F2 |
| §3 moved-with | match | `definers.json` 132 names; `gate-check.sql` and `restore-lib.sh:284` carry `check_import_opening` / `journal_entry_47_import_opening`, held by `drill-trigger-list.test.ts` |
| §4 reads | match | `ChartRow` and card `canAdjust`/`feedStart`; card `adjustments` (this UTC year) and `staged`; review rows `adjustmentMatch`, `beforeOpening`; `ManualRow.signedAmount` |
| §5 routes | match | `ERROR_CODES` 48; one new GET (registry operations 37 → 38 by `method:` count; the ruling's 38 → 39 counted differently); `log.schema.json` `entry_kind` gains `adjustment` |
| §6 states and F1–F3 | match | `AdjustDialog` date `min={feedStart}` with refusal and help text; `CardMenu`/`ActionsMenu` show Adjust balance `aria-disabled` with `adjustNoImports` when `feedStart` is null; DESIGN spec l.989 `before_feed` row for the adjustment |

## 2. Accepted deviations

| # | Ruling says | Build does | Why accepted |
|---|---|---|---|
| D1 | `ChartRow.canAdjust` = manager, locked, active, **feedStart set** (§4) | `canAdjust` = manager, locked, active. The page disables the item when `feedStart` is null | F3 draws the item disabled with a reason, so `canAdjust` must stay true to show it at all. The server answers `no_imports` either way |
| D2 | `before_feed` on an opening carries `feedStart` | carries the earlier of feed start and the first live line (`checkFeed`) | that is F1's actual bound, so the page's date floor is right in both cases |
| D3 | §8: "locked + another entity's account" refused with L5's text | 23503 at the insert, from the composite FK; L5 returns on NOT FOUND (l.336) | the account is never read across entities, and the test pins 23503 (`adjustment-shape.test.ts:151`) |
| D4 | §8: the e2e fixtures become `postOpeningBalance` calls | `sourceRef: 'opening'` under `HAND_GUARDS_OFF` | two seeded balances sit on securities and wallet sub-accounts that no marker admits, and three openings sit on one account. seceng accepted both (`seceng-conditions.md` §9). These are seed scaffolding, not a product path |
| D5 | §3: drop the three policies from `02_rls_catalog.sql` | not edited | its column allowlist is shared with `poly_worker`, which keeps them; the policies are checked generically, and the revokes are pinned in `11_poly_app_grants.sql` and `import-grants.test.ts` |

## 3. Ruling-text errors (the build is right; ARCH states the correct form)

- **T1.** R2 says 3200 is "closed to imports (P1, `journal_line_postable`'s key list)". The key list in `journal_line_postable` is the list of system accounts that **take** lines; 3200 must be on it, or line B of every adjustment would be refused. Imports are closed by P1 in `check_import_entry` (an equity system account is not on the predicate). §3.5 and the build are right.
- **T2.** §5's registry count: see the §5 row.

## 4. Pins changed (`qa-fixture-changes.md`), as-was → as-now

| Pin | As-was | As-now | Result |
|---|---|---|---|
| `helpers/ledger.ts` `seedAccounts`/`postEntry` | rootless accounts, unmarked entries | accounts under `assets` and a tagged income group; `'manual'` by default | accepted: the smallest change that passes L3 |
| `helpers/locked.ts` `seedBooks` | unmarked | `'manual'` | accepted |
| `11_poly_app_grants.sql` | 20 INSERT column rows on the three import tables | removed | accepted (SC3) |
| `import-policies`, `import-grants`, `chart-provider-category` | manager inserts a batch, `provider_category` | 42501 / no grant | accepted (SC3) |
| `per-entity-lock.test.ts` `import` group | inserts `import_batch` | inserts `provider_account` | accepted: the test keeps proving the lock, not a privilege refusal |
| `account-postable`, `chart-postable` | unmarked entry on 3100/CiT/4100/4200 admitted | 23514 "takes no postings" | accepted: R-46 closes; this is the intended change of behaviour |
| `account-inactive` | dated next year | dated tomorrow UTC | accepted: same mutant, inside D1 |
| `ledger-chain` correction | unmarked pair | reversal unmarked, replacement `'manual'` | accepted (L0/S1) |
| `ledger-tables`, `custodial-service`, `posting-gates-db`, `ledger-chain-text` (random FX) | plain inserts | `withLineGuardOff`, `afterAll` `tgenabled` pin | accepted under seceng §7 and §9 |
| `ledger-chain-text` golden-vector clone | — | drops `journal_entry_marked` in the throwaway clone | accepted under seceng §10; the CHECK is pinned in `journal-entry-marked.test.ts` |
| `ledger-rules`, `ledger-bounds`, `ledger-tables`, `ledger-posting`, `export-*` | unmarked | `'import'` | accepted: these pin insert-time FK and bound errors that the hand guards would pre-empt. `check_import_entry` refuses an `import` entry with no draft at commit (`0050:422`), so none of them can stand for a product path. The `source_ref` 201-character case now pins the CHECK |
| `manual-entry-guards`, `-reads`, `-routes`, `-disabled` | F6 unmarked cases; custodial-opening cell; `3100 and custodial` shapes | dropped, or asserted refusals; the cell moved to `linked-opening.test.ts` (D7); `alone()` drops the CHECK in a rolled-back transaction | accepted: an unmarked entry cannot exist, and those shapes are now legal and refused by F1 |
| `posting-migration` plant | unmarked, rootless account | `'manual'` on a parented account | accepted |
| `journal-entry-marked-restore` | — | plant commits, then a second connection re-adds the CHECK | accepted: the ALTER cannot run with pending trigger events |
| `adjustment-shape` inactive plant and contra cell | — | `_45_lifecycle` off in one committed transaction; contra by superuser UPDATE, no trigger off | accepted under seceng §11 and §13; the contra cell is red against a class-signing writer |
| `adjustment-*`, `manual-entry-guards` early bank row | — | one 2020-01-01 raw row per linked account | accepted: F2 needs a feed start, and 2020 lies outside every window tested |
| `adjustment-feed`, `linked-opening` date loops | to 2099 | to 2026 | accepted: D1 answers first |
| counts (`chart-migration`, `custodial-seed`, `ledger-append-only`, `ledger-numbering`, `chart-routes`, `custodial-api`, `manual-entry-reads`, `posting-list`, `helpers/custodial.ts`) | 17 chart rows; old key lists | +1 for 3200; the new DTO keys; `check_import_opening` in the table map | accepted: each matches §4 and §3.3 |

**Still open (not on my axis):** `tests/infra/backup/ledger-seed.ts` (`architect-points.md` §7 @ `85517119`): qa edits it, and the CI backup job proves it.

## 5. The move after the review (`bfc72734..c4b46ae2`, packages and apps)

`adjustmentMatches` and `openingsBefore` moved from `packages/posting/src/list.ts` to `packages/ledger/src/review-reads.ts`. **The SQL and the logic are verbatim** (both queries, the empty-input return, the map building). The only change is that the return types are now named (`AdjustmentMatch`, `OpeningBefore`), with the same fields.

**The export is right for `layers.json`:**
- `review-reads.ts` imports only `@poly/db`, which `ledger` (layer 3) is allowed.
- It is exported from the `@poly/ledger` root (no new subpath), which `posting` (layer 5) already imports.
- `index.test.ts`'s ruled export list gains both names.
- The journal SQL now sits in the ledger package, as U5 and `journal-sql.test.ts` require.

The other changes are tests only: one U+202E escape in `adjust.test.ts`, and a new SC10 e2e test (one duplicates request per field commit, none per keystroke), which §8 of the ruling asks for. **The verdict stands at `c4b46ae2`.**

## 6. The read-contract change (`c4b46ae2..1effd086`, packages and apps)

**D6, accepted deviation.**
- **Ruling §4:** `ManualRow.custodial` is `{id, name} | null` with `signedAmount`, for an adjustment only.
- **As built:** `custodial` is `{id, name, institution, last4, accountType, feedStart} | null`, and both `custodial` and `signedAmount` are filled for an `opening` on a locked account as well.
- **Why it is accepted:** the design's Posted popovers (`#opening-on-posted`, `#opening-popover`, `#adjust-popover`) name the custodial account by institution and last 4, and ux's V4 check reads that from these fields. The change widens a read and nothing else: no migration, route or openapi change, and no write path.
- **Checked:**
  - The join now keeps only the locked account (the `check_import_entry` definition), so an opening's 3100 line never matches and one row per entry is guaranteed.
  - `feedStart` is the same min over raw rows, any status, read as the caller under RLS. A viewer therefore gets only a date drawn from raw rows they already read on Posted.
  - That same date is withheld from viewers on the card (`linked.ts:38`). This is not a new disclosure, but **seceng-216 should confirm it in one line**, since the card's rule is manager-only.

**The verdict stands at `1effd086`**, subject to that confirmation. ARCH states the built shape.

## 7. R10's route answer (`1effd086..277829b1`, against `architect-points.md` §8)

**It matches §8, with no deviation.**
- **The map:** `errors.ts` gains one `BY_MESSAGE` row: the exact R10 text, 23514, mapped to G3 `before_opening`. `refusalOf` turns it into `RefusalCode 'before_opening'`, keeping the gate and the check.
- **Single post:** `STATUS.before_opening = 409`, and `answerRefusal` sends a gate only for `gate_failed`, so the body is `{code}`.
- **Post selected:** unchanged. Its existing gate branch reports the row `needs_review`, gate G3, code `before_opening`.
- **Counts:** `CHECK_CODES` and `ERROR_CODES` (49) each gain `before_opening`, and openapi is regenerated.
- **Text:** the new `CHECK_TEXT` sentence is ux-216's to match, against its texts at `70555203`.

The rest of the diff is page work (ux's texts, the disabled Review) with its tests.

**Owed by qa:** §8 cases 1 and 2. The single post refused with 409 and nothing written, and the bulk middle row reported `needs_review` while the others post, are not in `tests/` at `277829b1`; only `refusalOf`'s unit test is. **My verdict stands at `277829b1`** once those two land green. ARCH 1.57.0 (§3.2a G3) already states this answer.
