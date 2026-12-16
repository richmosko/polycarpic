# POLY-212 ruling: account move and renumber

Architect. Built on inventory.md @ 6ef8652c and the decisions on POLY-212.md @ 951e2ada:

| Question | Decision |
|---|---|
| Q1 | (a): the app assigns every number, and a preview shows the new numbers before Save. |
| Q2 | No renumber without a move. |
| Q3 | Every ordinary account may move: no `system_key` and no `custodial_account_id`. Template-made accounts are included. |
| Q4 | An asset may move into, out of, or between the nature parents, with a notice. The subtree takes the new parent's nature class. `40_parent_lock` narrows to custodial rows. |
| Q5 | An inactive account may move. An active account never lands under an inactive parent. |
| F1 | Fixed in this loop. |

**Measurement.** Claims about the current tree come from files read at 951e2ada. Claims about behaviour after the build are marked **(unmeasured)**, and each one has a test in §10. `M/` = `packages/db/migrations/`. Nothing was run against a database.

**Texts.** §6 gives each code, and the database message behind it, for the build and the tests. The words a user reads are ux-212's (DESIGN), drawn one state per code.

## 1. Migration

One migration, `0061_account_move.sql`, written by hand.
- It adds no column and no table. There is no drizzle pair, and `schema/ledger.ts` does not change.
- It adds no trigger. `30_shape`, `40_parent_lock` and `50_audit_account_upd` keep their names, so the drill list (`LEDGER_TRIGGERS`, `infra/backup/restore-lib.sh`) does not change. Only their event lists and their bodies change.
- It ends with `CREATE` on the `app` schema revoked, as 0059 does.

## 2. The writer: `app.move_ledger_account`

**The function.** `app.move_ledger_account(p_entity uuid, p_account uuid, p_parent uuid, p_expect text[]) RETURNS TABLE (id uuid, depth integer, from_number text, to_number text)`.
- `SECURITY DEFINER`, owned by `poly_journal`, `SET search_path = ''`.
- EXECUTE is held by `poly_app` alone and revoked from PUBLIC.
- It is added to `packages/db/sql/definers.json`, and to both lists in `infra/postgres/gate-check.sql` (the definer list near l.85 and `app_execute` at l.143), as `remove_ledger_account` is.

**Grants and policy (0061).**
- `poly_journal` gets `SELECT (number)` and `UPDATE (parent_id, number, nature_class)` on `public.ledger_account`.
- A new policy, `ledger_account_journal_update`, is `FOR UPDATE TO poly_journal`. Its `USING` and its `WITH CHECK` are the same: `system_key IS NULL AND custodial_account_id IS NULL AND app.has_role(entity_id, 'manager')`.
- `poly_app` gains nothing. Its UPDATE stays `{name, inactive_at, contra}`.
- Catalog pin: among `poly_journal`-owned functions, only `move_ledger_account` contains an UPDATE of `ledger_account`, and only `remove_ledger_account` a DELETE.

**Steps, in this order.**
1. **Manager and account.** `app.has_role(p_entity, 'manager')` must hold, and the account must exist in `p_entity`; otherwise 42501 with the row-policy text (as in `M/0052…:415–425`).
2. **The account's row.** Lock it: `SELECT … FOR UPDATE`.
3. **The counter.** Lock it: `PERFORM 1 FROM public.entity_journal_counter WHERE entity_id = p_entity FOR UPDATE`.
   - This is the entity's chart lock. Moves in one entity run one at a time, so each one's cycle check and number picks see the result of the one before.
   - A posting takes the same lock when its entry is inserted, before its lines lock their accounts (`M/0042…:388`). The lock order is therefore the same for both.
