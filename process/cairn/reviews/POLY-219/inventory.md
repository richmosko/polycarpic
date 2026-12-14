# POLY-219 inventory: correct imported entries (architect)

Tree at `be74a2ab` (migrations to 0055). Walks the sketch in `process/cairn/reviews/POLY-216/architect-points.md` §4 (written at `170e8e9f`, before 0055). Not a ruling.

## 1. The sketch, step by step, against today's tree

| # | Sketch step | Exists today | Must change | What 0055 (POLY-220) changed under it |
|---|---|---|---|---|
| 1 | Reversal: mirror lines, no marker, dated as the original | `writeReversal` (`packages/ledger/src/entry-sql.ts:101`), used by `correctManualEntry` (`manual.ts:327`) and `correctEntry` (`index.ts:89`, no route). Guards: `journal_entry_marked` (`0054:17`, a reversal carries NULL), `check_reversal_mirror` (`0034:189`), L1 in `check_manual_line` (`0055:486–495`), reversals exempt in `journal_line_postable` (`0054:231–266`), `journal_entry_reverses_entry_id_key` (`0033:23`). Reversing an import entry is not refused by any guard today; it is just unreachable (no route calls `correctEntry`). | Nothing in the reversal itself. **New (X4, see §3):** a reversal of an `import` entry must leave no draft linked to it at commit. | Nothing. |
| 2 | Replacement marked `import`, same drafts re-pointed in the same transaction | Replacement link: `replaces_entry_id`, unique (`0033:24`), insert guard "a reversal cannot be corrected" (`0034:168–173`). Drafts: `draft_90_frozen` → `app.refuse_posted_draft` (`0040:120–130`) refuses any UPDATE of a draft with `entry_id` set ("a posted draft is frozen"). `draft_20_own_entry` → `draft_link_own_entry` (`0040:262–276`, D11: link only an entry of this transaction). `draft_10_stamp` → `draft_stamp` (`0040:73–117`) already returns early on a posted draft (actor and version kept). `draft_60_flip` (`0040:237`) and `draft_70_drop_lines` (`0040:250`, `WHEN OLD.entry_id IS NULL`) are no-ops on a re-point. Grants: `poly_app` holds `UPDATE (memo, entry_id)` (`0040:13`) under `draft_update` (manager, `0040:17–18`). | **Guard change 1 (seceng):** `refuse_posted_draft` admits exactly one UPDATE of a posted draft: `entry_id` moves from E to an entry whose `replaces_entry_id = E`, memo and every other column unchanged. D11 already pins the new entry to this transaction. Message for every other change stays "a posted draft is frozen" (pinned in tests, §4). Which role writes it (`poly_app` under its existing grant, or a `poly_journal` definer) is the ruling's, with seceng. | Added `draft_48_import_feed` (`0055:452`), a second deferred trigger on `UPDATE OF entry_id`, so a re-point also runs H4. |
| 3 | `check_import_entry` re-runs on the replacement unchanged | Latest body `0052:156–~285`, fired by `journal_entry_40_import` and `draft_40_import` (`0040:397–400`). On the replacement it checks: linked drafts exist and the marker is `import`; G3 date equals the rows' `posted_date`; L4 multiset (per custodial, the locked-account lines equal the rows' amounts and currency); no line on a custodial the rows do not touch; every other line on the P1 postable predicate. | Nothing. L4 + G3 + the custodial rule are what makes "the bank line cannot change" hold in the database (amount, currency, account, date). The bank line's **memo** is not checked anywhere: the ledger copies it from the original. | Two more deferred checks now run on any `import` entry and would run on the replacement: `check_import_opening` (`0054:495–519`, trigger `journal_entry_47_import_opening`, A2) and `check_import_feed` (`0055:411–441`, H4, via `feed_start_at` `0055:161`). Both pass by construction for a replacement of a live original: F1 (`0055` `check_manual_entry`, opening before any live line) keeps an opening below the original's date, `move_feed_start` refuses a move past a live import (`0055:349–357`), and an ended range ends after the last raw row (`end_connection_feeds`, `0055:385–399`). A race with a concurrent move fails closed at commit (23514). |
| 4 | Raw row stays posted; drafts keep history; S1 extended to `import` | Raw row: `refuse_raw_change` (`0040:57`) and `raw_transaction_40_import` ("posted without an entry") hold it posted. Draft lines were dropped at the first post (D60), so the draft keeps only `memo` and actor. **S1 already covers `import`:** `0055:583–586` refuses any replace where either marker is a hand marker and they differ, so import→manual, manual→import, import→opening/adjustment are refused today; import→import passes; NULL is barred by the CHECK. **R1 does not:** "replaced only once reversed" (`0055:587–591`) applies to hand originals only. | **Guard change 2 (seceng):** R1 widened to `import` (an import entry is replaced only once reversed). This also closes POLY-189 U2 for imports. S1 itself needs no edit; the ruling should say so rather than "widen S1". | 0055 replaced `check_manual_entry` whole; S1/R1 sit at `0055:579–593`. Any change is a third `CREATE OR REPLACE` of that 130-line body (0053 → 0054 → 0055), or a separate small function. |
| 5 | Return of capital waits for lots | — | Out of scope (decided, POLY-67). Splits are between postable accounts only; the custodial rule already refuses a second bank leg. | — |

