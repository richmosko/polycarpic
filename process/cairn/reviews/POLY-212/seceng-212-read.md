# POLY-212: seceng's read of the ruling

seceng-212. Read against ruling.md @ 568da8bb and the tree at bf658fe4 (migrations 0034, 0036, 0040, 0042, 0044, 0050, 0052, 0054, 0059; `chart.ts`; `packages/db/src/context.ts`; gate-check). Nothing was run. Verdict: **the ruling holds once MF1–MF4 are folded in.** None of them needs a risk accepted.

## 1. Must-fix

**MF1. The update policy hides the rows the move must lock and write (§2 Grants, steps 4, 5 and 8).**
The policy's `USING` holds `system_key IS NULL AND custodial_account_id IS NULL`. In PostgreSQL, `SELECT … FOR UPDATE / FOR NO KEY UPDATE` and `UPDATE` apply the UPDATE policy's `USING` to each row, and a row it rejects is **skipped silently**, not refused. Two effects:
- Step 4 locks the target through that policy. Almost every real target is a system row: a group root N000, a nature parent, Credit cards. The lock returns zero rows and the move answers `not_found`. `lockParent` works for an add only because `poly_app`'s policy (`M/0034…:27`) has no system filter.
- Step 5 and step 8 skip any row the `USING` rejects. A descendant skipped there keeps its old number and nature. It is never written, so the guard never sees it. The result is a child whose number no longer sits under its parent's and whose nature class differs from its branch: T-113's harm (Allocation misreads), with no error.

Fix: `USING (app.has_role(entity_id, 'manager'))`; `WITH CHECK (system_key IS NULL AND custodial_account_id IS NULL AND app.has_role(entity_id, 'manager'))`. A write to a system or custodial row then fails 42501 instead of being skipped. Also, after every UPDATE in step 8, `GET DIAGNOSTICS` must read exactly 1, or the definer raises (as `remove_ledger_account` reads its count, `M/0052…:418`). Each lock in steps 2, 4 and 5 checks its count the same way.

**MF2. F2 replaces the wrong body of the parent lock (§5).**
The ruling cites 0036's body. The latest one is 0054's (`M/0054…:70–88`). It refuses three cases for every role: a custodial or nature-classed row, a tagged row, and a system row or a root. "Tests `OLD.custodial_account_id IS NOT NULL` only" drops the system-and-root refusal. A system account's parent would then be guarded only by `30_shape`, whose UPDATE branch rests on `current_user`.
Fix: start from 0054's body. Drop the `nature_class` part of the first branch and the whole `tax_tag` branch. Keep the custodial branch, testing `custodial_account_id` only, and keep the system-and-root branch with its text unchanged.

**MF3. The subtree is complete only under READ COMMITTED (step 5, "no retry").**
`withSession` accepts `isolation: 'repeatable read'` (`context.ts:207`). Under that level, every level read uses the transaction's snapshot. Here is the failure:
1. An add commits a child under descendant D after the snapshot.
2. The add held D only with NO KEY UPDATE and did not modify it, so the move's FOR UPDATE on D raises no serialization error.
3. The child is missed. It is left with the old prefix and the old nature, as in MF1.

Fix: the definer refuses unless `current_setting('transaction_isolation') = 'read committed'`. 0044 l.228 already checks the isolation level, the other way round for export. The refusal answers `busy`, or else a 500 that the gate test pins.

**MF4. The lock order in step 3 is not what the ruling says.**
- The move locks the account (step 2) and then the counter (step 3).
- A posting locks the counter when its entry is inserted, then takes KEY SHARE on the account through the line's foreign key. KEY SHARE conflicts with FOR UPDATE.
- So the two orders are inverted, and any posting to the account being moved can deadlock. An import batch is then lost as `busy`.
- Two crossing moves deadlock the same way: each holds its own account and waits for the counter, and then for the other's target.

Fix: take the counter first, right after the manager check, and the account second. The counter is the chart's lock: moves, postings, inactive edits and contra edits then all queue on it. One inversion remains, a move against a contra or inactive edit of a descendant (row first, then counter). It is rare, it rolls back whole, and R4 already covers it.

## 2. Checked against the tree

