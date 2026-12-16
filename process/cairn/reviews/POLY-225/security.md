# POLY-225 security conditions (seceng, on ruling @ fb96861f5)

Sources: `ruling.md` and `measure/` @ fb96861f5, POLY-225 (the Principal's picks), `styled-screens/search.html`, SECURITY §4.2, C-33, C-34,
C-92, R-41, migrations 0003–0061. Judged against the finished app: daily feeds, several people per entity, prod on the open internet.
Measurements: `measure/seceng.md` (postgres 17.10, scratch container, the lead's slot).

## Verdict

**Build after one architect addendum; no Principal decision is needed.** Two findings change the ruling, both measured (`measure/seceng.md`):
1. **Posting breaks (S8).** With `payee_search` present, every flip of a raw row to posted is refused 42501 by `app.refuse_raw_change`:
   in a BEFORE UPDATE trigger a stored generated column reads NULL in NEW, so the trigger's whole-row compare differs. It fails closed (no
   leak), but no bank row could be posted. 0062 must replace the function (SC3).
2. **Timing tells a caller how much other people's books hold, and the cure is free (S1, S2, S4).** With the policy as the only entity
   filter, a one-seat caller's search took 1.4 ms on an instance holding only their rows and 142 ms with 600k foreign bank rows, because the
   planner cannot see the caller's share and reads every row. Passing the membership set as a bound array to each statement gave 1.9 ms on
   the same data, and a heavy caller got faster too (157 → 121 ms). SC1 and SC6 rule it; the residual left is no wider than any other
   entity-scoped read's, so no risk is put to the Principal.
The addendum changes ruling §3's "the server adds none" to SC1's bound membership array, and adds SC3's function replacement to §2. The
rest of the ruling stands as written, with SC2–SC8 added.

## The design's premise: no full-text index under row-level security

Checked, and it holds for this read. Postgres 17 `match_clause_to_index()` (`indxpath.c`) drops any clause that fails
`restriction_is_securely_promotable()` (`restrictinfo.c`): a clause is usable as an index condition only if its security level is no higher
than the relation's lowest restriction (the policy's) or it is leakproof. `@@` (`ts_match_vq`) is not leakproof (measured, `measure/README.md`
row 1), so as `poly_app` the match always runs as a filter after the policy (row B: GIN present and unused). "Never" holds on three terms, each
pinned below (SC3): the read runs as a role under the policy; no one marks `ts_match_vq` leakproof (a superuser act); no definer or
BYPASSRLS path serves search. The converse matters more than the speed: a GIN index read through a definer that filters by entity afterwards
would make response time depend on **how many rows of other entities contain the word**, a content oracle. The RLS-first plan is the safer one.

## Conditions

Each: what it protects · attacker and reach · the test that shows it red on a planted fault. Builders' paths are the ruling's §6 table.

**SC1. Scope is membership, stated twice.** The read's first statement after the timeout is `SELECT app.visible_entities()` in the
repeatable-read snapshot; the entity list is `entity WHERE id = ANY($1) AND purged_at IS NULL` with that array. Every searched statement
(accounts, posted, not posted yet, Journal ID) then carries `entity_id = ANY($1::uuid[])` with the array as a bound parameter, besides the
policy. No entity id comes from the client, and the server chooses none: the array is the membership function's answer, and the policy
still applies to every row. Never a named prepared statement and never the array spelled into SQL text. Amends ruling §3 ("the server adds none").
- Protects: search is the only read that spans every entity at once with no path entity, so it is the read a later permissive policy widens
  silently. POLY-1.1 consolidated reads, an advisor or accountant role, or any `USING (true)` SELECT policy granted to `poly_app` (or PUBLIC)
  on `ledger_account`, `custodial_account`, `raw_transaction`, `journal_entry`, `journal_line` or `entity` would make search return rows of
  entities the caller holds no seat in, while every other read stays filtered by its path entity (§4.2.1 "besides RLS").
- Attacker: a member of one entity, after any such policy lands; reach: every searched field of every entity the new policy opens.
- Locked seat: `app.visible_entities()` drops a locked seat (0043), so both the policy and the predicate drop it in the same snapshot.
- Red: `tests/db/search-rls.test.ts` plants, inside its transaction, `CREATE POLICY plant ON public.journal_entry FOR SELECT TO poly_app USING (true)`
  (and the same on `raw_transaction`, `ledger_account`), seeds a word only in an entity without a seat, and asserts search finds nothing and the
  totals are 0. With the predicate removed from `search.ts` (planted), it is red. Locked seat: the seat locked, its entity's word finds nothing
  and `entities` omits it; red on a planted `visible_entities` body without the `seat_locked` clause. Catalog pin (pgTAP `02_rls_catalog.sql`):
  the SELECT policies on those six tables for `poly_app` and PUBLIC are exactly today's; a new one fails naming search and SC1.

