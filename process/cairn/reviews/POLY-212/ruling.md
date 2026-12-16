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
- A new policy, `ledger_account_journal_update`, is `FOR UPDATE TO poly_journal USING (app.has_role(entity_id, 'manager')) WITH CHECK (system_key IS NULL AND custodial_account_id IS NULL AND app.has_role(entity_id, 'manager'))`.
  - `USING` carries no system filter. A filter there would make PostgreSQL skip system rows silently, both when locking and when updating (MF1).
  - A write to a system or custodial row fails `WITH CHECK` with 42501.
- `poly_app` gains nothing. Its UPDATE stays `{name, inactive_at, contra}`.
- Catalog pins (SC8):
  - Among `poly_journal`-owned functions, only `move_ledger_account` holds `UPDATE … ledger_account` (case-insensitive; `ONLY` and `public.` optional), and only `remove_ledger_account` holds a DELETE.
  - No `poly_journal` function holds a dynamic `EXECUTE`.
  - No login role is a member of `poly_journal`, except `poly_migrator`, which holds it by design to run migrations. seceng-212 accepts this: that role can already act as `poly_owner` and change any row or trigger, so the membership gives it nothing new. The shape rules and the parent lock still bind it; SC13 and the audit do not.
  - No BEFORE UPDATE trigger function on `ledger_account` assigns `NEW.parent_id`, `NEW.number` or `NEW.nature_class`.

**Steps, in this order.** Every read and every lock names `entity_id = p_entity`. Each lock and each UPDATE checks its row count: exactly one row for a single account, and for a subtree level exactly the rows that level read. A count that differs raises 42501 with the row-policy text. Nothing is ever skipped silently (SC1).
1. **Manager.** `app.has_role(p_entity, 'manager')` must hold. Otherwise 42501 with the row-policy text (as in `M/0052…:415–425`).
2. **Isolation.** Unless `current_setting('transaction_isolation') = 'read committed'`, the definer raises 40001 `ledger account move needs read committed`, and the routes answer `busy`. Under a snapshot, step 6 could miss a child that was committed after the snapshot was taken (MF3, SC6).
3. **The counter.** `PERFORM 1 FROM public.entity_journal_counter WHERE entity_id = p_entity FOR UPDATE`.
   - This is the entity's chart lock, and it is taken first (MF4).
   - Two moves in one entity run one after the other, so each one's cycle check and number picks see the other's result.
   - A posting takes this same lock first, when its entry is inserted (`M/0042…:388`), and only then locks its accounts through its lines. The posting and the move therefore take their locks in the same order.
4. **The account.** `SELECT … FOR UPDATE` in `p_entity`. If it is not found: 42501.
5. **The target.** `SELECT … FOR NO KEY UPDATE` on `p_parent` in `p_entity`, as `lockParent` does for an add (`chart.ts:63–65`). If it is not found: 42501. A system target, such as a group root, a nature parent or Credit cards, is locked like any other, because the policy's `USING` has no system filter (§2 policy).
6. **The subtree, one level at a time.**
   - Start from the account. While the last level is not empty, read the level's children twice:
     - first without a lock, under the SELECT policy;
     - then with `SELECT id FROM public.ledger_account WHERE entity_id = p_entity AND parent_id = ANY(<the last level's ids>) FOR UPDATE`.

     The two counts must be equal, or the move raises as above. A row the lock skips is caught this way (SC14).
   - Each level is read in a new statement, after the level above it is locked, so it sees every child that has committed. Once a row is locked, no child can be added under it: an add waits in `lockParent`, and FOR UPDATE blocks the KEY SHARE the parent foreign key needs. The set is therefore complete without a retry, under read committed (step 2) **(unmeasured; R3, R5)**.
   - The count includes the account. When it passes 500, the walk stops at the 501st row and refuses `move_too_large`, so a large subtree is never fully locked (SC10).
