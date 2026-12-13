# POLY-220 ruling, Addendum 2: where the map is called, and gate-check's lists (architect)

Against the frozen ruling @ `130e9662` and Addendum 1 @ `b5800c84`. Raised by backend-220. Recipients: backend-220, qa-220, seceng-220, team-lead.

## 1. The map lives in `@poly/ledger`, and `@poly/import` does not depend on it

**Ruled:** the route `PATCH …/provider-accounts/{pa}` calls `@poly/ledger`'s `mapProviderAccount` directly. `@poly/import`'s `mapAccount`, its export (`packages/import/src/index.ts`), and its errors `ProviderAccountNotFound` and `MappingTargetNotFound` are deleted. `packages/import/tests/types/seam.ts` drops them. `layers.json` gains **no** `import → ledger` policy, and `@poly/import`'s `allow` stays `["db", "secrets"]`.

**Why.** The map now opens and ends feed ranges, which is a books rule. That makes it Books (layer 3) work, not Sources (layer 4). Ruling §4's sentence, "`@poly/import`'s `mapAccount` calls it", is replaced by this section.

**Route answers:** unchanged from ruling §5. The route maps `LedgerRefused` to the one 404, and the `LedgerInputError` codes of §4 to their statuses.

**The `reservedLiterals` addition** (`layers.json`; backend edits it under this addendum):
- `"map_provider_account": ["packages/ledger/src/feeds.ts"]`
- `"move_feed_start": ["packages/ledger/src/feeds.ts"]`

This pins the one caller of each definer, as `unlink_connection` is pinned to `packages/import/src/unlink.ts`.

## 2. gate-check's lists (corrects ruling §3.9)

`definers` holds definers that no login role may execute. `def137` holds those a login role executes. So:
- **`definers`** gains **3** functions, all `poly_journal` except the third: `app.end_connection_feeds()`, `app.check_import_feed()`, and `app.audit_feed_range()` (`poly_govern`).
- **`def137`** gains **2**, each with owner `poly_journal` and EXECUTE `poly_app`: `app.map_provider_account(uuid,uuid,uuid,date)` and `app.move_feed_start(uuid,uuid,date,text)`.
- **Unchanged:** `definers.json` 137, `app_execute` (map, move, `feed_start_at`), `trig` (the guard), and the overlap check.

## 3. The `poly_govern` grant

Addendum 1 replaced it. `GRANT SELECT (entity_id, id, starts_on) ON custodial_feed_range TO poly_govern` and the policy `custodial_feed_range_govern_select` are **removed** from 0055 before any push. `audit_feed_range` reads `NEW.moved_from`.

## Pins this moves

- `packages/import/tests/types/seam.ts`: `mapAccount` and its two errors leave the seam.
- `layers.json`: 2 `reservedLiterals`; its layers test covers them.
- `tests/db/gate-check.test.ts`: `definers` +3, `def137` +2.
- pgTAP `02`: no `poly_govern` policy on the new table, so a policy list compared whole would catch a leftover.

No count in ruling §3.9 or §9 changes.
