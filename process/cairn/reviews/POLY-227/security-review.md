# POLY-227 security review (seceng)

Build reviewed: `a8a44f36` (diff `2e3c4a17..a8a44f36`, red tests `c3277eeb`). Files: `packages/ledger/src/dashboard.ts`, `packages/posting/src/recent.ts`.

**Verdict: pass. The seat rule is unchanged. No finding blocks. SECURITY needs no text change.** The plant condition (§4) is open until qa's record lands.

## 1. Every fragment and join stays inside `entityId`

- `NATURE_LISTED` (dashboard.ts:199): `a.entity_id = $entityId`; its custodial join is on `(entity_id, id)`.
- `CARD_LEAVES` (dashboard.ts:204): the root, every recursive step and the leaf test each bind `entity_id = $entityId`.
- `RECENT_COUNTED` (dashboard.ts:214): its own arm binds `a.entity_id = $entityId`, and the other two arms are the bound fragments above. Every id in `counted` is a ledger account of the caller's entity.
- `recentHandEntries` (dashboard.ts:331–339): `LIVE(entityId)` (manual-reads.ts:156) binds `e.entity_id`, and `l` joins on `(entity_id, entry_id)`, so every line belongs to the caller's entity.
- **`LEFT JOIN counted k ON k.id = l.account_id` (dashboard.ts:339) needs no entity predicate of its own.** Both sides are already bound to the entity: `counted` holds only this entity's account ids, and `l` holds only this entity's lines. `journal_line_account_fk` (0033, `(entity_id, account_id) → ledger_account(entity_id, id)`) also makes `l.account_id` an account of `l.entity_id`. A match can only be an account of this entity. Even with a fragment's bound removed, foreign ids in `counted` could never match a line of this entity. The fragment bounds are therefore defence in depth, and the binding bound is `LIVE`.
- `counted_ids` is aggregated only from `k.id`, so it holds ids of this entity's accounts only. RLS on every table still applies under the caller's role; the build adds no definer and no grant.
- Removing the old inner `JOIN ledger_account a` removes no filter, because the composite FK guarantees the account row.

## 2. The `accountGroups` and `liabilityAccounts` refactor returns the same rows

- `accountGroups` (dashboard.ts:248): `a.id IN NATURE_LISTED` re-applies the same three predicates (`nature_class IS NOT NULL`, the custodial join, `account_type <> 'tax_authority'`) to the same row `a`. The outer custodial join is unchanged. The rows are the same.
- `liabilityAccounts` (dashboard.ts:298): the old `FROM t JOIN a … WHERE NOT EXISTS(child)` becomes `a.id IN CARD_LEAVES`, where `CARD_LEAVES` applies the same leaf test to `t.id`. The old join could only add rows if `t` held a duplicate, and a parent tree with one `parent_id` per row has none. The rows and the `owed` sums are the same.

## 3. `countedAccountIds` stays on the server

Its only reader is `recent.ts:83`, where it is the skip list for `paths()`. `RecentRow` (recent.ts) has no field for it, and the mapped row copies named fields only, so the ids never reach the browser. Even if they did, they would be ledger account ids of the entity the caller already reads. The result of the filter is fewer category paths, never more.

## 4. Criterion 2 test (`tests/db/dashboard-recent-hand.test.ts:129–146`): can it fail?

The test is built correctly. X is held by w's members (line 16), so RLS admits X's rows, and only the read's own entity bound keeps them out. X's rows are newer, so a leak would surface at the top. The test checks owner, manager and viewer, includes a control that reads X directly, and covers an outsider who must read `[]`.

**The right plant:** drop `e.entity_id = ${entityId}::uuid` from `LIVE` (manual-reads.ts:157), or bind `LIVE` to no entity in `recentHandEntries`. That is the one place where foreign rows can enter, and X's hand-added card entry (`made.xStoreBuy`) must turn the first test red for that reason: a leak string, or `rows[0]` not being `c2c`.

**A plant that does not count:** dropping the entity bound inside `NATURE_LISTED`, `CARD_LEAVES` or `RECENT_COUNTED` stays green. This is correct behaviour, not a weak test (§1): foreign ids in `counted` cannot match this entity's lines. If qa's record shows only a fragment plant, the test has not been shown to fail.

**Record status:** `process/cairn/reviews/POLY-227/` holds no qa record at the time of this review. It is to be checked against the paragraphs above when it lands, read against a green control run at the same sha.

## Findings

None that block. No change to SECURITY: it states the per-entity read rule generically and does not describe Recent activity's counting rule.