## 2. Code that reads `draft.entry_id` or the correction trail

| Reader | File:line | Effect of a re-point |
|---|---|---|
| Posted imported rows | `packages/posting/src/list.ts:91` (`rawRead`), `:210` `postedRows` (`d.entry_id IS NOT NULL`), `entrySummaries` | Shows the replacement's number, lines and description with no change. **Gap:** `PostedRow` (`checks.ts:178`) carries no `entryId`, `corrected` or `trail`. |
| Hand rows + trail | `manual-reads.ts:145` `LIVE` (hand markers only), `:158` `manualEntries`, `:175` chain walk; `list.ts:244` `manualRows` | Trail exists for hand entries only. The import trail is new (same chain walk, keyed by entry). |
| `correctionOf` | `manual-reads.ts:257` | Reusable as is for `already_corrected`. |
| Bulk "posted already" | `packages/posting/src/selected.ts:33` | Answers the replacement's number. Correct. |
| Adjust balance matches | `manual-reads.ts:43` (`adjustmentMatches`) | Answers the replacement's number. Correct. |
| Posting writer | `packages/posting/src/write.ts:103` `lockDrafts`, `:139` `post`, `:176` the link UPDATE; `refusals.ts:45` maps "a posted draft is frozen" → `already_posted` | Unchanged; the mapping must still hold for a non-replacement relink. |
| Route | `apps/web/src/routes/api/v1/entities/[id]/journal-entries/[entryId]/correct/+server.ts`; body `journalCorrectBody` (`apps/web/src/lib/api/schemas.ts:408`, kinds `entry`/`opening`/`adjustment`); registry `registry.ts:172` | Gains `kind: 'import'`, or a sibling ledger function behind the same route. |
| Page | `PostedList.svelte` (imported branch has no popover), `ManualPopover.svelte`, `ReviewDialog.svelte`, `TransactionsView.svelte:520–580` | New popover on imported rows, ReviewDialog in correction mode, Corrected badge and trail. |

## 3. A gap the sketch missed (seceng X4)

