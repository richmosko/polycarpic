# Regrouping posted entries: split, combine, wrong transfer match (architect; sketch, not a ruling)

Tree at `4761c4f2`. All sizes are unmeasured, against POLY-219's $112 Full.

## 1. What is reachable

| Case | Today | After POLY-71 |
|---|---|---|
| Split a grouped entry (n bank transactions → separate entries) | yes, through Group in review | yes |
| Combine posted imported entries into one | yes, any two posted imports | yes |
| Wrong transfer match | no: posting refuses an entry with no manager line (`posting/src/write.ts:188`, `checks.ts:339`); only qa's SQL seed has one (`correct-fixtures.ts:74`) | yes |

A wrong match is a split, each leg against Suspense or a category. Matching two posted legs is a combine. **So one mechanism serves all three.** Splitting revisits Q4 ("corrected whole, never ungrouped").

## 2. The shared mechanism

- Reverse each original once (`reverses_entry_id`, unique, unchanged).
- Write the new entries in the same transaction.
- Route each draft to the new entry that holds its raw row's bank line.

Routing needs no new proof. `check_import_entry`'s L4 already requires an entry's bank lines to equal its drafts' raw rows as a multiset, and G3 requires the same date. What changes is who chooses the target:
- Today X5 (`repoint_import_drafts`, `0056`) moves every draft to the one replacement.
- With more than one target, the routing has to be explicit. A `poly_journal` definer `app.route_import_draft(draft, entry)`, callable by `poly_app`, admits a move only from a reversed original to a successor made in this transaction.
- X2 in `refuse_posted_draft` becomes "successor of OLD.entry_id, import, this transaction", not "`replaces_entry_id` = OLD".
- X4 (`check_draft_entry_live`) does not change: every draft still leaves every reversed original.

## 3. Split (1 → n)

- Each new entry sets `replaces_entry_id` = E. The column is already chained (`packages/ledger/chain/fields-v1.json:3`), **so there is no chain change.**
- Its unique key (`0033:24`) becomes "unique unless `source_ref = 'import'`".
- "Replaced twice" stays refused by a new rule: every replacement of E is made in the transaction of E's reversal (same `created_txid`).
- The reads (`entryTrails`, the `PostedRow` trail) learn one-to-many.
- UI: on a grouped row, choose which bank lines go together.
- **Size:** Full, about $110–140 (the key changes, the X2/X5 rewrite, routing, the trail, one dialog).

## 4. Combine (n → 1)

- One new entry has to name several originals, and the single `replaces_entry_id` cannot hold them.
- That needs a link table or an array column, and it has to be chained. That means fields v2 and `alg_version` 2, with the verifier's downgrade branch (POLY-189 item 5).
- G3 limits a combine to originals with the same bank date. A combine across dates is a Cash in Transit pair, which is POLY-71's own design.
- **Size:** Full, about $150–190 on its own, or about $60–80 more once split exists. seceng is heavy on the chain change.

## 5. Cheaper transfer-only variant (unchanged from the first note)

- One replacement holds both bank legs plus manager lines that sum to 0. It lifts only D5 (`import-correct.ts` transfer check, `list.ts:258`).
- **Size:** Light, about $25–35.
- It keeps both legs as one entry, one Journal ID and one date, so it is not a split. Split (§3) replaces it once built.

## 6. Suspense and Cash in Transit

- Both are seeded in every chart (`0050:31–32`).
- Suspense passes the import and hand predicates (`0052:249–259`). Cash in Transit does not; only POLY-71's clearing posts to it (key allowed by `journal_line_12_postable`, `0054:249`). Splitting a leg to Suspense works today.

## 7. Recommendation

- **One new issue, "Regroup posted entries", in POLY-M2,** with split as its first slice. Split is reachable today, needs no chain change, and settles Q4.
- **Combine as the second slice of the same issue, gated on chain v2.** It could also be split off if M2's budget is tight.
- **On POLY-71, two criteria:**
  - a wrong match is corrected by the regroup split;
  - a manual match of two posted legs uses the regroup combine.
- This keeps one mechanism and one set of guards, and POLY-71 adds no new posted-draft path of its own.

## 8. Live build question: is R correctable?

- **Server: yes.**
  - `correctImportEntry` refuses only a reversal, a non-`import` entry or a reversed entry. R is `import` and live.
  - The db test `correct-import-routes.test.ts:93` (H7) corrects R into R2, and the drafts move again.
  - The Posted read takes each row's entry from its draft's live `entry_id` (`posting/src/list.ts:224–238`), and `importCorrected` reloads it (`TransactionsView.svelte:322`).
- **No e2e case makes a second correction on a corrected row.** That gap is why the failure went unseen.
- **Owed:** an e2e test, red on the Principal's case, before frontend's fix lands.