**SC2. No visible entity, no search statement.** When the entity list in the snapshot is empty (every seat locked, or none), the route answers
200 `{entities: [] …}` without running a match statement.
- Protects: a seq scan by a caller who sees nothing reads only other entities' rows; its time is a pure measure of their volume (SC6).
- Attacker: an account with no unlocked seat; reach: the instance's total row count.
- Red: `packages/posting/src/search.test.ts` with a counting fake transaction: zero statements after the entity read; red on a planted
  removal of the early return.

**SC3. The migration, its grants and what carries the new columns.**
- Exactly ruling §2 steps 1–5. pgTAP `11_poly_app_grants.sql`: `poly_app` holds SELECT on the three `*_search` columns and no INSERT or
  UPDATE on them; no role gains a privilege it did not hold on the base table. `tests/db/search-migration.test.ts`: each column is
  `attgenerated = 's'` with expression `to_tsvector('simple'::regconfig, <col>)` (red on a planted `'english'`); rows seeded before 0062
  carry the vector after it (the DDL computes it as the table owner, outside RLS, so no row is skipped; my standing check for a migration
  that reads under FORCE RLS does not apply, and the test proves it).
- No index of any kind on a `*_search` column, and no index using `@@`, `to_tsvector` or `gin`/`gist` on the five tables; `ts_match_vq` and
  `ts_match_tq` stay `proleakproof = false`; no function owned by a definer role reads a `*_search` column. Catalog test in
  `search-migration.test.ts`; red on a planted GIN index. This keeps the content oracle above out.
