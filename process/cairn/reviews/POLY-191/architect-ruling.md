---
kind: review
issue: POLY-191
sub-issue: POLY-191c
author: architect
base: 840dbce7
status: ruling (design at cb49825e, conditions at 840dbce7)
---
# POLY-191 ruling: import drafts, review and post

Sources: POLY-191 decisions 1 to 11 and the lead's picks (2c93e053); seceng conditions D1 to D57 with addenda 1 to 5 (`seceng-conditions.md`); the design at cb49825e (23 states); my inventory (`architect-inventory.md`). Every seceng condition is adopted as written unless §9 names it. Where this ruling names an error text, the test takes this text. "(unmeasured)" marks a number nobody has timed.

## 1. Shape

- **Read (W1 + W5, D34 re-issued).** The For review list is `raw_transaction` with status `unposted`, LEFT JOIN `draft`. The suggestion is computed on read in `packages/posting`, under the reader's session. Nothing is written on read.
- **Write.** A `draft` row is written only inside a manager's save, post or group, in that action's own transaction (D34, D45). Posting goes through `@poly/ledger.postEntry` (D1). The raw row flips by trigger (D4).
- **Layers.** posting stays L4 with allow `db, import, ledger, securities` (unchanged). One new public subpath, `@poly/posting/checks`: pure, importing nothing (no workspace package, no `node:` module), holding the gate ids, the failure codes and the check texts. `layers.json`: posting `subpaths: ["checks"]`; web's allow-list gains `posting/checks`. Worker is unchanged (D2).

## 2. Schema: migrations 0039 and 0040

`0039_posting_tables.sql` (with `packages/db/src/schema/posting.ts`; `import.ts` changes for the rename) and `0040_posting_rules.sql` (grants, policies, triggers, ending on poly_owner as 0038 does).

