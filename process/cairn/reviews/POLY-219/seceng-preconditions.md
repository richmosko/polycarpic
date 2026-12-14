# POLY-219: seceng preconditions for the two guard changes (before the ruling)

Tree read at `be74a2ab` (migrations through 0055). Written for architect-219 to rule against; not conditions against a ruling.

## 0. What the tree says today (facts the sketch needs corrected)

- **Who writes `draft.entry_id`.** `poly_app` holds `UPDATE (memo, entry_id)` on `draft` under `draft_update` (manager), `0040:13,17`. `poly_journal` holds only `SELECT (id, entity_id, raw_transaction_id, entry_id)`, `0040:48`; no later migration changes either grant (grep of 0041–0055). The sketch's "by `poly_journal`" therefore has no UPDATE to run today: either a `poly_journal` definer is given one, or the exception admits `poly_app`.
- **D14.** `refuse_posted_draft` (`0040:120-130`, trigger `draft_90_frozen`, `0040:221`) refuses every UPDATE and DELETE of a draft whose `OLD.entry_id` is set, any role. `refuse_posted_draft_line` (`0040:133-155`) refuses any line write on a posted draft except `poly_journal`'s DELETE.
- **The triggers a re-point fires.** `draft_20_own_entry` (`draft_link_own_entry`, `0040:254-267`, D11): the new entry must be created in this transaction. `draft_60_flip` and `draft_70_drop_lines` act only on NULL → set (`0040:241`, `0040:395-396`), so a re-point neither flips the raw row nor drops lines. `draft_40_import` (`0040:397`) re-runs `check_import_entry` on `NEW.entry_id` only; `draft_48_import_feed` (`0055:452`) re-runs `check_import_feed` on the same. `draft_stamp` returns at once when `OLD.entry_id` is set (`0040:82`): the draft keeps its last saver and version. `draft_95_write_seq_upd` (`0044:124`) bumps the export write sequence.
- **S1 already holds for imports.** `check_manual_entry` S1 (`0055:583-586`) refuses a marker change whenever either side is a hand marker, so import → manual/opening/adjustment and hand → import are refused today, and import → import passes. The gap is **R1** (`0055:588-591`): "replaced only once reversed" is checked only when the original is a hand marker. An `import` replacement of an `import` original with no reversal is refused today only because it has no draft (`check_import_entry`, "linked to no draft", `0052:189-191`). Once drafts can move, that is no longer a refusal. The change the sketch calls "S1 widened" is R1 widened.
- **No live-entry check on a posted raw row.** `check_import_entry` on `raw_transaction` (`0052:168-174`) asks only that a posted row has a draft with `entry_id` set, never that the entry is unreversed. A draft left on a reversed entry passes every check today.
- **Same-entity keys.** `draft_entry_fk` is `(entity_id, entry_id)` (`0039:69`); `journal_entry_reverses_entry_id_key` and `..._replaces_entry_id_key` are unique (`0033:23-24`); `journal_entry_stamp` refuses correcting a reversal (`0042:347-351`). One draft per raw row (`draft_raw_transaction_id_key`, `0039:14`); raw rows de-dupe on `(entity_id, dedup_hash)` (`0037:86`); a posted raw row never changes (`refuse_raw_change`, `0040:57-69`).
- **The chain does not cover `draft.entry_id`.** The canonical form (`0042:155-180`) hashes journal rows and lines only. A re-point leaves no chain trace; the replacement's `replaces_entry_id` (field 10) and actor (fields 7, 8) are the only chained record of the move.

## 1. Guard change A: D14's exception (a posted draft re-pointed to its replacement)

**What a loose exception reaches.**
- A1. *Keyed on role only* ("`current_user = 'poly_journal'` may update"): any present or future `poly_journal` definer that issues an UPDATE on `draft` can move any draft of any entity to any entry it made in the transaction. With no RLS on `poly_journal` (`draft_journal_select USING (true)`, `0040:49`), the definer is the only tenancy check.
- A2. *Keyed on "NEW is a replacement of OLD" but run as `poly_app`*: a manager, by raw SQL as `poly_app` or a buggy route, re-points **one of several** drafts of a grouped entry (Group posts several raw rows into one entry). The left-behind draft stays on the reversed original, its raw row stays `posted`, and its bank amount drops out of the ledger with no review item and no check refusing it (fact 5). This is the worst outcome: a bank transaction silently vanishes from the books.
- A3. *Allowing more than `entry_id` to change*: `memo` is in `poly_app`'s grant (`0040:13`), and `draft_stamp` skips stamping on a posted draft (`0040:82`), so a memo rewrite under the exception keeps the old saver's name on new text (a repudiation gap, T-80 class).
- A4. *Allowing NEW to be any entry this transaction made* (D11 alone): an import entry's drafts move to an unrelated new entry, or to a `manual` one. `check_import_entry` would refuse the manual one (`0052:193-195`) but an unrelated `import` entry with matching amounts passes.
- A5. *Allowing a move off an entry that is not reversed in this transaction*: a draft moves from a live E to R while E stays live; E then fails no check (its trigger fired at its own commit) and the bank amount is booked twice.
- A6. *Allowing DELETE, or NULL as NEW*: the raw row is posted with no entry; refused at commit by `0052:168-174` today, but only if the raw row's trigger fires, which it does not on a draft change. Must stay refused at the row.