4. **The target.** Lock it: `SELECT … FOR NO KEY UPDATE` on `p_parent` in `p_entity`, as `lockParent` does for an add (`chart.ts:63–65`). If it is not found: 42501.
5. **The subtree, one level at a time.** Start from the account. While the last level is not empty, lock its children: `SELECT id FROM public.ledger_account WHERE entity_id = p_entity AND parent_id = ANY(<the last level's ids>) FOR UPDATE`.
   - Each level is read in a new statement, after the level above it is locked, so it sees every child that has committed.
   - Once a row is locked, no child can be added under it. An add waits in `lockParent`, and the parent foreign key's KEY SHARE is blocked by FOR UPDATE.
   - So the set is complete without a retry **(unmeasured; R3)**.
6. **Checks.** Run §3, in its order.
7. **Plan.** `SELECT … FROM app.ledger_account_move_plan(p_entity, p_account, p_parent)` (§4).
   - If the plan's `to_number`s, in plan order, differ from `p_expect`, refuse with `preview_stale`.
   - `p_expect` is required: a NULL or an empty array is `preview_stale` as well.
8. **Write, from the top down.**
   - The account first: `UPDATE … SET parent_id = p_parent, number = <to>, nature_class = <N>`.
   - Then each descendant, in plan order (depth ascending, then old number `COLLATE "C"`): `UPDATE … SET number = <to>, nature_class = <N>`.
   - *N* is the target's nature (§4). A row whose number and nature would not change is left out of the write.
   - Each parent is written before its children, so when the guard (§5) checks a child it reads the parent's new number and nature.
   - No new number equals any number in use, the subtree's old numbers included (§4). The unique key therefore never trips partway through.
9. **Return** the plan.

**Deadlocks (unmeasured).** An edit of a descendant locks that row and then the counter: the contra trigger's C4 (`M/0059…:198`) and the lifecycle trigger both work this way. Meanwhile a move holds the counter and waits for the row. PostgreSQL aborts one side with 40P01, and that transaction rolls back whole. The move routes map 40P01 and 40001 to `busy`. Test R4 runs both orders.

## 3. Checks: the first refusal wins

| # | Refused when | Code |
|---|---|---|
| M1 | The account has a `system_key` or a `custodial_account_id`. | `not_editable` |
| M2 | `p_parent` is the account's current parent. | `same_parent` |
| M3 | `p_parent` is the account itself, or is in the subtree locked in step 5. | `cycle` |
| M4 | The target cannot take the account. Any one of these: (a) it has a `custodial_account_id`; (b) its key is `suspense`, `cash_in_transit`, `opening_balance_equity`, `st_gain`, `lt_gain` or `reconciliation_adjustments`; (c) it is `legacy_expenses` or sits under it; (d) the account is active and the target is inactive. | `bad_parent` |
| M5 | The target's class is not the account's class (R1). | `wrong_class` |
| M6 | At the target's root: the account is tagged and the root is not its tag's group, or the account is untagged and the root is a category group (R3, R4). | `bad_tag` |
| M7 | The target is contra and the account is not (R7). | `contra_parent` |

- An inactive account may move under an active parent or an inactive one. Everything under an inactive account is already inactive.
- The nature class is never a refusal (Q4).
- Under the same rules a balance-sheet account cannot move under a category group, by M5. A category cannot leave its own group, by M6.

## 4. The plan: `app.ledger_account_move_plan`

**The function.** `app.ledger_account_move_plan(p_entity uuid, p_account uuid, p_parent uuid) RETURNS TABLE (id uuid, depth integer, from_number text, to_number text, from_nature text, to_nature text)`.
- `SECURITY INVOKER`, `STABLE`, `SET search_path = ''`, owned by `poly_owner`.
- EXECUTE is held by `poly_app` and `poly_journal`. It is added to gate-check's `app_execute`.
- The preview runs it as `poly_app`, under row-level security. The writer runs it as `poly_journal`. It is the one implementation of a move's numbers.
- It refuses 42501 unless `app.has_role(p_entity, 'manager')` holds.
- It runs §3's checks, raising the same messages, so a preview of a refused move gets the move's own code. It takes no lock.

**Row order.** The account at depth 0, then its subtree by depth, then by old number `COLLATE "C"`.