- **Raw paths.** `poly_app`'s UPDATE stays `{name, inactive_at, contra}` (`M/0034:20`, `0050:138`, `0052:9`, `0059:15`). `poly_worker` holds none. After 0061, `poly_journal` is the only other role with UPDATE, through one definer. `poly_journal` cannot log in.
- **Custodial and system rows.** A custodial row's parent is always a system row, and no row may sit under a custodial one. So a moved subtree holds neither, as long as the seed and the map write custodial rows only in those shapes. Defence in depth: step 6 refuses `not_editable` if any locked subtree row has either column set (SC2). With MF1 and MF2, every role is refused at three layers: grants or policy, `30_shape`, and `40_parent_lock`.
- **What `poly_journal`'s new rights open.** It gains UPDATE of three columns, SELECT (number), and, after MF1, the right to row-lock any row of an entity the caller manages.
  - No `poly_journal` function today holds an `UPDATE … ledger_account`.
  - No function in 0034–0060 uses dynamic `EXECUTE format`.
  - The triggers it owns (45, 46, postable, chain, stamp, check_import, seed) assign none of the three columns.
  - A text pin cannot see a dynamic statement. So the catalog pin also refuses any `poly_journal` function body holding a dynamic `EXECUTE` (SC8).
- **The guard's dependence on `current_user`.** It is sound only while:
  - every `poly_journal` function that issues `UPDATE ledger_account` is the mover (SC8);
  - no login role is a member of `poly_journal` (SC8);
  - no BEFORE UPDATE trigger on `ledger_account` assigns `NEW.parent_id`, `number` or `nature_class`. An `UPDATE OF` trigger fires only on the statement's target list, so such an assignment would pass `30_shape` and `50_audit` unseen (SC8).
- **Tenancy.**
  - `ledger_account_parent_fk` is `(entity_id, parent_id)` (`M/0033:85`), so a subtree never crosses entities.
  - The risk is the plan run as `poly_journal`: its SELECT policy is `USING (true)` across all entities (`M/0040:47`). Every read in the plan and in the definer must carry `entity_id = p_entity`.
  - That is proved only by a caller who manages both entities. RLS hides the foreign target from anyone else, so a single-entity test passes with the filter removed (SC3).
- **Tax tags and contra after a move.** M5 and M6 keep a category inside its own group. The guard re-runs R3 and R4 on every written row. A move changes no tag and no contra flag. R7 holds by M7 and the guard. A contra account moving under a plain parent is allowed, as an add is. Postability does not change, because it reads tag, system key, link and inactive, and a move changes none of them.
- **Posted lines and the chain.** No line, entry, counter or chain row is written. The counter is only locked. C1 covers it.

## 3. The audit rows