**`draft`** (D44, D16, D17, D18, D19 amended):
- `id uuid pk`, `entity_id uuid NOT NULL`, `raw_transaction_id uuid NOT NULL`, `offset_account_id uuid NULL`, `memo text NULL`, `entry_id uuid NULL`, `version integer NOT NULL DEFAULT 1`, `actor_kind text NOT NULL`, `actor_id uuid NOT NULL` (FK user), `created_at`, `updated_at`.
- Keys: `UNIQUE (raw_transaction_id)` (D10), `UNIQUE (entity_id, id)`. Composite FKs `(entity_id, raw_transaction_id)` → raw_transaction, `(entity_id, offset_account_id)` → ledger_account, `(entity_id, entry_id)` → journal_entry; all NO ACTION.
- CHECKs: `draft_memo_check` 1 to 500 characters; `draft_memo_text_check` (D31's pattern); `draft_actor_kind_check` `= 'user'`.
- No column references `rule` (D19 amended).

**`rule`** (D26, D28, D49, D51, D19 amended):
- `id`, `entity_id`, `match_kind text NOT NULL` (CHECK `IN ('equals','starts_with','contains')`; only `equals` is created this loop), `pattern text NOT NULL`, `offset_account_id uuid NOT NULL`, `source_raw_transaction_id uuid NOT NULL`, `version integer NOT NULL DEFAULT 1`, `created_by uuid NOT NULL`, `created_at`.
- CHECKs: `rule_pattern_check` 1 to 100; `rule_pattern_text_check` (D31).
- `UNIQUE (entity_id, match_kind, pattern)`; composite FKs to ledger_account and raw_transaction.
- No `auto_post`, no name, no provider-account scope and no amount fields (D3; POLY-197 adds them).

**`raw_transaction` rename** (decision 11): `UPDATE … SET status = 'unposted' WHERE status = 'draft'` as owner, then replace `raw_transaction_status_check` with `IN ('unposted','posted')` and set DEFAULT `'unposted'`. The freeze trigger only stops posted rows, so the UPDATE passes.

**Ledger text** (decision 2): `journal_entry_description_text_check` and `journal_line_memo_text_check`, both `!~` D31's pattern as at 9fa4d134. The constraints are added as validating; a planted row fails the migration (§8 test).

**Card leg index:** `ledger_account_custodial_liability_key`, UNIQUE `(custodial_account_id)` WHERE `custodial_account_id IS NOT NULL AND class = 'liability'`. It makes D12's lookup single-valued; every card has exactly one today (custodial.ts:129).

**Locked-leg lookup** (D12 asks the ruling to name it), used by the trigger and by `ledger.lockedLegAccounts`:
- `credit_card`: the `ledger_account` with that `custodial_account_id` and `class = 'liability'`.
- `checking`, `savings`, `brokerage`: the one with `nature_class = 'cash'`.
- `crypto_wallet`, `tax_authority`: none. Their rows cannot post this loop (app code `unsupported_account`).

## 3. Database rules (0040)

| Object | Kind, owner | What | Text (SQLSTATE) |
|---|---|---|---|
| `raw_transaction_80_change` | BEFORE UPDATE, invoker, ENABLE ALWAYS | D5 | `a raw transaction changes only from unposted to posted` (42501) |
| `app.flip_raw_posted()` on `draft` AFTER UPDATE OF entry_id | definer poly_journal; policy `raw_transaction_journal_flip` FOR UPDATE TO poly_journal; `UPDATE (status)` to poly_journal only | D4 | — |
| `draft_10_stamp` | BEFORE INSERT OR UPDATE, invoker, ENABLE ALWAYS | D16 (amended): reads own `app.tx_identity`; bumps `version` on UPDATE (D44) | `drafts need a signed-in user` (42501) |
| `draft_20_own_entry` → `app.draft_link_own_entry()` | BEFORE UPDATE OF entry_id, definer poly_journal (reads `created_txid`, which poly_app cannot) | D11 | `draft % can only link an entry of its own transaction` (42501) |
| `draft_90_frozen` | BEFORE UPDATE OR DELETE, invoker | D14 | `a posted draft is frozen` (42501) |
| `journal_entry_40_import`, `draft_40_import` → `app.check_import_entry()` | deferred constraint triggers, definer poly_journal | D10, D12, Q3 | D10's three texts; D12's three texts; and `journal entry % posts to a custodial account its raw transactions do not touch` (23514) |
| `rule_10_stamp` | BEFORE INSERT, invoker | forces `created_by`; D28 cap under `pg_advisory_xact_lock(hashtextextended('rule:' \|\| entity_id, 0))` | `rules need a signed-in user` (42501); `rule limit reached` (54000) |
| `rule_50_audit` → `app.audit_rule_change()` | AFTER INSERT OR DELETE, definer poly_govern | D29 amended | — |
| TRUNCATE refusals on `draft` and `rule` | `app.refuse_truncate()` | D6 | as built |

- The new D12 line (§9 item 1): an imported entry's line on any custodial-linked account must be the locked account of a custodial its raw rows touch. Without it, an offset line could move a second custodial account's balance, a transfer that skips matching (POLY-71).
- The import marker (D10) is `source_ref = 'import'`.
- Every trigger on `draft` and `rule` and the new ones on `journal_entry` are ENABLE ALWAYS.
- Grants for `poly_app`:
  - `draft`: SELECT; INSERT `(entity_id, raw_transaction_id, offset_account_id, memo)`; UPDATE `(offset_account_id, memo, entry_id)`.
  - `rule`: SELECT; INSERT `(entity_id, match_kind, pattern, offset_account_id, source_raw_transaction_id)`; DELETE.
- Policies as D13, D17 and D19 amended. Nothing names poly_worker (D2).

## 4. Package seams

**`@poly/ledger`** (backend):
- `postableAccounts(tx, entityId)` → `{id, number, path, class}[]`. An account is postable as an offset when `custodial_account_id IS NULL`, `tax_tag IS NULL`, and either `class IN ('income','expense')` or `class = 'asset' AND nature_class IS NULL AND number NOT IN ('1','15')`. `path` joins names with " › ". Against the seeded chart (0036:58-73) that gives `4 Income`, `5 Expenses` and `19 Suspense`, plus any other asset (`1-NNN`, §3.6) and any income or expense account added later.
  - Excluded: the roots `1`, `2`, `3`; the nature parents `11` to `14` and `21` (custodial sub-accounts hang under them); `15` Cash in Transit (POLY-71's); `31` Opening Balance Equity; and `41` and `42`, the realized-gains accounts. ARCH §3.6 keeps 41/42 tied to `lot_match` rows of kind sale, so the ledger totals equal Form 8949's sections. A bank row posted there would break that tie with no lot behind it. The drawn picker lists 41 and 42; this ruling removes them (§6).
- `lockedLegAccounts(tx, entityId, custodialIds)` → `Map<custodialId, accountId | null>`, the §2 lookup.
- `entrySummaries(tx, entityId, entryIds)` → `{id, journalNumber, postingDate, actorId, createdAt}[]`. The journal-SQL lint keeps any `journal_entry` text inside packages/ledger, reads included (plugin.mjs:193).
- `validate` refuses `description` or a line `memo` matching D31's pattern: `LedgerInputError('bad_text', 'description and memo take no control or bidirectional characters')`. A new `LedgerInputCode`.

**`@poly/posting`** (backend):
- `reviewList(tx, entityId)` → `{forReview: ReviewRow[], posted: PostedRow[], counts: {forReview, posted}, lastImportAt}`. For review holds at most 500 rows and Posted at most 100 (D54), newest bank date first, each limited in the query (unmeasured). Select all selects the loaded For review rows. `PostedRow.postedBy` is `{kind: 'member', name} | {kind: 'former'} | {kind: 'manager'}`, resolved in the load. A viewer's rows are always `{kind: 'manager'}` and carry no name and no `actor_id` (D54); `entrySummaries`' `actorId` never leaves the server. The counts are separate `count(*)`s.
- `save(tx, entityId, rawTransactionId, {draftVersion, offsetAccountId, memo, createRule})` → `{draftVersion}` (D45, D48 to D50).
- `confirm(tx, entityId, entry)` → `{status, journalNumber?, gate?, code?}`. Used by the dialog, inline Post and each row of Post selected (D35); the route opens one `withSession` per call (D38).
- `removeRule(tx, entityId, ruleId, ruleVersion)` (D52).
- `cleanBankText(s, max)` (D31) and `rulePattern(payee)` (D49), one module (`text.ts`), used by display, description and pattern alike.
- Precedence (D37): equals, then starts_with, then contains; then the longer pattern; then the most recently created; then the lowest id.

**`@poly/posting/checks`:** `GATES`, `CHECK_TEXT` (the designer's table, keyed by code), and `evaluate(entryInput)`, which yields the GateResult `{ok, checks: [{gate: 'G1'…'G6', pass, code}]}`. The client runs G1 and G3 live from it; the server runs all six from it before posting, and maps database refusals onto the same codes:

| Gate | App codes | Database refusal mapped to it |
|---|---|---|
| G1 | `needs_account`, `unbalanced`, `nothing_to_post` (a group netting to zero leaves fewer than two lines) | `check_entry_balanced` texts |
| G2 | `wrong_entity` | 23503 on an account FK, answered `invalid_account` |
| G3 | `dates_differ` | D12's date text |
| G4 | `already_posted` | D10, D11, D14 texts |
| G5 | `bank_line_mismatch`, `unmapped_account`, `unsupported_account`, `currency` | D12's texts, and §3's new line |
| G6 | `not_manager` | stamp 42501 `journal entries need a signed-in user`, or row security |

**Entry built by confirm.**
- Per custodial: one locked line = Σ of that custodial's consumed raw amounts, same sign, `currency` = the rows' currency, base = native, no fx.
- Per distinct offset account: one line = −Σ of the rows using it.
- A line that nets to zero is omitted, and G5 reads a missing locked line as 0.
- `description` = the memo sent, else `cleanBankText(payee)` for one row, else the designer's group default. `source_ref = 'import'`. `postingDate` = the rows' one bank date.
- Groups are single-currency; a mixed selection is G5 `currency`, refused before the dialog like mixed dates.

## 5. Routes (apps/web; registry 20 → 24)

| Route | Use | Body | Answers | Rate (D42, D45, D52) |
|---|---|---|---|---|
| `POST /api/v1/entities/{id}/drafts/post` | dialog, group, inline Post | `{rows: Row[1..200], memo?, create_rule?}`: one entry; more than one row is a group, at most 200 (D32); `create_rule` only with exactly 1 row and a saved or chosen account (D48) | 200 `{status: 'posted', journal_number}`; 400 `invalid`; 403 `forbidden`; 404 `not_found`; 409 `already_posted` / `stale`; 422 `{code: 'gate_failed', gate}`, `invalid_account`, `rule_not_possible`, `rule_limit_reached`; 409 `rule_exists`; 429 `too_many` | 60/min |
| `POST /api/v1/entities/{id}/drafts/post-selected` | Post selected | `{rows: Row[1..100]}` (D39), each its own entry; the browser sends a larger selection in sequential parts of at most 100 and adds up the results; `create_rule` refused (400) | 200 `{results: D40}`; 400/403/404 before any row (D39) | 6/min |
| `PUT /api/v1/entities/{id}/drafts/{rawTransactionId}` | save, revert, save + create rule | D45 + `create_rule` | D45's list | 120/min |
| `DELETE /api/v1/entities/{id}/rules/{ruleId}?version=n` | remove the rule that filled a row | none | D52's list | 30/min |

- `Row` = D36: `{raw_transaction_id, draft_version, basis, offset_account_id, side, memo, amount, posted_date}`. `basis` is `{rule_id, rule_version}` or `{saved: draft_version}`. The dialog route also takes `{chosen: true}`: an account picked in the dialog and posted without a save, with `draft_version` still checked. Post-selected refuses `chosen` (400), which holds D36's rule that a hand-picked, unsaved account goes through the dialog.
- Error bodies stay `{code}`, plus `gate` on a 422 (lead's pick). After a 409 the page reloads; the reloaded row names the poster under G4-b.
- `apps/web/src/lib/server/rate-limit.ts` today has one limit for every action (`PER_ACCOUNT = 10`). It gains per-action limits and the four actions `post`, `post_selected`, `save`, `rule_remove`.
- Page: `apps/web/src/routes/transactions/+page.server.ts` loads `reviewList`, plus `postableAccounts` for managers only. It takes the entity and role from `parent()` as `custodial-accounts` does. Names of posters come from `app.my_entity_members()` for managers. A viewer gets "A manager", and a departed member "A former member" (decision 10).
- No route or load selects `raw_transaction_payload` (D21).
- The Posted tab's load issues no write (D54; D34's write-count test covers it). Posted rows reach `journal_entry` only through `ledger.entrySummaries`, joined to `draft` and `raw_transaction` in posting.
- D56 client boundary: in `apps/web`, `@poly/posting` (the root) may be imported only by `**/+page.server.ts`, `**/+server.ts` and `src/lib/server/**`. Everything else, `.svelte` files and `src/lib/transactions/**` included, may import only `@poly/posting/checks`. This is a named restriction in `scripts/layers/generate.mjs` (no new mechanism: the confinement form `layers.json` already uses), so a planted root import from client code goes red in the lint.

## 6. Drawn states → route and data (import-review.html @ cb49825e, 23 states)

L = the page load (`reviewList`, plus `postableAccounts` for managers). P = `…/drafts/post`. PS = `…/drafts/post-selected`. S = the save PUT. RR = the rule DELETE. C = `@poly/posting/checks`, run in the browser.

| State | Route | Data |
|---|---|---|
| #for-review | L | forReview rows. A rule-filled row has `basis {rule_id, rule_version}` and a row Post. A saved row has `{saved: draft_version}`, its "Changed from rule" line from `offset_account_id IS NOT NULL` (D44), and "Use rule's account" (S with null). A row with no rule and nothing saved shows "No account yet", Review only |
| #loading | L, streamed | none |
| #empty-new | L | both counts 0 |
| #caught-up | L | forReview 0, posted > 0; `lastImportAt` = max `import_batch.finished_at` over `done` batches |
| #selected | client selection; Post N → PS, Group → dialog → P | row dates and bases from L |
| #selected-mixed | client; PS sends only the ready rows; grouping refused by C (G3 `dates_differ`) | as above |
| #group-over-cap | client: grouping refused over 200 (D32); Post 240 → PS in parts | as above |
| #post-many | PS, 140 rows as 100 + 40, one running count | D40 results summed |
| #bulk-result | PS results | D40 per row: posted + Journal ID; `changed`, `already_posted` (with the poster under G4-b, D40 amended), `needs_review` + gate code, `not_attempted`, `failed`. Text from C's table |
| #review-pass | L + C live; Post → P | lines built as §4 |
| #bank-details | L | §6a |
| #rule-override | client; Save draft → S; Post → P with `basis {chosen}` | — |
| #rule-remove | RR with the rule's version | the "and 1 other" count comes from the loaded rows whose basis names that rule, with no saved account |
| #gate-fail | C (G1 `needs_account`) | — |
| #create-rule | S or P with `create_rule: true` (D48), shown only when the row's basis names no rule | — |
| #group | P with n rows; no Save draft (a group is never saved) | per-custodial and per-account sums (§4) |
| #posting, #posted | P in flight; 200 → toast; View → Posted tab | `journal_number` from P |
| #refused | P 409 `already_posted` → the page reloads L | the reloaded row names the poster (G4-b) |
| #viewer, #viewer-dialog | L as viewer | no accounts, no checkboxes, no actions; Bank details shown (D57) |
| #posted-tab | L | posted rows: payee, amount, offset account path, Journal ID, poster's name (manager) |
| #posted-tab-viewer | L as viewer | as above with `postedBy {kind: 'manager'}`, no name, no `actor_id` (D54) |

Against the screen:
- **The account picker.** All five drawn accounts exist in the seeded chart (0036:58-73: `4`, `41`, `42`, `5`, `19`). By §4's rule, `4 Income`, `5 Expenses` and `19 Suspense` are postable, and `41` and `42` are not. The designer drops the two realized-gains accounts from the drawn list.
- **The workflow section's "Plaid category" pre-fill** is not in this loop: suggestions come from rules only (POLY-65 holds the aggregator's category).
- **The "show N" selector and the account filter** are not drawn on import-review and are not built.
- **#create-rule** is offered only when no rule filled the row. That keeps D51's `rule_exists` reachable only by a race.

**§6a Bank details fields** (the drawn panel: description, reference where there is one, import time; for every role). Each comes from a column a viewer already reads (D57, D21):
- **Description**: `raw_transaction.payee`, in full, cleaned under D31. `ingest` stores the adapter's payee exactly as sent (`ingest.ts:72`; the hash normalises its own copy only), so this is the bank's own text, and it is NOT NULL. The row's title shows the same field truncated.
- **Reference**: `raw_transaction.provider_txn_id`. The drawn panel shows it "where there is one", so a NULL omits the line.
- **Imported**: `import_batch.started_at` through `batch_id`, NOT NULL. Not `finished_at`, which is NULL while a batch runs; a raw row commits with its batch, so the two differ only by the run's length.
- `raw_transaction.memo` is not drawn and is not sent this loop. The fake stores NULL; a real adapter's memo is the designer's to place when POLY-77 brings one.

## 7. Standing guards this build moves (qa pins, builders do not loosen)

- pgTAP `02_rls_catalog.sql` and `11_poly_app_grants.sql`: add the §3 grants. "Neither role gets status on raw_transaction" stays true.
- `14_import.sql`: the status value.
- `packages/db/sql/definers.json`, 94 → 98: `flip_raw_posted`, `draft_link_own_entry`, `check_import_entry` (poly_journal, execute []), and `audit_rule_change` (poly_govern, execute []).
- `infra/postgres/gate-check.sql`: the trigger-definer list (l.84-86) gains the same four.
- `permission-matrix.json` (architect, POLY-191c):
  - new row `read-drafts-rules` (draft, rule; viewer, manager, owner allow; select probes);
  - probes on `draft-write` and `chart-rules-edit` (insert);
  - `rule-auto-post-opt-in` gets `requires: ["app.set_rule_auto_post"]`, so it stays inactive;
  - the matrix seed gains a raw row, a draft and a rule per entity (qa, `tests/db/helpers/matrix.ts`).
- `DB_AREAS` tenancy: the new `tests/db/posting-*.test.ts` files, and paths `/^packages\/posting\//` and `/^apps\/web\/src\/routes\/transactions\//`.
- The restore drill's `LEDGER_TRIGGERS` stays as is in this loop. Adding the raw freeze and posted-draft triggers is a required item on POLY-109 (Principal's decision 12, POLY-191 @ 7471e988).
- Purge: none, per D7. The pre-existing gap is the lead's to file (POLY-114).

## 8. Tests (qa; the seam first)

Backend publishes the seam first, as stubs that throw `not built` (§4 signatures, `checks.ts` complete). qa writes red against it. One thin slice (single-row dialog post, viewer list) goes green before the rest (tests-meet-a-build-early).

- Every §9 wrong-build case in seceng's conditions (1 to 47, after Addendum 1's RR6), with §3's texts.
- Mine:
  - A. The rename: the migration over a planted `draft`-status row leaves it `unposted`, and a posted row unchanged.
  - B. Ledger text: a planted entry description with U+202E fails the migration's constraint add (run against a scratch copy); `postEntry` with a bidi memo throws `bad_text`; one case per D31 range.
  - C. The new D12 line: an imported entry with an offset on another custodial's cash account fails at COMMIT; positive twin on an expense account.
  - D. Zero net: two rows of +5 and −5 on one custodial with different offsets post with no locked line; a group netting to zero overall is G1 `nothing_to_post`.
  - E. `@poly/posting/checks` imports nothing (static scan of its import list; red on a planted `@poly/db`, `@poly/ledger`, `@poly/secrets`, `@poly/import` or `node:` import; D56). A planted `@poly/posting` root import in a `.svelte` file under `apps/web` goes red in the lint, with a positive twin in a `+page.server.ts`.
  - H. D54's viewer canary: the posting manager's display name is absent from a viewer's load response and page, and the response has no `actor_id` key; the manager's response carries the name (positive twin).
  - I. D55: a catalog test pins the CHECK's exact values `('unposted','posted')` and the DEFAULT.
  - F. The card's liability leg posts; a crypto wallet's row is `unsupported_account`; an unmapped row is `unmapped_account`, and by hand it fails D12's first text.
  - G. Posted tab: a viewer sees "A manager" and never a name; a manager sees names; a departed poster reads "A former member".
