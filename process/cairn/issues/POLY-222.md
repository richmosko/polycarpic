---
id: POLY-222
title: Regroup posted entries
status: done
milestone: POLY-M2
parent: null
blocked_by: []
assignee: null
labels: [ledger, import]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/228
created: 2026-12-13
updated: 2026-12-14
---

A manager regroups entries already posted from bank transactions: splits one entry holding several bank transactions into separate entries, or combines two or more entries into one. Nothing returns to For review; each bank line keeps its amount, account and memo, so every reconciled balance holds; each resulting entry balances on its own. Sketch and sizing: `process/cairn/reviews/POLY-219/transfer-split-note.md` (architect, 0642879b). One mechanism: each original is reversed and each bank transaction's draft is routed to a successor entry.

Scope, by the Principal's decision of 2026-12-14: this issue ships split only, with no hash-chain change. Combine is POLY-223, which carries the new chain version.

When built, this replaces the POLY-219 decision Q4 ("a grouped entry is corrected whole, never ungrouped"). A wrong transfer match (POLY-71) is a split, each bank leg against Suspense by default.

## Acceptance criteria

- [x] A manager splits a posted entry holding more than one bank transaction into separate entries, one per bank transaction (or per chosen group), in one step. Proved by `ungroup-import` "3-row entry" and "chosen grouping"; `ungroup-routes` 201; e2e `ungroup.spec.ts` D3 and "a chosen grouping"; green at `96c522b1` (full db at `652350e6`, ungroup-cut at `07c645a6`).
- [x] After a split, the original is reversed, every bank transaction is tied to exactly one live entry, and none is left tied to a reversed entry or returned to For review. Proved by `ungroup-import` "3-row entry" and trap 9; `ungroup-route-drafts` X4 rows; `correct-import-guards` X5 step 4; e2e D3 (database checked); green at `96c522b1` (full db at `652350e6`, ungroup-cut at `07c645a6`).
- [x] No bank line's amount, account or memo changes; each account's reconciled balance is the same before and after. Proved by `ungroup-import` "bank lines byte for byte", traps 1, 7, 8 (live and book balance per account, `verify_chain`) and 9; green at `96c522b1` (full db at `652350e6`, ungroup-cut at `07c645a6`).
- [x] Every resulting entry balances; a split leg with no category yet posts against Suspense. Proved by `ungroup-import` "Suspense … balances" and transfer (trap 14); `ungroup-routes` zero-sum 422; e2e Q6 and `#ungroup-suspense`; green at `96c522b1` (full db at `652350e6`, ungroup-cut at `07c645a6`).
- [x] The trail of each resulting entry shows what it came from, and each original shows what replaced it. Proved by `ungroup-reads` trail both ways and 1→1 length one; viewer read (SC7); e2e "the successor's popover says where it came from" and V1; green at `96c522b1` (full db at `652350e6`, ungroup-cut at `07c645a6`).
- [x] seceng rules the guard changes (successor uniqueness, the draft routing, the posted-draft exception) before the build. Proved by the record: `seceng-preconditions.md` @ `e4aeea75` and `seceng-conditions.md` SC1–SC12 @ `9e6d9b7a`, `e2dea979` are ancestors of the first build commits (`df8d9583`, `d9754704`); SC13–SC15 (`481b8c2e`) were ruled before the allowlist edit was pushed (`ee2c7509`); build review pass at `96c522b1` (`security-build-review.md`).
- [x] The split screens are designed first (ux-designer), with phone-width and refusal states. Proved by the record: `docs/DESIGN/styled-screens/ungroup-entry.html` final @ `75af34a9`, an ancestor of the first page commit (`2c050cc6`), with 390 px and refusal states; design check "matches" @ `09d08182` (`design-check.md`).

## Comments

### @team-lead — 2026-12-13

Feature started. Branch: `feature/poly-222-regroup-posted-entries`. The architect's sketch is `process/cairn/reviews/POLY-219/transfer-split-note.md`.

### @team-lead — 2026-12-14

