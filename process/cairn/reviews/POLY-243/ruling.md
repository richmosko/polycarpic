# POLY-243 ruling: five top levels

Architect, 2026-12-19, on `feature/poly-243-five-top-levels` @ 3d4f1896c. Decisions: 1A (Expenses 5000, investment group 5010), 2A ("Equity"
stays), 3B (short names for base/person/trust/bare; Corporation keeps its own). Inventory and line references: `options.md` §1. Seam for
screens: `design.md` (paths and picker headers start at the tax group). R2 and R3 are **seceng to rule** (POLY-243c); my preferred route is
given for each. The migration is not written here.

## 1. Counted rulings (K1–K12): what the build must make true

Each ruling names its check. Claims not yet measured are marked *(unmeasured)*, and none of those gates the build.

- **K1: Five roots.** Every live entity has exactly five rows with `parent_id IS NULL`, whose system keys are {assets, liabilities,
  equity, income, expenses}. Expenses is: number `5000`, name `Expenses`, class `expense`, side `debit`, `contra` false, currency USD,
  `system_key 'expenses'`. Its children are exactly the three group rows, and the investment group's number is `5010`. 6000, 7000 and every
  other account keep id, number, parent, class, tag and name (except K7's renames).
- **K2: The group on the path.** Wherever a body or reader now takes the topmost ancestor's key as the group, it takes instead **the one
  ancestor (parent included) whose key is in {income, investment_expense, deductible_expense, living_expense}**; groups never nest. This
  applies to R3, R4, P7 and the move branch in `ledger_account_shape` (latest: 0063), M6 and numbering in `ledger_account_move_plan` (0061),
  and the add path in `packages/ledger/src/chart.ts:86, 167-195`. Inline the walk in each body. No new function is added, so no definer pin
  list changes.
- **K3: Postability unchanged.** `journal_line_postable` (latest: 0054) refuses an untagged, non-system income/expense account when **any**
  ancestor's key is a group or `legacy_expenses`, not only the root's. The set of accounts that take a non-reversal line is identical before
  and after the migration, for every account (§2 step 4, P6).
- **K4: Nothing under Expenses but the three groups.** A `poly_app` insert under Expenses is refused 42501 with the row-policy text. A move
  under Expenses is refused with M4's text: `expenses` joins `v_closed`. Any other writer inserting a non-group row under it is refused 23514
  with R5's text, extended to `expenses`, with the three group system keys excepted.
- **K5: Numbers.** Under the investment group, new and moved categories take the block **5000** (5050…5950 in steps of 50). That is
  the group's first digit × 1000, not its stored number. When the block is full the fallback is `5010-NNN`, the group's own number. 4000,
  6000 and 7000 come out the same either way. The 1…49 rule under a category is unchanged. Move plan `v_l1`/`v_l2` are decided from keys
  (target is a group / target's parent is a group), not from step counts from the root. Same in `chart.ts`.
- **K6: Order.** For every entity, sorting by `number COLLATE "C"` gives the same order as a depth-first walk of the tree. A test
  asserts this over every template and over the migrated fixtures. No reader's sort changes.
- **K7: Names.** Base rows get the short names "Investment expenses", "Deductible expenses", "Non-deductible expenses". A stored group row
  is renamed only where `name` equals its old base name exactly ("Investment and income-producing expenses", "Deductible personal and itemized
  expenses", "Non-deductible living expenses"). Corporation entities, and any name a user changed, are kept. Equity is not touched.
- **K8: Templates.** Base gains the Expenses row (18 base rows). The base investment row moves to `5010`, and the three group rows take
  parent `5000`. Category rows with `parent_number '5000'` move to `'5010'`: person 4, trust 6, corporation 19 (counted by grep on 0050/0060 at
  3d4f1896c). The corporation label row moves to `5010`. The 125-row count for trust and corporation is unchanged. A row left on parent
  `'5000'` would resolve to Expenses and be refused by K4, so that mistake fails closed. Every type (person, household, trust, business,
  holding) and a `bare` entity seeds five roots.
- **K9: Reads follow the design seam.** Path queries start at the four non-expense roots and at the three groups (`reads.ts:48-57`,
  `manual-reads.ts:66-77`, `search.ts:72`, `gl-reads.ts:219, 399`). So `path`, `groupNumber` and `groupName` read from the group, and
  no path starts "Expenses ›". The chart tree (`chart.ts:384-399`) sets `group_key` on the groups and below, and the Expenses row has none.
  `view.ts:4` keys groups by system key, not number. Copy that cites a group number reads it from data (`copy.ts:88-90`,
  `copy-move.ts:118`). Expenses shows on Chart of accounts and General Ledger only, with no Add account. Its total is the roll-up of the
  three groups (`gl-reads.ts:160-188`, no new code).
- **K10: Unchanged rows.** Journal entries, lines, chain rows and heads, `provider_category_map`, `tax_tag`, every account id, and every
  per-account sum are byte-for-byte identical before and after. The chain hash covers `account_id` only (`0058:283`), so no hash moves.
- **K11: Triggers.** No trigger is added, dropped or renamed. Every `ledger_account` trigger ends `tgenabled = 'A'`, matching
  `infra/backup/always-triggers.txt`, so the drill list is not versioned.
- **K12: Rollback safety in code.** None. The previous app image refuses every expense add (`chart.ts:191` reads the root). The app and
  migration ship in one deploy (R1).

## 2. Migration 0067: the plan, in order

One custom migration, one transaction: a failure anywhere leaves the database as it was. It runs as `poly_migrator` with `SET ROLE
poly_owner`, like 0060 and 0063.

**Step 0: Read access.** FORCE row-level security off on `ledger_account`, `entity` and `entity_type` (and on the template tables for step
1). Then check that the role is the owner with FORCE off on each table, as 0063:238-243 does. Without that, the checks below would read zero
rows and pass.

**Step 1: Preconditions** (each raises with its count unless it holds):
- P1: each live entity has exactly one row each for `investment_expense`, `deductible_expense` and `living_expense`, each with
  `parent_id IS NULL`, and no `expenses` row.
- P2: no account anywhere is numbered `5010`, `5010-…`, `5001`…`5049`, or `5000-…`. A `5000-NNN` category (the fallback when the
  investment block is full) would read as a child of Expenses; see R6.
- P3: the deepest chain under a group is at most 11, so it is at most 12 after.
- P4: snapshot into a temp table: for every account, (id, number, parent_id, name, tax_tag, class, system_key, sum of `base_amount`, line
  count). Also snapshot each entity's chain head (number, hash) and each account's **postable answer computed by the old
  `journal_line_postable` predicate**, recorded now, before step 2 replaces it. That makes it a reading independent of the new body.

**Step 2: System data.** Insert the Expenses base row; renumber the investment row and re-parent the groups; move template parents
`'5000'`→`'5010'` (29 rows); move the corporation label row to `5010`; rename the base groups. Then re-run 0060's row counts with the new
figures (base 18; trust + corporation 125).

**Step 3: Function bodies.** Replace `ledger_account_shape` (from the 0063 body), `ledger_account_move_plan` (from 0061) and
`journal_line_postable` (from 0054) per K2–K5. Each starts from its latest body, with grants and owners unchanged.

**Step 4: Data**, over every live entity, ordered so that every INSERT runs under the live guards:
1. *Window A (seceng to rule, R3):* investment group `number` 5000→5010. `ledger_account_30_shape` refuses a number change outside a
   move, so this needs the bypass. `ledger_account_40_parent_lock` does not fire, because the parent does not change.
2. INSERT the Expenses root (5000) with every trigger on, so the shape guard vets it.
3. *Window B (seceng to rule, R3):* set the three groups' `parent_id` to Expenses. Both `_30_shape` and `_40_parent_lock` refuse this.
4. Guarded renames (K7). Name changes fire no guard, and the seeded rows are exempt from the sibling-name index.
5. The audit event (seceng to rule, R2).

**Step 5: Postconditions** (each raises unless its count is 0):
- P5: K1 holds per live entity.
- P6: for every account, the postable answer under the **new** body equals the snapshot's. The 7990 Uncategorized expenses children stay
  refused.
- P7: every tagged account's path group (K2) equals its tag's `chart_group` (the whole table, purged entities included).
- P8: every snapshot row is unchanged except the investment group's number, the three groups' parent, and the K7 renames (counted
  exactly). Sums, line counts and chain heads are identical.
- P9: K6's order holds per entity.
- P10: K11's trigger states hold.
- P11: the number form constraint still validates.

**Step 6:** FORCE back on for every table it was taken off, in statements after the block. No deferred trigger sits on these tables, so
ALTER has nothing pending (checked at 3d4f1896c: no CONSTRAINT TRIGGER on `ledger_account` or `audit_event`).

**Lock note** (this corrects options.md §5): `ALTER TABLE … DISABLE TRIGGER` takes SHARE ROW EXCLUSIVE, which blocks writers, not
readers. Trigger state is transactional, so no other session ever sees a trigger off. The whole migration runs in seconds at today's sizes
*(unmeasured)*.

## 3. Risks and recommended handling (the Principal accepts or declines; none is accepted here)

- **R1: Rollback after deploy.** There is no down migration. Undoing it means a forward revert migration (the same bypass, plus a DELETE of
  the Expenses rows past `ledger_account_90_append_only`) or a restore of the pre-deploy backup, which loses writes made since. The previous
  app image must not run on the new schema (K12).
  *Recommended:* accept, provided (a) staging runs it first, and its P1–P11 messages are read as passing before production; (b) a fresh
  backup is taken right before the production deploy; (c) the revert migration is not written unless it is needed.
- **R2: Audit (seceng to rule).** The audit trigger skips system rows (`0061:595`), so the reshape leaves no `audit_event` unless step 4.5
  writes one.
  *Preferred:* one event per live entity, kind `chart.reshaped`, `actor_user_id` NULL, inserted as `poly_govern` (whose policy allows the
  insert, `0003:289`). Payload: the Expenses id, the investment group id with from/to number, and the ids renamed. No names, matching
  POLY-212 §8. Reason: the chart history on screen would otherwise show a 5010 group with no record of how it got there.
- **R3: Getting past the two ALWAYS triggers (seceng to rule).**
  *Preferred:* `DISABLE TRIGGER` on the named triggers only, around windows A and B only, with `ENABLE ALWAYS` straight after each
  window and P10 before commit. Reasons: (1) nothing lasting. A migrator-only branch would stay in an invoker body that every writer runs, and
  the owner can already ALTER its own table, so the branch adds code to maintain and gives no extra safety. (2) Each INSERT runs under
  the live guards. (3) The windows are invisible to other sessions and proven closed before commit. (4) The drill's trigger list does not
  change.
  The other route: a branch in `_30_shape` and `_40_parent_lock` that allows exactly the K1 changes when `current_user = 'poly_owner'`
  and a migration-only setting names the move.
- **R4: Exports.** The next export of an entity differs from one taken before: one more account, four rows changed, and any renames. Every
  `entity_write_seq` moves (the statement triggers in 0044:95-97), so an earlier export reads as older than the books. Stored export shas
  and `recheck_export` are unaffected.
  *Recommended:* accept. No action, beyond one line in the release note.
- **R5: 5000→5010.** Settled by Decision 1A. The visible group number changes in every entity and in any note or export that cites it.
  *Recommended:* the lead records it as accepted under Decision 1A.
- **R6 (new): A full investment block.** Corporation's template already fills all 19 slots under the investment group (counted at
  3d4f1896c). So on a real corporation, the next category added there today gets `5000-NNN`, and P2 would then refuse the migration.
  *Recommended:* before the build, the lead counts `number LIKE '5000-%'` on staging and production. If it is 0, keep P2 as a hard refusal.
  If it is not 0, bring the Principal a choice: renumber those rows to `5010-NNN` (their numbers change, written as `account.renumbered`),
  or hold the migration.

## Addendum 1 (SC12, SC15 of security-ruling.md @ a06165672)

- **K3, amended:** `journal_line_postable` refuses an untagged, non-system income/expense account when any ancestor's key is in
  {income, investment_expense, deductible_expense, living_expense, legacy_expenses, **expenses**}. An account directly under Expenses is
  therefore never postable, even if K4 is ever bypassed. P6 is unchanged: on today's data the answer is the same with or without
  `expenses` in the set.
- **K4, amended:** every writer, `poly_app` included, that inserts a row under Expenses other than the three seeded groups is refused
  **23514 with R5's text** ("ledger account % cannot sit under account %"). R5 runs before the `poly_app` block, as it does today for an
  insert under Suspense or the other closed parents, so the body is not reordered and the 42501 in K4 is withdrawn. A move under Expenses
  keeps M4's text (`v_closed`). qa pins 23514 for the add cases (a), (c) and (d) of SC15.

## 4. Not in this loop

ARCH and DESIGN text (no bump yet). POLY-239 to POLY-242. Per-type Equity names (POLY-257). The forward revert migration (R1).