- **The raw flip (S8).** `app.refuse_raw_change` (0040) compares `to_jsonb(NEW) - 'status'` with `to_jsonb(OLD) - 'status'`; in a BEFORE
  UPDATE trigger `NEW.payee_search` is NULL, so after step 1 every post of a bank row is refused 42501. 0062 replaces the function with the
  compare `(to_jsonb(NEW) - 'status' - 'payee_search')` against the same of OLD, and keeps every other branch of the 0040 body word for word
  (diff the replacement against 0040's body in review). Dropping the generated column from the compare loses nothing: it is a function of
  `payee`, which the compare still covers. Red: the existing posting tests (`posting-*`, `import-*`) go red on 0062 without the
  replacement; `search-migration.test.ts` also asserts an UPDATE of `payee` on an unposted row is still 42501 after 0062 (red on a planted
  replacement that drops `payee` from the compare, e.g. `- 'payee'`). No other BEFORE trigger on the three tables compares whole rows (grep
  of `to_jsonb(NEW)` over the migrations: 0040, and 0056/0058 on `draft`).
- The chain and export fingerprint name their columns (`app.verify_chain`, `app.recheck_export`): `ledger-chain*` and the export recheck
  tests run unchanged across 0062.
- Export: the three columns in `neverExport` (`packages/ledger/export/lists.json`); `tests/db/export-lists.test.ts` already fails on an
  unclassified column (red: the planted removal of one entry).
- Backups: `pg_dump` writes no generated values (they are recomputed at restore); base backups and WAL carry them. They hold the lower-cased
  words of payee, description and memo that the same backups already hold in full: no new class of data, no new reader. Purge deletes the
  rows that carry them.

**SC4. The query text stays in the request body.**
- Server: no log line, error body, rate-limit key or metric carries `q`, a token or a count (ruling §4). Red: the C-33 canary run sends a
  canary `q` through 200, 422 (`bad_query`, too long, unknown key), 429, 503 (`search_timeout`, forced by a test hook) and a planted 500, and
  finds it in no log line and in no response body except the 200's matched rows; red on a planted log of `q`. The 422 body is `{code}` only.
- Browser: `q` never enters the URL, hash, `history.state`, `localStorage`, `sessionStorage`, a SvelteKit snapshot or `document.title`. The
  input has `autocomplete="off"`, no `name`, and is not inside a submitted `<form>` (the browser's form history keeps submitted fields). An
  edit aborts the previous request (AbortController). Red: `search.spec.ts` types a canary, waits for results, opens a result, goes back, and
  reads `location.href` at each step, both storages, `history.state` and the title; red on a planted `replaceState` with `?q=`.
- Attacker: anyone later at the same browser profile or reading proxy and server logs; reach without this: what a member searched for.

**SC5. One caller cannot take the pool.**
- The app pool is pg's default of 10 connections, shared by every route. Fixed one-minute windows let 120 searches arrive in one second, each
  holding a connection up to the 3 s timeout: one member could hold the whole pool for most of a minute. So: at most **1 search in flight
  per account** and **at most 3 in the process**; a request over either is refused at once, 429 `too_many`, never queued on the pool. The
  rate limit stays 120 / 360 a minute under its own action `search`.
- `statement_timeout` is set transaction-local (`set_config(…, true)`) as the transaction's first statement, so the connection goes back to
  the pool without it.
- Worst query: 8 tokens of 32 characters over all of the caller's rows; cost is per row, not per token count in any way that matters
  (the per-row match dominates; a heavy caller with 184k bank rows measured 121 ms for the posted group under SC1, S5; the architect's G is 178–234 ms with policy only). A manager can grow their own rows by import; the timeout and the in-flight caps bound what that buys.
- Red: `tests/db/search-cost.test.ts` holds one search open (test hook) and asserts a second from the same account is 429 and a fourth in the
  process is 429, while a `ledger_read` GET still answers; red on a planted removal of either cap. A request after a timed-out one on the
  same connection runs with no 3 s limit (red on a planted session-level `SET`).

**SC6. Timing: what response time tells a caller about other people's entities.**
- What the ruling's design leaks (S1, S2). The match never runs on a foreign row (the policy filters first), so no foreign **content** is
  measurable. But the policy's array is unknown when the statement is planned, so on a large table the planner seq-scans every row of every
  entity, whatever the caller's share. Measured: a one-seat caller of Persona 1's size, 1.4 ms with no foreign rows, 142 ms with 600k foreign
  bank rows (with their entries and lines); about 0.23 ms per 1,000 foreign bank rows. One request shows the instance's size to tens of
  thousands of rows. Over the internet with a few ms of jitter, a minute of requests within the rate limit (120) narrows it to a few
  thousand rows (unmeasured: jitter estimated, not measured on staging); repeated over weeks it shows how fast the books the caller cannot
  see are growing, and so that entities without the caller's seat exist and are active. Attacker: any account with a seat, an advisor or
  accountant viewer included; with SC2's gap open, an account with no seat at all.
- The stronger design, ruled: SC1's bound membership array. The planner then sees the caller's entities and reads them through the entity
  indexes: 1.9 ms with 600k foreign bank rows (S4) against 1.4 ms with none, and a heavy caller is faster, not slower (S5 121 ms against S6
  157 ms). Cost: one array parameter per statement. `enable_seqscan = off` is not a fix (S3: 100–110 ms whatever the data). A GIN index
  through a definer is worse, not better (the content oracle above).
- What is left: about 0.5 ms across 2.4M foreign rows (index depth, and heap pages shared with interleaved foreign rows). That is the same
  residual every entity-scoped read already has (each filters its path entity through the same indexes), below internet jitter, and
  shows nothing per entity. Not a new accepted risk.
- Red: `tests/db/search-timing.test.ts` (ops area, serial) loads a one-seat caller of 4,500 bank rows and 200,000 foreign bank rows
  interleaved by date, and asserts from `EXPLAIN (FORMAT JSON)` of each searched statement, run as `poly_app` through the composer's own SQL,
  that no node is a Seq Scan on `raw_transaction`, `journal_entry` or `journal_line` and the rows read stay under 3x the caller's own. Plan
  shape, not wall time, so CI runners cannot flake it. Red on a planted build that drops the array (policy only). The ruling's Persona 1
  timing guard stays as written.

**SC7. The response.** As ruling §4–5, tested in `tests/db/search-*.test.ts`: a viewer's body is byte-equal to a manager's for the same rows;
no statement names `raw_transaction_payload` or selects `raw_transaction.memo` (grep test in `tests/layers`, red on a planted select);
custodial numbers come only from `number_mask`; `Cache-Control: no-store`, no `set-cookie`; body strict, ≤ 1 KB, `application/json` only
(SvelteKit's origin check covers the form types; keep `csrf.checkOrigin` on). A Journal ID held only in an entity without a seat answers
exactly as a number that does not exist (red under SC1's planted policy).

**SC8. Hostile query text.** The tokens reach `to_tsquery` as one bound parameter. Red: `tests/db/search-tsquery.test.ts` runs a fixed
corpus (`& | ! ( ) : * ' \ <-> <2>`, quotes, NUL, combining marks, NFKC expanders such as U+FDFA, RTL marks, 33-character tokens, 9 tokens,
Arabic-Indic digits, only punctuation) and 2,000 seeded random strings: never a 5xx, never a database error; red on a planted build that
passes the raw text to `to_tsquery`.
