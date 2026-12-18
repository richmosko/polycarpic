# POLY-253 seam pins (qa-engineer, POLY-253d)

The names the build is written to and the tests read. Words on screen are DESIGN 0.64.0 § 5.19 and `styled-screens/connections.html` at cfc31185e, word for word. A name that cannot be built goes to the lead, who picks once.

## 1. Provider seam (`packages/import`)

- `adapter.ts`: `export type ProviderAccountType = 'checking' | 'savings' | 'brokerage' | 'crypto_wallet' | 'credit_card'` (the custodial list less `tax_authority`). `ProviderAccountInfo` gains `accountType?: ProviderAccountType` and `institutionName?: string`. Both are untrusted provider text.
- `adapters.ts`: `LinkableProvider` gains `historyDays: number | null` (whole days the provider shares; null = declares none). `export function providerHistoryDays(provider: string): number | null` (null for an id outside the registry). Every persona declares **730**; `fake` declares **null** (the "no declared depth" case the browser tests use). Persona accounts send `accountType` from their `kind` (`card` → `credit_card`) and no `institutionName`; `fake` sends neither.
- `link.ts`: `export function providerAccountLabels(info: ProviderAccountInfo): { accountType: ProviderAccountType | null; institutionName: string | null }`. A type outside the five → null (never guessed, never mapped by likeness). An institution is NFC, has every character `createCustodialBody`'s `custodialText` refuses removed, is trimmed, cut to 80 code points; empty → null. The stored value always passes `custodialText`. `linkFake` stores both through this function only.
- `MappedAccount` (link.ts) gains `accountType: ProviderAccountType | null`, `institutionName: string | null`, `historyFrom: string | null` (see § 3). `LinkResult.connection` gains `historyDays: number | null`.
- Columns (one migration): `public.provider_account.account_type text NULL` with a CHECK on the five; `public.provider_account.institution_name text NULL`; `public.provider_account.first_import_from date NULL`.

## 2. HTTP

- `POST /api/v1/entities/{id}/connections` 201: `connection.historyDays`, and each account carries `accountType`, `institutionName`, `historyFrom`.
- `GET …/connections`: each connection carries `historyDays`; each account `accountType`, `institutionName`, `historyFrom`. `lib/connections/types.ts` checks each by type (`historyDays` number or null).
- No new write route. Create is `POST …/custodial-accounts` `{name, institution, accountType, numberLast4?}`, then `PATCH …/provider-accounts/{pa}` `{custodialAccountId, feedStart}`.
- A refused map logs one line, event **`provider_account.map_refused`**, exactly the keys `ts, level, service, event, outcome, entity_id, refusal` (plus the logger's own `commit` and `req_id` when the process has them); `outcome: 'refused'`; `refusal` is a new schema key, an enum of the codes the PATCH answers with: `not_found, step_up_required, busy, invalid, hand_entry_after, feed_open, feed_overlap, import_posted, future_date, link_unavailable`. No name, mask, date, institution or type.

## 3. First import (worker)

- `packages/import/src/ingest.ts` exports `accountRange(window: Range, firstImportFrom: string | null, historyDays: number | null): Range`. Null `firstImportFrom` → `window`. Otherwise `from = min(window.from, max(firstImportFrom, window.to − historyDays days))` (no cap when `historyDays` is null), `to = window.to`. Never narrower than the 30-day window.
- `app.map_provider_account` sets `first_import_from` to the feed start when it opens a feed. `ingest` reads each tracked account with `accountRange(range, first_import_from, providerHistoryDays(provider))`, writes `import_batch.range_from` as the least `from` read, and sets `first_import_from = NULL` for those accounts in the same transaction that marks the batch `done`. A failed run leaves it set. `import-poll.ts` keeps `lastDays(now, 30)`.
- `historyFrom` in § 2 is `first_import_from`; non-null drives "History is still arriving from <date>."

## 4. The window (New connection step 2 and Change accounts…)

| Thing | Role and accessible name |
|---|---|
| Account card | `group`, name starts with the provider account's name (`aria-labelledby` its name and mask) |
| Choice | `combobox` "Where it goes in <entity>"; options `Not tracked`, `Create new account`, then `<name> ··<last4>`, a fed one ending ` (fed)` |
| Feed start | the date input labelled `Feed start` |
| Earliest available date | `checkbox` "Earliest available date" |
| Feed start note | `button` "About the feed start for this account" |
| Create box | text `New custodial account`; inputs labelled `Name`, `Institution`, `Last 4`; `combobox` "Account type" with `Choose a type`, `Checking`, `Savings`, `Brokerage`, `Crypto exchange`, `Credit card`; `button` `Edit` / `Done` |
| Per-card refusal | `alert` inside the card, starting `<name> was not linked.` / `<name> wasn't added.` / `<name> was added, but not linked.` |
| Top count | `alert` "`<n> of <m> saved`" |
| Saved card | text `Added and linked. Feed start <Mon D, YYYY>.` or `Linked. Feed start <…>.`; `History is still arriving from <…>.` |
| Missing type | `Choose the account type.` under the field |
| Toast | `<provider> connected: <n> accounts tracked, <k> added to Custodial Accounts.` |
| Footer | `<t> of <m> tracked · <k> new`; after a partial save `<t> of <m> tracked · <r> still to save` |

Checkbox default, per card that opens a feed, the first rule that applies: `feedStartMin(target)` null (a created account, or an existing one with nothing by hand and no ended feed) and `historyDays` not null → checked, the date disabled and showing today − historyDays. `feedStartMin` not null → unchecked and disabled, date = `feedStartMin`. `historyDays` null → unchecked and disabled, date = today − 30 days, editable. Save sends the shown date as `feedStart`.