`account.moved` plus one `account.renumbered` per descendant, each with from/to number and nature, and the actor from `audit_event`. That is enough to rebuild the old tree (only the moved row's parent changes) and the old Allocation: lines × `from_nature` per account. Two gaps:
- `account.renumbered` does not name the move it belongs to. Add `moved_account_id` (the moved account's id) so the 1 + *n* rows group without reading transaction times (SC9).
- The payloads must carry no name. As ruled they carry none, and A1 pins the exact key sets.

## 4. The preview

- **What it shows, and to whom.** Numbers, names, the nature notice and `expect`, all for the path's entity, to a manager only. A manager already reads all of this from the chart, so nothing new is disclosed.
- **The one 404.** The set must include a locked seat and an unseen target in an entity the caller also manages (SC3, SC4). Order inside the plan: the manager check, then the account in `p_entity`, then the target in `p_entity`, and only then any check that reads the target. Otherwise a 422 `wrong_class` or `bad_tag` reports facts about another entity's account.
- **The rate limit.** The preview and the move both draw on the `account` bucket (60 / 180 per minute), so the preview is not on the read bucket.
  - A plan over a whole subtree costs O(subtree × entity rows) for the `P-NNN` scans. The database is shared by every tenant on one VPS.
  - A move covering more than 500 accounts, the moved one included, is refused `too_many` (422) by the plan before it numbers anything, so the preview and the move refuse alike, and `expect` is capped at 500 items. The definer's step 5 walk also stops once it has locked 501 rows and refuses `too_many` then, so a huge subtree is never fully locked before the refusal (SC10).
  - `expect` items are capped at 20 characters, the number column's width (SC10).

## 5. Conditions

Each is a test, red on the named plant and green beside its passing case. ✱ = not in §10.

| # | Condition | Test | Plant that turns it red |
|---|---|---|---|
| SC1 ✱ | A move under a system target (group root, nature parent, Credit cards) succeeds. A write to a system row raises and is never skipped. Every UPDATE and lock count is checked. | N1 under a group root and a nature parent. Planted: a descendant hidden from the update policy (test policy) → the move raises, nothing changed. | The ruling's `USING` with the system filter → N1 not_found; remove the `ROW_COUNT` check → the hidden descendant keeps its old number, test red |
| SC2 ✱ | Step 6 refuses `not_editable` when any subtree row has a system key or custodial link. | A superuser-planted system row under a hand-added account; move the ancestor. | Drop the subtree check → the move proceeds to the policy's 42501 instead of `not_editable` |
| SC3 ✱ | Every read in the plan and the definer carries `entity_id = p_entity`. | R1 cross-entity cases with a caller who **manages both** entities: another entity's account, and another entity's target. One byte-equal 404 for the preview and the move. | Drop the entity filter on the target read → 422 or 200 instead of 404 |
| SC4 | The one 404 covers a viewer, a non-member, a locked seat ✱, a malformed id, another entity's account and another entity's target. Checks run in the order of §4. | R1 | Swap the target-in-entity check after M5 → foreign target answers `wrong_class` |
| SC5 ✱ | The parent lock keeps 0054's system-and-root branch. Only the nature and tag parts are removed. | Inside a rolled-back transaction, the superuser disables `30_shape` and then moves (a) a system row, (b) a root, (c) a custodial row → each gets 40's own text. A tagged and a nature-classed hand-added row pass. | Replace 40 with "custodial only" (F2 as written) → (a) and (b) commit |
| SC6 ✱ | The definer refuses outside READ COMMITTED. | Call within `withSession({isolation:'repeatable read'})` → refused, nothing written. R3 run once under RR. | Drop the isolation check → R3 under RR leaves a child with the old prefix |
| SC7 | The counter is the first lock taken (MF4). The losers are clean. | R4 move against a posting to the moved account, both orders: no 40P01 in either. Crossing moves: one `cycle`, no `busy`. | Swap steps 2 and 3 back → 40P01 in R4 |
| SC8 | Catalog: only `move_ledger_account` holds `UPDATE … ledger_account` (case-insensitive, `ONLY` and `public.` optional) among `poly_journal` functions; no `poly_journal` function holds a dynamic `EXECUTE` ✱; no login role is a member of `poly_journal` ✱; no BEFORE UPDATE trigger function on `ledger_account` assigns `NEW.parent_id`, `NEW.number` or `NEW.nature_class` ✱. Policy, grants, owner, `search_path`, EXECUTE as in §10. | Catalog | Add a test-only `poly_journal` function with the UPDATE, then one with a dynamic `EXECUTE` → each red |
| SC9 ✱ | `account.renumbered` carries `moved_account_id`. The exact key sets hold no `name`. | A1 | Drop the key → red; add `name` → red |
| SC10 ✱ | A move of 500 accounts (the moved one included) passes; 501 gets `too_many` at preview and at move, before numbering. The step 5 walk stops at 501 locked rows. An `expect` of 501 items, or with an item over 20 characters, is `invalid`. | R1 extended, at 500 and 501 | Cap at `> 501` → the 501-row preview answers 200; remove the walk's stop → the 501st row is locked before the refusal (read `pg_locks` in the test) |
| SC11 | The guard's UPDATE branch: 42501 for any role but `poly_journal`; each check's own text through the planted writer. The planted writer is dropped in `finally`, and SC8 runs in a separate file so a leaked copy reddens it. | R2, G1, G2 | As §10 |
| SC12 | Effects: audit rows, `write_seq`, chain unchanged, copy parity, add `too_deep`, and the hints. A 23505 on the number key answers `preview_stale` (409), not 500 ✱. | A1, C1, K1, F1, T1; N3 with a planted number clash | Map the number key's 23505 to nothing → 500 |
| SC13 ✱ | `moved_account_id` comes from `app.moved_account`, a transaction-local setting the definer writes before step 9. Any session can set that name, so only the definer's own write may reach the audit row. In the `account.renumbered` branch, the audit raises when the setting is empty or is not an ancestor of `NEW.id` in `NEW.entity_id`. That branch is the only reader of the setting. | A1 extended: the caller first sets `app.moved_account` to another entity's account id, then moves; each renumbered row carries the moved account's id. A direct read: the setting is empty after the definer's transaction. | Drop the definer's `set_config` → the rows carry the value the caller planted (or, with the ancestor check, the move raises) |
| SC14 ✱ | Step 6's count check catches a row hidden from the lock. The level's children are read once without a lock, under the SELECT policy, and their count is compared with the `FOR UPDATE` result. R6's test policy is a restrictive `FOR UPDATE` policy on `poly_journal`, so the SELECT policy still sees the hidden row. | R6 | Compare the locked rows with themselves → the hidden child keeps its old number |

§10 is otherwise sufficient. Missing from it: SC1's silent-skip case, SC2, SC3's dual manager, SC4's locked seat, SC5, SC6, SC7's "no 40P01" form, SC8's three extra pins, SC9, SC10 and SC12's number clash.

## 6. SECURITY changes

At the build review, on the build sha, in one commit on this branch. The doc states only what is true, so not before the build lands.
- **T-113.** Replace "a tagged or custodial account moved under another parent" with "a system or custodial account moved; an account moved out of its class or its tax group; a moved subtree left with numbers or nature classes that do not match its place".
- **C-95.** The parent-lock bullet becomes "Parent lock and Move":
  - no login role updates `parent_id`, `number` or `nature_class`;
  - the one path is `app.move_ledger_account`, run by a manager. Its locks, checks, plan and `expect` binding; the isolation rule; the policy's `USING` and `WITH CHECK`;
  - the parent lock refuses custodial, system and root rows for every role;
  - `30_shape`'s UPDATE branch;
  - the audit events.
  Lives at gains 0061. Tested by gains the new files.
- **§4.2.** The Edit-the-chart row gains "move an account (with a preview)".
- **No Open Risk.** Nothing here asks the Principal to accept a risk.

## 7. On the frozen ruling (58b9e544)

MF1–MF4 and SC1–SC14 are met. Two findings on the Addendum 2 items:

- **F-A (blocking). The plan's name check runs as `poly_journal`, which cannot read `name`.**
  - `poly_journal` holds SELECT on ledger_account columns only as granted in 0036, 0040, 0050, 0052, 0053 and 0059. None of those grants is `name`.
  - So §4 item 6, run inside the definer, fails with 42501, and the route answers `not_found` for every move.
  - The build must not mend this by granting `SELECT (name)` to `poly_journal`. Its SELECT policy is `USING (true)` across all entities, and no definer of it needs another tenant's names.
  - Fix: the name check runs only in the preview, as `poly_app` under RLS, either in `moveAccountPreview` or in the plan behind a check that `poly_app` is the caller. The move keeps the 23505 on `ledger_account_sibling_name_key` → `duplicate`.
  - Catalog pin: `poly_journal` holds no SELECT on `name`.
- **F-B (test). A2's second case cannot reach SC13's text as written.** A superuser renumber meets `30_shape`'s 42501 before the AFTER audit trigger runs. Run that case through G1's planted `poly_journal` writer, without `set_config`.

## 8. Build read: 0061 and the move code at 735f06f1 (tests at b7d75ffa)

Read, not run. **No must-fix.** Every item below was checked against the frozen ruling and its corrections.

- **Grants and policy.** `poly_journal` gains exactly `SELECT (number)` and `UPDATE (parent_id, number, nature_class)`. The policy's `USING` names the manager only; `WITH CHECK` carries the system and custodial filter (MF1). `poly_app` gains nothing. CREATE on `app` is granted to `poly_journal` and `poly_govern` for the migration and revoked at its end.
- **The definer.** The steps run in MF4's order: the manager, isolation (40001), the counter, the account, the target, and the subtree. Every lock and UPDATE checks its row count. The step 6 walk compares an unlocked count with a locked one (SC14) and refuses `move_too_large` before it locks a level that would pass 500 (SC10). The plan's row count must equal the locked total. `expect` is compared whole, and a NULL or empty one is stale. The setting is written before step 9 and cleared after it. EXECUTE is held by `poly_app` alone. `definers.json` and both gate-check lists are updated.
- **The plan.** It is an invoker, and every read names `p_entity`. Its order is the manager, the account, the target, the count, and then M1–M7, so no fact about a target is reported before the target is found in `p_entity` (SC3, SC4). M1 covers the whole subtree (SC2). It reads no `name`.
- **The guard.** A no-op returns first. Otherwise only `poly_journal` passes (42501). The SC13 walk runs under `NEW.entity_id`. The branch refuses a system or custodial row, a cycle, R1–R8, P2 and P4 (with M4's text) and P7 (a backstop). It reads parents with `entity_id = NEW.entity_id`.
- **The parent lock.** It matches MF2 exactly: custodial, then system or root, each with its text unchanged.
- **The audit.** `account.moved` and `account.renumbered` carry no name. `renumbered` raises when the setting is empty or not a uuid. The trigger's WHEN and its OF list both name all six columns.
- **Routes.** Both routes use the `account` bucket, after the body is parsed, as the existing account PATCH does. A malformed id answers `not_found`. 42501 answers 404 through `guarded`. Refusals map by message ending, and P7's text, SC13's text and "parent is not visible" stay unmapped (500), as ruled. The success log carries `entity_id`, `outcome` and a count, never a name. The preview's name check runs as `poly_app` under RLS (F-A).
- **Tests.** Each of SC1–SC14 is cited by a file in `tests/db/account-move*` or `system-parent-lock`. A test's red on its plant is evidence qa gives at the green gate, and I check it there.

Note (no change asked). The SC13 walk starts at the row itself, as SC13 asked. So a renumber-only write whose setting holds its own id would pass. Only `poly_journal` code can make that write, and SC8 pins the mover as the one function that writes `ledger_account`.

## 9. Verdict at d400c776

**Pass.** Since 735f06f1 nothing has changed in the database or the server: `packages/` gains only `move-targets.test.ts`, and the migration and routes are as read in §8.
- **P13 and P17** now have their direct tests, each red on its plant (qa-plants.md @ d400c776). The 501-account case checks that the error came from the mover, not the plan. A renumber after a move, in the same transaction, gets SC13's text.
- **The web delta** (the dialog, the picker, `moveTargets`, the stored key from `listOf`):
  - There is no `{@html}`, `innerHTML` or storage sink. Names, paths and reasons render as text, and the hostile-name e2e test is red on its `{@html}` plant (P24).
  - `storedKey` and `systemKeys` feed only the picker's hints and words; the preview and the mover decide.
  - Save sends the preview's own `expect` for the place chosen. A newer choice discards an older preview (a sequence number), and Save is off while a read or a save is in flight. `preview_stale` reads the preview again and never saves by itself.
  - A second Save sent at once gets `same_parent`, which writes nothing.

## 10. pgTAP T-L5 (12_sign_in_controls.sql) after 0061

The guard's purpose holds: no role can change a clock. 0061 keeps `set_config`. `app.moved_account` marks which move wrote a row, lasts one transaction, and nothing reads it as a time.
- **Test 48 (set_config).** One exception: `app.move_ledger_account(uuid,uuid,uuid,text[])`. Every `set_config` call in it is the literal `set_config('app.moved_account', …, true)`: the number of `set_config` matches equals the number of matches of `set_config\s*\(\s*'app\.moved_account'\s*,[^,]+,\s*true\s*\)`. Plants that turn it red: rename one call to `'app.actor'`; change `true` to `false`; add a `set_config` to any other function.
- **Test 44 (settings read).** Exactly three (signature, name) pairs, written in the same form as `begin_export`'s: (`app.ledger_account_shape()`, `app.moved_account`), (`app.audit_account_change()`, `app.moved_account`), (`app.move_ledger_account(uuid,uuid,uuid,text[])`, `transaction_isolation`). Plant: make the shape guard read `'app.other'` → red.
- **Other new pins.** `poly_journal` `SELECT (number)` is 0061's grant (§2a), and `poly_journal` still holds no SELECT of `name`. `poly_app` EXECUTE on `move_ledger_account` (definer) and on `ledger_account_move_plan` (invoker, with a manager check, under RLS) is intended (§2, §4).