**Conditions the exception must meet (all of them).**
- X1. Only `entry_id` changes; every other column of the row is equal (`to_jsonb(NEW) - 'entry_id' = to_jsonb(OLD) - 'entry_id'`). NEW is never NULL; DELETE stays refused for every role.
- X2. `NEW.entry_id` names an entry R in the same entity with `R.replaces_entry_id = OLD.entry_id`, `R.source_ref = 'import'`, `R.reverses_entry_id IS NULL`, and R created in this transaction (D11's `created_txid` test, `0040:262`, kept).
- X3. OLD's entry E has a reversal written in this transaction (`created_txid` of the row with `reverses_entry_id = E` equals the current transaction). Not "reversed at some time": a reversal from an earlier transaction would let drafts of a long-reversed entry be pulled onto a new one.
- X4. **All or none** (A2): at commit, no draft points at an entry that has a reversal. Stated as an invariant over the whole ledger, checked by a deferred `ENABLE ALWAYS` trigger on `draft` and on `journal_entry` insert (the reversal's insert must fire it, since a reversal of an import with no correction would otherwise leave its drafts behind). Plus a per-row guard so `SET CONSTRAINTS … IMMEDIATE` cannot run the check before the drafts move (memory: a deferred check fired early).
- X5. The role. **Recommended (stronger):** the database moves the drafts itself. A `poly_journal` `SECURITY DEFINER` trigger, deferred to after the replacement's lines exist or fired on the replacement's insert, re-points **every** draft of E to R; `poly_app` never issues the UPDATE and the exception admits only that definer (`current_user = 'poly_journal'` plus X1–X3). The caller then cannot choose which drafts move, so A2 has no path. **Weaker:** the exception admits `poly_app` under X1–X4, and the route issues the UPDATE. Either way the exception is not keyed on role alone (A1).
- X6. `refuse_posted_draft_line` is unchanged: no line is written to a posted draft, re-pointed or not.
- X7. No exemption from `check_import_entry`, `check_import_feed` or `journal_line_12_postable` for a replacement. If a correction is refused on an account that has since gone inactive or a day a moved feed no longer covers, that is the answer (a 409), not a bypass. Name the invariant before any exemption is proposed.

## 2. Guard change B: the marker rule for imports (R1 widened, check_import_entry re-run)

**What a loose change reaches.**
- B1. R1 left as is: an `import` entry with `replaces_entry_id = E` and no reversal of E, once drafts can move, books the bank amount on R while E stays live (A5 by another route).
- B2. S1 "widened" by rewriting its condition: the symmetric form at `0055:584` is what refuses import ↔ hand changes both ways; narrowing it while adding `import` would reopen manual → import (a hand entry dressed as imported, which then takes a locked line, G5).
- B3. A replacement whose lines are checked against the request rather than the raw rows: the locked line's amount, date or account could change. `check_import_entry` reads raw rows only (`0052:208-231`, Q3); the replacement must not be posted by any path that skips it.

**Conditions.**
- M1. R1 applies when the original is `import`: the replacement is refused unless E has a reversal (and, with X3, one from this transaction).
- M2. S1's condition at `0055:584` is kept byte-for-byte (diff the new body against 0055's, memory: replaced function drops branches); the only body change in `check_manual_entry` is R1's marker list.
- M3. `check_import_entry` runs on R with the drafts linked (by `draft_40_import` on the re-point and `journal_entry_40_import` on R's insert), so G3 (date equals raw `posted_date`, `0052:200-205`), L4 (locked lines equal the raw amounts as a multiset, `0052:208-231`), ruling §3 (no other custodial line, `0052:233-247`) and P1 (`0052:249-259`) all hold on R. No new function body for it is needed; if one is written, it is diffed against 0052's.
- M4. The replacement's description and the manager's line memos pass the same text rule as hand entries (1 to 500 NFC code points, no control or bidi character, refused not cut).

## 3. What must still hold after a correction

- H1. **Chain.** E, its reversal and R are three chained rows; nothing chained is updated. `verify` passes after a correction, and R's chained `replaces_entry_id` is the record of the move.
- H2. **Audit.** "Corrected by whom and when" is read from R's chained actor and `created_at`, never from the draft (whose actor is the original poster, `0040:82`). The log line is `journal.manual_corrected` or a new closed value for imports, with `entry_kind` and nothing else: no amount, payee, description, memo or account (SECURITY, the "Logged" list).
- H3. **Review.** The raw row stays `posted` (one-way, `0040:57-69`) and its draft stays linked to a live entry (X4); it never re-enters review.
- H4. **De-dupe.** The raw row and its `dedup_hash` are untouched; a re-import of the same bank line matches it and writes nothing.
- H5. **Tenancy.** Same answers as Correct entry today (§4.2 row): non-member, locked seat, unknown, malformed or another entity's entry → one identical 404 `not_found`; a viewer → 403 `forbidden`; a seat locked or role lowered mid-request → the 42501 re-read (`policyRefusal`, `manual.ts:299-307`), never the error text.
- H6. **Who may correct.** §4.2 row "Post, Split, Group, … Correct entry": manager and owner, viewer refused, no step-up. Every action drawn (change category, split, edit description) is that row's Correct entry; none touches money, a credential or membership, so the no-step-up reasoning holds unchanged. Nothing on the screen may reach the raw payload (T-36, C-92): the bank line shows only fields the review page already serves.
- H7. **Refusals.** Correcting a reversal → refused (`0042:347-351`); correcting an entry already corrected → 409 `already_corrected`, the race included (23505 on `reverses_entry_id_key`); a correction of R (the live replacement) is allowed and moves the drafts again, R → R2.

## 4. Security tests, each shown red on a planted fault

| Test | Planted fault that must turn it red |
|---|---|
| T1 Grouped entry: a correction moves every draft; as `poly_app`, re-pointing one of two drafts is refused at commit | X4's check removed |
| T2 X4 with `SET CONSTRAINTS ALL IMMEDIATE` before the drafts move | per-row guard removed |
| T3 Re-point to an entry not replacing OLD (unrelated new `import` entry with matching amounts) is refused | X2's `replaces_entry_id` test removed |
| T4 Re-point off an entry reversed in an earlier transaction is refused | X3's same-transaction test dropped |
| T5 Re-point that also changes `memo` is refused | X1 narrowed to "`entry_id` changed" |
| T6 DELETE of a posted draft and re-point to NULL are refused, every role | exception extended to DELETE |
| T7 `import` replacement of an `import` original with no reversal is refused | R1's marker list left at hand markers |
| T8 manual → import and import → manual replacements refused | S1's condition at `0055:584` narrowed |
| T9 Replacement changing the locked line's amount, date, or account (and adding a ±X pair on it) refused | `draft_40_import` disabled for the re-point |
| T10 Reversal of an import with no replacement leaves drafts behind → refused | X4 not fired on the reversal's insert |
| T11 Route: viewer 403; non-member, locked seat, other entity's entry 404 byte-identical | route's role read removed |
| T12 Log line carries only the closed fields; assert no `dropped` field | a description added to the log call (memory: log-absence tests) |
| T13 After a correction: chain verifies, raw row posted, re-import writes nothing, review queue does not list it | — (positive; red on a planted `UPDATE raw_transaction SET status`) |

Each red is read for its own assertion, not just "a test failed".

## 5. For the Principal

- P1. **Who moves the bank links (X5).** Stronger: the database moves every link from the old entry to the new one by itself, so no request can move some and leave others; a bank transaction cannot silently drop out of the books. Weaker: the app moves them and a database check refuses a partial move at save time. Daily cost: none either way; the stronger one is one more database function to write and test. **Recommendation: the stronger option.**
- No new accepted risk is proposed. Correct entry on an import keeps today's no-step-up rule for Correct entry (SECURITY §4.2); if the Principal wants it otherwise, that is a new decision, not this loop's default.
- Before the migration: a read on staging of drafts already linked to a reversed entry (expected 0, unmeasured). X4 cannot be added `VALID` over any such row; a non-zero count goes to the Principal before the build.
