---
kind: conditions
issue: POLY-210
author: seceng
read-at: feature/poly-210-manual-accounts-anywhere @ fe5907d7
---

# POLY-210 security conditions

Numbered K1–K12. Each says what must hold, the attacker's reach if it does not, and the test that shows it red. Every refusal test asserts SQLSTATE **and** message text; every guard has a passing case beside it. A security test is shown red on the fault it guards (remove or invert the guard, watch it fail for its own assertion) before it counts.

**Who the attacker is.** (a) A viewer or non-member reaching a manager's write. (b) A manager of entity A reaching entity B. (c) A manager of their own entity making books that lie: a balance split away from what the system reads, a posting on an account the product promised takes none, an account vanishing without trace. (d) Any future inserter (the POLY-211 manual-entry route, a worker, a migration) that skips the app's checks. (c) and (d) are why the rules sit in the database, for every inserter, not in `packages/ledger` alone.

## K1. The insert guard: integrity for every inserter, shapes kept only where they protect something

The three-shape allowlist goes. What replaces it (one trigger, `SECURITY INVOKER` as today, the catalog pin `prosecdef = false` kept) refuses, **for every inserter** unless marked `poly_app`:

1. `poly_app`: no root (`parent_id` null) and no `system_key` (grant already; keep the trigger check). Parent not visible to the inserter: `poly_app` refused with the row-policy text (42501), unchanged.
2. Class equals the class of the root the row sits under (assets→asset, liabilities→liability, equity→equity, income→income, the three expense groups and `legacy_expenses`' root→expense). Normal side follows class: asset and expense debit, the rest credit. 23514.
3. Under a category group (the root's `system_key` in `income`, `investment_expense`, `deductible_expense`, `living_expense`): a `tax_tag` is **required**, and it belongs to that group (today's check). Outside them: no tag (today's group check already refuses it; keep it as a named test). Under `legacy_expenses`: `poly_app` refused outright (no new legacy rows).
4. Depth ≤ 12, same-entity parent (composite FK), number form CHECK, name text CHECK, currency `USD` — unchanged.
5. No child under an account that has `custodial_account_id` set (K5), and no child under a system account the system posts to by key: `suspense`, `cash_in_transit`, `opening_balance_equity`, `st_gain`, `lt_gain`. 23514. The cards parent (`credit_cards`) admits both a custodial card's liability (K4) and a plain, non-custodial liability (Principal's decision). Under it the following still hold: no child under a card's custodial ledger account (K5, every inserter); the non-custodial child follows K1.2 (liability, credit) and carries no `custodial_account_id`, no nature class and no tag; it is postable by K2 and nothing more (it is never a locked leg: `lockedLegAccounts`, the card-count check in `check_import_entry` and the one-liability index all read by `custodial_account_id`, so a plain child cannot be chosen as or displace a card's bank line); tenancy as K7. Its number comes from the same server allocation as the custodial children under the parent's row lock, and the unique number index refuses a clash.
6. Nature (Principal Q5): a row with `nature_class` and no custodial sits **directly or transitively under the nature parent of that class**, and every descendant of a nature-classed account carries the same class. No nature class anywhere else (asset-only CHECK stays). 23514.
7. The number for `poly_app` is the server's form under the parent (today's `P-NNN` or the 50-step / +1..+49 rule, whichever the ruling keeps). A client-chosen number outside it is refused.

**Reach if missing.** 2: a "liability" under assets with debit side flips signs in net worth (POLY-63). 3: an untagged account under a group is invisible to tax (POLY-66) and is my POLY-65 condition. 5–6: a balance read by `system_key` or by custodial is split, so reconciliation and Allocation disagree with the ledger.

**Test.** One refusal per item as `poly_app`, and items 2, 3, 5, 6 also as `poly_journal` (the seed role) to prove "every inserter". Passing cases: an asset under 1000, a liability under 2000, equity under 3000, a child of each of those, a category under each group, cash on hand under 1100 with `nature_class='cash'`, and today's custodial sub-accounts.

## K2. The postable rule, one predicate in three places, every inserter

Today `journal_line_12_postable` refuses only `system_key` accounts; `check_import_entry` P1 and `postableAccounts` use a narrower rule. After this loop:

1. `journal_line_12_postable` (every inserter, `ENABLE ALWAYS`, reversals exempt as today) refuses a non-reversal line on: a root; an account with a `system_key` outside the five exempt keys (today); an **untagged, non-system, non-custodial account whose root is a category group or `legacy_expenses`** (my POLY-65 condition); an **inactive** account (K3). Message: `journal line posts to account %, which takes no postings`, 23514, as today.
2. P1 in `check_import_entry` and `postableAccounts` widen to: every non-custodial, non-root account that line 1 admits, except `opening_balance_equity` and `cash_in_transit` (import lines never use them), and a nature-classed account is postable only when hand-added (`system_key` and `custodial_account_id` both null). Hand-added liabilities, equity and nature accounts (K1.6) become postable; a nature parent stays not postable.
3. **Parity test** (qa): over one fixture chart holding every shape, the set `postableAccounts` returns equals the set of accounts on which a single-line-pair imported entry commits, and the set line 1 admits for a non-imported entry differs from it only by the listed exceptions. Drift between app and database is the bug this pins.
4. Migration postcondition: the recursive count of untagged, non-system, non-custodial rows under a category group or `legacy_expenses` (inventory §10.3) is 0 or the migration aborts. It runs as a named role that sees every entity (FORCE RLS: a policy-filtered read returns 0 silently); a planted-row test shows it abort.

**Reach if missing.** POLY-211's route (or any non-app inserter) posts to an untagged expense the tax report never sees, or to an inactive account the product says takes nothing.

**Test.** Line 1: each refused kind as a non-imported entry from `poly_app`, red on message; reversal of an entry onto each kind admitted. Remove the untagged-root branch and the planted untagged-child test must fail on its own assertion.

## K3. Inactive: one column, server-stamped, rules at the database