Principal, 2026-12-14: "two loops". This issue ships split only; combine is POLY-223. Body and criteria narrowed to match (the combine criterion moved there; a design-first criterion added).
Settled before any ruling, by seceng @ 0b784a3d (seceng-preconditions.md §8): X2 holds as built; one routing definer serves the split and the 1→1 correction (a 1→1 body carries no draft ids); a successor's bank lines are copied from the original's, paired one to one by account, amount and memo, and the split is refused when a line has no exact pairing.
NOT decided, with the Principal: P6 (in a split the request names which bank transactions go together; the database refuses a grouping that leaves one behind, crosses entities or mismatches amounts), and the inventory's Q2, Q4 and Q6, which come with the drawing.

### @team-lead — 2026-12-14

Principal, 2026-12-14, on the drawing @ 7c08b8e9 ("go with all recommendations"):
1. D1: the action is named "Ungroup" (button, dialog title, post button, badge and trail wording), not "Split entry". "Split" keeps its one meaning: one transaction across categories.
2. D3 as drawn: the dialog opens with every bank line in its own new entry.
3. D4 as drawn: one category per new entry; dividing a new entry across categories is Correct entry afterwards.
4. D8: an entry that cannot be ungrouped shows the action disabled up front with the reason; the Posted read computes it in memory with the same pairing function the route calls (architect: no extra query, unmeasured). When the page limit cuts a group, the action is offered and the server decides.
5. P6 approved: in an ungroup the request names which bank transactions go together and nothing else about a bank line; the database refuses a grouping that leaves a transaction behind, crosses entities or mismatches amounts. A 1→1 correction keeps the no-choice rule of POLY-219.
The other design points (D2, D5 to D7, D9 to D13) and the inventory's Q2-B, Q4-A, Q5-A and Q6 (transfers can be ungrouped, each leg to Suspense, tested on seeded data) stand as drawn and recommended. NOT decided: nothing is open with the Principal; refusal code names and the sibling read are the ruling's.

### @team-lead — 2026-12-14

Principal's walk on the seeded app, 2026-12-14 (tip `ece650f0`, code `96c522b1`), first findings:
- W1. The main path is obvious.
- W2. The "New entry" selects in the Ungroup dialog were not seen: choosing which bank transactions go together is not discoverable as built and drawn. Design fix owed before merge.
- W3. The disabled Ungroup's reason (no exact match) and the zero-sum block are visible, but the wording does not explain itself. Copy fix owed with W2.
- W4. Not this loop's page: the (i) "Debit and credit, in plain words" in New journal entry expands in place and redraws the dialog; it should open its own popover like the other (i) icons. Follow-up.
Walk still in progress (transfer, wording, viewer).

### @team-lead — 2026-12-14

Principal, 2026-12-14, on the walk findings above: W2 is withdrawn (the "New entry" selects were seen; the control is fine). W3: the no-exact-match guard is accepted as a rare safety guard; the zero-sum block stands for this loop. No design or copy fix is owed from W2 or W3. Raised for POLY-223: let a new entry in the dialog take added or removed lines as the hand-entry form does, and revisit the zero-sum block there.

### @team-lead — 2026-12-14

Principal, on the walk, 2026-12-14: every new entry in the Ungroup dialog starts in Suspense ("Can we make this the default selection when the ungroup pop-up is called?"). This replaces D5 (pre-fill the original's category when it had one) and removes D7 (inactive pre-filled category). Page, drawing, spec and tests only; the server takes the category from the request and does not change. W4 (the (i) in New journal entry) stays a follow-up for POLY-218.

### @team-lead — 2026-12-14

PR opened: https://github.com/richmosko/polycarpic/pull/228. Awaiting Validate. Verified code is `954e7bb0` (e2e 441, web unit 1051, tests/layers 1305; seceng delta pass; design check matches). The Principal's go-ahead of 2026-12-14 covers the merge of this PR once CI is green.

### @team-lead — 2026-12-14

Validate passed (qa "validate green" @ `80314216`; CI run 49413043638, 16 jobs green, 13 min 44 s); merging via PR #228 on the Principal's go-ahead of 2026-12-14. Closing.
