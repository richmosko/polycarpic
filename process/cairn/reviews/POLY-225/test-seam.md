# POLY-225 test seam (qa-engineer, on ruling.md @ c5a0a87f5)

What the tests call and read. Shapes, codes and texts are the ruling's (§1–§5) and DESIGN's (`styled-screens/search.html`); this file
names only what the ruling leaves to the builders. Where it differs from `ruling.md`, the ruling rules.

## 1. Composer (`packages/posting/src/search.ts`, re-exported from `packages/posting/src/index.ts`)

- `search(tx: Tx, input: { q: string; group?: 'accounts' | 'posted' | 'unposted' }): Promise<SearchAnswer>` — the route's whole read.
  Called inside `withSession(handle, fn, { isolation: 'repeatable read' })` by the route; db tests call it through `asUser` the same way.
  Every statement goes through the session's client (`clientOf(tx)`), so a test can record each `(text, values)` by spying that
  client's `query`; SC6 replays the recorded statements under `EXPLAIN (ANALYZE, FORMAT JSON)` as `poly_app`.
- `searchTokens(q: string): string[]` — SC8's tokens (NFKC, split on `/[^\p{L}\p{N}]+/u`, ≤ 8, each ≤ 32 chars).
- `tsqueryOf(tokens: string[]): string | null` — `tok1:* & tok2:*`, null for no token.
- The route imports `search` from `@poly/posting` (index re-exports `./search.ts`), so `vi.mock` of `packages/posting/src/search.ts`
  can gate the composer to hold a search open (SC5) without a production hook.
- `JOURNAL_ID = /^je-?0*([0-9]{1,18})$/i` exported from the same file (ruling §1).

## 2. Answer (route 200 body = composer's answer, byte for byte)

```
SearchAnswer = {
  entities: { id: string; name: string }[];
  accounts: AccountRow[]; posted: PostedRow[]; unposted: UnpostedRow[];
  journalEntry: JournalRow | null;
  totals: { accounts: number; posted: number; unposted: number };
}
AccountRow  = { entityId, accountId, number, name, inactive: boolean, custodial: { accountType, last4, institution } | null, path }
PostedRow   = { entityId, kind: 'bank' | 'hand', id, entryId, postedDate, journalNumber, label, categories: string[], memoMatch: string | null,
                amount, currency, bankAccount: string | null }
UnpostedRow = { entityId, rawTransactionId, postedDate, payee, bankCategory: string | null, amount, currency, bankAccount: string | null }
JournalRow  = PostedRow & { live: boolean }   // live → opens as a posted row; false (reversal, replaced) → GL #je-<n>
```
- `kind: 'bank'`: `id` is the raw transaction id; `kind: 'hand'`: `id` is the entry id. `journalNumber` is the number as stored
  (text of the integer); `amount` is a decimal string; dates `YYYY-MM-DD`. `last4` comes from `number_mask` only (C-34).
- With `group`: that group's array ≤ 50 and its total; the other arrays `[]`, their totals `0`, `journalEntry: null`.
- Journal ID query: `journalEntry` set or null; the three arrays `[]`, totals `0`.
- No token left (q of only punctuation): `{ entities: [], accounts: [], posted: [], unposted: [], journalEntry: null, totals: 0s }`,
  no statement run, `app.visible_entities()` included (ruling §6 clarification @ b27425256).

## 3. Route (`POST /api/v1/me/search`)

Statuses and codes exactly ruling §4: 200; 401; 422 `{code:'bad_query'}` (also unknown key, non-JSON, > 1 KB); 429 `{code:'too_many'}`
(rate limit and the 5th per account); 503 `{code:'search_timeout'}` and `{code:'busy'}`. Every answer `Cache-Control: no-store`, no
`set-cookie`. Log: one `search.done` line, fields `outcome`, `status`, `latency_ms`.

Test hooks (no production switch): the composer is gated by `vi.mock` (above); the 3 s timeout is forced by planting, in the test's own
database, a slow `app.visible_entities()` (a statement after `set_config`), restored after; an aborted waiting request is sent with
`Request.signal` (in-process `api()` gains `signal`).

## 4. In-flight counts (SC5), per the ruling §6 clarification @ b27425256

No probe line and no server flag. `search-slots.ts` exports:
- `createSearchSlots(limits = { perAccount: 1, perAccountWaiting: 3, process: 3, processWaiting: 20 })` → `{ run<T>(accountId, signal, fn) }`;
  a refusal rejects with `SearchSlotRefused` (`code` `'too_many' | 'busy'`); an aborted waiting request rejects and never calls `fn`.
- `searchSlots`, the route's one module-level instance, and `slotCounts(accountId): { running, waiting }` reading it.
`search-cost.test.ts` holds a search by gating the composer with `vi.mock` (a lock on `raw_transaction` would be cut by the 3 s timeout
on a slow runner) and reads `slotCounts(userId)`. An aborted waiting request writes its one `search.done` with `outcome: 'aborted'` and
no `status`; the e2e reads those lines from `.auth/web.log`.

## 5. Dialog (frontend), roles first, test ids where no role names it

| What | Locator |
|---|---|
| sidebar trigger | `button` named `Search` in `#app-sidebar` (`aria-keyshortcuts="Meta+K Control+K"`) |
| phone trigger | top-row `button` named `Search` (`.search-trigger`) |
| dialog | `role=dialog` named `Search` |
| input | `role=combobox`, placeholder `Search accounts and transactions`, `autocomplete="off"`, no `name`, not in a `<form>` |
| results | `role=listbox` named `Results`; each result `role=option` (an `<a>` with the drawn href) |
| group | `data-testid="search-group-accounts" | -posted | -unposted | -journal"`; heading text + count as drawn |
| show row | `data-testid="search-show-accounts" | -posted | -unposted"` |
| states | `data-testid="search-loading" | search-error | search-no-match | search-empty"` (empty = `#open`'s help) |
| scope line | `data-testid="search-scope"`: `Searching <names>` |
| Try again | `button` named `Try again` inside `search-error` |
| show-all line | text `Showing the newest 50 of <total>. Add a word, or search by Journal ID, to narrow it.` |