- e2e (`apps/web/tests/e2e/transactions.spec.ts`): dialog post, inline Post, Post selected with one changed row, save and revert, create rule then remove, viewer read-only. Raw rows are seeded through `@poly/import`'s `ingest` with the fake adapter, never by journal SQL.

## 9. Departures from seceng's text (for seceng's review)

1. D12 gains a fourth refusal (§3, "posts to a custodial account its raw transactions do not touch").
2. D5's text names `unposted` (decision 11).
3. D39's select-all bound ("at most the loaded rows, and at most 100") is read as: select all takes the loaded rows (at most 500), and Post selected sends them in parts of at most 100, so every request stays within D39's 100. Six parts a minute (D42) covers the 500. seceng is ruling on D39 for #post-many; this reading holds unless that ruling says otherwise.
4. D52's `{rule_id, rule_version}` travels as the path id and `?version=`.
5. D11 and D4 are owned by poly_journal, the existing NOLOGIN ledger definer owner, so no new role and no change to gate-check's role-membership set (l.102).
6. D57 maps the bank's description to `memo`. This ruling maps it to `payee`, which holds the bank's own text for every adapter, the fake included, and is NOT NULL (§6a). `memo` is not sent this loop. Both are viewer-readable columns, so D57's reach is unchanged. The import time follows D57 (`started_at`).

## 10. Who builds what

| Sub-issue | Owner | paths |
|---|---|---|
| POLY-191d | backend-lead | `packages/db/migrations/0039_posting_tables.sql`, `packages/db/migrations/0040_posting_rules.sql`, `packages/db/migrations/meta/**`, `packages/db/src/schema/posting.ts`, `packages/db/src/schema/import.ts`, `packages/db/sql/definers.json`, `infra/postgres/gate-check.sql`, `packages/ledger/src/**`, `packages/posting/**`, `layers.json`, `scripts/layers/generate.mjs`, `scripts/layers/plugin.mjs`, `eslint.config.js`, `apps/web/src/routes/api/v1/entities/[id]/drafts/**`, `apps/web/src/routes/api/v1/entities/[id]/rules/**`, `apps/web/src/lib/api/registry.ts`, `apps/web/src/lib/api/schemas.ts`, `apps/web/openapi/**`, `apps/web/src/lib/server/rate-limit.ts`, `apps/web/src/lib/server/rate-limit.test.ts` |
| POLY-191e | frontend-lead | `apps/web/src/routes/transactions/**`, `apps/web/src/lib/transactions/**`, `packages/ui/src/**` |
| POLY-191f | qa-engineer | `tests/db/posting-*.test.ts`, `tests/db/helpers/posting.ts`, `tests/db/helpers/matrix.ts`, `tests/db/matrix.test.ts`, `tests/db/helpers/import.ts`, `tests/db/import-*.test.ts`, `tests/db/ledger-*.test.ts`, `tests/db/tenancy.test.ts`, `tests/db/pgtap/**`, `tests/layers/**`, `packages/posting/src/**/*.test.ts`, `packages/ledger/src/**/*.test.ts`, `apps/web/src/lib/api/*.test.ts`, `apps/web/tests/e2e/transactions*.ts`, `apps/web/tests/e2e/expected-waits.json`, `infra/ci/changes.mjs` |
| POLY-191c | architect | `packages/tenancy/permission-matrix.json`, `docs/ARCH/**`, this file |

Overlaps are intended: qa writes the red tests, and the builder may extend them in the same file. Nothing listed is outside POLY-191's `paths`.

## 11. ARCH after green (architect)

Changes to make:
- §3.1: draft is "at most one per raw row", plus the shapes and the `unposted` status.
- §3.2.3, and §3.2a G3, G4, G5: database-checked, with the new D12 line.
- §3.2.6: drop "(POLY-64)" auto-post.
- §2.2: posting's contract and the `checks` subpath.
- §2.4: For review / Posted.
- §4.2: Flow, with the raw flip by trigger.
- §12: open questions for split, rules management and the payload panel.

## Addendum 1: seceng's review (8dc44139) and conditions addendum 6 (f24963a7)

seceng approved the six §9 departures. This addendum adopts RR1 to RR6 and the review's currency note, and records one more departure. Where it differs from the body above, this addendum governs.

- **§9 item 7, departure recorded.** D37's precedence gains "then the most recently created" before "then the lowest id" (§4). It decides nothing this loop: only `equals` rules exist, and the unique `(entity_id, match_kind, pattern)` lets at most one match a payee. POLY-197 inherits it.

- **RR1, adopted. The server refuses a non-postable offset.**
  - Save (D45), every post basis (`rule`, `saved`, `chosen`) and a rule's derived account (D49) refuse an `offset_account_id` that is not in `postableAccounts(tx, entityId)` (§4's rule), read in the same transaction: 422 `invalid_account`, the same body as the FK case. Nothing is written: no draft, rule or entry.
  - On read, a rule whose account is not postable gives no suggestion; the row shows "No account yet".
  - Tests: a save and a post naming `15`, `31` and `41` each get 422 `invalid_account`, with zero draft, rule and entry rows written; a positive twin uses `5`.

- **RR2, adopted. Existing rate limits are unchanged.** The actions that exist today (`send`, `accept`, `decline`, `lookup`, `link`, `map`) keep `PER_ACCOUNT = 10` and `PER_ADDRESS = 30`. Only `post` (60), `post_selected` (6), `save` (120) and `rule_remove` (30) take new per-account limits, each a minute. The existing `rate-limit.test.ts` cases stay as written; a new case asserts `map`'s 11th call answers 429.

- **RR3, adopted. The flip's shape.**
  - `app.flip_raw_posted()` acts only when `OLD.entry_id IS NULL AND NEW.entry_id IS NOT NULL`. It runs `UPDATE public.raw_transaction SET status = 'posted' WHERE entity_id = NEW.entity_id AND id = NEW.raw_transaction_id`, and nothing else.
  - The policy is exactly `CREATE POLICY raw_transaction_journal_flip ON public.raw_transaction FOR UPDATE TO poly_journal USING (status = 'unposted') WITH CHECK (status = 'posted')`.
  - `GRANT UPDATE (status) ON public.raw_transaction TO poly_journal` is the only write grant it gains.
  - Test: `tgfoid` → `tgrelid` shows the function attached only to `draft`, and a direct call fails.

