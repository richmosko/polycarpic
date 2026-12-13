# POLY-216: architect's recommendations on the open design points, and points of my own (architect)

Read with `design-open-points.md` @ `43317f4a`, the lead's picks on POLY-216.md @ `aea1947b`, `seceng-preconditions.md` @ `a789b1bb` and `inventory.md` @ `ab30bd0e`. Tree facts are at `ab30bd0e`. Nothing here is the ruling; the ruling follows ux-216's drawings and the lead's picks.

## 1. On the points going to the Principal (my recommendation for each)

| # | Recommend | Why, in the tree's terms |
|---|---|---|
| D1 | **Equity, `3200 Reconciliation adjustments`**, `system_key = 'reconciliation_adjustments'`, one per entity, seeded by migration into every live entity and into the `base` template. | An unexplained difference is not spending or income. Under 7000 it lands in the living-expense group, where it counts as spending and needs a tax tag it does not have, and an upward plug reads as a negative expense. As posted equity it sits beside Opening Balance Equity, never touches computed Retained earnings or Net income, and is visible on the balance sheet (seceng P1.5). A new `system_key` also widens three lists: `journal_line_12_postable`'s key list (`0052:307`, a `CREATE OR REPLACE` that seceng reviews), `CLOSED_KEYS` (`chart.ts:21`), and the base postcondition (17 → 18). |
| D2 | **Its own dialog, exactly two lines**, with the offset either 3200 (the default) **or** any account on the hand predicate. Linked accounts stay out of New journal entry. | Two fixed lines can be checked in the database the way O1/L4 check an opening, so a hand line on a fed account can never come with arbitrary other lines (what G5's "no line on a custodial the rows do not touch" closed). Allowing a hand-predicate offset serves use case 2 (interest or a fee the feed missed books to its category) without a later reclassification out of 3200, which is closed to free lines. |
| D7 | **As drawn: not offered until the first import.** | "Before the feed starts" is decidable only once a row exists (D6). |
| D8 | **As drawn: one opening balance, then imports.** | Hand lines dated inside the feed's window are use case 1's adjustments; years of itemised pre-feed history double-count against a later backfill (A2) and need their own rules. |
| D11 | **Split resolve transfer to POLY-71.** | No matcher, no pair record, and Cash in Transit never takes a line today (inventory §c); in-loop it costs about one more Full loop. |
| D12 | **No step-up.** | It matches posting an import and a hand entry. An adjustment is chained, attributed, shown on Posted and reversible by Correct entry. A step-up here would be the only one on any ledger write. |

## 2. Points of my own

| # | Point | Recommend / rule | Whose |
|---|---|---|---|
| A1 | **D3's "a break pre-fills the difference" has no data source.** No provider-reported balance is stored anywhere (`grep -ri "reconcil\|current_balance\|available_balance"` over schema, import, ledger, posting, web: none). The card's reconciliation figure exists in DESIGN only. | **Drop the pre-fill this loop**: the manager types the amount. Storing the provider's balance is an import change (worker, schema, a new export column) and belongs with reconciliation. | lead (scope) |
| A2 | **An import dated on or before a linked account's opening balance**, arriving after it (a later backfill of older history). Posting it double-counts history the opening already holds. | **Refused at posting**: the row stays For review with a text that names the opening's date, and the database holds it in a new deferred check on `import` entries (a new function, not a rewrite of `check_import_entry`). The way out is Correct entry on the opening with an earlier date. Nothing to exclude a row exists today, so such rows stay For review until then. | Principal (product behaviour) |
| A3 | **Feed start (D6).** | `min(raw_transaction.posted_date)` over the provider accounts linked to the custodial account, any status. `poly_journal` already holds `SELECT (provider_account_id, posted_date)` on `raw_transaction` and `(custodial_account_id)` on `provider_account` (`0040:38, 42`): no new grant. Rule: the opening's date is strictly before it, held at the opening's insert and at commit. | architect (rule) |
| A4 | **Where the reason lives (D4, seceng P1.4).** | **In the entry's `description`**, so it is chained and exported. The payee cell reads `Balance adjustment · {account name}`, composed on read from the marker and the linked line, not stored. No new column. | architect |
| A5 | **The unmarked-entry refusal.** | A **`CHECK` constraint** on `journal_entry`: `reverses_entry_id IS NOT NULL OR source_ref IN ('import', 'manual', 'opening', 'adjustment')`, added `NOT VALID`. A CHECK fires on every insert under replica mode and cannot be switched off by `DISABLE TRIGGER`. `pg_dump` places a NOT VALID check after the data, so a restore of a ledger holding older unmarked rows loads. No row is read or rewritten. The cost is test fixtures: 41 files (inventory §a.2), and `seedAccounts` gives accounts no parent and no tax tag, so they are off the hand predicate. | architect; the size is the lead's |
| A7 | **seceng's P6.2 finding (`seceng-preconditions.md` @ `d0218ef5`): a manager session can mint a bank row and post an `import` entry against it.** | **Accept form (1): revoke `poly_app`'s INSERT on `raw_transaction`, `raw_transaction_payload` and `import_batch`.** The only inserter of those three tables is the worker's `ingest` (`packages/import/src/ingest.ts:44, 74, 80, 96`, under its job grant). `provider_account` INSERT/UPDATE and `provider_connection` INSERT stay, because the link and connect routes use them (`packages/import/src/link.ts:105`). Test: as `poly_app` with a manager session, an insert into each of the three tables → 42501. Cost: up to 14 fixture files insert into those tables (`grep -rlE "INSERT INTO (public\.)?(raw_transaction\|import_batch\|raw_transaction_payload)"`, `ingest.ts` excluded); those that do it as `poly_app` move to the superuser or the worker role. With A5 and A7 both built, R-46 closes. | architect; the size is the lead's |
| A6 | **D10 "stuck after N days".** | Moot if D11 splits; if kept, N = 3 business days, PRD §5's default (POLY-71). | — |

## 3. A7 in full: every `poly_app` import-chain grant, its callers and its fixtures (tree at `2d4ad852`)

Method: `grep -rnE "INSERT INTO (public\.)?(provider_connection|provider_account|import_batch|raw_transaction|raw_transaction_payload)\b|UPDATE (public\.)?provider_account\b"` over `packages apps tests`, each site classed by the helper that runs it (`must`/`one`/`q1`/`val`/`runAs(db, null, …)` = superuser; `asJob` = `poly_worker` under a job marker; `web`/`withSession`/`t.q`/`c.q` = `poly_app`).

| Grant (`0038`) | Product caller as `poly_app` | Ruling | `poly_app` fixture sites that rely on it | Pins that change |
|---|---|---|---|---|
| `provider_connection` INSERT (:54) | `linkFake`, `packages/import/src/link.ts:93` (connections route, step-up) | **keep** | — | — |
| `provider_account` INSERT (:61) | `link.ts:105` (same route) | **keep** | — | — |
| `provider_account` UPDATE `(custodial_account_id, tracked)` (:62) | `mapAccount`, `link.ts:144` (provider-accounts route) | **keep** | — | — |
| `import_batch` INSERT (:70) | **none** (only `ingest.ts:44, 96`, worker) | **revoke** + drop `import_batch_insert` policy | `tests/db/per-entity-lock.test.ts:65` (the `import` write group of T2); `permission-matrix.json` row `upload-csv-ofx` probe 1 | `tests/db/pgtap/11_poly_app_grants.sql:84–88`; `02_rls_catalog.sql:56` |
| `raw_transaction` INSERT (:77–78) | **none** (only `ingest.ts:74`, worker) | **revoke** + drop `raw_transaction_insert` policy | `permission-matrix.json` `upload-csv-ofx` probe 2 | `11_poly_app_grants.sql:89–` (its column rows); `02_rls_catalog.sql:58` |
| `raw_transaction.provider_category` INSERT (`0050:140`, to `poly_app, poly_worker`) | **none** for `poly_app` | **revoke from `poly_app` only** | — | the `0050` grant's pin, if any |
| `raw_transaction_payload` INSERT (:84) | **none** (only `ingest.ts:80`, worker) | **revoke** + drop its insert policy | — | `11_poly_app_grants.sql` (its column rows); `02_rls_catalog.sql:59` |

**Counts.** Grants revoked: 4 (three tables plus the `0050` column). Product callers that lose a grant: **0**. Fixture sites that insert those rows as `poly_app`: **2** (`per-entity-lock.test.ts:65`, and the matrix row's two probes, whose cells become manager `deny`). Every other fixture site (about 60 across 14 files) inserts as the superuser or under `asJob` and is unaffected. Pins that change: 2 pgTAP files. `import-policies.test.ts` tests the worker's policies under `asJob`; it gains the 42501 case for each revoked insert as `poly_app` (a manager session).

**Finding for the lead (scope, the Principal's at POLY-77): file import brings this capability back by design.** The matrix row `upload-csv-ofx` ("Upload CSV / OFX", manager allow) is the reason the grant exists, and POLY-77 (GA: CSV/OFX file import end to end) will build it. A file a manager uploads is a bank row the manager wrote: whether it is inserted as `poly_app` or by the worker, nothing can tell a doctored file from a real one. So revoking now closes the SQL path until POLY-77, and R-46 closes for this loop. At POLY-77 the honest control is provenance, not prevention: the batch records its source (feed or file) and who uploaded it, and an entry built from a file's rows says so on Posted. I recommend writing that onto POLY-77 now as an acceptance criterion.

## 4. The lead's two asks after the Principal's picks (POLY-216.md @ `4cc2daa7`)

**Ask 1: no addendum.** The ruling is already written on both outcomes: R11 splits resolve transfer to POLY-71 and builds none of its states (§6), and §8 O2 recommends against Match to that entry, with `#review-match` not built. A note on the issue saying the picks match R11 and O2 is enough. The one addendum left stays unused.

**Ask 2: re-splitting a posted import (a dividend that is partly return of capital).**

*Today there is no path, and none is safe to improvise.*
- `correctManualEntry` refuses any original not marked `manual`/`opening` (`not_correctable`, `manual.ts:241`).
- `correctEntry` (`index.ts:87`) has no route. Called directly, its reversal would commit, but any replacement fails: a replacement marked `import` needs linked drafts (`check_import_entry`, "linked to no draft", `0052:186`), and the drafts cannot move to it. A posted draft is frozen (`refuse_posted_draft`, `0040:125`, "a posted draft is frozen"), and its raw row never returns to unposted.
- A hand reclassification (`manual`: debit the dividend category, credit another category) works today for a split between two **categories**. Return of capital is not a category, though: it lowers the security's basis, so its line is on a securities account. That account takes no hand line (G7), and POLY-67 already rules that return of capital and amortisation are `lot_adjustment` rows.

*Smallest correct path: Correct entry on an imported entry.* The cash line stays tied to its bank row, only the manager's lines change, and the return-of-capital part waits for lots.
1. The reversal: as today (mirror lines, no marker, dated as the original).
2. The replacement: marked `import`, dated as the original (G3), with the **same drafts re-pointed** to it in the same transaction. This is a narrow exception to D14: `draft.entry_id` may change only from an entry to that entry's own replacement, by `poly_journal`, in the transaction that writes the reversal.
3. `check_import_entry` re-runs on the replacement unchanged: the locked lines must equal the same raw rows (G5), and the other lines are on P1.
4. The raw row stays posted and the drafts keep their history. S1 extends to `import`: the replacement keeps the original's marker.
5. Return of capital: once POLY-67 exists, the replacement's ROC line is the lot adjustment's ledger side (G7). Until then, Correct entry on an import can re-split only between categories.

*Size (unmeasured):* one migration (the D14 exception and S1 widened to `import`, both seceng-reviewed replacements), one `kind: 'import'` body on the existing correct route, and the review dialog reused in correction mode. That is a Full loop, smaller than this one.

*Owner:* **a new issue, "Correct entry on imported entries"**, in POLY-M2, since a mis-categorised import is an everyday fix. POLY-67 then gains a criterion: a return-of-capital split of a posted dividend is a Correct entry on the import that writes the lot adjustment. Neither POLY-206 nor POLY-211 owns it (POLY-211 ruled imported corrections out of its loop).

## 5. Can an adjustment be dated before the feed? (the lead's question, tree at the 0054 build)

**What the ruling and the build do: yes, it is admitted.** The ruling gives an adjustment one date rule, D1 (no later than UTC today + 1; R1). F1 and `before_feed`/`no_imports` bind the opening only (R7, §3.7). The build follows that: `checkFeed` (`packages/ledger/src/manual.ts:148`) runs only from the opening writer (l.198), and `check_manual_entry`'s adjustment branch in `0054_linked_hand_entries.sql` (l.426–437) checks shape and signs, not the date. So a manager can post any number of adjustments on a locked account dated years before its first import, each with an offset on 3200 or any hand-entry account. That is itemised pre-feed history through the adjustment door, and a later backfill counts it twice, with only the advisory ±1-day duplicate warning in the way.

**Intended?** No. I ruled adjustments as plugs for differences inside the feed's window (use case 1) and never bounded their date from below. It was an omission, not a choice. Under D8 as the Principal picked it, the lead's statement that such an adjustment is refused is the intended behaviour, and the rule should be fixed rather than the statement.

**The smallest rule that closes it: F2, the adjustment twin of F1.**
- **Database** (`app.check_manual_entry()`, the adjustment branch, in 0054 before merge): after the shape check, read feed start for line A's custodial exactly as F1 does. Refuse (23514, `journal entry % is dated before its account's feed`) when there is no raw row, or `posting_date <` feed start.
  - No opening clause is needed: F1 already makes any live opening earlier than feed start, so "on or after feed start" is also "after the opening".
  - SC2's relink worry runs the safe way here: an unlink leaves no raw row (refused), and a relink to a later feed raises the floor.
- **Ledger and route:** `postAdjustment` and `correctManualEntry` (kind `adjustment`) call the feed read at step 5. They answer `no_imports` (422) and `before_feed` (409, `feedStart`), the codes the opening already uses. No new code, no new route.
- **Page (ux):** the Adjust balance Date field takes a lower cap of feed start (`feedStart` is already on the card and chart reads). Its help text and the `before_feed` refusal wording for an adjustment are new copy. The Adjust balance item is disabled before the first import, as `#ca-menu-no-imports` already draws for the opening.
- **Tests (qa), 5 cases:** dated the day before feed start (refused); on feed start (commits); no raw row at all (refused); a raw row only **unposted** setting feed start (the bound still holds); the route answers `before_feed` with `feedStart` and `no_imports`. Each is shown red against the current 0054.

**A consequence the Principal should hear with it:** a custodial account that has never had a feed (created by hand, POLY-192) then takes no adjustment and, by D7, no opening, and no `manual` line either (the hand predicate excludes custodial accounts). Its balance cannot be set by hand at all. That is already true of the opening today; F2 extends it to adjustments. If the Principal wants such accounts usable, the rule becomes "feed start, or no lower bound when the custodial has never had a provider account". That is a one-line difference, but it needs a ruling on what "never linked" means.

**Cost with the addenda used.** This changes a rule, so under the ruling budget it reopens the ruling once, re-issued whole. That means one consolidated ruling folding Addenda 1–2, this F2 and the text fixes; the rest is unchanged, a doc task of mine. The build cost is small because 0054 is unmerged and is edited in place: about 8 lines in one function (seceng reviews the diff against its 0054 body), about 5 lines in `manual.ts`, one date cap and two texts in DESIGN, and 5 test cases.

## 6. Hand entries on custodial accounts with no feed (a sizing sketch, not a ruling)

### 6.1 What locks a custodial account today, and since when

| Path | Lock | Since |
|---|---|---|
| `manual` (New journal entry) | the hand predicate requires `custodial_account_id IS NULL`: `journal_line_13_manual` L3 and `check_manual_entry` M1; `entryAccounts` `takes = 'custodial'` | 0053 (POLY-211 A2) |
| Imports, manager lines | P1 skips custodial lines (`0050:510`, restated `0052`), and the custodial rule allows only the locked account of a custodial the rows touch ("anything else is a transfer that skips matching", `0052` `check_import_entry`) | 0040 (POLY-191 ruling §3), 0050, 0052 |
| `opening` | O1/L4 admit a locked account only with a feed: F1 and D7 refuse an account with no raw row | 0054 |
| `adjustment` | locked accounts only; F2 (picked) refuses an account with no raw row | 0054 |
| Every line | `journal_line_12_postable` does **not** lock custodial accounts (`0052:303–307`) | — |
| Securities sub-accounts | excluded from every hand path (G7, lots) | 0053 |

So a custodial account is locked **for being custodial**, by the hand predicate (0053) and the import custodial rule (0040). A hand-added custodial account (Add account → "held at a bank?" Yes) with no feed takes no `manual` line. After 0054 with F2 it also takes no opening and no adjustment. Nothing can set its balance.

### 6.2 The smallest sound rule: locked by its feed, not by being custodial

One date per custodial account, **`S`, the feed start**, and one rule for every hand path:

- **`S` is stored, not computed:** a new column `custodial_account.feed_start date NULL`. It is set **once**, at the account's first link to a provider account, to the date the manager picks there (the Principal's POLY-210 Q6). It is never changed or cleared afterwards, by unlink or relink alike; a `poly_journal`-owned guard refuses any change once set. `NULL` means "never fed".
- **Why stored:** POLY-216's computed `S` (`min(raw_transaction.posted_date)`, A3) moves earlier whenever a backfill brings older rows, so hand lines already posted on or after the new `S` become double counts that nothing can refuse after the fact. A stored `S` cannot move.
- **The rule, for a locked account of a custodial with feed start `S`:**
  - `manual` line, `opening`, `adjustment` with `S` NULL: allowed, with the hand rules of 0053/0054. `opening` keeps one live per account and F1's "before any live non-opening line" clause.
  - `S` set: `manual` and `opening` only dated **before** `S`; `adjustment` only **on or after** `S` (F2 with the stored date).
  - Imports: a raw row dated before `S` is never posted (Q6: "kept but never offered"), held in the database as R8 is now.
- **Unlink and relink:** `S` survives both. An account once fed stays "fed from `S`" forever, so unlinking cannot reopen hand lines over imported dates, and relinking to another provider cannot move `S`.
- **Imports' custodial rule (transfer skips matching) is unchanged:** an import's manager line still cannot name another custodial account. Transfers between a fed and an unfed account wait for POLY-71.
- **Where it lands:** the hand predicate (three copies held equal: `postableAccounts` is unchanged, `entryAccounts` and L3/M1 gain "or a locked account whose custodial has `S` NULL or `S` > the entry's date"), F1/F2/R8 read `S` instead of computing it, and the link route takes `feedStart`.

### 6.3 What must hold when an unfed account is later linked

1. **`S` is picked at the link and must be after every live hand line on the account**: later than the latest `posting_date` of a live `manual`, `opening` or `adjustment` line on its locked account. The link route refuses otherwise. The database holds it in a guard on `provider_account`'s `custodial_account_id` UPDATE, under the entity's counter lock, so a hand post and a link serialise.
2. Raw rows the feed delivers dated before `S` are kept, never posted (Q6). The posting gate and the import check refuse them, and For review marks them.
3. The link writes `S` and the existing audit row (`provider_account_50_audit`) in one transaction.
4. **Until Q6 is built, the sound interim is the opposite:** linking a custodial account whose locked account holds any live hand line is **refused**. "Remove nothing; it can't be linked until start dates exist." Without that, the first link computes `S` from the feed's rows and silently double-counts the hand history.

### 6.4 Size and risk

| | Folded into POLY-216 | Its own loop (next) |
|---|---|---|
| Schema | `feed_start` column + set-once guard + link guard (two triggers, one definer), F1/F2/R8 rewritten to read `S`, L3/M1 widened: a further rewrite of 0054 (unmerged) | one migration of its own on top of merged 0054 |
| Routes and pages | the map route takes `feedStart` (POLY-194/205's link screens, step-up path); the picker lists unfed custodial accounts; the link dialog gains a start date and a refusal | same |
| Tests | the hand-predicate parity test (three copies), POLY-211's guard tests re-run, the link race, set-once, unlink/relink, and about 20 new cases | same |
| Security | reopens SC4, SC5 and SC12 and touches the link route (a step-up path, POLY-205) | a fresh condition set, scoped |
| Ruling | a re-issue, with F2's wording replaced by the `S` rule | POLY-216 re-issues with F2 as picked; the new loop supersedes F2's computed `S` with the stored one |
| Estimate (unmeasured) | +50–70 % of POLY-216's cost, on a build already past green-in-part, with the most security-sensitive route in the app added late | a Standard-to-Full loop, smaller than POLY-216 |
| Risk | high: mid-build rewrite of reviewed guard functions plus a step-up route; the interim of 6.3.4 is needed anyway if Q6's picker slips | low: 0054's rules stand and are only re-pointed from a computed `S` to a stored one |

**Recommendation:** its own loop, right after POLY-216, carrying POLY-210 Q6 (the start date at linking) with it, since the two are one rule. POLY-216 ships F2 as picked. Never-linked custodial accounts stay unable to take hand entries until then, as they have been since 0053. If the Principal wants them usable before that loop, the smallest safe step inside POLY-216 is: the hand predicate admits a locked account whose custodial has no provider account and no raw row, together with 6.3.4's link refusal. That is about +30 % of POLY-216, and it reopens the same reviewed functions.

## 7. The backup seed's unmarked entries (`tests/infra/backup/ledger-seed.ts`, gate-run.md §4 @ `b3987baa`)

**Rule: every non-reversal seed entry carries `'manual'`; the reversal `rv` carries none. No guard-off.**

| Entry | Marker |
|---|---|
| seed-A 1, 2, 3 (`en`) | `'manual'` |
| seed-A 4, `rv` (`reverses_entry_id = en`) | NULL (the CHECK's reversal branch; L0 refuses a hand marker on a reversal) |
| seed-A 5, `rp` (`replaces_entry_id = en`) | `'manual'`, the same as `en`, so S1 holds; R1 holds because `rv` commits earlier in the same `DO` block |
| seed-B 1, 2 | `'manual'` |
| seed-T 1 | `'manual'` (purged afterwards; the purge's DELETEs are untouched by the CHECK) |

**Why `'manual'` passes with every guard armed (0053's rules read against the seed):**
- **L3 / M1, the hand predicate:** `cash` is the entity's Suspense (asset, `system_key = 'suspense'`, parent set), which the predicate admits by name. `sales` and `fees` are income and expense categories with no system key, a parent and a tax tag.
- **L2 / C1:** USD lines, with base equal to native and no rate.
- **D1:** dated 2026-03-02, in the past.
- **L1:** `rv` mirrors `en` line by line.
- **Identity:** the session identity is already inserted.
- Not `'import'`: that needs drafts and raw rows (`check_import_entry`). Not `'opening'`: that needs a 3100 line.

**Smallest change:** `post()` writes `source_ref` itself. It is `'manual'`, or NULL when `extra` starts with `reverses_entry_id`. That is one column and one value in the template; the five call sites and their `extra` stay as they are.

**What it keeps:** SEED stays 2 entities, 7 entries, 16 lines (no entry or line added), with the same numbers and the same amounts. The chain covers `source_ref`: the seed's hashes change, but the drill recomputes them and pins none.

**Other writers outside `tests/db` and `packages` (git grep at this sha):**
- **Entry inserts:** none beyond this file. The two e2e fixtures (`custodial-fixtures.ts`, `export-fixtures.ts`) already pass `sourceRef: 'opening'`. `apps/web` writes through the posting route (`'import'`).
- **Updates:**
  - `global-setup.ts`, `ledger-check.test.ts` and `ledger-read.test.ts` run UPDATEs under `chainFault`, or with named triggers off, on seed rows.
  - The CHECK is re-tested on an UPDATE. These rows will be marked, and none of the UPDATEs writes `source_ref`, so they pass unchanged.
  - Before the seed fix, those UPDATEs would fail too. That is the same root cause, not a second writer.

**Owner:** qa-216 edits `ledger-seed.ts`. The backup job runs in CI only.

## 8. The route answer for R10's refusal (an import dated on or before the opening)

**Gap:** `check_import_opening` raises 23514 `raw transaction % is dated on or before its account's opening balance` at commit. No refusal map holds that text, so both post routes answer 500. The page now disables Review on a `beforeOpening` row (8bfe209d), so the answer is only a backstop: an opening posted after the page loaded, or a direct call.

**Ruled: the smallest answer that is not a 500 goes through the existing gate path. No new route and no new body field.**
- **Ledger** (`packages/ledger/src/errors.ts`, the journal `BY_MESSAGE` map): one row, `['23514', whole("raw transaction % is dated on or before its account's opening balance"), 'G3', 'before_opening']`. `JournalRefusal['code']` gains `'before_opening'`. G3 is the dates gate (`dates_differ`).
- **Posting** (`refusals.ts` `refusalOf`): a journal refusal with code `before_opening` becomes `RefusalCode 'before_opening'`, with gate G3 and check `before_opening`. `CHECK_CODES` (`checks.ts`) gains `'before_opening'`.
- **Single post** (`POST …/drafts/post`): **409 `{code: 'before_opening'}`**. `answerRefusal`'s `STATUS` gains `before_opening: 409`. The body is the code alone: the page already holds the row's `beforeOpening` (`journalNumber`, `date`), and on a 409 it re-reads the list, which refreshes that field. Carrying the opening's number and date would need a second read after the rollback, for the race case only. `posting.gate_failed` logs `gate: 'G3'` as it does for every gate.
- **Bulk** (`POST …/drafts/post-selected`): the refused row's result is `{rawTransactionId, status: 'needs_review', gate: 'G3', code: 'before_opening'}`. The other rows post or answer as before, and the batch does not stop. This is the existing `refusal.gate` branch of `postSelected`; no new status. The HTTP answer stays 200 `{results}`.
- **Counts:** `ERROR_CODES` 48 → **49** (`before_opening`). Registry operations unchanged (38 by `method:` count). `openapi.json` is regenerated: the 409 description of `drafts/post`, and the `CHECK_CODES` enum on the bulk row result.
- **Page (ux-216 writes the text):** the single post's 409 `before_opening`, and the bulk row's `needs_review` with `code: 'before_opening'`. Both show the `#for-review-before-opening` explanation (way out: Correct entry on the opening with an earlier date) after the list re-reads.
- **Tests (qa), 4 cases:**
  1. Single post of a row dated **equal to** the opening → 409 `before_opening`; no entry, draft or raw status written.
  2. Bulk of three rows with the middle one refused → `[posted, needs_review G3 before_opening, posted]`.
  3. `refusalOf` maps the exact text and SQLSTATE, and a different 23514 text stays null (a 500).
  4. The openapi contract test passes after regeneration.

  Each of the first three is shown red against the tree without the map row (a 500 / `failed`).
- **Security:** no new disclosure. The code says only that the row is dated on or before an opening, which the same manager already reads as `beforeOpening`.
