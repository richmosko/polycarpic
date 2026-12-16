# POLY-225 ruling: header search (gate 1, architect, re-issued whole with seceng's SC1–SC8)

Sources: POLY-225 comments (the Principal's picks), DESIGN 0.60.0 § Search and `styled-screens/search.html`, POLY-63 inventory §2, ARCH §2.4,
SECURITY §4.2, C-33, C-34, C-92, R-41, and `security.md` (SC1–SC8) @ 8a1782172, which this text takes in. Measurements: `measure/README.md`
(architect, M-rows) and `measure/seceng.md` (S-rows), postgres 17.10 with the RLS shape as built. Judged against the finished app: daily
feeds, several people per entity, ten years of entries, prod on the open internet. Where this file and `security.md` differ, this file rules.

## 1. What is searched, and how a match works

**Postgres full-text, `simple` configuration, word prefix (`token:*`), AND across words.** No stemming and no stop words (names and payees are
not prose), so "co" finds Costco and Comcast and a query never reduces to nothing. Trigram is out: it needs `pg_trgm`, and the extension
inventory is exactly `plpgsql` (+ pgTAP in tests) by pgTAP `03_role_hygiene.sql` and provisioning check D2.

| Group | Rows | Matched on |
|---|---|---|
| Accounts | every `ledger_account` of the searched entities (inactive included, flagged) | word prefix of the account name, and for a custodial sub-account its custodial name and institution; prefix of `number`; prefix of `number_mask` (the last four). Computed on read: hundreds of rows per entity. |
| Posted entries | the Posted tab's units: each posted bank row whose draft links a live entry, and each live hand entry (`LIVE` in `manual-reads.ts`) | bank row: its payee, or its live entry's description or any line memo. Hand entry: description or any line memo. |
| Journal entry | a query that is a Journal ID (whole query `/^je-?0*([0-9]{1,18})$/i`) | `journal_number` exact, at most one row per searched entity, returned alone. A live entry opens as a posted row; a reversal or a replaced entry opens `/general-ledger?entity=…#je-…`. |
| Not posted yet | `raw_transaction.status = 'unposted'` | payee only. The drawing's "bank's description" is the payee, as For review's bank details call it. `raw_transaction.memo` is shown by no page and is neither searched nor returned. |

Order: Accounts by number, then entity name, then id; Posted and Not posted yet newest first (date, journal number as an integer, then the
Posted union order). No relevance ranking. Each group returns its exact total.

**Query to tsquery (SC8).** The server NFKC-normalises the text, splits it on anything not a letter or digit (`/[^\p{L}\p{N}]+/u`), keeps
at most 8 tokens, cuts each to 32 characters, and passes `tok1:* & tok2:*` as one bound parameter to `to_tsquery('simple', $1)`, which
lower-cases with the dictionary that built the vectors. A token holds only letters and digits, so no operator reaches the parser. No token
left is an empty answer with no statement run.

**Why stored vectors, measured.** Under RLS no full-text index can be used: `ts_match_vq` is not leakproof, so the planner never makes the
match an index condition (M-B: GIN present and unused, 130 ms; 2.6 ms only without RLS). Every search therefore matches each row of the
searched entities, and the cost is the per-row match. Posted-entries query, a caller holding 180,000 bank rows (ten years at 6,000 a year in
3 entities, 40x Persona 1's ten years), only their rows in the instance: **71–105 ms stored, 406–436 ms computed on read** (M-H, M-I). With
SC1's bound array a heavy caller among foreign rows measured 121 ms (S5). Persona 1 (4,532 rows in ten years) is linear in rows: ~3 ms
(unmeasured, scaled from M-H). Not posted yet with its partial index: 0.5 ms (M-K). Journal ID: 0.2 ms (M-L).

## 2. The migration: `0062_search.sql` (SC3)

1. `ALTER TABLE public.raw_transaction ADD COLUMN payee_search tsvector GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, payee)) STORED;`
2. `ALTER TABLE public.journal_entry ADD COLUMN description_search tsvector GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, description)) STORED;`
3. `ALTER TABLE public.journal_line ADD COLUMN memo_search tsvector GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, memo)) STORED;` (NULL when memo is NULL)
4. `CREATE INDEX raw_transaction_unposted_idx ON public.raw_transaction (entity_id, posted_date DESC) WHERE status = 'unposted';`
5. `GRANT SELECT (description_search) ON public.journal_entry TO poly_app;`
6. `CREATE OR REPLACE FUNCTION app.refuse_raw_change()`: the body of 0040 (its only definition), word for word, with the one compare changed to
   `(pg_catalog.to_jsonb(NEW) - 'status' - 'payee_search') IS DISTINCT FROM (pg_catalog.to_jsonb(OLD) - 'status' - 'payee_search')`. In a
   BEFORE UPDATE trigger a stored generated column reads NULL in NEW, so without this every post of a bank row is refused 42501 (S8).
   Dropping the column from the compare loses nothing: it is a function of `payee`, which the compare still covers. Owner, `search_path`,
   grants and the trigger `raw_transaction_80_change` are unchanged.

**Every other trigger on the three tables was read at its latest definition**; none compares whole rows, so none needs a change:
`journal_entry_05_refuse` / `journal_line_05_refuse` (`refuse_journal_statement`) and `*_90_append_only` (`refuse_journal_row`) refuse
every UPDATE outright; `*_91_no_truncate`; `*_95_write_seq_*` (`bump_write_seq`, 0044) reads only `entity_id` from the transition tables;
`raw_transaction_90_frozen` (`refuse_posted_raw`, 0038) tests `OLD.status` only; `raw_transaction_40_import` (`check_import_entry`, 0052) reads
named columns. A grep of `to_jsonb(NEW|OLD)` over every migration finds 0040 (this one) and 0056/0058 (on `draft`, untouched).

No GIN, GiST or any index on a `*_search` column or using `@@` or `to_tsvector`; no new table, definer, policy or role. The derived text lives
on its own row and Postgres recomputes it on every write, so it cannot drift; payee, description and memo are frozen once written, and
account names, which change, are matched on read. **Grants as they fall:** `raw_transaction` and `journal_line` carry table-level SELECT for
`poly_app` (and for `poly_worker` on raw rows, `poly_verify`, `poly_purge`), so their new columns are readable by those roles with no grant;
each is a function of text the same role already reads. `journal_entry` is column-granted, so step 5 is the only grant. A generated column
takes no INSERT or UPDATE. **Locks:** steps 1–3 take ACCESS EXCLUSIVE and rewrite the table (0.9 s / 1.7 s / 0.9 s at 600k / 1.2M / 600k
rows); the rewrite computes the vector as the table owner outside RLS, so no row is skipped; step 4 takes SHARE briefly. No data row is
written, so no deferred trigger is queued. The chain and the export recheck name their columns and are unchanged. The three columns go in
`neverExport` (`packages/ledger/export/lists.json`). `pg_dump` recomputes them at restore; base backups carry them, holding words the same
backups already hold in full.

## 3. The read (SC1, SC2)

One `withSession(handle, fn, { isolation: 'repeatable read' })`, read only. Statements, in order:
1. `SELECT pg_catalog.set_config('statement_timeout', '3000', true)`: transaction-local, so the connection returns to the pool without it.
2. `SELECT app.visible_entities()`: the searched set, the membership function's answer in this snapshot (a locked seat is left out).
3. `SELECT id, name FROM public.entity WHERE id = ANY($1::uuid[]) AND purged_at IS NULL`, with that array.
4. **SC2:** if the list is empty, answer `entities: []` and empty groups; no match statement runs.
5. Each group's statement carries `entity_id = ANY($1::uuid[])`, the same array as a bound parameter, besides the policy.

**Who supplies the entity list: the server, from `app.visible_entities()` alone.** The client sends none and has no field to send one in
(the body is closed); the server chooses none of its own. The array is never spelled into SQL text and never put in a named prepared
statement. The policy still filters every row, so the array narrows and never widens.

**Why the array, measured (S1, S2, S4, S5).** With the policy as the only filter the planner cannot see the caller's share and scans every
row of the instance: a one-seat caller took 1.4 ms on an instance holding only their rows and 142 ms beside 600k foreign bank rows, so
response time measured other people's volume. With the bound array: 1.9 ms on the same data, and a heavy caller was faster too (157 → 121
ms). It also keeps search scoped if a later permissive SELECT policy ever lands on one of these tables (SC1).

**What cannot reveal another entity's row:** counts are `count(*)` over rows both filters passed; order is the row's own date and number;
errors cannot depend on content (tokens carry no operator; the timeout depends on the caller's own volume); the match never runs on a
foreign row, and with the array no foreign row is read beyond shared index and heap pages, about 0.5 ms across 2.4M foreign rows (S4), the
residual every entity-scoped read has. A Journal ID held only in an entity without a seat answers as a number that does not exist.

## 4. The route: `POST /api/v1/me/search` (SC4, SC5, SC7)

POST so the query text never sits in a URL. Body: `application/json` only, closed, ≤ 1 KB, `{ q: string, group?: 'accounts' | 'posted' | 'unposted' }`;
`q` after trim and NFKC 2 to 100 characters, else 422 `{code: 'bad_query'}`; an unknown key 422. SvelteKit's `csrf.checkOrigin` stays on.
Without `group`: Accounts ≤ 5, Posted ≤ 8, Not posted yet ≤ 5, each with its total. With `group`: that group alone, ≤ 50, with its total.
Journal ID: `journalEntry` alone. Response `{ entities: [{id, name}], accounts, posted, unposted, journalEntry, totals }`, `Cache-Control: no-store`,
no `set-cookie`. 401 without a session. Rate limit: action `search`, 120 per account and 360 per address a minute (429 `too_many`).
Timeout: 503 `search_timeout`. Log: one `search.done` line with `outcome`, `status`, `latency_ms`; never `q`, a token, a count or an entity
id, and no error body or rate-limit key carries them. OpenAPI entry in `apps/web/openapi/openapi.json`.

**One search in flight per account, and no error for typing (SC5).** The app pool is 10 connections shared by every route, so search may
hold at most 1 per account and 3 in the process. Waiting happens in memory, before a connection is taken, so a queue never holds the pool:
- **Server** (`apps/web/src/lib/server/search-slots.ts`): per account, 1 running and at most 3 waiting, first in first out; process-wide,
  3 running and at most 20 waiting. A waiting request whose `request.signal` aborts (its client gave up) leaves the queue and never runs.
  A 5th request from one account while 4 are held is 429 `too_many`; a request beyond the process queue is 503 `busy`. A running search is
  not cancelled; the 3 s timeout bounds it.
- **Client:** 200 ms after the last keystroke; each new query aborts the previous fetch (`AbortController`), so a typist has at most one
  request outstanding per tab, and an aborted fetch never shows the error state. Two tabs each queue and each get their answer. Only a
  non-aborted failure (network, 429, 5xx) shows `#error`.
- Whether adapter-node aborts `request.signal` when the browser drops a fetch is (unmeasured); test (c) below is its measurement.

**The text stays in the body (SC4).** In the browser `q` never enters the URL, hash, `history.state`, either storage, a SvelteKit snapshot
or `document.title`; the input has `autocomplete="off"`, no `name`, and sits in no submitted `<form>`.

## 5. Drawn states, sources, and the viewer (SC7)

| State | Source |
|---|---|
| `#closed`, `#open` | client only; nothing sent under two characters |
| `#results` | the three groups and totals; each row's entity name from `entities` by `entityId` |
| `#single-entity` | `entities.length === 1`: no entity names |
| `#journal-id` | `journalEntry` |
| `#loading` | client (skeleton after 300 ms; previous results kept) |
| `#error` | a non-aborted failure: network, 5xx (`search_timeout`, `busy`), 429 |
| `#no-match` | every group empty |
| `#long` | total > shown: the Show row; counts from `totals` |
| `#show-all` | the same request with `group`, ≤ 50, "newest 50 of <total>" |
| `#viewer` | the same response |

Rows: account `{entityId, accountId, number, name, inactive, custodial: {accountType, last4, institution} | null, path}` → `/general-ledger/accounts/<id>?entity=`;
posted `{entityId, kind, id, entryId, postedDate, journalNumber, label, categories, memoMatch, amount, currency, bankAccount}` → `/transactions?entity=&posted=` or `&entry=`;
not posted `{entityId, rawTransactionId, postedDate, payee, bankCategory, amount, currency, bankAccount}` → `/transactions?entity=&review=`.
Payee, bank category and memo pass the existing cleaners (`payeeOf`, `cleanBankText`; T-109). **A viewer's body is byte-equal to a
manager's for the same rows**: no actor, no role-dependent field, no payload; no statement names `raw_transaction_payload` or selects
`raw_transaction.memo`; the custodial number comes only from `number_mask`, all the database holds (C-34). R-41 is unchanged.

## 6. Guards, tests, and who builds what

Trips: layers lint and `tests/layers/*` (journal SQL only in `packages/ledger`); `poly/no-console`; pgTAP `02_rls_catalog.sql` (SC1 pin: the
SELECT policies for `poly_app` and PUBLIC on `ledger_account`, `custodial_account`, `raw_transaction`, `journal_entry`, `journal_line`,
`entity` are exactly today's) and `11_poly_app_grants.sql`; `export-lists`; column-grant pins (`posting-schema`, `import-tables`,
`import-grants`, `ledger-tables`); `ledger-chain*` and the export recheck unchanged across 0062; `tests/ci/db-areas.test.ts` with
`infra/ci/changes.mjs` (each new db file placed: `search-timing` and `search-cost` in ops, the rest in tenancy); OpenAPI; `rate-limit.test.ts`;
tokens and CSP; no set-cookie and no-store.

| Work | Paths | Builder |
|---|---|---|
| Migration (steps 1–6), drizzle schema and snapshot, `neverExport` | `packages/db/migrations/0062_search.sql`, `packages/db/migrations/meta/`, `packages/db/src/schema/*`, `packages/ledger/export/lists.json` | backend-lead |
| Accounts, posted and Journal ID statements, each with the bound array | `packages/ledger/src/search.ts`, `packages/ledger/src/index.ts` | backend-lead |
| Not posted yet, tokens, decoration, the composer `search(tx, input)` with SC1's order and SC2's early return | `packages/posting/src/search.ts` (+ `search.test.ts`), `packages/posting/src/index.ts` | backend-lead |
| Route, `search` rate action, in-flight slots, OpenAPI | `apps/web/src/routes/api/v1/me/search/+server.ts`, `apps/web/src/lib/server/rate-limit.ts`, `apps/web/src/lib/server/search-slots.ts` (+ test), `apps/web/openapi/openapi.json` | backend-lead |
| Dialog, its triggers (sidebar row, ⌘K, phone button), rows, abort-on-edit | `apps/web/src/lib/search/*` (`SearchDialog.svelte`, `view.ts` + test), the shell files that host the triggers | frontend-lead |
| db tests, each red on its planted fault: SC1 planted `USING (true)` policies and the dropped array, locked seat; SC3 migration, generated expression, raw flip and payee still frozen, no index on `*_search`, leakproof flags; SC7 viewer = manager, Journal ID of a seatless entity; SC8 hostile corpus + 2,000 random strings; grants; chain | `tests/db/search-rls.test.ts`, `search-migration.test.ts`, `search-reads.test.ts`, `search-tsquery.test.ts`, `search-routes.test.ts`, pgTAP `02`, `11` | qa-engineer |
| SC5: (a) an aborted waiting request never runs, (b) a 5th per account is 429 and a 4th process-wide waits, (c) e2e: 12 characters at 30 ms and two tabs at once show no error, in-flight per account never above 1 (test hook); a request after a timed-out one runs with the 3 s limit | `search-slots.test.ts` (a, b), `tests/db/search-cost.test.ts` (ops, serial), `search.spec.ts` (c) | qa-engineer |
| SC6 plan shape: 4,500 own and 200,000 foreign bank rows; no Seq Scan on the three tables in any searched statement, rows read under 3x the caller's own; and Persona 1 ten years, 5 warm runs each under 1,000 ms (expected ~3 ms, unmeasured) | `tests/db/search-timing.test.ts` (ops, serial) | qa-engineer |
| SC4 canary: no log line or non-200 body carries `q`; in the browser no URL, storage, history state or title does | `search-routes.test.ts`, `search.spec.ts` | qa-engineer |
| e2e and built shots, every state at 1280 and 390 | `apps/web/tests/e2e/search.spec.ts` | qa-engineer, then ux-designer (225d) |

## 7. POLY-M3 and ARCH

Nothing in POLY-M3 is needed first: its issues are transfer matching (POLY-71) and cross-entity transfers (POLY-111); search reads posted
rows as they are. ARCH §2.4's Search row states this design: viewers see the last four, rows not posted yet stay in, the bound membership
array besides RLS, the derived columns, M2d. ARCH is 1.67.0.

## Clarifications of §6 (the lead, 2026-12-16; no change to the design)

- **Journal ID across entities:** `journalEntry` is `SearchJournalRow[]`, at most one per searched entity, empty when none, ordered
  by entity name then id (§1).
- **A query with no token left** (only punctuation, yet 2–100 characters): 200 with `entities: []` and every group empty; no statement
  runs, `app.visible_entities()` included. The client shows the nothing-typed hint.
- **SC5 is proven in process, with no probe line and no test flag in the server.** `tests/db/search-cost.test.ts` calls the real POST
  handler in its own process. It holds one search open by gating the composer in the test (`vi.mock`), not by a database lock, which the search's
  own 3 s timeout would cut on a slow runner; the handler and `search-slots.ts` stay real. It then sends more requests for the same account and reads the running and waiting counts from `search-slots.ts`, which exports a
  read-only `slotCounts(accountId)` returning `{ running, waiting }`. Red on a route that skips the slots.
- **A dropped browser request is seen in the allowed log line.** A request that leaves the queue because its `request.signal` aborted writes
  its one `search.done` line with `outcome: 'aborted'` and no status. `log.schema.json` gains that one value in the `outcome` enum; no new key.
  The e2e reads those lines to measure whether adapter-node aborts the signal, and otherwise asserts that 12 fast characters and two tabs
  show no error.
- **The posted row's amount:** the row also carries `signedAmount: string | null`, so it shows its amount as Posted does. `amount` is a bank
  row's signed amount, or a hand entry's sum of debits. `signedAmount` is a hand entry's linked leg, signed with debit positive, and null
  otherwise. A hand entry with `signedAmount` null shows `amount` unsigned. The posted-row key list of §5 gains this one key.
- **`memoMatch`:** the first line memo, in line order, that matches the query and differs from the row's label. Both are compared after the
  same cleaning, ignoring case. It is null otherwise, so a row found by its payee alone, whose bank line's memo is that payee, shows no
  quoted memo. DESIGN's text rules ("when the memo matched"); the drawing's unmarked memo on a row it did not match is not shown.
- **The chain's field list:** `packages/ledger/chain/fields-v1.json` lists `journal_entry.description_search` and `journal_line.memo_search`
  under `excluded`, as derived values (to_tsvector of the encoded `description` and `memo`). The encoded lists are unchanged, so no hash
  changes. Neither column takes INSERT or UPDATE, the append-only triggers refuse any UPDATE, and `search-migration.test.ts` pins the
  generated expression (agreed with seceng-225).

## Addendum 1 (named by the lead): SC6 re-issued, the plan of every searched read

Measured: `measure/seceng-sc6.md` § Final run @ 928756c26. With the array on only some reads, the planner still read whole tables. It
read `draft` by Seq Scan, and at the heavy caller `journal_entry` read 538k entries and rejected 359k of other entities. With the array on
every read but no planner settings, it fell back to Seq Scans at a 50 % share and on a small instance. With both changes below there was no
Seq Scan in any case, every row it rejected was the caller's own, and time was equal to or under the build's everywhere. The residual is page
sharing, about 2 ms per 245k foreign rows when loading is fully mixed.

1. **The array on every read of every searched statement.** Every table read in a group's statement carries `entity_id = ANY($ids::uuid[])`
   besides its join keys, including `draft d`, the final `journal_entry j` and `rv` in `live()` in `searchPosted`
   (`packages/ledger/src/search.ts:106, 125, 137` @ 298c854be). Joins inside the decoration reads stay keyed by `(entity_id, id)`.
2. **The settings, all transaction-local, in one first statement.** §3 step 1 becomes
   `SELECT pg_catalog.set_config('statement_timeout', '3000', true), pg_catalog.set_config('enable_seqscan', 'off', true), pg_catalog.set_config('jit', 'off', true)`.
   They reach every later statement of the search transaction and end with it.
3. **Tests.** In `tests/db/search-timing.test.ts`, on a small fixture (a caller's few thousand rows beside foreign rows of several
   entities), run `EXPLAIN (ANALYZE, FORMAT JSON)` as `poly_app` on each statement of all four groups (accounts, posted, not posted yet,
   Journal ID). Use the composer's own SQL, with the settings of step 2 applied. The plan has no Seq Scan on `raw_transaction`, `draft`,
   `journal_entry` or `journal_line`, and no node rejects a row of an entity outside the array. Small tables with no usable index, such as
   `entity`, `custodial_account` and `provider_account`, are not pinned. Red on a planted build that drops the array from any one of those
   reads, and on one that leaves out step 2's settings. `tests/db/search-cost.test.ts`: after a search, the next query on the same pooled
   connection reads `statement_timeout`, `enable_seqscan` and `jit` at their defaults. Red on a planted session-level `SET`.