1. Column `inactive_at timestamptz NULL` (or the ruling's name). `poly_app` gets `UPDATE (inactive_at)` only; the catalog test pins `poly_app`'s UPDATE columns on `ledger_account` to exactly `{name, inactive_at}` and `poly_worker` to none.
2. A BEFORE UPDATE trigger: only null→stamp and stamp→null; a set value is replaced by `statement_timestamp()` (no client back- or forward-dating). Refused (23514) on: a `system_key` account, a custodial sub-account (its life is the custodial's; filed), and a balance-sheet account (asset, liability, equity) whose balance over all its lines is not 0. Income and expense may be made inactive at any balance (Principal Q2). A parent with an active child: the ruling says which; the database holds it.
3. **Race.** The zero-balance read and a concurrent line insert must serialise: `journal_line_12_postable` takes `FOR SHARE` on the account row (or the ruling's equivalent), so a line in flight blocks the update, and an update in flight makes the line see `inactive_at`. The builder checks the definer holds the privilege `FOR SHARE` needs. Test: two sessions, line insert open then inactive update; and the reverse order. Neither ends with an inactive balance-sheet account at a non-zero balance from a non-reversal line.
4. Clearing is a manager's, any time. Reversals of entries on an inactive account are admitted (K2.1), and may leave a balance-sheet account inactive at non-zero; the screen shows it. A replacement (`replaces_entry_id`) is not a reversal and is refused.
5. Audit `account.inactivated` / `account.reactivated` (actor, account id); `write_seq` bumps (the existing `_95_write_seq_upd` statement trigger; test it). Export carries the column (`lists.json`).
6. The app drops inactive accounts from `postableAccounts`, rule offsets and bank-category targets; a draft, rule or map pointing at one answers 422 (G2), never a 500 from the trigger.

**Reach if missing.** A manager hides a loan with a balance and net worth drops; a client stamps a date to fake history; a race leaves money on a hidden account.

## K4. Custodial columns at insert

`poly_app` keeps `INSERT (custodial_account_id, nature_class)`. A row carrying `custodial_account_id` is held to **today's shape (a) exactly**: nature parent of its own class, or the cards parent for a card's one liability, normal side, `P-NNN`, no tag. The composite FK keeps the custodial in the same entity. The custodial create route stays the only app path that sets it (Principal Q8, one creation path).

**Reach if missing.** A manager adds a second "cash" account linked to a custodial, and `lockedLegAccounts`/G5 picks the wrong leg or none. **Test.** Today's refusals for (a) carry over (`chart-custodial-shapes`), restated with SQLSTATE and message.

## K5. A child under a custodial account

Refused for every inserter (K1.5), 23514. **Reach.** A child of "Chase checking" is postable but outside `custodialSummary` and reconciliation: money posted there leaves the bank's book balance while staying in net worth. **Test.** As `poly_app` and as `poly_journal`; passing case: a child under a hand-added asset.

## K6. Remove: a narrow DELETE path

1. `poly_app` gets `DELETE` on `ledger_account` with policy `USING (app.has_role(entity_id, 'manager'))`. `app.refuse_journal_row()` lets the row through for `poly_app` only when it has no `system_key`, no `custodial_account_id`, no child, and no `journal_line`, `draft_line`, `rule`, `provider_category_map` row (and any later table with an FK to it). Otherwise 42501 `journal rows are append-only` stays. The purge branch is unchanged. (A definer function is the alternative; if chosen, it checks `has_role` itself and gives a non-member the same not-found as a missing row.)
2. Every FK onto `ledger_account` is `ON DELETE NO ACTION` today (five, read at fe5907d7). A catalog test pins that every FK referencing `ledger_account` is NO ACTION or RESTRICT, so a later CASCADE cannot turn removal into silent deletion of drafts or rules.
3. A concurrent line insert and delete serialise on the row lock (FK key-share vs delete); the loser gets 23503 on the named constraint and the route answers 409 `in_use`; any other 23503 stays a 500.
4. One row per statement from the route (`WHERE entity_id = $path AND id = $account`); 0 rows answers 404.
5. Audit `account.removed` with account id, parent id, number, class, tag, in the same transaction; `write_seq` bumps (the `_95_write_seq_del` trigger; test it). The chain is untouched: an unused account is in no line. Export fingerprint moves with `write_seq`.

**Reach if missing.** A manager removes an account a rule or draft points at (or with history, if an FK ever cascades); removal leaves no trail; a viewer deletes. **Test.** Each refused kind (system, custodial, parent, each referencing table) with SQLSTATE and message; a passing delete of an unused hand-added account and of an unused category; audit row and `write_seq` asserted; the concurrent pair.

## K7. Tenancy on every new or widened route

Add (any class), remove, make inactive, reactivate, rename (widened): manager or owner only. A viewer, a non-member, an unknown entity, an unknown or other-entity account or parent all answer **404 `not_found`**, never 403, with the same body. The path's entity id is the filter; an account id from another entity is never looked up by id alone. Bodies are zod-strict (unknown keys 400). Rate-limited in the `category` bucket or one of its size. **Test.** The route matrix per verb × {owner, manager, viewer, non-member, other entity's account id}.

## K8. Audit for every hand-made account

`ledger_account_50_audit_category_*` widens from tagged rows to every non-system, non-custodial row: `account.created` and `account.renamed` (or keeps `category.*` for tagged rows and adds `account.*`; the ruling picks one set). Payload: ids, parent, number, class, tag; no free text beyond what `category.created` carries. Seed and migration rows write none (trigger depth 1 and a user, as today).

## K9. Sibling names

Unique among siblings for every non-system, non-custodial account (Principal Q7): the partial index widens. 23505 on that index only maps to 409 `duplicate`; any other 23505 is a 500.

## K10. The nature index

`ledger_account_entity_nature_key` (one non-custodial row per nature class per entity) blocks Q5. It narrows to `system_key IS NOT NULL` rows (the nature parents). Before it narrows, every reader that finds a nature parent by `(entity, nature_class, custodial null)` switches to `system_key`; grep at fe5907d7 finds none in `packages/ledger|posting|import`, re-check at the build sha. `natureTotals` then counts cash on hand in Cash, as the Principal decided.

## K11. What POLY-211 inherits (stated, not built)

The manual-entry route meets K2.1 as it stands. Still open for that loop's conditions: a manual line on a custodial account that has a feed (double counting, Principal Q6's start date), and G-gates without a raw row. Nothing in this loop may make a custodial locked leg postable by a non-imported entry beyond what `journal_line_12_postable` admits today.

## K12. Tests and suite

Every condition above maps to a named test before the build starts (qa's red sha). Tests that pin the three shapes (`chart-custodial-shapes`, `chart-shape`, `chart-postable`) are rewritten, not deleted: each old refusal is kept, moved to a passing case, or listed in the ruling as newly admitted with the reason.
