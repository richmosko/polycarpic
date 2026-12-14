# Correcting a wrongly matched transfer: a sizing sketch (architect; not a ruling)

Tree at `0908c3ed`.

**1. No app path makes a matched transfer today.**
- Posting refuses an entry with no manager line twice: `lineProblem(lines)` with minimum 1 (`packages/posting/src/write.ts:188`), and G1 requires `lines.length > 0` (`checks.ts:339`).
- qa's seed inserts one in SQL (`apps/web/tests/e2e/correct-fixtures.ts:74`, `lines: []`).
- The database admits such an entry: `check_import_entry` asks for no manager line.
- So the first matcher is POLY-71's. The state this question is about does not exist until POLY-71 ships, and the fix belongs with it.

**2. One entry replaced by two (the Principal's split form).** Each guard that changes:
- **Link.** `replaces_entry_id` is unique (`0033:24`), and an entry holds at most one of `reverses_entry_id`/`replaces_entry_id` (`0033:30`). A second replacement needs either a new link column (`split_from_entry_id`) or the unique key dropped. Dropping it reopens "replaced twice", which the key now refuses.
- **Chain.** `replaces_entry_id` is a chained field (`packages/ledger/chain/fields-v1.json:3`). A new link column must be chained too, or the split leaves no chained trace. That means a fields-v2 encoding, `alg_version` 2, and the verifier's downgrade branch (POLY-189 item 5). This is the largest cost.
- **X5** (`repoint_import_drafts`, `0056`) moves every draft to the one replacement. It would have to route each draft to the replacement holding its raw row's bank line (by custodial), and refuse a draft that fits neither.
- **X2** in `refuse_posted_draft` (`0056`) tests `r.replaces_entry_id = OLD.entry_id`; it must also admit the new link. **X4** is unchanged: every draft still leaves E.
- **`check_import_entry`** passes per replacement as is (each books its own rows' bank lines; L4 per custodial). The trail reads (`entryTrails`) and the Posted rows learn a one-to-many link.

**3. The cheaper variant: one replacement holding both bank lines plus manager lines.**
- Example: checking −30 against Groceries +30, and savings +30 against Income −30, in one entry R.
- It needs no schema or guard change. Today's correction refuses only by D5 (`import-correct.ts`, `bank.length === lines.rows.length` gives `not_correctable`), and `correctable: 'transfer'` (`list.ts:258`).
- Admitting transfers takes: a body whose manager lines sum to 0 (at least 2 lines); the page offering Correct entry on a transfer, balance target 0; and qa's D5 cases inverted.
- **Where it falls short:**
  - Both legs stay one entry, one Journal ID and one date.
  - The legs cannot be re-categorised apart later: any later correction re-corrects the whole entry.
  - Posted keeps showing the rows grouped.
  - The ledger, the bank lines and the review state all hold, so the Principal's three conditions are met. His "separate entries" is not.

**4. Suspense and Cash in Transit.**
- Both are seeded in every chart (`0050:31–32`, keys `cash_in_transit`, `suspense`).
- Suspense is on the postable predicate (`0052:249–259`), so a leg can sit there today.
- Cash in Transit is off the import predicate P1 and the hand predicate (they admit only `system_key IS NULL OR = 'suspense'`, `0052:249–259`), though `journal_line_12_postable` allows its key (`0054:249`). Only POLY-71's clearing rules may post to it, and POLY-71's own criterion says no unmatched leg goes there without explicit approval.
- So "split to Cash in Transit" is POLY-71's design. "Split to Suspense, then recategorise" works in either form above.

**5. Size and tier** (unmeasured, against POLY-219's $112 Full):
- **Cheaper variant:** Light, about $25–35. One ledger condition, one page state, a handful of tests. Best folded into POLY-71 as "unmatch a transfer".
- **Split form:** Full, about $130–170. A new chained link and chain v2, X5 routing, the X2 exception widened, and reads that follow one-to-many. seceng is heavy on the chain change.
- **Recommendation:** put "correct a wrong match" on POLY-71 as an acceptance criterion, and pick the form there once the matcher exists. Start with the cheaper variant unless the Principal needs the legs as separate entries.
