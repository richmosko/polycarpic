# POLY-225 ruling: header search (gate 1, architect)

Sources: POLY-225 comments (the Principal's picks), DESIGN 0.60.0 § Search and `styled-screens/search.html`, POLY-63 inventory §2, ARCH §2.4,
SECURITY §4.2, C-34, C-92, R-41. Measurements: `measure/README.md` (postgres 17.10, RLS shape as built). Judged against the finished app:
daily feeds, several people per entity, ten years of entries.

## 1. What is searched, and how a match works

**Postgres full-text, `simple` configuration, word-prefix (`token:*`), AND across words.** No stemming, no stop words (names and payees are not
prose), so "co" finds Costco and Comcast and a query never reduces to nothing. Trigram is out: it needs `pg_trgm`, and the extension inventory
is exactly `plpgsql` (+ pgTAP in tests) by pgTAP `03_role_hygiene.sql` and provisioning check D2; it also matches inside words, which the
drawing does not ask for.

| Group | Rows | Matched on |
|---|---|---|
| Accounts | every `ledger_account` of the caller's entities (inactive included, flagged) | word-prefix of the account name, and for a custodial sub-account its custodial name and institution; prefix of `number`; prefix of `number_mask` (the last four). Computed on read: the table is small (hundreds per entity). |
| Posted entries | the Posted tab's units: each posted bank row whose draft links a live entry, and each live hand entry (`manual`, `opening`, `adjustment`; not a reversal, not reversed: `LIVE` in `manual-reads.ts`) | bank row: its payee, or its live entry's description or any line memo. Hand entry: description or any line memo. |
| Journal entry | a query that is a Journal ID (whole query `/^je-?0*([0-9]{1,18})$/i`) | `journal_number` exact, in each of the caller's entities: at most one row per entity. Returned alone. A live entry opens as a posted row; a reversal or a replaced entry opens `/general-ledger?entity=…#je-…` (DESIGN § Journal ID links). |
| Not posted yet | `raw_transaction.status = 'unposted'` | payee only. The "bank's description" in the drawing is the payee, as For review's bank details already call it. `raw_transaction.memo` is shown by no page today and is not searched or returned. |

Order: Accounts by number, then entity name, then id; Posted and Not posted yet newest first (date, journal number as integer, then the
Posted union order); no relevance ranking (`ts_rank` is not used). Each group returns its exact total.

**Query to tsquery.** The server NFKC-normalises the text, splits it on anything not a letter or digit (`/[^\p{L}\p{N}]+/u`), keeps at most 8
tokens, cuts each to 32 characters, and passes `tok1:* & tok2:*` as one parameter to `to_tsquery('simple', $1)`, which lower-cases with the
same dictionary that built the vectors. A token holds only letters and digits, so no tsquery operator reaches the parser and no input can
raise a parse error. No tokens (only punctuation) is an empty answer, no query run.

**Measured** (`measure/README.md`). Under RLS no full-text index can be used: `ts_match_vq` is not leakproof, so the planner never promotes the
match above the policy (row B: GIN present, 130 ms, unused; 2.6 ms only without RLS). Every search therefore reads every row of the
caller's entities, and the cost is the per-row match. Stored vectors versus computed on read, posted-entries query, caller holding 180,000
rows (ten years at 6,000 a year in 3 entities, 40x Persona 1's ten years): **71–105 ms stored, 406–436 ms on read** (rows H, I). Persona 1
(650 rows a year, 4,532 in ten) is linear in rows: ~3 ms stored, ~11 ms on read (unmeasured, scaled from H and I). Stored is ruled: on read
misses the drawing's 300 ms skeleton threshold at heavy ten-year scale. Not posted yet with the partial index: 0.5 ms (K). Journal ID: 0.2 ms (L).

## 2. The migration: `0062_search.sql` (backend-lead)

1. `ALTER TABLE public.raw_transaction ADD COLUMN payee_search tsvector GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, payee)) STORED;`
2. `ALTER TABLE public.journal_entry ADD COLUMN description_search tsvector GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, description)) STORED;`
3. `ALTER TABLE public.journal_line ADD COLUMN memo_search tsvector GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, memo)) STORED;` (NULL when memo is NULL)
4. `CREATE INDEX raw_transaction_unposted_idx ON public.raw_transaction (entity_id, posted_date DESC) WHERE status = 'unposted';`
5. `GRANT SELECT (description_search) ON public.journal_entry TO poly_app;`

No GIN index (unusable under RLS, B). No new table, function, trigger, definer, policy or role. The derived text lives on its own row and is
computed by Postgres on every insert and update, so it cannot drift; payee, description and memo are frozen once written (raw rows by
`refuse_raw_change`, the journal by its append-only triggers), and account names, which do change, are matched on read. **Grants as they
fall:** `raw_transaction` and `journal_line` have table-level SELECT for `poly_app`, so the new columns are readable by it with no grant, and
likewise by the roles already holding table SELECT (`poly_worker` on raw rows, `poly_verify`, `poly_purge`); each column is a function of text
the same role already reads. `journal_entry` is column-granted, so step 5 is the only grant. A generated column takes no INSERT or UPDATE.
**Locks:** steps 1–3 take ACCESS EXCLUSIVE and rewrite the table; measured 0.9 s / 1.7 s / 0.9 s at 600k / 1.2M / 600k rows. Step 4 takes SHARE
briefly. The migration writes no data rows, so no deferred trigger is queued. Drizzle schema and snapshot follow the SQL.

## 3. The read

One `withSession(handle, fn, { isolation: 'repeatable read' })`, read only, with `set_config('statement_timeout', '3000', true)` first. **No entity
id comes from the client, and the server adds none**: no statement names an entity filter; RLS (`app.visible_entities()`, which leaves out
locked seats) is the only scope. The searched set is read in the same snapshot: `SELECT id, name FROM public.entity WHERE id = any(app.visible_entities()) AND purged_at IS NULL`.

What cannot reveal another entity's row: **counts** are `count(*)` over rows the policy passed; **order** is by the row's own date and number,
never corpus statistics; **errors** cannot depend on content (tokens carry no operator; a timeout depends on row volume, not text); **timing**: the
plan filters by the policy before the match (measured filter order, J), so another entity's text is never evaluated. A sequential scan still
reads other entities' rows to reject them, so time grows with the instance's total row count: that reveals instance size, coarsely, and no
content (residual; seceng to accept or condition). **Journal ID** reads `(entity_id, journal_number)` under the same policy: a number held only
in an entity without a seat finds nothing.

## 4. The route: `POST /api/v1/me/search`

POST so query text never sits in a URL, history or any proxy line. Body (closed, ≤ 1 KB): `{ q: string, group?: 'accounts' | 'posted' | 'unposted' }`.
`q` after trim and NFKC: 2 to 100 characters, else 422 `bad_query`; unknown keys 422. Without `group`: Accounts ≤ 5, Posted ≤ 8, Not posted yet
≤ 5, each with its total. With `group`: that group alone, ≤ 50, with its total. Journal ID: `journalEntry` alone. Response:
`{ entities: [{id, name}], accounts, posted, unposted, journalEntry, totals }`, `Cache-Control: no-store`, no set-cookie. 401 without a session;
a session with every seat locked gets 200 with `entities: []`. Rate limit: new action `search`, 120 per account and 360 per address a minute.
Timeout: 503 `search_timeout`. Log: one `search.done` line with `outcome`, `status`, `latency_ms`; **never `q`, a token, a count or an entity
id** (C-33). OpenAPI entry in `apps/web/openapi/openapi.json`.

## 5. Drawn states, sources, and the viewer

| State | Source |
|---|---|
| `#closed`, `#open` | client only; nothing sent under two characters |
| `#results` | the response's three groups and totals; entity name from `entities` by row `entityId` |
| `#single-entity` | `entities.length === 1`: no entity names |
| `#journal-id` | `journalEntry` |
| `#loading` | client (300 ms rule; previous results kept) |
| `#error` | network failure, 5xx, 503 `search_timeout`, 429 |
| `#no-match` | every group empty |
| `#long` | total > shown: the Show row; counts are `totals` |
| `#show-all` | same request with `group`, ≤ 50, "newest 50 of <total>" |
| `#viewer` | the same response |

Rows: account `{entityId, accountId, number, name, inactive, custodial: {accountType, last4, institution} \| null, path}` → `/general-ledger/accounts/<id>?entity=`;
posted `{entityId, kind, id, entryId, postedDate, journalNumber, label, categories, memoMatch, amount, currency, bankAccount}` → `/transactions?entity=&posted=` or `&entry=`
(as Recent activity); not posted `{entityId, rawTransactionId, postedDate, payee, bankCategory, amount, currency, bankAccount}` → `/transactions?entity=&review=`.
Payee, bank category and memo pass the existing cleaners (`payeeOf`, `cleanBankText`; T-109). **A viewer gets byte-for-byte the response a
manager gets for the same rows**: the DTO carries no actor, no role-dependent field and no payload (C-92), and the last four is all the
database holds (C-34). R-41 is unchanged: a full number typed into a name is found by search exactly as it is shown on Custodial Accounts.

## 6. Guards this trips, and who builds what

Trips: layers lint and `tests/layers/*` (journal SQL only in `packages/ledger`: every statement naming `journal_entry` or `journal_line`
lives in `ledger/src/search.ts`); `poly/no-console`; pgTAP `02_rls_catalog.sql` and `11_poly_app_grants.sql` (the new column privileges);
`tests/db/export-lists.test.ts` (place the three columns in `neverExport` in `packages/ledger/export/lists.json`: derived, rebuilt on import);
column-grant pins in `posting-schema`, `import-tables`, `import-grants`, `ledger-tables`; `ledger-chain*` (the chain names its columns: show
`app.verify_chain` unchanged across 0062); `tests/ci/db-areas.test.ts` and `infra/ci/changes.mjs` (new db test files placed in `tenancy`);
`apps/web/openapi`; `rate-limit.test.ts`; `log.schema.json` (no new key needed); tokens and CSP tests (the dialog); no set-cookie / no-store.

| Work | Paths | Builder |
|---|---|---|
| Migration and schema | `packages/db/migrations/0062_search.sql`, `meta/`, drizzle schema | backend-lead |
| Accounts, posted, Journal ID matches (one statement each, totals) | `packages/ledger/src/search.ts`, export in `index.ts` | backend-lead |
| Not posted yet, decoration, the composer `search(tx, input)` | `packages/posting/src/search.ts`, export | backend-lead |
| Route, rate action, OpenAPI | `apps/web/src/routes/api/v1/me/search/+server.ts`, `apps/web/src/lib/server/rate-limit.ts`, `openapi.json` | backend-lead |
| Dialog, triggers (sidebar row, ⌘K, phone button), rows | `apps/web/src/lib/search/*` (`SearchDialog.svelte`, `view.ts` + test), shell files that host the triggers | frontend-lead |
| db tests: matching, tsquery hostile input, RLS (seat, locked seat, other entity's word, Journal ID number), viewer = manager, migration, grants, chain | `tests/db/search-*.test.ts` | qa-engineer |
| e2e and built shots, every state at 1280 and 390 | `apps/web/tests/e2e/search.spec.ts` | qa-engineer, then ux-designer (225d) |
| Timing guard: Persona 1, ten years, posted; each of 5 warm runs of `search()` under 1,000 ms server time (expected ~3 ms, unmeasured; the margin is for shared CI runners) | `tests/db/search-timing.test.ts` (ops area, serial) | qa-engineer |

## 7. POLY-M3 and ARCH

Nothing in POLY-M3 is needed first: its issues are transfer matching (POLY-71) and cross-entity transfers (POLY-111); search reads posted rows
as they are. ARCH §2.4's Search row is corrected in this commit: viewers see the last four, rows not posted yet stay in, the real entry
points, the derived columns, and M2d.
