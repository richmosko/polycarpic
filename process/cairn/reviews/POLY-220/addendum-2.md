# POLY-220 ruling, Addendum 2: the map's place, gate-check, the openapi query flag, and backend's calls (architect)

Against the frozen ruling @ `130e9662` and Addendum 1 @ `b5800c84`. Raised by backend-220. Recipients: backend-220, qa-220, frontend-220, seceng-220, team-lead. §1–§3 were first pushed @ `06bbcc0e`; §4–§6 complete the addendum in this one file.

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

## 4. The openapi generator's query flag

**Ruled: fix the generator.** `before` is not made required. In `apps/web/scripts/openapi.ts` (`:26–29`), a query parameter's `required` is `!schema.isOptional()`, not the constant `true`. This is backend's edit; the path is added to backend's list under this addendum. `openapi.json` is regenerated.

**Test (qa, in `apps/web/src/lib/api/openapi-contract.test.ts`):**
- `GET …/held`: `before` has `required: false`.
- `GET …/feed-start`: `date` has `required: true`.
- Every query parameter that already existed keeps `required: true`.
- **Red on the fault:** the constant.

## 5. `log.schema.json`

**Confirmed: no change.** `event` is a pattern, not a list (`log.schema.json:13`). The keys the ruling allows, `outcome` and `entity_id`, are already declared (`:32` and its `entity_id` entry). So ruling §5's sentence "gains the event" and §7's row are void for this file, and it leaves backend's path list.

Seceng's SC10 (`{outcome, entity_id}` only; no date and no cursor) is held by the log-capture tests, not by the schema.

## 6. backend's six calls

| # | Call | Ruling |
|---|---|---|
| 1 (S) | `map_provider_account` and `move_feed_start` in `def137`, not in `definers` | **Accepted.** This is §2 above. |
| 2 (S) | `end_connection_feeds` ends only the accounts the unlinking connection fed | **Accepted, in this exact form.** It considers only the custodial accounts C that have a provider account on this connection mapped to C. Of those, it ends each C that has an open range and no provider account mapped on a `linked` connection once this row's state is `unlinking`. Any other account's open range is untouched by this unlink, even one with no linked provider account (a backfilled case): its end waits for a manager's unmap. |
| 3 (S) | A move to the current start is a no-op | **Accepted.** Step-up, role, seat, lock and the reason check (B5) run first, as for any move. A start equal to the open version's `starts_on` then returns that date and writes no version and no `audit_event`. The route answers 200 `{feedStart}`. |
| 4 | `import_posted` names the **latest** import or adjustment in `[S, S′)` | **Not accepted: it names the earliest.** The page's sentence, "Choose Mar 6, 2025 or earlier" (`#move-refused-posted`, `#move-later-blocked`), is the highest new start that passes, which is the earliest blocking line's date. `hand_entry_after` names the **latest** live `manual` or `opening` line on or after S′, because the new start must come after it. Both texts' `%` date take these values. |
| 5 | The held cursor is `<date>_<rawId>` | **Accepted.** Order `posted_date DESC, id DESC`. The cursor is that row's `YYYY-MM-DD_<uuid>`, matched whole by `^\d{4}-\d{2}-\d{2}_[0-9a-f-]{36}$`; any other value is 400 `invalid`. It is opaque to the page and appears in no log line (SC10). |
| 6 (S) | `custodial.staged` excludes held rows | **Accepted.** `staged` is the rows that can still post (POLY-216's `#adjust-pending`). PC8's visibility is held by `held.count`, the held list and For review's held rows. **Test:** for one account, `staged.count + held.count` equals its unposted rows on mapped provider accounts, and a row moved into the range by a move earlier leaves `held` and joins `staged`. |

## Pins this moves (§4–§6)

- `openapi.json`: the `before` flag.
- `openapi-contract.test.ts`: the three assertions in §4.
- The `prosrc` pin for `move_feed_start`: its no-op branch and the earliest-date read.
- The feed-move tests: the `import_posted` and `hand_entry_after` dates, and the no-op case with no version and no audit.

No count changes.

**Seceng's word on the S rows:** rows 1, 3 and 6 are agreed, and row 2 is agreed with one condition. Rows 4 and 5 are not security calls.

- **Row 2's condition: a sixth backfill postcondition** (it amends ruling §3.7). Count 6 must be 0: open ranges with no provider account mapped on a `linked` connection. Such a range could never be ended by an unmap. The backfill already ends those ranges, so this count pins that it does. qa plants one, and the migration refuses with check 6.
- **Row 3's test:** a no-op move with a stale stamp still answers 42501 `step_up_required`.
- **Row 6's test:** the `staged + held` test as written above.

## 7. The backfill against legitimate states (amends ruling §3.7; seceng agreed)

A migration that refuses fails the deploy. Each state an entity can legitimately hold today therefore backfills as follows, and check 6 passes on each. qa plants every shape in the seeded backfill world.

| State at 0055 | Backfill outcome | Check 6 |
|---|---|---|
| (a) Mapped on a connection the provider revoked, or that needs re-auth (`state = 'linked'`, `link_health` not `ok`) | **open**, from the computed start. A revoke ends no feed (E2); the account takes no hand line from its start until a manager unmaps, which fails closed | passes |
| (b) Mapped, `tracked = false` | **open**. `tracked` is not read; the account stays locked from its start until an unmap | passes |
| (c) Mapped on a connection mid-unlink (`unlinking`) or `unlinked`, with no other provider account mapped on a linked connection | **ended**, by E1's formula | passes |
| (d) Mapped on a `linked` connection, with no raw row, no live import and no live adjustment | **open**, `backfilled`, from the UTC date of that connection's `provider_connection.created_at`. **This replaces "S NULL: no range" for this case only.** It is sound because no hand line can exist on such an account before 0055: 0053 refused `manual`, and an opening and an adjustment each needed a raw row (F1, F2). History dated earlier that the bank sends later is held (V1), and a move earlier fixes it, since nothing blocks it | passes |

With two mapped provider accounts in case (d), the earliest `created_at` gives the date.

**The rest of the rules:**
- **Grant:** `poly_journal`'s column grant on `provider_connection` becomes `SELECT (id, entity_id, state, created_at)`.
- **Check 3, extended (seceng's condition 1).** It also counts live `manual` or `opening` lines on the locked account of a case-(d) account, whatever their date.
- **Check 6** runs over these ranges as over every other.

**Tests (qa):**
1. Seed case (d) plus a live opening on its locked account → the migration refuses with `POLY-220: backfill check 3 failed`.
2. The seeded world gains a case-(d) account: an open range from `created_at`'s date. A raw row inserted after the migration and dated before that start is held, in `held.count` and on For review.
3. Cases (a), (b) and (c) are planted as above, each with the outcome in the table, and the migration finishes.

**The Principal's staging read:** the lead asks for it before merge. It counts the entities in each of (a) to (d), and the case-(d) accounts with any live hand line, which is expected to be 0.