- **RR4, adopted. Everything poly_journal gains, all column-exact, each with one policy `… FOR SELECT TO poly_journal USING (true)`, and no grant to any login role:**

  | Table | New SELECT columns | Policy |
  |---|---|---|
  | `raw_transaction` | `id, entity_id, provider_account_id, posted_date, amount, currency, status` | `raw_transaction_journal_select` |
  | `provider_account` | `id, entity_id, custodial_account_id` | `provider_account_journal_select` |
  | `custodial_account` | `id, entity_id, account_type` | `custodial_account_journal_select` |
  | `ledger_account` | `id, custodial_account_id, class, nature_class` (added to the existing `entity_id, number`) | existing `ledger_account_seed_backfill` (0036:95) |
  | `draft` | `id, entity_id, raw_transaction_id, entry_id` | `draft_journal_select` |

  `journal_entry` and `journal_line` are already fully readable to poly_journal (0034:39, 42-43). `02_rls_catalog.sql` pins poly_journal's full grant and policy list exactly, so a planted extra grant goes red.

- **RR5, adopted. Database refusals map by SQLSTATE and exact text (`%` = the uuid slot, matched as `[0-9a-f-]{36}`) or by constraint name. Anything not listed is `failed`: a 500 logged `web.error {type, code}`, never G6.**

  | SQLSTATE | Text or constraint | Maps to |
  |---|---|---|
  | 23514 | `journal entry % has fewer than two lines`, `journal entry % is not balanced` | G1 |
  | 23503 | `journal_line_account_fk`, `draft_offset_account_fk`, `rule_offset_account_fk` | 422 `invalid_account` (G2) |
  | 23514 | `journal entry % date differs from its raw transactions` | G3 `dates_differ` |
  | 23514 | `journal entry % is linked to no draft`, `journal entry % links drafts but is not marked imported`, `raw transaction % is posted without an entry` | G4 `already_posted` |
  | 42501 | `draft % can only link an entry of its own transaction`, `a posted draft is frozen`, `a posted raw transaction is frozen` | G4 `already_posted` |
  | 23514 | `raw transaction % has no custodial account` | G5 `unmapped_account` |
  | 23514 | `journal entry % custodial leg does not match its raw transactions`, `journal entry % posts to a custodial account its raw transactions do not touch` | G5 `bank_line_mismatch` |
  | 42501 | `new row violates row-level security policy for table "journal_entry"` (the stamp), and the same for `"journal_line"` and `"draft"` | G6 `not_manager` |
  | 23514 | `posting date not allowed` | G6 |
  | 54000 | `rule limit reached` | 422 `rule_limit_reached` |
  | 23505 | `rule_entity_id_match_kind_pattern_key` | 409 `rule_exists` |

  `journal entries need a signed-in user` and `drafts need a signed-in user` are not mapped: under `withSession` they mean a broken session path, so they are `failed`. The constraint names `draft_offset_account_fk`, `rule_offset_account_fk` and `rule_entity_id_match_kind_pattern_key` are fixed by this addendum. Test: a 42501 with an unlisted message, raised from a test-only trigger in a scratch schema, answers 500, not 422 G6.

- **RR6, adopted. Conditions addendum 6.** D39 amended: For review loads at most 500 rows by a server-side limit, with a plain line on the page when more exist; select all takes the loaded rows (at most 500, at most 5 parts). The browser sends the parts in sequence, each after the previous answer. It stops on a 429, on a part whose result carries D38's role-change stop, or on any non-200, and the unsent rows count as `not_attempted`. Nothing is retried automatically. D58's tests 44 to 47 join §8.