7. **Checks.** §3, in its order.
8. **Plan.** `SELECT … FROM app.ledger_account_move_plan(p_entity, p_account, p_parent)` (§4).
   - If the plan's `to_number` list, in plan order, differs from `p_expect`, refuse with `preview_stale`.
   - A NULL or an empty `p_expect` is also `preview_stale`.
9. **Write, from the top down.**
   - The account first: `UPDATE … SET parent_id = p_parent, number = <to>, nature_class = <N>`.
   - Then each descendant, in plan order (depth ascending, then old number `COLLATE "C"`): `UPDATE … SET number = <to>, nature_class = <N>`.
   - *N* is the target's nature (§4). Each parent is written before its children, so the guard (§5) checking a child reads the parent's new number and nature.
   - No new number equals any number in use, the subtree's old numbers included (§4), so the unique number key cannot trip partway through. If it ever does, the 23505 maps to `preview_stale` (SC12).
10. **Return** the plan.

**Deadlocks (unmeasured).** Moves, postings, and inactive and contra edits all queue on the counter. One inversion remains. An inactive or contra edit of a descendant locks that row first, and then the counter (the contra trigger's C4, `M/0059…:198`, and the lifecycle trigger). A move then holds the counter while it waits for that row. PostgreSQL aborts one side with 40P01, and that transaction rolls back whole. The routes answer `busy`. A move against a posting, or against another move, never deadlocks (R4, SC7).

## 2a. Who runs each step, and what lets it

The roles below are `current_user` when each step runs. Every row was read against the grants and policies at the tree.

| Step | Function (security) | Runs as | Allowed by |
|---|---|---|---|
| 1 manager | move definer | `poly_journal` | EXECUTE `app.has_role` (`M/0034…:118`) |
| 2 isolation; set_config | move definer | `poly_journal` | built-ins, no grant |
| 3 counter lock | move definer | `poly_journal` | UPDATE (`last_number`) (`M/0034…:41`); policies `counter_journal_select`/`_update` (`M/0034…:45–46`) |
| 4–6 reads and row locks on `ledger_account` | move definer | `poly_journal` | SELECT (`id, entity_id, custodial_account_id, class, nature_class`) (`M/0040…:46`), (`parent_id, system_key, tax_tag`) (`M/0050…:135`), (`inactive_at`) (`M/0052…:7`), (`contra`) (`M/0059…:16`), (`number`) **new**; policy `ledger_account_journal_select` (`M/0040…:47`); a row lock needs UPDATE (`parent_id, number, nature_class`) **new** and `ledger_account_journal_update` `USING` **new** |
| 7 checks (tag group) | move definer | `poly_journal` | SELECT on `tax_tag` and its policy (`M/0050…:126–127`) |
| 8 plan | plan (invoker) | `poly_journal` | EXECUTE on the plan **new**; the same column grants as 4–6. It reads no `name` |
| 9 UPDATEs | move definer | `poly_journal` | UPDATE (`parent_id, number, nature_class`) **new**; `WITH CHECK` **new**; parent foreign key checked as the table owner |
| `30_shape` on UPDATE (R1–R8, cycle, P2, P4, P7, SC13 walk) | trigger (invoker) | `poly_journal` | the column grants of 4–6, `tax_tag` SELECT, `current_setting` |
| `40_parent_lock` | trigger (invoker) | `poly_journal` | reads OLD and NEW only |
| `50_audit_account_upd` | `audit_account_change` (definer) | `poly_govern` | `audit_event` INSERT and `tx_identity` read, as today; reads the setting only, no `ledger_account` |
| `95_write_seq_upd` | `bump_write_seq` (definer) | `poly_journal` | UPDATE (`seq`) on `entity_write_seq` (`M/0044…:19`) |
| Preview: plan, then the name check | plan (invoker), then `chart.ts` | `poly_app` | SELECT on `ledger_account` (`M/0034…:16`) under `ledger_account_select`; EXECUTE `has_role` (`M/0003…:93`); EXECUTE on the plan **new** |
| ChartTree `systemKey`, `canMove` | `chart.ts` | `poly_app` | as today |

No step reads `name` as `poly_journal`, and none reads `ledger_account` as `poly_govern`. The build adds only the grants marked **new**, and the catalog pins exactly those.

## 3. Checks: the first refusal wins

| # | Refused when | Code |
|---|---|---|
| M1 | The account, or any row locked under it in step 6, has a `system_key` or a `custodial_account_id` (SC2). | `not_editable` |
| M2 | `p_parent` is the account's current parent. | `same_parent` |
| M3 | `p_parent` is the account itself, or is in the subtree locked in step 6. | `cycle` |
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
- It takes no lock. It works in this order (SC3, SC4), and every read names `entity_id = p_entity`:
  1. 42501 unless `app.has_role(p_entity, 'manager')` holds;
  2. the account in `p_entity`, else 42501;
  3. the target in `p_entity`, else 42501;
  4. the subtree count, refusing `move_too_large` above 500 before any numbering (SC10);
  5. §3's checks, with the same messages as the move.

  The plan does not check names, because `poly_journal` holds no SELECT on `name` and never gets it: its SELECT policy reads every tenant. The preview read checks the name instead, as `poly_app`, right after the plan returns rows (§6). A refusal from the plan always comes first.

  So a preview of a refused move gets the move's own code, and nothing about another entity's account is ever reported.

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
- returns `NEW` at once when `parent_id`, `number` and `nature_class` are all `IS NOT DISTINCT FROM` their old values, so a no-op `SET` leaves existing behaviour unchanged;
- otherwise refuses 42501 with the row-policy text unless `current_user = 'poly_journal'`. The move writer is the only path. A later migration that renumbers system rows replaces this trigger first, and says so.
- next runs SC13, before every other check. It reads `current_setting('app.moved_account', true)`, walks up from `NEW.id` in `NEW.entity_id` (the row itself included), and must reach that id. On the moved row (where `parent_id` changes) the setting must equal `NEW.id`. Otherwise it raises 23514 `ledger account % renumbered outside a move`. It reads only `id` and `parent_id`, which `poly_journal` holds.
- refuses with M1's text when `OLD.system_key` or `OLD.custodial_account_id` is set.
- runs R1 to R8 as on an insert. R6 checks that `nature_class` matches the place in the chart.
- refuses a cycle, with M3's text, when `NEW.parent_id = NEW.id` or the parent walk reaches `NEW.id`.
- runs P2: nothing goes under `legacy_expenses` (M4's text, `bad_parent`).
- runs P4 when `NEW.inactive_at IS NULL`: the parent must not be inactive (M4's text, `bad_parent`).
- runs P7's number forms against the parent's number, which it reads through the new `SELECT (number)` grant. Its text is `ledger account % number % does not fit under account %` (23514). It is a backstop only, reached on a plan fault, so it has no route code and answers 500.

These checks read the stored parent row, not the plan. A fault in the plan's arithmetic therefore meets a check that does not share its source (G2).

**`ledger_account_40_parent_lock` (F2, MF2).** `app.refuse_custodial_reparent()` is re-created from its latest body, 0054's (`M/0054…:70–88`).
- Its first branch tests `OLD.custodial_account_id IS NOT NULL` only.
- The `nature_class` test and the `tax_tag` branch are removed.
- The system-and-root branch stays.
- The two texts that remain are unchanged.

So every role is refused a reparent of a custodial, system or root row. Hand-added assets under a nature parent, and tagged categories, may now move (SC5).

## 6. Routes, the preview, and codes

**Routes.** Both are for managers only. Anyone else, a viewer included, gets the chart routes' single 404. Both go into `permission-matrix.json` and draw on the `account` rate bucket. Refusals use the chart routes' `refuse(status, code)` body.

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
   - `rows` and `expect` come in plan order: depth ascending, then old number `COLLATE "C"` (0061's plan, `ORDER BY s.depth, s.number`). Save compares `expect` in that same order (step 8). The dialog may sort its table by new number for display only; it sends `expect` as received.
   - Names are read under row-level security beside the plan.
   - A refused move answers its code instead, so the dialog can show the refusal before Save.

2. **Move:** `POST /api/v1/entities/{id}/accounts/{accountId}/move`, body `{ parentId, expect: string[] }`. Response `200 { rows }`, the same rows as the preview, or a code.

**When the chart changes between preview and Save.**
- The move runs every check again, under its locks.
- A change that makes the move illegal gets its own code. For example: the target removed → `not_found`; the target made inactive → `bad_parent`; a same-named account added under the target → `duplicate`.
- A change that leaves the move legal but changes any number gets `preview_stale` (409), and nothing is written. A subtree that has grown past 500 gets `move_too_large`. Examples: another add or move under the target, or an account added under the moving one.
- On `preview_stale` the dialog fetches the preview again and shows the new numbers. The manager saves again.
- A change elsewhere in the chart that leaves the numbers the same does not refuse.

**Codes.**

| Code | HTTP | Database message (23514 unless stated) | Raised by |
|---|---|---|---|
| `not_found` | 404 | 42501, row-policy text | not a manager (a locked seat included); account or target unseen or in another entity; a malformed id; a row count that differs (§2) |
| `not_editable` | 422 | `ledger account % is a system or custodial account; it cannot be moved` | M1, guard |
| `same_parent` | 422 | `ledger account % is already under account %` | M2 |
| `cycle` | 422 | `ledger account % cannot move under itself or an account beneath it` | M3, guard |
| `bad_parent` | 422 | `ledger account % cannot move under account %` (M4); R5's `ledger account % cannot sit under account %` | M4, guard |
| `wrong_class` | 422 | R1's `ledger account % class % differs from its parent's class %` | M5, guard |
| `bad_tag` | 422 | R3's `… under a category group needs a tax tag`; R4's `… tax tag % does not belong to its group` | M6, guard |
| `contra_parent` | 422 | R7's `ledger account % is under a contra account and must be contra too` | M7, guard |
| `move_too_large` | 422 | `ledger account % moves more than 500 accounts` | plan, step 6 |
| `range_full` | 422 | `ledger account % has no numbers left under account %` | plan |
| `too_deep` | 422 | `ledger account % would be nested too deep` (and the guard walk's `… is nested too deep`) | plan, add (§7) |
| `preview_stale` | 409 | `ledger account % move preview is out of date`; 23505 on `ledger_account_entity_id_number_key` | step 8, step 9 |
| `duplicate` | 409 | preview: `moveAccountPreview`'s own check, no database message; move: 23505 on `ledger_account_sibling_name_key` (step 9) | preview read, step 9 |
| `busy` | 409 | 40P01 or 40001 | the lock races; step 2's isolation refusal |
| `invalid` | 400 | a malformed body: `parentId` not a string, or `expect` not an array of 1–500 strings of 1–20 characters each | route |

`packages/ledger/src/chart.ts` maps each message by how it ends, as `editAccount` does (`chart.ts:270–276`).

**Ledger functions** (`chart.ts`):
- `moveAccountPreview(tx, entityId, accountId, parentId)` and `moveAccount(tx, entityId, accountId, parentId, expect)`, both inside `guarded`.
- After the plan returns rows, `moveAccountPreview` runs one query as `poly_app`, under row-level security. If a child of the target in `entityId` has no `system_key`, no custodial account, and a `lower(name)` equal to the account's `lower(name)`, the preview answers `duplicate`.
- The move does not repeat this check. Its 23505 from the index answers `duplicate`.
- A pure `moveTargets(tree, accountId): { offered: string[]; left: { id: string; reason: MoveReason }[] }` covers every row of the tree except the account itself.
  - The account's own subtree rows are left with reason `cycle`.
  - Every other row is either offered or left, and a left row carries the first reason that applies, in this order:
    1. `same_parent`: it is the current parent;
    2. `cycle`: it is the account or anything under it;
    3. `custodial`: it has a custodial account;
    4. `kept`: it is one of M4 (b)'s keys;
    5. `legacy`: it is `legacy_expenses` or under it;
    6. `inactive`: it is inactive and the account is active;
    7. `wrong_class`: its class is not the account's;
    8. `bad_tag`: the account is a category and the row is outside its group;
    9. `contra_parent`: it is contra and the account is not;
    10. `duplicate`: a child of it already has the account's name.
  - `too_deep`, `range_full` and `move_too_large` are left to the preview.

  The preview has the last word.

**ChartTree.** Each row gains `systemKey: string | null`, the stored key, for every reader, viewers included (seceng-212: the column is already readable at the database, and it holds fixed seed keys only; re-ask if POLY-233 ever lets a user's text reach `system_key`). It is a hint: `moveTargets` uses it for `kept`, and for `legacy` by walking `parentId` up to `legacy_expenses`; the preview and the definer decide. Each row also gains `canMove: boolean`. It is true for a manager on any row with no `system_key` and no custodial account, whether active or inactive. A viewer gets false.

## 7. The number-level limit (F1)

A number holds at most 20 characters (`ledger.ts:113`). A parent whose number is longer than 16 characters therefore takes no child.
- **Add.** `nextChildNumber`, and the `P-NNN` fallback in `nextCategoryNumber`, throw `LedgerInputError('too_deep')` before the insert. The add route maps it to 422. `createAccountAt` refuses in the same way, and the copy reports it as `copy_row` with reason `other`.
- **ChartTree.** A row whose number is longer than 16 characters has `add: null`.
- **Move.** As in §4.

## 8. What else a move changes

- **Audit.** `ledger_account_50_audit_account_upd` is re-created as `AFTER UPDATE OF name, inactive_at, contra, parent_id, number, nature_class`, and its WHEN gains the three columns. Inside the definer, `pg_trigger_depth()` is 1, so the existing guard lets the row be written. After today's three branches, `app.audit_account_change` writes one of these:
  - `account.moved`: `{ account_id, from_parent_id, to_parent_id, from_number, to_number, from_nature, to_nature }` when `parent_id` changed;
  - `account.renumbered`: `{ account_id, moved_account_id, from_number, to_number, from_nature, to_nature }` when only the number or the nature changed. `moved_account_id` is the setting `app.moved_account`. The definer writes it with `set_config('app.moved_account', p_account::text, true)` just before step 9. The audit (owned by `poly_govern`, which holds no read on `ledger_account`) reads the setting for the payload only. It raises 23514 `ledger account % renumbered outside a move` when the setting is empty or is not a uuid. The ancestor check is the guard's (§5). Both triggers fire for the same statement and see the same setting, so the id the audit writes is the one the guard checked (SC13).

  No payload carries a name (SC9).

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
- **R1.** Every code in §6, for the preview and for the move, checked by code and by database text, each beside a passing case. `not_found` is one byte-equal 404 across these callers: a viewer, a non-member, another entity's account, and another entity's target. The foreign cases are run by a caller who manages both entities (SC3, SC4).
- **R2.** Raw writes:
  - a raw `poly_app` UPDATE of `parent_id`, `number` or `nature_class` is refused 42501;
  - a raw `poly_journal` UPDATE of a system row is refused by the policy;
  - a superuser UPDATE of `parent_id` meets the guard's 42501;
  - a raw `poly_journal` reparent of a custodial row meets `30_shape` first: SC13's text with no setting, M1's text with one. `40_parent_lock`'s custodian text is reached only with `30_shape` disabled (P1). All three are pinned.

**Races**
- **R3.** An add under a descendant, against a move of its ancestor, in both orders. Afterwards every number fits P7 under its parent, and no old prefix is left.
- **R4.** Each of these pairs, in both orders:
  - two crossing moves, one of which gets `cycle`;
  - a move against a contra edit of a descendant;
  - a move against an inactive edit of a descendant;
  - a move against a posting to the moved account.

  In every case the loser gets a clean code or `busy`, and nothing partial is left behind. A move against a posting and a pair of crossing moves never end in 40P01 in either order: the crossing pair ends in one `cycle` and no `busy` (SC7).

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
- **G1. Guard texts.** Each check of the UPDATE branch (R1–R8, the cycle, P2, P4, P7) refuses with its own text when the definer's checks are bypassed. R2 and R8 cannot be reached by a move (class and custodial rows are fixed by M1 and M5), so G1 pins them on insert only. The bypass is a planted, test-only copy of the writer without steps 7–8. The planted copy is dropped in `finally` (SC11).
- **G2. Planted plan fault.** A plan planted to break a descendant's parent prefix, and one planted to give N+51 under a group root, are each refused by P7 in the guard. (Adding one to a last digit stays P7-valid, so it is not a plant.)

**Effects**
- **A1. Audit.** One `account.moved` row and *n* `account.renumbered` rows, each with its exact key set, `moved_account_id` included and no name. `write_seq` has moved (SC9).
- **C1. Chain.** A move of an account that holds lines leaves these unchanged: line count, line ids, `account_id`s, the chain head, and `app.verify_chain`.
- **K1. Copy.** POLY-209's T3, run on a source with a moved subtree and a moved template row, matches row for row.
- **F1. The add.** An add at the fifth suffix level gets `too_deep` 422. The ChartTree `add` is null there.
- **T1. Hints.** `canMove` and `moveTargets`, checked against the preview. Every target offered previews without a refusal, and every target left out is refused by the preview with its reason's code (`kept`, `custodial`, `legacy` and `inactive` as `bad_parent`).

**Added with seceng's read (4163c019)**
- **R5. Isolation.** A move inside `withSession({ isolation: 'repeatable read' })` gets `busy` (40001), and nothing is written. Plant: drop the check, run R3 under repeatable read, and a child is left with its old prefix (SC6).
- **R6. A hidden descendant.** A restrictive `FOR UPDATE` test policy hides one descendant from `poly_journal`; the SELECT policy still sees it. The move raises, and nothing is changed. Plant: the old `USING` with the system filter makes N1 under a group root answer `not_found`. Without the row-count check, the hidden child keeps its old number (SC1, SC14). Plant: compare the locked rows with themselves, and the hidden child keeps its old number.
- **R7. A system row in the subtree.** The superuser plants a system row under a hand-added account. Moving the ancestor gets `not_editable` (SC2).
- **P1. The parent lock.** Inside a rolled-back transaction, the superuser disables `30_shape` and tries to reparent a system row, a root and a custodial row. Each gets `40_parent_lock`'s own text. A tagged row and a nature-classed hand-added row both pass (SC5).
- **L1. The cap.** For both the preview and the move:
  - 500 accounts pass;
  - 501 gets `move_too_large` before any numbering (plant: remove the cap, and the preview answers 200);
  - an `expect` of 501 items is `invalid`, and so is an item of 21 characters.

  qa times the 500-account move, and a figure over 2 s goes to the lead (SC10).
- **D1. The name at preview.** A target with a same-named child (case differs): the preview gets `duplicate` from its own check, and the move gets it from the 23505. A clash added between the preview and Save also gets `duplicate` from the 23505.
- **G3. No-op.** A superuser `UPDATE … SET parent_id = parent_id, name = …` on a system row passes `30_shape`. The existing no-op cases in custodial-ledger and system-parent-lock stay green. P7's text is reached through G2's plant.
- **A2. The audit setting.** The caller sets `app.moved_account` to another entity's account id, then moves; every renumbered row carries the moved account's id. Through G1's planted writer (which runs as `poly_journal`), called with no `set_config`, and again with the setting holding a foreign id, the renumber raises SC13's text from `30_shape`. Plant: drop the guard's walk, and the foreign-id case commits. The setting is empty after the transaction (SC13).
- **N5. A number clash.** A planted 23505 on the number key gets `preview_stale`, not a 500 (SC12).

**Catalog**
- SC8's four pins (§2), in a file of their own so that a leaked planted writer turns them red.
- `poly_journal` holds no SELECT on `ledger_account.name`.
- The grants and the policy.
- The definer's and the plan's owner, security type, search path and EXECUTE.
- The event lists of `30_shape` and `50_audit_account_upd`.
- `40_parent_lock`'s body.
- The drill trigger list, unchanged.

**seceng's conditions and the tests that prove them** (seceng-212-read.md @ c801510a §5)

| SC | Test |
|---|---|
| SC1 | N1 (under a group root and a nature parent), R6 |
| SC2 | R7 |
| SC3 | R1 (caller manages both entities) |
| SC4 | R1 (locked seat; check order) |
| SC5 | P1 |
| SC6 | R5 |
| SC7 | R4 |
| SC8 | Catalog (separate file) |
| SC9 | A1 |
| SC10 | L1 |
| SC11 | R2, G1, G2 |
| SC12 | A1, C1, K1, F1, T1, N5 |
| SC13 | A2 |
| SC14 | R6 |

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

What changed from 568da8bb. It comes from the lead's ruling on the `expect` gap and from seceng-212-read.md @ 4163c019. Each change has already been made in its own section above; this is only the list.

1. **MF1 — the policy.** `USING` checks the manager only; `WITH CHECK` keeps the system and custodial filter. Every lock and UPDATE checks its row count. M1 covers the whole subtree (§2, §3).
2. **MF4 — the order.** The manager check, then isolation, the counter, the account, the target, the subtree and the checks. The plan reads the account and the target in `p_entity` before any check that reads the target (§2, §4).
3. **MF3 — isolation.** Outside read committed the definer raises 40001, which answers `busy`, and R5 tests it (§2 step 2).
4. **MF2 — the parent lock.** F2 starts from 0054's body and keeps the system-and-root refusal (§5).
5. **`move_too_large`.** A move of more than 500 accounts, the moved one included, is refused before any numbering, both in the plan and in the step 6 walk, which stops at the 501st row. `expect` takes 1 to 500 items of 1 to 20 characters (§2, §4, §6, L1).
6. **The rest.**
   - `moved_account_id` is added to `account.renumbered` (§8).
   - A 23505 on the number key gives `preview_stale` (§2, §6).
   - The `account` rate bucket.
   - SC8's catalog pins.
   - The SC-to-test table (§10).
   - SECURITY per seceng's §6, at the build sha.

## Addendum 2

What changed from 1e5c4968, as the lead approved: ux's two asks, qa's two gaps, and seceng's SC13 and SC14 (seceng-212-read.md @ c801510a). Each is folded into its section; this is the list.

1. `moveTargets` returns the left-out places, each with a reason key (§6).
2. The preview refuses `duplicate`, and Save keeps its 23505 (§6, D1). Corrected after the freeze, by the lead's leave: the check lives in the preview read, run as `poly_app`, and not in the plan, because `poly_journal` cannot read `name` (seceng-212-read.md §7 F-A @ 7af9370c). A2's audit case runs through G1's planted writer (F-B).
3. P2 and P4 use M4's text. P7 has its own text and is a backstop that answers 500 (§5).
4. The guard's UPDATE branch returns at once when none of the three values changes (§5, G3).
5. SC13: the audit's renumbered branch raises unless `app.moved_account` is an ancestor (§8, A2).
6. SC14: the step 6 count compares an unlocked read with the locked one (§2, R6).

The ruling is frozen at this commit.

**Correction after the freeze (the lead's).** The 422 cap code is `move_too_large`, matching `copy_too_large`; `too_many` is already the rate limit's 429. ChartRow gains `systemKey` (§6).

**Correction (SC13, the lead's and seceng's leave).** The ancestor check moves from the audit, whose role cannot read `ledger_account`, to `30_shape`'s UPDATE branch (§5, §8, A2). §2a lists every step's role and grant.