**Numbers.** These are the add's rules (ARCH §3 Numbering; `chart.ts:105–124`, `internal.ts:23–31`). Each row is numbered under its new parent's new number.
- **Directly under a group root N000:** N+50 … N+950, in steps of 50.
- **Under a four-digit category that sits directly under a group root:** P+1 … P+49.
- **How a candidate is picked** in those two cases: the first free one above the highest child of that parent, else the lowest free one, else the `P-NNN` form below. "Highest child" means:
  - for the moved account, among the target's present children;
  - for a descendant, among the rows already planned.
- **Anywhere else:** `P-NNN`, one above the highest suffix in use under that prefix, in the entity or already planned. Past 999 the move is refused with `range_full`.
- **Used numbers.** A number is used when any row of the entity holds it, the subtree's old numbers included, or when the plan has already given it out. A move never reuses a number within itself. The old numbers become free once the move commits.
- **Length.** A number longer than 20 characters is refused with `too_deep` (§7).

**Nature.** *N* is the target's own key when the target is a nature parent: a `system_key` among `cash`, `fixed_income`, `marketable` and `alternative`. Otherwise *N* is the target's `nature_class`, which may be null. Every row takes *N* as its `to_nature` (R6).

**Parity with an add.** For a leaf, the plan's number equals what `createAccount` would give under the same target at the same moment. Test N2 pins this, so the SQL plan and the TS add cannot drift apart.

## 5. The guards on UPDATE

**`ledger_account_30_shape`.** It is re-created to fire `BEFORE INSERT OR UPDATE OF parent_id, number, nature_class`, still `ENABLE ALWAYS`. Its INSERT path does not change. When `TG_OP = 'UPDATE'`, the function:
- refuses 42501 with the row-policy text unless `current_user = 'poly_journal'`. The move writer is the only path. A later migration that renumbers system rows replaces this trigger first, and says so.
- refuses with M1's text when `OLD.system_key` or `OLD.custodial_account_id` is set.
- runs R1 to R8 as on an insert. R6 checks that `nature_class` matches the place in the chart.
- refuses a cycle, with M3's text, when `NEW.parent_id = NEW.id` or the parent walk reaches `NEW.id`.
- runs P2: nothing goes under `legacy_expenses`.
- runs P4 when `NEW.inactive_at IS NULL`: the parent must not be inactive.
- runs P7's number forms against the parent's number. It reads that number through the new `SELECT (number)` grant.

These checks read the stored parent row, not the plan. A fault in the plan's arithmetic therefore meets a check that does not share its source (G2).

**`ledger_account_40_parent_lock` (F2).** `app.refuse_custodial_reparent()` is replaced so that it tests `OLD.custodial_account_id IS NOT NULL` only (`M/0036…:36`). Its text is unchanged. Hand-added assets under a nature parent may now move. Custodial sub-accounts may not, for every role.

## 6. Routes, the preview, and codes

**Routes.** Both are for managers only. Anyone else, a viewer included, gets the chart routes' single 404. Both go into `permission-matrix.json` and the chart write rate bucket. Refusals use the chart routes' `refuse(status, code)` body.

1. **Preview:** `GET /api/v1/entities/{id}/accounts/{accountId}/move-preview?parentId=<uuid>`. Response `200`:

```
{
  account: { id, number, name },
  from:   { id, number, name },          // current parent
  to:     { id, number, name },          // target
  rows:   [ { id, name, depth, from, to } ],   // depth 0 is the account; every row of the subtree, plan order
  nature: { from: NatureClass | null, to: NatureClass | null } | null,
  expect: string[]                       // rows' `to`, in order; sent back on Save
}
```

   - `nature` is non-null exactly when the moved account's class in Allocation changes. That is the Allocation notice (Q4). `from` and `to` are among `cash`, `fixed_income`, `marketable`, `alternative`, or null for "outside Allocation".
   - Names are read under row-level security beside the plan.
   - A refused move answers its code instead, so the dialog can show the refusal before Save.

2. **Move:** `POST /api/v1/entities/{id}/accounts/{accountId}/move`, body `{ parentId, expect: string[] }`. Response `200 { rows }`, the same rows as the preview, or a code.