- **Currency (the review's note), ruled.** No adapter in this loop produces a non-USD row: the fake source is USD only (`fake.ts:26`), and every seeded and custodial ledger account is USD. So base = native holds only when the row, the locked account and the entity's base currency are all USD. `confirm` refuses any row whose currency differs from its locked account's currency, or from USD: G5 `currency`, with the designer's text "This transaction is in {currency}; only US dollars post for now." No FX rate source is ruled. It comes with the first adapter that can send another currency (POLY-77's file import), and the D12 trigger's currency comparison stays the database backstop.


## Addendum 2: RR4's ledger_account row (seceng's read of ffa99ee6)

- **Correction.** RR4's `ledger_account` row leaned on the policy `ledger_account_seed_backfill` and the grant `SELECT (entity_id, number)`. Both existed only for 0036's backfill, which then drops the policy (0036:131) and revokes the grant (0036:133). As written in Addendum 1, `check_import_entry` would read no `ledger_account` row. That row is replaced by:
  - `GRANT SELECT (id, entity_id, custodial_account_id, class, nature_class) ON public.ledger_account TO poly_journal` (seceng's column list; it adds `entity_id`, which the trigger joins on);
  - `CREATE POLICY ledger_account_journal_select ON public.ledger_account FOR SELECT TO poly_journal USING (true)`;
  - both pinned in `tests/db/pgtap/02_rls_catalog.sql` with RR4's other rows.
- **Every other existing grant RR4 relies on, checked against the migrations' final state** (every `REVOKE … FROM poly_journal` and `DROP POLICY` in 0001 to 0038). Only `journal_entry` and `journal_line` are relied on: `GRANT SELECT` (0034:39) and the policies `journal_entry_journal_select` and `journal_line_journal_select` (0034:42-43). None is revoked or dropped later. The only revokes from poly_journal are 0034:299, 305 and 0036:133, 134, 140, and the only drops of its policies are 0034:298 and 0036:131-132. None touches these. Every other RR4 row is a new grant and policy, so nothing else leans on an existing one.

## Addendum 3: the final design (bb813db7, 24 states, the refusal table)

All 24 states map to §6 and Addendum 1. #post-many-stopped is RR6's stop on a 429, with the unsent rows `not_attempted` and still selected. The design's refusal table maps to codes already ruled: stale → 409 `stale`; not available → 422 `invalid_account`; 200 rules → 422 `rule_limit_reached`; just made → 409 `rule_exists`; nothing to match → 422 `rule_not_possible`; too many → 429 `too_many`. Four lines close what the ruling did not say:
- **"Posted meanwhile" names who, when and the Journal ID** (#refused, and the save refusal). After a 409 `already_posted`, the client reloads the page data with the query parameter `posted` set to that raw transaction's id. The load then returns that row's `PostedRow` even when it is outside the latest 100, read under the caller's RLS with D54's rules (a viewer gets no name; a former member is `{kind: 'former'}`, worded "Another manager"). `PostedRow` gains `postedAt` (`entrySummaries`' `createdAt`) and `journalId`. The 409 body stays `{code}`.
- **Memo refused.** `@poly/posting/checks` exports `memoProblem(text)`: more than 500 characters, or D31's pattern. The dialog shows the design's memo line from it before sending. The server's 400 `invalid` remains the authority; a 400 the client did not predict shows the generic "Not saved".
- **Remove: "changed or was removed".** D52's 404 `not_found` and 409 `stale` both show this one text.
- **Bank details reference.** A NULL `provider_txn_id` shows "None from the bank" (design spec l.625). This replaces §6a's "omits the line". The counts behind "Showing the first 500 of N" and "Showing the latest 100 of N" are `counts.forReview` and `counts.posted` (§4).

## Addendum 4: seceng's P1 on the `posted` parameter (seceng-ruling-review.md @ 8969dc5f), adopted as written

- **P1. `posted` is a filter on the page's own entity, and a miss looks the same whatever its cause.** The load reads the extra `PostedRow` with `entity_id` equal to the page's entity, under the caller's RLS and D54's rules, and only for a raw row in status `posted`. RLS alone is not enough: a manager who is also a member of a second entity could otherwise pull that entity's row onto this page.
  - The parameter is validated as a uuid before any query; anything else is ignored, never a 400 or a 500.
  - A malformed id, an unknown id, another entity's id (the caller a member there or not), and an `unposted` row all give the same answer: the page loads as it would without `posted`, with no extra row.
  - A non-member's load answers 200 with `data.review` null, before `posted` is read (seceng-ruling-review.md, addendum 12 condition 3, at e7394dfb; it replaces "the page's 404").
  - A viewer gets the row as D54 shapes it: "A manager", no name and no `actor_id`.
  - The value is never echoed into the page.
  - Tests (qa): one case for each of these misses, asserting a response that matches the load without the parameter; the viewer case; a non-member, 200 with `data.review` null; the positive case, a manager's own posted row past the latest 100 returned with name, `postedAt` and `journalId`.

## Addendum 5: multi-line entries (decision 13, Q6 = A, design e0fb0a7c)

Decision 13: an import entry is one locked bank line per bank transaction, plus one or more of the manager's lines, tied only by G1. Q6 = A: a saved draft with more than one manager's line posts only from the dialog. This addendum governs wherever it differs from §2 to §8 and Addenda 1 to 4.

**§2 Schema.**
- **New table `draft_line`** (0039):
  - columns: `id`; `entity_id`; `draft_id`; `line_no smallint` (CHECK 1 to 50); `account_id uuid NULL`; `side text` (CHECK `IN ('debit','credit')`); `amount numeric(20,4)` (CHECK `> 0`, not NaN, and `amount = round(amount, 2)`: cents only, L1); `memo text NULL` (500 characters at most, D31's CHECK `draft_line_memo_text_check`);
  - `UNIQUE (draft_id, line_no)` and `UNIQUE (entity_id, id)`;
  - composite FKs: `(entity_id, draft_id)` → `draft`; `(entity_id, account_id)` → `ledger_account`, named `draft_line_account_fk`.
- **Why a table, not D22's jsonb:** a table gives a per-line FK (D9 and G2 in the database) and per-line CHECKs. jsonb cannot carry an FK.
- **`account_id` is nullable** so that a half-finished split can be saved. A NULL account fails G2 at post. An amount is required.
- **`draft.offset_account_id` is dropped.** D44's "changed from rule" is now "the draft has lines". `draft.memo` stays as the entry's description.
- §4's line "one locked line per custodial = the sum" is withdrawn. §8 test D (zero net) is withdrawn too: nothing is aggregated any more.

**§3 Database rules.**
- **Version bump (`draft_line_50_bump`).** An AFTER INSERT, UPDATE or DELETE statement trigger on `draft_line`, invoker. It SELECTs the touched drafts with `entry_id IS NULL`, then UPDATEs only those, so `draft_10_stamp` bumps `version` and re-stamps the actor. D16 reads: re-stamp on an UPDATE that leaves `entry_id` unchanged.
- **Frozen (`draft_line_90_frozen`).** BEFORE INSERT, UPDATE or DELETE, ENABLE ALWAYS. It raises `a posted draft is frozen` (42501) when the parent has `entry_id`. The one exemption is `TG_OP = 'DELETE' AND current_user = 'poly_journal' AND` the parent draft's `entry_id IS NOT NULL` (seceng's condition a).
- **Lines deleted at post (`draft_70_drop_lines`).** AFTER UPDATE OF `entry_id` ON `draft`, per row, ENABLE ALWAYS. It acts only when `OLD.entry_id IS NULL AND NEW.entry_id IS NOT NULL`.
  - It calls `app.drop_posted_lines()`: SECURITY DEFINER, owned by poly_journal, and running only `DELETE FROM public.draft_line WHERE entity_id = NEW.entity_id AND draft_id = NEW.id`.
  - confirm deletes nothing itself.
  - Setting `entry_id` does not re-stamp, so the saver stays the proposer (test 28).
- **D12 per row.** For each custodial touched, the multiset of `native_amount` on its locked account equals the multiset of the consumed rows' `amount`s: same count, same values, sign included. The text is unchanged: `journal entry % custodial leg does not match its raw transactions`. D12's other checks and §3's untouched-custodial line stand.
- **Grants.**
  - poly_app on `draft_line`:
    - SELECT for viewers and up;
    - INSERT `(entity_id, draft_id, line_no, account_id, side, amount, memo)` and DELETE for managers, under the `draft` policies' role tests;
    - no UPDATE: a save replaces the lines.
  - `draft`'s INSERT and UPDATE column lists lose `offset_account_id`.
  - poly_journal gains exactly `SELECT (id, entity_id, draft_id)` and `DELETE` on `draft_line`, with `draft_line_journal_select` and `draft_line_journal_delete`, both `TO poly_journal USING (true)`. They are pinned in `02_rls_catalog.sql` with RR4 (seceng's condition b).
  - RR3's last sentence reads: "the raw status, and deleting a posted draft's lines, are the only writes poly_journal gains".
  - `definers.json` gains `drop_posted_lines`.
- **RR5 gains** `draft_line_account_fk` → 422 `invalid_account` (G2) and `draft_line_memo_text_check` → 400 `invalid`; the amount CHECKs (> 0, NaN, cents) → 400 `invalid`.

**§4 Seams.**
- **The entry confirm builds:**
  - one bank line per consumed raw row, in the request's row order: the row's locked account, `native_amount` = the row's amount with its sign, memo = `cleanBankText(payee)`;
  - then the manager's lines in order, a debit as `+amount` and a credit as `−amount`;
  - base = native (USD only, Addendum 1);
  - 1 to 200 bank lines plus 1 to 50 manager's lines, inside the ledger's `MAX_LINES`.
- **Types:**
  - `ManagerLine = {account_id: uuid|null, side, amount: decimal string, memo: string|null}`;
  - `LineDTO = ManagerLine & {path: string|null}`;
  - `ReviewRow.proposal` is `{kind: 'rule', rule_id, rule_version, account_id, path}` (one implied line: the full amount, opposite the bank line), `{kind: 'saved', draft_version, lines: LineDTO[]}` or `{kind: 'none'}`;
  - `PostedRow` gains `lines: LineDTO[]`, the entry's manager's lines. `entrySummaries` returns the non-bank lines with paths, read under D54 and P1. The account column's "Split · N lines" comes from `lines.length`.
- **`@poly/posting/checks` codes:**
  - G1 `unbalanced`, carrying the signed difference;
  - G2 `no_account` (a line with a NULL account; the design's "Line 2 needs an account");
  - G2 `invalid_account`;
  - `no_lines`, `too_many_lines`, `bad_line_amount` and `bad_line_side`, each a 400 `invalid` at the server;
  - `memoProblem` per line;
  - G5 `zero_amount`: a raw row of amount 0 cannot post, because its bank line would be a zero line, which `journal_line` refuses.

**§5 Routes** (same four; the bodies change):
- **Dialog post:** `{rows: [{raw_transaction_id, draft_version, amount, posted_date}] (1..200), lines: ManagerLine[1..50], memo?, create_rule?}`. Bank lines are derived and never sent. Each row's `draft_version` is the staleness check (0 = no draft); a rule change does not touch a dialog post (D27). RR1 applies per line.
- **Post selected and inline Post:**
  - The Row basis is `{rule_id, rule_version}` (D37's recompute) or `{saved: draft_version, line}`, where `line` must equal the one stored line exactly.
  - A saved draft with more than one line, or whose saved line or lines fail G1 or G2, gives `needs_review`, and nothing is written for that row (Q6 = A).
- **Save (PUT):** `{draft_version, lines: ManagerLine[0..50] | null, memo, create_rule?}`.
  - `lines` is a full replacement; `null` or `[]` means "follow the rule".
  - Unbalanced lines and lines with no account are saved; such a row offers Review only.
  - RR1 applies per line that has an account.
- **`create_rule`** needs exactly one row and exactly one manager's line, with an account. Otherwise 400.
- **A group's dialog** opens with each transaction's proposal: one line for a rule row, all saved lines for a saved row, and one line with no account for a row with neither. Its manager's lines exist only in the post request.

**§6 Design mapping.**
- Checked at e0fb0a7c: a split row is Review only ("A split posts from Review."), and Post selected skips it and names it, giving `needs_review` if sent; a group opens with each transaction's own lines; the last manager's line has no remove button (post needs at least one line, and save's `[]` means "follow the rule"); a $0.00 row is Review only, with the dialog's Post disabled through G5 `zero_amount`; Save draft is allowed out of balance.
- The new states map to this addendum: #split, #out-of-balance and #mixed-sides; #group's replacement; the saved split on For review and Posted; the viewer's saved split.
- The new refusals:
  - more than 50 lines → 400 `too_many_lines`;
  - a group transaction changed or posted → 409 `stale` or `already_posted`, Close only;
  - zero amount → G5 `zero_amount`.
- "A line goes to a bank account the entry's transactions don't come from" is unreachable from the app: RR1 refuses a custodial account first, as `invalid_account` ("That account isn't available"), and the picker lists none. Only the database backstop (G5 `bank_line_mismatch`) can raise it.

**§8 Tests (with seceng's addendum 7).**
- `draft_line`: catalog, RLS, grants and frozen.
- The version bump: a manager inserts a line by hand, and the version rises.
- Lines deleted at post: the version and actor stay the saver's (A saves, B posts).
- Fault (seceng's condition c): with `draft_70` disabled as owner in a test transaction, a post leaves the lines in place.
- Posting one draft leaves another draft's lines intact. A direct call of `drop_posted_lines()` fails. `tgfoid` → `tgrelid` shows it attached only to `draft`. A catalog test shows it is the only poly_journal function naming `draft_line`.
- Nullable account: a manager's hand insert of another entity's account fails 23503 `draft_line_account_fk`; saving a NULL-account line works; a NULL-account line at post gives G2 `no_account` and no entry; such a row in Post selected is `needs_review`.
- Line validation: a 51st line → 400; an amount of 0, negative, NaN or with more than 2 decimals (e.g. 0.001, test 48) → 400; a bad side → 400; a line on 15, 31 or 41 → 422; a NULL account at post → G2 `no_account`.
- What posts: the paycheck (bank +3,000.00, Income −4,000.00, Expenses +1,000.00) posts; the vendor check split across two accounts posts.
- Bulk: a multi-line saved row in post-selected → `needs_review`, with nothing written.
- `create_rule` with two lines → 400. A zero-amount row → `zero_amount`.
- D12's multiset: −60/−40 against −50/−50 → G5.
- The Posted tab lists the manager's lines, with the D54 shape for a viewer.
- Matrix: `draft_line` joins the `draft-write` and `read-drafts-rules` rows.

## Addendum 6: build gaps (backend-lead's layout, before any migration commit)

- **The version bump is three triggers.** Postgres refuses transition tables on a trigger with more than one event. So `draft_line_50_bump` becomes three AFTER statement triggers: `draft_line_50_bump_insert` (REFERENCING NEW TABLE), `draft_line_50_bump_update` (OLD and NEW TABLE) and `draft_line_50_bump_delete` (OLD TABLE). All three are ENABLE ALWAYS and run one invoker function, `app.bump_draft_version()`. Its behaviour is unchanged from Addendum 5: it bumps only touched drafts with `entry_id IS NULL`, once per draft per statement. A row trigger is not used, because it would bump once per line.
- **D10's third text gets a trigger.** `raw transaction % is posted without an entry` is raised by a third deferred constraint trigger, `raw_transaction_40_import`. It is AFTER INSERT OR UPDATE OF status ON raw_transaction, DEFERRABLE INITIALLY DEFERRED, per row, ENABLE ALWAYS, and calls the same `app.check_import_entry()`.
  - For this table the function checks only rows with `NEW.status = 'posted'`: a draft must exist for that raw row with `entry_id` set to an entry marked `source_ref = 'import'`.
  - It adds no function, definer or grant: poly_journal already reads `draft` and `raw_transaction` (RR4).
  - The RR3 flip fires it too, and it passes at commit, because the draft carries the entry.
- **Names. backend-lead's list is accepted, with these corrections:**
  - the line memo CHECK is `draft_line_memo_text_check` (Addendum 5 and RR5), not `draft_line_memo_check`;
  - `draft_offset_account_fk` is withdrawn from RR5, because the column is gone (Addendum 5);
  - names the list leaves out: `draft_actor_kind_check`, `draft_memo_text_check` (§2), `rule_pattern_check` (length 1 to 100), `rule_pattern_text_check` (D31), `rule_offset_account_fk`, `rule_entity_id_match_kind_pattern_key`, `draft_line_account_fk`.
- **The full set qa pins:**
  - Policies:
    - `draft_select`, `draft_insert`, `draft_update`;
    - `draft_line_select`, `draft_line_insert`, `draft_line_delete`;
    - `rule_select`, `rule_insert`, `rule_delete`;
    - `raw_transaction_journal_flip`;
    - `raw_transaction_journal_select`, `provider_account_journal_select`, `custodial_account_journal_select`, `ledger_account_journal_select`, `draft_journal_select`;
    - `draft_line_journal_select`, `draft_line_journal_delete`.
  - Triggers:
    - on `draft`: `draft_10_stamp`, `draft_20_own_entry`, `draft_40_import`, `draft_60_flip`, `draft_70_drop_lines`, `draft_90_frozen`, `draft_91_no_truncate`;
    - on `draft_line`: `draft_line_50_bump_insert`, `_update` and `_delete`, `draft_line_90_frozen`, `draft_line_91_no_truncate`;
    - on `rule`: `rule_10_stamp`, `rule_50_audit`, `rule_91_no_truncate`;
    - elsewhere: `raw_transaction_40_import`, `raw_transaction_80_change`, `journal_entry_40_import`.
  - Constraints: every name above and in backend-lead's list: `draft_raw_transaction_id_key`, `draft_entity_id_id_key`, `draft_raw_fk`, `draft_entry_fk`, `draft_actor_id_fkey`, `draft_line_draft_fk`, `draft_line_draft_id_line_no_key`, `draft_line_entity_id_id_key`, `draft_line_line_no_check`, `draft_line_side_check`, `draft_line_amount_check`, `draft_line_amount_nan_check`, `draft_line_amount_cents_check`, `rule_match_kind_check`, `rule_source_raw_fk`.

## Addendum 7: every DTO field, by name, type and format (qa, backend and frontend pin these)

**Casing.** Every field on the wire is camelCase, both in the page load and in route bodies and answers, as the existing routes do (`provider-accounts/[pa]` takes `custodialAccountId`; `custodial-accounts` loads `entityId`). The snake_case names earlier in this ruling and in D36 and D40 (`raw_transaction_id`, `draft_version`, `journal_number`, `create_rule`, `rule_id` and the rest) map one to one onto the camelCase names below, which govern. Codes, statuses, kinds and sides stay the lowercase strings already ruled (`already_posted`, `debit`).

**Formats.**

| Name | Format |
|---|---|
| `uuid` | lowercase hyphenated, 36 characters |
| `date` | `YYYY-MM-DD` |
| `instant` | ISO 8601 UTC with milliseconds and `Z`, e.g. `2026-12-06T17:28:04.123Z` |
| `money` | decimal string, exactly 2 decimals, `-` for negative, no `+`, no grouping, e.g. `-84.20`, `3000.00`. A raw transaction's amount is signed: money in is positive. Request amounts are compared numerically with the stored `numeric`, so `84.2` and `84.20` are equal. A raw amount with sub-cent digits is G5 `not_cents` (unreachable with the fake adapter). |
| `lineAmount` | `money`, always positive (the side carries the direction), at most 2 decimals (L1) |
| `journalNumber` | the ledger's bare decimal text, e.g. `216` (`PostedEntry.journalNumber`). The client shows it as `JE-` plus the number zero-padded to 6 digits. |
| `path` | account names joined by ` › ` (U+203A with a space either side), e.g. `Income › Consulting` |

**Page load `/transactions`: `data.review`** (null when there is no current entity)

| Field | Type |
|---|---|
| `forReview` | `ReviewRow[]` (≤ 500) |
| `posted` | `PostedRow[]` (≤ 100, plus the P1 row) |
| `counts` | `{forReview: number, posted: number}` |
| `lastImportAt` | `instant \| null` |
| `canPost` | `boolean` (manager or owner) |
| `accounts` | `PostableAccount[]` for managers and owners; `[]` for a viewer |

**`ReviewRow`**

| Field | Type |
|---|---|
| `rawTransactionId` | `uuid` |
| `postedDate` | `date` |
| `payee` | `string` (`cleanBankText`) |
| `amount` | `money` |
| `currency` | `string`, ISO 4217 (`USD`) |
| `source` | `{custodialAccountId: uuid \| null, accountName: string, institution: string, provider: string}` |
| `lockedAccount` | `{accountId: uuid, path: path} \| null` (null is G5 `unmapped_account`) |
| `draftVersion` | `number` (0 = no draft) |
| `memo` | `string \| null` (the saved entry memo) |
| `rule` | `RuleRef \| null`: the rule that matches, saved draft or not ("Changed from rule") |
| `proposal` | `{kind: 'rule', ruleId, ruleVersion, accountId, path}` \| `{kind: 'saved', draftVersion, lines: LineDTO[]}` \| `{kind: 'none'}` |
| `ready` | `boolean`: a display hint from `evaluate`. The server re-checks at post. |
| `bank` | `{description: string, reference: string \| null, importedAt: instant}` (§6a, D57) |

**`RuleRef`:** `{ruleId: uuid, ruleVersion: number, pattern: string, accountId: uuid, path: path}`.

**`LineDTO`:** `{accountId: uuid \| null, path: path \| null, side: 'debit' \| 'credit', amount: lineAmount, memo: string \| null}`.

**`PostableAccount`:** `{id: uuid, number: string, path: path, class: 'asset' \| 'income' \| 'expense'}`.

**`PostedRow`**

| Field | Type |
|---|---|
| `rawTransactionId` | `uuid` |
| `postedDate`, `payee`, `amount`, `currency`, `source` | as in `ReviewRow` |
| `journalNumber` | `journalNumber` |
| `postedAt` | `instant` (the entry's `created_at`) |
| `postedBy` | `{kind: 'member', name: string} \| {kind: 'former'} \| {kind: 'manager'}` (D54) |
| `description` | `string` (the entry's description) |
| `lines` | `LineDTO[]` (the manager's lines) |

**Requests.** `ManagerLine` is `{accountId: uuid \| null, side, amount: lineAmount, memo: string \| null}`.
- **`POST …/drafts/post`** (dialog, group, inline Post):
  - body: `{rows: [{rawTransactionId, draftVersion, amount: money, postedDate: date}] (1..200), lines: ManagerLine[1..50], memo?: string \| null, createRule?: boolean}`;
  - answer: 200 `{status: 'posted', journalNumber}`.
  - Inline Post sends the row's one displayed line on this route.
- **`POST …/drafts/post-selected`:**
  - body: `{rows: [{rawTransactionId, draftVersion, amount, postedDate, basis}] (1..100)}`, where `basis` is `{kind: 'rule', ruleId, ruleVersion, accountId}` or `{kind: 'saved', line: ManagerLine}`;
  - answer: 200 `{results: [{rawTransactionId, status, journalNumber?, gate?, code?, postedBy?}]}`. `gate` is `'G1'`..`'G6'` with `needs_review`; `code` is the check code; `postedBy` is D40-amended, for `already_posted` only.
- **`PUT …/drafts/{rawTransactionId}`:**
  - body: `{draftVersion, lines: ManagerLine[0..50] \| null, memo: string \| null, createRule?: boolean}`;
  - answer: 200 `{draftVersion}`.
- **`DELETE …/rules/{ruleId}?version=n`:** answer 204.
- **Errors:** `{code}`, plus `gate` on a 422 gate failure.

## Addendum 8: contract gaps (backend-lead's questions; the lead's picks on the frozen points)

- **Q1, the rule row's account.** Already carried: Addendum 7's rule basis is `{kind: 'rule', ruleId, ruleVersion, accountId}`. D37 compares the recomputed `(ruleId, ruleVersion, accountId)` with these three. The side is never sent: the implied line is opposite the raw row's own sign. Nothing new.
- **Inline Post's basis (the lead's pick; seceng's text).** `POST …/drafts/post` takes an optional `rows[].basis`, the same shape as Post selected's, only when `rows` has exactly one element. A basis with more rows is a 400 `invalid`.
  - The browser sends it on every inline Post.
  - With it, the server applies Post selected's rules: D37's recompute for a `rule` basis; exact equality with the one stored line for a `saved` basis; and Q6 = A, under which a saved draft with more than one line, or one failing G1 or G2, gives `needs_review`. Otherwise it answers 409 `stale`, `changed` or `needs_review`, and nothing is written.
  - A request with no `basis` is a dialog post, under the `draftVersion` check.
  - Seceng's tests 37 and 56 run through this.
- **Rule DELETE** answers 200 with D52's body. This replaces Addendum 7's 204.
- **Saved basis.** `{kind: 'saved', line}`, one object (Addendum 7). seceng takes it in place of D36's one-element `lines`.
- **Q3, the version moves exactly +1 per transaction (B; seceng's conditions).**
  - `draft_10_stamp` skips the bump only when this same top-level transaction has already written the draft row: `(SELECT d.xmin FROM public.draft d WHERE d.id = OLD.id) = pg_catalog.pg_current_xact_id()::xid`. PL/pgSQL's `OLD` has no system columns, so xmin is read back by id (unmeasured; backend confirms it in the first migration test).
  - The app cannot set xmin, as it could a GUC or a marker.
  - Monotonic and never under-bumped: any transaction that changes a draft's lines or memo raises `version` at least once. If the detection is wrong, it over-bumps: a write inside a savepoint has a different xmin and bumps again, which is acceptable.
  - The actor is re-stamped on every bumping write. The post-time line deletion (`draft_70_drop_lines`, D60) never bumps.
  - Two concurrent saves serialise on the draft row's lock, and each moves the version by exactly 1. A new draft's first save is version 1.
  - Tests:
    - a save that deletes lines, inserts lines and changes the memo → +1 exactly;
    - a transaction that only deletes one line → +1;
    - test 26 stands as written, ending at version 3;
    - fault case: with the skip check forced true, a line-only transaction leaves the version unchanged, and the D34 stale test catches it.
- **Per-address limits for the four new actions (seceng's table).** The old actions keep 10 per account and 30 per address (RR2).

  | Action | Per account per minute | Per address per minute |
  |---|---|---|
  | `post` | 60 | 180 |
  | `post_selected` | 6 | 18 |
  | `save` | 120 | 360 |
  | `rule_remove` | 30 | 90 |

  Test: the 181st `post` from one address, spread across two accounts, gets 429.
- **`rule_20_version`, ruled.** BEFORE UPDATE ON `rule`, per row, ENABLE ALWAYS, invoker: `NEW.version := OLD.version + 1`. No route updates a rule in this loop, because rules are created and deleted. The trigger keeps D36's version meaningful for any UPDATE that the D19 policy allows, and for POLY-197's edit. It joins Addendum 6's pinned trigger list.
- **What a rule is called on screen.** `RuleRef` gains `displayName: string | null`.
  - **When it has a value:** `cleanBankText` of `raw_transaction.payee` on the rule's `source_raw_transaction_id`, read in the same list query under the reader's own RLS, e.g. "Blue Bottle Coffee". It is the same column, and the same cleaning, that every reader, viewers included, already gets as `ReviewRow.payee`, so it reveals nothing new.
  - **When it is null:** the source row is unreadable under the reader's RLS, or its payee cleans to empty. It cannot be gone while the rule exists. `source_raw_transaction_id` is NOT NULL with `rule_source_raw_fk` (§2), and raw rows are deleted only by an entity purge, which removes the entity's rules with them. The left join still treats a missing row as null.
  - **On screen:** "Rule: Blue Bottle Coffee" from `displayName`; when it is null, the designer's fallback, the lower-cased `pattern` as stored, in quotes ("Rule: “blue bottle coffee”").
  - `pattern` stays in `RuleRef`.

## Addendum 9: two more `@poly/ledger` exports (backend-lead's layout)

`@poly/ledger` exports exactly §4's three reads plus these two, and `packages/ledger/src/index.test.ts` pins all five.
- **`accountPaths(tx, entityId, accountIds: string[]) → Promise<Map<string, string>>`**: account id → `path` (Addendum 7's format) for the given ids, read under the caller's RLS within `entityId`. An id that is unknown or another entity's is absent from the map, never an error. It gives the bank lines' paths (`lockedAccount.path`) and the paths of `LineDTO` and `RuleRef`.
- **`journalRefusalGate(err: unknown) → {gate: 'G1' | 'G2' | 'G3' | 'G4' | 'G5' | 'G6', code: string} | null`**: the RR5 rows whose text or constraint belongs to `journal_entry`, `journal_line` or `check_import_entry`. It lives in the ledger because the journal-SQL lint keeps those texts there.
  - It matches by SQLSTATE plus exact text, or by constraint name, as RR5 does. Anything else returns `null`, which the caller treats as `failed` (500, `web.error`).
  - RR5's other rows (draft, draft_line, rule) map in `@poly/posting`.
  - Tests: each mapped row gives its gate and code; an unlisted 42501 or 23514 gives `null`.

## Addendum 10: the account type, and why a row cannot post

- **`ReviewRow.source` and `PostedRow.source` gain `accountType`.** Its value is the custodial account's `account_type` exactly as stored (0035's `custodial_account_account_type_check`): `'checking' | 'savings' | 'brokerage' | 'crypto_wallet' | 'credit_card' | 'tax_authority'`, or `null` when the provider account is mapped to no custodial account.
  - It is a column every reader already reads: `poly_app` has SELECT on all of `custodial_account` (0036:10) under `custodial_account_select`, which is viewer and up (`visible_entities`). The custodial-accounts page shows it today.
  - It adds no grant, policy or definer.
- **`ReviewRow` gains `blocked: 'unmapped_account' | 'unsupported_account' | null`,** computed by the server from the same §2 locked-leg lookup that `lockedLegAccounts` and the trigger use. The screen never derives it.
  - `unmapped_account`: `source.custodialAccountId` is null.
  - `unsupported_account`: the type has no locked leg (`crypto_wallet`, `tax_authority`).
  - `null`: `lockedAccount` is set.
  - A blocked row is Review only, and it is never `ready`. Its checks list carries G5 with the same code. The server refuses a post of it with 422 `{code: 'gate_failed', gate: 'G5'}`, and Post selected answers `needs_review` with that code.
  - The screen picks the designer's text from `blocked` and then `source.accountType` ("Transactions from a crypto wallet can't be posted here.", "…from a tax authority account…"). "Can't be posted yet." remains only for a `blocked` value the screen does not know.
- Tests:
  - a crypto_wallet row and a tax_authority row each load with `blocked: 'unsupported_account'` and their `accountType`;
  - an unmapped row loads with `blocked: 'unmapped_account'` and `accountType: null`;
  - a viewer gets the same two fields;
  - posting either kind gives G5 with its code.

## Addendum 11: the stamp, the bump mechanism (the Principal's form C), rule DELETE's body

- **The actor is always stamped (seceng's condition at 0e1211df).** The skip suppresses only the version increment. `draft_10_stamp` (`app.draft_stamp()`) stamps `actor_kind` and `actor_id` on every UPDATE that leaves `entry_id` unchanged, skipped bump or not.
- **The bump mechanism, form C.** It replaces Addendum 8's xmin read-back.
  - `draft` gains two columns, both NOT NULL with no default:
    - `bumped_xact xid8`;
    - `bumped_at timestamptz`.
  - `app.draft_stamp()` sets `NEW.bumped_xact := pg_catalog.pg_current_xact_id()` and `NEW.bumped_at := pg_catalog.transaction_timestamp()` on INSERT and on every UPDATE that bumps.
  - On an UPDATE that leaves `entry_id` unchanged, it skips the version increment only when `OLD.bumped_xact = pg_catalog.pg_current_xact_id() AND OLD.bumped_at = pg_catalog.transaction_timestamp()`. Otherwise it sets `version := OLD.version + 1`.
  - On a skipped bump, it keeps `NEW.bumped_xact` and `NEW.bumped_at` at the OLD values, so a value the app sends never survives.
  - `pg_current_xact_id()` is the top-level id, so a write inside a savepoint also bumps once. Every transaction moves the version by exactly +1, and a new draft starts at 1.
  - No residual is accepted. A skip after a logical restore would need both the same 64-bit id and the same microsecond start time.
- **Grants and pins.**
  - Neither column is in `poly_app`'s `draft` INSERT or UPDATE column lists, or in any other role's write grant.
  - Neither is in any DTO.
  - `02_rls_catalog.sql` pins that `poly_app` holds no INSERT or UPDATE on `draft.bumped_xact` or `draft.bumped_at` (`has_column_privilege`).
  - Neither column is part of Addendum 6's constraint list.
- **Which migration.** The columns go in `0039_posting_tables.sql` (and `packages/db/src/schema/posting.ts`), and the trigger logic in `0040_posting_rules.sql`'s `app.draft_stamp()`, both edited in place. Both files are unmerged and have run only in test databases, so the loop's tables stay in one file rather than being split into a 0041.
- **Tests.**
  - As owner with the trigger enabled, an UPDATE that sets `bumped_xact` and `bumped_at` by hand leaves the trigger's values.
  - Two writes by two users in one transaction give version +1, with the second writer as the actor.
  - Fault case: with the skip check forced true (the function replaced in a test transaction as owner), a line-only transaction leaves the version unchanged, and the D34 stale test catches it.
  - Restored-cluster case: as owner, set a draft's `bumped_xact` to the current transaction's `pg_current_xact_id()` and `bumped_at` to an earlier time, with the trigger disabled for that one statement. Then a write in the same transaction must bump, +1.
  - A write inside a savepoint plus one outside it → +1.
  - Addendum 8's other version tests stand.
- **Rule DELETE's body.** 200 with exactly `{}`, `Content-Type: application/json`. The client reloads the page data. Tests assert the status and the exact body.

## Addendum 12: §4's G6 row, and the permission matrix

- **§4's G6 row, corrected so that it agrees with RR5.** The row reads: G6 | `not_manager` | 42501 `new row violates row-level security policy for table "journal_entry"` (and the same for `"journal_line"`, `"draft"` and `"draft_line"`), and 23514 `posting date not allowed`.
  - The stamp text `journal entries need a signed-in user` is struck from it. It belongs to no RR5 row. It is unmapped, so `journalRefusalGate` returns `null` for it, and the post answers `failed`, a 500 logged as `web.error` (RR5, Addendum 1). The same applies to `drafts need a signed-in user` and `rules need a signed-in user`.
  - Backend's `journalRefusalGate` follows RR5, and qa's test, written from RR5, stands.
  - RR5's G6 row gains `"draft_line"`, because a viewer's line insert is refused by row security.
- **The permission matrix.** `packages/tenancy/permission-matrix.json` is the architect's, under POLY-191c, as §7 rules. The edit lands with this addendum.
  - The matrix is per table and per action, not per route. Routes are covered by the route tests (§8, D13).
  - In every probe, the outsider (a non-member) is denied by the harness's own rule. The rows:

  | Row | Tables | viewer | manager | owner | Probe |
  |---|---|---|---|---|---|
  | `read-drafts-rules` (new) | draft, draft_line, rule | allow | allow | allow | `select id … where entity_id = :entity` on each |
  | `draft-write` | draft, draft_line (added) | deny | allow | allow | `update public.draft set memo = memo …` (unposted); insert a `draft_line` (line_no 50, debit 1, no account) on the entity's unposted draft |
  | `chart-rules-edit` | ledger_account, custodial_account, rule | deny | allow | allow | insert an `equals` rule onto account `5` from the entity's raw row |
  | `rule-auto-post-opt-in` | rule | deny | allow | allow | stays inactive: `requires: ["app.set_rule_auto_post"]` |

  - The matrix seed in `tests/db/helpers/matrix.ts` (qa) gives each entity a raw row, an unposted draft with one saved line, and a rule. The select probes need rows to count, and the update and insert probes need an unposted draft.
  - seceng confirms the rows.
- **The card leg index is withdrawn; the existing behaviour stands (option b, narrowed to nothing).**
  - **Why it's withdrawn:**
    - `custodial-ledger.test.ts:154` guards a POLY-108 rule: sub-accounts with a null nature, such as a card's liability or a tax authority's accounts, may repeat under one custodial account.
    - No narrower predicate keeps that rule and makes the lookup unique. The test's second row has the same class, parent (`21`) and custodial account as the first.
  - **Remove the index everywhere it appears:**
    - `ledger_account_custodial_liability_key` comes out of §2, `0039_posting_tables.sql`, `packages/db/src/schema/ledger.ts` and the 0039 and 0040 snapshots;
    - `tests/db/posting-schema.test.ts:50` stops pinning it;
    - no data question arises.
  - **What the lookup actually needs is "exactly one", not a unique index.** For `credit_card`, the locked leg is the `ledger_account` with that `custodial_account_id` and `class = 'liability'` **only when exactly one such row exists**. With none, or with two or more, there is no locked leg.
    - This one rule is used by `lockedLegAccounts` and by `check_import_entry`, with a `count(*) = 1` or an equivalent `HAVING`. Neither may pick by `LIMIT 1` or by order.
    - A row without a locked leg is `blocked: 'unmapped_account'` and G5 at post (Addendum 10). The database backstop refuses it with `raw transaction % has no custodial account`.
    - Today every card gets exactly one liability account (`custodial.ts` `subAccountPlan`), and no screen adds a second. So the two-or-more case is reachable only through the database, until POLY-65's sub-accounts. POLY-65 then needs its own design text and probably a marker for which account is the card leg.
    - The same exactly-one rule holds for `nature_class = 'cash'`, which `ledger_account_custodial_nature_key` already makes unique.
  - **Tests:**
    - `custodial-ledger.test.ts:154` stands unchanged;
    - new: a card with two liability sub-accounts loads `blocked: 'unmapped_account'`, and a post of its row is refused G5, with no entry;
    - a card with exactly one posts as before.
- **D3 there (the matrix rows):** answered by this addendum's matrix table and the `permission-matrix.json` edit at fbbd00b6.
- **The matrix probes after seceng's two conditions (the edit to `permission-matrix.json` lands with this text).**
  - **Inserts bind seeded ids**, so the outsider's and the viewer's denial comes from the INSERT policy's WITH CHECK, not from an empty SELECT. FKs are checked without RLS, so the rows resolve for every actor.
    - `draft`: `insert … (entity_id, raw_transaction_id) values (:entity, :raw_no_draft)`;
    - `draft_line`: `values (:entity, :draft, 50, 'debit', 1)`;
    - `rule`: `values (:entity, 'equals', 'matrix probe', :account, :raw)`.
  - **Update and deletes:**
    - `update public.draft set memo = memo where entity_id = :entity and entry_id is null` (stays);
    - `delete from public.draft_line where entity_id = :entity and draft_id = :draft`;
    - `delete from public.rule where entity_id = :entity and id = :rule`.
    - For these, 0 rows counts as deny (the harness's existing write rule). Each is allowed for manager and owner, and denied for viewer and outsider.
  - **The placeholders qa adds to `tests/db/helpers/matrix.ts`'s `bind`, each the prober's own entity's seeded row:**
    - `:raw`: a raw row in status `unposted` that has a draft;
    - `:raw_no_draft`: a second `unposted` raw row with no draft;
    - `:draft`: the unposted draft on `:raw`, holding at least one saved `draft_line`;
    - `:account`: that entity's account `5` (postable, so RR1 is not what refuses);
    - `:rule`: a seeded `equals` rule whose pattern differs from `'matrix probe'`.

## Addendum 13: row order within one bank date

Both lists stay "newest bank date first". Within a date the order is built only from stored content, so the same data gives the same order whatever the random row ids. Nothing stores the order the bank sent rows in inside a batch, so no list claims it. The import-sequence column that would hold it is a follow-up for the lead to file. `list.ts` takes one ORDER BY per list in place of the shared `r.posted_date DESC, d.entry_id, r.id`:

- **For review:**
  ```sql
  ORDER BY r.posted_date DESC, b.started_at ASC, r.payee ASC, r.amount ASC, r.id ASC
  ```
  Within a date: the earliest import batch first, then payee, then amount. `r.id` only splits rows that look identical (twins).

- **Posted:** one entry's rows stay together, ordered by the entry's own first payee and amount, with no read of the journal tables:
  ```sql
  ORDER BY r.posted_date DESC,
           min(r.payee)  OVER (PARTITION BY d.entry_id) ASC,
           min(r.amount) OVER (PARTITION BY d.entry_id) ASC,
           d.entry_id ASC,
           r.payee ASC, r.amount ASC, r.id ASC
  ```
  - An entry's rows share one bank date (G3), so the partition never splits a date.
  - `d.entry_id`, a random uuid, decides only between entries whose first payee and first amount are equal.
  - The window runs over the entity's posted rows before `LIMIT 100` (unmeasured; the same scan as today).

- **Newest entry first by journal number is not done here.** It needs `journal_entry.journal_number` in the posted read. `@poly/posting` cannot name `journal_entry` (the journal-SQL lint, scripts/layers/plugin.mjs:193). Taking the number through `@poly/ledger`'s `entrySummaries` would sort after the limited read, so the latest 100 would be chosen by bank date alone. It belongs with the General Ledger work, which owns entry-grained views.

- **Tests (qa, the list area):**
  1. **For review order is content-only.** On one date, batch 1 holds payees "Zeta" and "Alpha", inserted in that order. Batch 2, started later, holds "Aardvark". The load gives Alpha, Zeta, Aardvark. Inserting batch 1's rows in the reverse order gives the same result.
  2. **Posted keeps an entry together.** On one date there is a grouped entry of "Mocha" −3.00 and "Latte" −4.00, and a single entry "Kale" −9.00. The load gives Kale; then Latte and Mocha, adjacent, in that order. The order is the same after the rows are re-seeded with new ids.
- **Posted, amended: the SQL picks the rows, and the existing in-memory sort presents them.** The lead is right. `list.ts` already sorted Posted in memory by bank date descending, then `journalNumber` descending, from the ledger read the Posted DTO already makes. That sort stays. The objection above applies equally to both forms, so it is withdrawn as a reason.
  - **Selection:** the window ORDER BY above, with `LIMIT 100`, decides only which rows are loaded. All later dates come first. Inside the boundary date, the cut follows the content keys, and an entry's rows sit together, so the cut splits at most one entry.
  - **Presentation:** after the ledger read, rows sort by:
    1. `postedDate` descending;
    2. `journalNumber` descending, compared as an integer (`BigInt`), never as text, because `"99"` would otherwise sort above `"100"`;
    3. `payee`, then `amount` (numeric), then `rawTransactionId`, ascending.

    So within a date, the newest entry comes first, with an entry's rows together under its one number. P1's extra row joins before this sort.
  - **Backend:** keep the in-memory sort and add the integer comparison and the three tiebreaks. Do not remove it.
  - **Test 2, replaced:** on one date, entry JE 9 (a group of "Mocha" −3.00 and "Latte" −4.00) and entry JE 10 ("Kale" −9.00). The load gives Kale (JE 10), then Latte and Mocha (JE 9). The same holds with JE 99 and JE 100: JE 100 comes first.