An import entry can consume several raw rows (`MAX_GROUP_ROWS`, `write.ts`). If a correction re-points only some drafts and its replacement books only their bank lines, `check_import_entry` passes (L4 compares the re-pointed rows only), and the un-moved draft stays linked to a **reversed** entry: the raw row reads posted, but its money is off the ledger. Likewise a reverse-only of an import (`correctEntry(…, null)`) would leave every draft on a reversed entry. **Rule needed: at commit, no draft links a reversed entry** (a deferred check on the reversal's insert). Today no import entry is ever reversed, so no existing row trips it. This is a third guard change; the issue names two. The reverse-only tests in `chart-postable.test.ts:123` and `account-postable.test.ts:138` reverse hand entries and are unaffected.

## 4. Existing tests and fixtures touched

- `tests/db/posting-tables-db.test.ts:225–240` (D14 test 54) and `posting-gates-db.test.ts:216–227, 273–274` (D33, replica mode): pin "a posted draft is frozen" on a relink to a non-replacement and on memo changes. They must stay green; the exception is proven only by new cases.
- `tests/db/ledger-posting.test.ts:148`: `correctEntry` with an `import` replacement and no drafts, refused. Stays.
- `tests/db/helpers/posting.ts:154` (`handPost`), `helpers/export.ts:118`, `closed-accounts-markers.test.ts:116`, `feed-hand.test.ts:326`, `posting-gates-db.test.ts:289`: link drafts from NULL; unaffected.
- A new trigger (X4) joins the drill list: `tests/infra/backup/ledger-triggers.ts`, `infra/backup/restore-lib.sh`, `tests/db/drill-trigger-list.test.ts`, `tests/db/feed-catalog.test.ts`.
- Web: `rows.ssr.test.ts`, `journal/posted.test.ts`, `api/manual-contract.test.ts`, `openapi-contract.test.ts`; e2e `journal-entry.spec.ts` (the Corrected badge; POLY-218 holds its unproven border assert).

## 5. Acceptance criteria

| AC | State |
|---|---|
| Reversal + replacement in one step, tied to the same bank transaction | open (no route; drafts frozen) |
| Linked-account line cannot change; only manager lines, memo, description | part-met: database holds amount, currency, account, date via L4/G3; bank-line memo unchecked |
| Simplest case is one action (category change) | open |
| Split across two or more accounts | part-met: `check_import_entry` and posting already allow N manager lines; no correction path |
| Replacement passes every import check; raw row stays posted, never offered for review | part-met: checks re-run as is, raw row cannot unpost; needs X4 |
| Viewer cannot correct; corrected or reversed entry refused | part-met: unique key, reversal guard, `draft_update` manager policy; needs the import path's role check |
| Shows corrected, by whom, when, links to original | open for imports (hand-entry trail exists) |
| Correction screen designed first, phone and refusal states | open (ux-designer-219) |
| seceng reviews the guard changes | open; there are three (D14 exception, R1 widened, X4) |

## 6. Open umbrellas

- **POLY-189:** U2 (a replacement need not carry a reversal): closed for imports by R1 widened. F5, the reversal's text "Reversal of JE-n", now shows on imported rows' trails too. The `prosrc` pin of guard messages names `check_import_entry`; a `refuse_posted_draft` replacement should join it. POLY-216's open question "should correcting an adjustment make the manager retype the reason" has an import twin (Q2).
- **POLY-218:** the Corrected badge border assert in `journal-entry.spec.ts` is unproven; this loop reuses the badge on imported rows.

## 7. Points for the Principal (recommendation first; seceng's P1, X5, goes first and is not mine to rule)

| # | Point | Recommend |
|---|---|---|
| Q1 | Correcting an entry whose bank account is closed (inactive): `journal_line_postable` refuses the replacement's bank line, so it cannot post. | **Refuse, with "reactivate the account to correct it"** (reactivation exists, POLY-210). Exempting the bank line would reopen a closed account to postings by another door. |
| Q2 | The description on the replacement. | **Pre-filled with the original's, editable.** No forced retype. |
| Q3 | A correction also offers "make a rule for this payee". | **No.** One thing per action, as an inline post makes no rule (D48). |
| Q4 | A grouped entry (several bank rows, one Journal ID). | **Corrected whole, never ungrouped.** Ungrouping would send rows back to review, which the AC forbids. |
| Q5 | Does a viewer see the trail? | **Yes, actor hidden**, as on hand entries today. |

## 8. Screen states for ux-designer-219

1. Imported Posted row popover with Correct entry (manager); viewer sees no action. A grouped entry opens one correction from any of its rows.
2. ReviewDialog in correction mode: bank line(s) read-only (account, date, amount); manager lines editable (category, split, line memo); description editable, pre-filled; date fixed to the bank date; no rule control (Q3).
3. The one-action category change on a one-line entry.
4. After: Corrected badge on the row; popover trail (who, when, original's Journal ID).
5. Refusals: already corrected by someone else (who, when); original category now inactive or not postable; bank account closed (Q1); stale; split does not balance; phone width for 1, 2, 5.

## 9. Who builds what

| Sub-issue | Role | Paths |
|---|---|---|
| plan | architect | `process/cairn/reviews/POLY-219/**`, `process/cairn/issues/POLY-219.md`, `docs/ARCH/**` |
| plan | seceng | `process/cairn/reviews/POLY-219/**`, `process/cairn/issues/POLY-219.md`, `docs/SECURITY/**` |
| design | ux-designer | `process/cairn/reviews/POLY-219/**`, `docs/DESIGN/**` |
| build: migration, ledger, posting reads, route | backend-lead | POLY-216d's set. Touched: `packages/db/migrations/0056_*.sql` + `meta/**`, `packages/ledger/src/{manual,manual-reads,entry-sql,errors,index}.ts`, `packages/posting/src/{list,checks}.ts`, `apps/web/src/routes/api/v1/entities/[id]/journal-entries/**`, `apps/web/src/lib/api/{schemas,registry}.ts`, `apps/web/src/lib/server/journal.ts`, `apps/web/openapi/openapi.json`, `infra/backup/restore-lib.sh` (X4 trigger) |
| build: screens | frontend-lead | POLY-216e's set. Touched: `apps/web/src/lib/transactions/{PostedList,ReviewDialog,TransactionsView,types,requests,refusals}.*`, `apps/web/src/lib/journal/{ManualPopover,posted,refusals,copy}.*`, `apps/web/tests/e2e/**` (its own specs) |
| validate | qa-engineer | POLY-216f's set. Touched: `tests/db/**` (new correction-import tests, `posting-tables-db`, `posting-gates-db`, `drill-trigger-list`, `feed-catalog`, pgTAP catalog pins), `tests/infra/backup/ledger-triggers.ts`, web unit tests listed in §4 |

## 10. Size (unmeasured; based on POLY-216 and POLY-220 actuals)

| Role | $ | Gate cycles |
|---|---|---|
| architect | 20 | 8 |
| seceng | 14 | 10 |
| ux-designer | 22 | 6 |
| backend-lead | 14 | 8 |
| frontend-lead | 16 | 12 |
| qa-engineer | 26 | 20 |
| **Total** | **112** | **64** |

X4 adds about $3 across seceng and qa; it is included. One migration (three guard edits), one ledger function, one read extension, one dialog mode and one popover.

## 11. Against seceng's preconditions (`seceng-preconditions.md` @ `b5b50e3e`)

**§0's three corrections: agreed, each read on the tree at `be74a2ab`.**
- `poly_journal` holds no UPDATE on `draft` (`0040:48`, only `SELECT (id, entity_id, raw_transaction_id, entry_id)`; no later grant). The sketch's "by `poly_journal`" needs a grant plus a policy for a definer, or the exception admits `poly_app` (`0040:13`, `draft_update` `0040:17–18`).
- S1 passes import → import (`0055:583–586`); the gap is R1 (`0055:587–591`, hand markers only). This is §1 row 4 above.
- Nothing refuses a draft left on a reversed entry: `check_import_entry`'s raw-row branch (`0052:169–174`) asks only for `d.entry_id IS NOT NULL`. This is §3 above, and seceng's X4.

**One line citation differs:** `draft_link_own_entry` is `0040:262–276`; `0040:254–267` is the end of `drop_posted_lines` and the start of it. The content seceng cites is right.

**X1–X7, M1–M4: agreed, with three notes for the ruling (none a disagreement with a condition):**
- **X4 scope.** It is a trigger, so it reads no existing row when added; "cannot be added `VALID`" does not apply. Its check should be scoped to the entry the event touches (the reversed E, or the draft's OLD/NEW entry), not a whole-ledger scan on every commit. The staging read (drafts on a reversed entry, expected 0) is still worth taking, as evidence for the invariant, not as a migration blocker.
- **X5, the stronger form, is buildable without a new door.** An `AFTER INSERT` trigger on `journal_entry` for `source_ref = 'import' AND replaces_entry_id IS NOT NULL` runs as a `poly_journal` definer and moves every draft of E to R. It needs `UPDATE (entry_id)` on `draft` for `poly_journal` and one `poly_journal` UPDATE policy. D11 passes (R is this transaction's). `draft_stamp` returns early (`0040:82`). The deferred `draft_40_import` and `draft_48_import_feed` run at commit, after R's lines exist. X4 is still needed for a reversal with no replacement (T10). Not ruled: the Principal picks X5's form first.
- **M4 excludes the bank lines.** Their memo is the cleaned payee (`cleanBankText`, `BANK_TEXT_MAX`), copied from the original, never re-validated under the hand text rule, and never taken from the request. Only the description and the manager's line memos pass M4.

**X7 and Q1 agree:** a correction refused on an account now inactive is an answer, not a bypass.