**When the chart changes between preview and Save.**
- The move runs every check again, under its locks.
- A change that makes the move illegal gets its own code. For example: the target removed → `not_found`; the target made inactive → `bad_parent`; a same-named account added under the target → `duplicate`.
- A change that leaves the move legal but changes any number gets `preview_stale` (409), and nothing is written. Examples: another add or move under the target, or an account added under the moving one.
- On `preview_stale` the dialog fetches the preview again and shows the new numbers. The manager saves again.
- A change elsewhere in the chart that leaves the numbers the same does not refuse.

**Codes.**

| Code | HTTP | Database message (23514 unless stated) | Raised by |
|---|---|---|---|
| `not_found` | 404 | 42501, row-policy text | not a manager; account or target unseen or in another entity; a malformed id |
| `not_editable` | 422 | `ledger account % is a system or custodial account; it cannot be moved` | M1, guard |
| `same_parent` | 422 | `ledger account % is already under account %` | M2 |
| `cycle` | 422 | `ledger account % cannot move under itself or an account beneath it` | M3, guard |
| `bad_parent` | 422 | `ledger account % cannot move under account %` (M4); R5's `ledger account % cannot sit under account %` | M4, guard |
| `wrong_class` | 422 | R1's `ledger account % class % differs from its parent's class %` | M5, guard |
| `bad_tag` | 422 | R3's `… under a category group needs a tax tag`; R4's `… tax tag % does not belong to its group` | M6, guard |
| `contra_parent` | 422 | R7's `ledger account % is under a contra account and must be contra too` | M7, guard |
| `range_full` | 422 | `ledger account % has no numbers left under account %` | plan |
| `too_deep` | 422 | `ledger account % would be nested too deep` (and the guard walk's `… is nested too deep`) | plan, add (§7) |
| `preview_stale` | 409 | `ledger account % move preview is out of date` | step 7 |
| `duplicate` | 409 | 23505 on `ledger_account_sibling_name_key` | step 8 |
| `busy` | 409 | 40P01 or 40001 | the lock races |
| `invalid` | 400 | a malformed body: `parentId` not a string, or `expect` not an array of strings (at most 1000 items) | route |

`packages/ledger/src/chart.ts` maps each message by how it ends, as `editAccount` does (`chart.ts:270–276`).

**Ledger functions** (`chart.ts`):
- `moveAccountPreview(tx, entityId, accountId, parentId)` and `moveAccount(tx, entityId, accountId, parentId, expect)`, both inside `guarded`.
- A pure `moveTargets(tree, accountId): string[]` gives the ids the dialog's picker offers. A target qualifies when it:
  - has the same class;
  - is inside the account's own group, for a category;
  - is not the account, or anything under it;
  - is not the current parent;
  - is not closed under M4 (a)–(c);
  - is contra only if the account is;
  - is inactive only if the account is.

  The preview has the last word.

**ChartTree.** Each row gains `canMove: boolean`. It is true for a manager on any row with no `system_key` and no custodial account, whether active or inactive. A viewer gets false.

## 7. The number-level limit (F1)

A number holds at most 20 characters (`ledger.ts:113`). A parent whose number is longer than 16 characters therefore takes no child.
- **Add.** `nextChildNumber`, and the `P-NNN` fallback in `nextCategoryNumber`, throw `LedgerInputError('too_deep')` before the insert. The add route maps it to 422. `createAccountAt` refuses in the same way, and the copy reports it as `copy_row` with reason `other`.
- **ChartTree.** A row whose number is longer than 16 characters has `add: null`.
- **Move.** As in §4.

## 8. What else a move changes

- **Audit.** `ledger_account_50_audit_account_upd` is re-created as `AFTER UPDATE OF name, inactive_at, contra, parent_id, number, nature_class`, and its WHEN gains the three columns. Inside the definer, `pg_trigger_depth()` is 1, so the existing guard lets the row be written. After today's three branches, `app.audit_account_change` writes one of these:
  - `account.moved`: `{ account_id, from_parent_id, to_parent_id, from_number, to_number, from_nature, to_nature }` when `parent_id` changed;
  - `account.renumbered`: `{ account_id, from_number, to_number, from_nature, to_nature }` when only the number or the nature changed.

  A move with *n* accounts under it writes 1 + *n* rows. seceng reads the payloads.
- **Chain.** No line, entry or chain row is written. The chain encodes `account_id` only (`fields-v1.json:7`).
- **Export.** `entity_write_seq` moves (`M/0044…:96`). The next export carries the new numbers, parents and natures.
- **Allocation.** `natureTotals` (`custodial.ts:264`) reads `nature_class` when it runs, so past dates re-class too. That is the notice's text, in ux-212's words.
- **Hand entries in securities accounts.** A hand-added account moved under Fixed income or Marketable stops taking hand entries (`chart.ts:445`). Its lines stay where they are.
- **Copy.** Every planned number fits P7 under its new parent, so a chart copied after a move matches the source row for row. A moved four-digit template account outside the groups takes a `P-NNN` number, and that also makes it copyable.

## 9. SECURITY

seceng rewrites T-113 and C-95 so that S8 reads: "no login role moves an account; the one path is `app.move_ledger_account`, which a manager runs; a custodial or system account never moves". seceng then reads the definer, the policy, the guard's UPDATE branch and the audit payloads at the build sha.

## 10. Tests (qa writes them red first)

**Refusals and raw paths**
- **R1.** Every code in §6, for the preview and for the move, checked by code and by database text, each beside a passing case. `not_found` is one byte-equal 404 across these callers: a viewer, a non-member, another entity's account, and another entity's target.
- **R2.** Raw writes:
  - a raw `poly_app` UPDATE of `parent_id`, `number` or `nature_class` is refused 42501;
  - a raw `poly_journal` UPDATE of a system row is refused by the policy;
  - a superuser UPDATE of `parent_id` meets the guard's 42501;
  - a raw `poly_journal` reparent of a custodial row is refused by `40_parent_lock`'s text.

**Races**
- **R3.** An add under a descendant, against a move of its ancestor, in both orders. Afterwards every number fits P7 under its parent, and no old prefix is left.
- **R4.** Each of these pairs, in both orders:
  - two crossing moves, one of which gets `cycle`;
  - a move against a contra edit of a descendant;
  - a move against an inactive edit of a descendant;
  - a move against a posting to the moved account.

  In every case the loser gets a clean code or `busy`, and nothing partial is left behind.

**Numbers**
- **N1. Where an account lands.**
  - A move under a group root, under a level-1 category, and under a `P-NNN` parent.
  - A three-level subtree moved from a group into a level-2 slot, so its four-digit numbers become `P-NNN`.
  - `range_full`, and `too_deep`.
  - After each case, the chart's text order equals its tree order.
- **N2. Parity with an add.** For a leaf, the preview's number equals `createAccount`'s.
- **N3. Stale preview.** Preview, then a second move takes the same number, then Save with the old `expect`. The result is `preview_stale`, with nothing changed. The same with a NULL or empty `expect`.
- **N4. Nature.** Each move ends with every row's `nature_class` equal to the target's nature, checked against `natureTotals` before and after.
  - Between two nature parents.
  - Into a nature parent from 1000.
  - Out of a nature parent to 1000.
  - The preview's `nature` is null when nothing changes.

**Guards**
- **G1. Guard texts.** Each check of the UPDATE branch (R1–R8, the cycle, P2, P4, P7) refuses with its own text when the definer's checks are bypassed. The bypass is a planted, test-only copy of the writer without steps 6–7.
- **G2. Planted plan fault.** A plan planted to add one to a descendant's last digit is refused by P7 in the guard.

**Effects**
- **A1. Audit.** One `account.moved` row and *n* `account.renumbered` rows, with their exact payloads. `write_seq` has moved.
- **C1. Chain.** A move of an account that holds lines leaves these unchanged: line count, line ids, `account_id`s, the chain head, and `app.verify_chain`.
- **K1. Copy.** POLY-209's T3, run on a source with a moved subtree and a moved template row, matches row for row.
- **F1. The add.** An add at the fifth suffix level gets `too_deep` 422. The ChartTree `add` is null there.
- **T1. Hints.** `canMove` and `moveTargets`, checked against the preview. Every target offered previews without a refusal, and every target left out is refused.

**Catalog**
- The grants and the policy.
- The definer's and the plan's owner, security type, search path and EXECUTE.
- The event lists of `30_shape` and `50_audit_account_upd`.
- `40_parent_lock`'s body.
- The drill trigger list, unchanged.

## 11. Who builds what

| Sub-issue | Owner | Content | Estimate |
|---|---|---|---|
| 212a | architect | this ruling; ARCH §3 (numbering, the move, the nature change), §2.4 (`ChartTree.canMove`, routes); build review; verdict | $18 |
| 212b | ux-designer | Move dialog: picker built from `moveTargets`; a preview of every old and new number; the Allocation notice; one state per §6 code, `preview_stale` redraw included; `too_deep` on Add | $12 |
| new | seceng | §9 | $10 |
| new | qa-engineer | §10 | $25 |
| new | backend-lead | 0061; `chart.ts` (move, preview, `moveTargets`, F1); both routes; `schemas.ts`; `permission-matrix.json`; `definers.json`; gate-check | $35 |
| new | frontend-lead | the Move action and dialog on the Chart | $15 |
| | | **total** | **about $115** |

Order: the ruling, then seceng's read and ux-212's states, then qa's reds, then the build. The backend publishes the two route shapes first, so frontend can start.

## Addendum 1

The lead's ruling on the `expect` gap, and seceng-212-read.md @ 1bb2aa09 folded in. SC1–SC12 there are conditions of this ruling, each tested as that table says. Where an item below and §2–§10 differ, this addendum wins.

1. **MF1. The update policy.**
   - `USING (app.has_role(entity_id, 'manager'))`.
   - `WITH CHECK (system_key IS NULL AND custodial_account_id IS NULL AND app.has_role(entity_id, 'manager'))`.
   - Each lock in steps 2, 4 and 5 checks its row count, and so does each UPDATE in step 8: exactly 1 per row, or the definer raises.
   - Step 6 refuses `not_editable` if any subtree row has a `system_key` or a `custodial_account_id` (SC2).
2. **MF4. Step order.**
   1. The manager check.
   2. The isolation check (item 3).
   3. The counter lock.
   4. The account, read in `p_entity` and locked.
   5. The target, read in `p_entity` and locked.
   6. The subtree.
   7. The checks.

   The plan does the same: the manager check, then the account in `p_entity`, then the target in `p_entity`, and only then any check that reads the target. Every read carries `entity_id = p_entity` (SC3, SC4).
3. **MF3. Isolation.** The definer raises 40001 unless `current_setting('transaction_isolation') = 'read committed'`. The route maps that to `busy` (SC6).
4. **MF2. The parent lock.** F2 starts from 0054's body (`M/0054…:70–88`), not 0036's. It keeps three refusals: a custodial row (testing `custodial_account_id` only), a system row, and a root, each with its text unchanged. It drops the `nature_class` test and the `tax_tag` branch. The tag branch also refused every tagged category today, which inventory §1 missed (SC5).
5. **`too_many` (422).** This replaces seceng's proposed `too_large`.
   - The plan refuses when the move covers more than 500 accounts, the moved one included. The message is `ledger account % moves more than 500 accounts`, and it is raised before any numbering.
   - The route caps `expect` at 500 items of at most 20 characters each; anything else is `invalid`.
   - qa times a 500-account move; a figure over 2 s goes to the lead.
6. **Smaller changes.**
   - `account.renumbered` gains `moved_account_id`. No payload carries a name (SC9).
   - A 23505 on `ledger_account_entity_id_number_key` maps to `preview_stale` (SC12).
   - The catalog gains SC8's pins.
   - SECURITY is changed per seceng §6, at the build sha.
