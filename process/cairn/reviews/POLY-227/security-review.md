# POLY-227 security review (seceng)

Build reviewed: `a8a44f36` (diff `2e3c4a17..a8a44f36`, red tests `c3277eeb`). Files: `packages/ledger/src/dashboard.ts`, `packages/posting/src/recent.ts`.

**Verdict: pass. The seat rule is unchanged. No finding blocks. SECURITY needs no text change.** The plant condition (§4) is open until qa's record lands.

## 1. Every fragment and join stays inside `entityId`

- `NATURE_LISTED` (dashboard.ts:199): `a.entity_id = $entityId`; its custodial join is on `(entity_id, id)`.
- `CARD_LEAVES` (dashboard.ts:204): the root, every recursive step and the leaf test each bind `entity_id = $entityId`.
- `RECENT_COUNTED` (dashboard.ts:214): its own arm binds `a.entity_id = $entityId`, and the other two arms are the bound fragments above. Every id in `counted` is a ledger account of the caller's entity.
- `recentHandEntries` (dashboard.ts:331–339): `LIVE(entityId)` (manual-reads.ts:156) binds `e.entity_id`, and `l` joins on `(entity_id, entry_id)`, so every line belongs to the caller's entity.
- **`LEFT JOIN counted k ON k.id = l.account_id` (dashboard.ts:339) needs no entity predicate of its own.** Both sides are already bound to the entity: `counted` holds only this entity's account ids, and `l` holds only this entity's lines. `journal_line_account_fk` (0033, `(entity_id, account_id) → ledger_account(entity_id, id)`) also makes `l.account_id` an account of `l.entity_id`. A match can only be an account of this entity. The read carries two entity bounds, and each one alone holds the seat rule:
  - Without the `counted` bound, foreign ids in `counted` cannot match a line `LIVE` admits.
  - Without `LIVE`'s bound, another entity's entries are admitted, but none of their lines is on a counted account of this entity, so `HAVING` drops them.

  A leak needs both bounds gone.
- `counted_ids` is aggregated only from `k.id`, so it holds ids of this entity's accounts only. RLS on every table still applies under the caller's role; the build adds no definer and no grant.
- Removing the old inner `JOIN ledger_account a` removes no filter, because the composite FK guarantees the account row.

## 2. The `accountGroups` and `liabilityAccounts` refactor returns the same rows

- `accountGroups` (dashboard.ts:248): `a.id IN NATURE_LISTED` re-applies the same three predicates (`nature_class IS NOT NULL`, the custodial join, `account_type <> 'tax_authority'`) to the same row `a`. The outer custodial join is unchanged. The rows are the same.
- `liabilityAccounts` (dashboard.ts:298): the old `FROM t JOIN a … WHERE NOT EXISTS(child)` becomes `a.id IN CARD_LEAVES`, where `CARD_LEAVES` applies the same leaf test to `t.id`. The old join could only add rows if `t` held a duplicate, and a parent tree with one `parent_id` per row has none. The rows and the `owed` sums are the same.

## 3. `countedAccountIds` stays on the server

Its only reader is `recent.ts:83`, where it is the skip list for `paths()`. `RecentRow` (recent.ts) has no field for it, and the mapped row copies named fields only, so the ids never reach the browser. Even if they did, they would be ledger account ids of the entity the caller already reads. The result of the filter is fewer category paths, never more.

## 4. Criterion 2 test (`tests/db/dashboard-recent-hand.test.ts:129–146`): can it fail?

The test is built correctly. X is held by w's members (line 16), so RLS admits X's rows, and only the read's own entity bound keeps them out. X's rows are newer, so a leak would surface at the top. The test checks owner, manager and viewer, includes a control that reads X directly, and covers an outsider who must read `[]`.

**The right plant drops both bounds:** remove `LIVE`'s `e.entity_id` and make the counted set every account RLS admits. Each bound alone holds the rule (§1), so a single-bound plant stays green by design. That green is not a weak test.

**qa's record** (`planted-fault.md`, build `a8a44f36`):
- The green control ran first: 88/88.
- Plant A (`LIVE` only) stayed green.
- Plant B (counted set only) left the leak test green, and criterion 1 went red.
- Plant C (both bounds) turned the leak test red on the `XOTHER` leak string, so the red comes from the leak, not from setup.

Plant C is acceptable proof that the criterion-2 test can fail. The record also shows each bound holding the rule alone.

A test that fails on one bound alone is not required. It would need another entity's entry carrying a line on one of this entity's accounts. `journal_line`'s composite FKs make that row impossible to write, so the test could not be built.

## Findings

None that block. No change to SECURITY: it states the per-entity read rule generically and does not describe Recent activity's counting rule.
