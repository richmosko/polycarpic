# POLY-209 test seam (qa-engineer, POLY-209d)

Against `ruling.md` @ b1d51b94, `seceng-209-read.md`, `template-rows.md` @ f78bc359, `design-system-spec.md` § Chart templates and `styled-screens/chart-templates.html`. Names below are what the reds call; a builder who needs another name says so before building, never renames silently. Anything the ruling leaves open is marked **(qa's assumption)**: the lead rules it, the reds follow.

## Test files (qa writes all of them)

| File | Covers |
|---|---|
| `tests/db/chart-templates-rows.test.ts` | T1, T2; the template rows equal `template-rows.md` row for row; the type map; the three label rows; `chart_template` written by `createEntity`; `chartTemplates` (preselection data); picker data (`groupNumber`, `groupName`, `depth`) |
| `tests/db/chart-templates-catalog.test.ts` | T6 / W2, W3, W4; the 17 new tags and their groups; gate-check lists the new `apply_chart_template` signature |
| `tests/db/chart-copy.test.ts` | T3 (fidelity, contra flip with children, template child re-added); what is skipped (system, custodial, inactive, legacy); `copy_row` rolls back; `copySources`; T5's import half |
| `tests/db/chart-copy-routes.test.ts` | T4 / W5 (five byte-equal `copy_source` refusals, no entity made); T5's 400 half; body strictness; W6 log |
| `tests/db/chart-copy-cap.test.ts` | §4: 500 copyable rows copy, 501 refuse `copy_too_large`; the timing line (gate ≤ 2 s read locally; CI asserts a 10x margin) |
| `tests/db/chart-templates.test.ts` (POLY-65's) | its type-map and key-list pins move to the new map (old pin, reddens on 0060 by design) |
| `apps/web/src/lib/api/schemas-chart.test.ts` | unit: `createEntityBody` takes `chartTemplate` or `copyFrom`, at most one, strict; `createAccountBody` refuses `number` |
| `apps/web/tests/e2e/chart-templates.spec.ts` + `chart-templates-fixtures.ts` | §6 texts, preselection per type, copy list, Preview, the refusals, Find and disclosures, the grouped picker |

**DB_AREAS:** the five new `tests/db` files go in area `tenancy`, in both `infra/ci/changes.mjs` and the TABLE of `tests/ci/db-areas.test.ts`; qa lands both lines with the reds. The tenancy area's paths already cover `packages/ledger/`, `packages/tenancy/`, `apps/web/src/routes/api/` and `apps/web/src/lib/`. **e2e wiring:** `apps/web/tests/e2e/serve.ts` gains a `seedTplUsers` / `seedTpl` block (qa's edit, test support only).

## Names the builders match

**@poly/tenancy**
- `createEntity(tx, { name, type, tax, chart?: { template: 'person' | 'trust' | 'corporation' | 'bare' } })` → `{ id }`; with a template it writes `entity.chart_template`, with none NULL (ruling §2).

**@poly/ledger** (exported from `packages/ledger/src/index.ts`)
- `copyChart(tx, { name, type, tax, copyFrom }): Promise<{ id: string; categories: number; others: number }>` — the whole copy in the caller's transaction (ruling §2 steps 1 to 6). **(qa's assumption: the signature.)**
- `COPY_ROW_CAP` — the §4 constant, `500` until an addendum.
- Refusals are `LedgerInputError` with `code`: `copy_source`, `copy_too_large`, `copy_row`. A `copy_row` error carries `row: { number, name, reason }` (the source row). **(qa's assumption: the field name `row`.)**
- `chartTemplates(tx)` → exactly four, in this order: `{ key: 'person' | 'trust' | 'corporation' | 'bare', categories: number, others: number, suggests: string[] }` where `suggests` lists entity-type system keys: person `['person', 'household']`, trust `['trust']`, corporation `['business']`, bare `['holding']`. Counts: person 71/0, trust 49/6, corporation 64/6, bare 0/0 (label rows are not counted).
- `templateRows(tx, key)` → the Preview rows (not pinned beyond existing).
- `copySources(tx)` → `{ id, name, type, categories, others }[]` for every unpurged entity where the caller is manager or owner (a zero total included); never a viewer seat.
- `postableAccounts(tx, e)` and `entryAccounts(tx, e)` rows gain `groupNumber`, `groupName`, `depth`.
- `editAccount` (POLY-215) is used by the T3 fixture to flip a source row to contra.
- **Not exported:** `createAccountAt` from `@poly/ledger` and from `@poly/ledger/chart`.

**Route `POST /api/v1/entities`**
- Body as today plus `chartTemplate` (one of the four keys) **or** `copyFrom` (uuid); both → 400; another key → 400.
- 201 with `id` (other fields not pinned).
- `copy_source` → **404 `{ "code": "copy_source" }`**, `cache-control: no-store`, byte-equal for: a missing id, a non-member, a viewer, a locked seat, a purged source; no entity and no membership row written.
- `copy_too_large` → **422 `{ "code": "copy_too_large", "cap": 500 }`**; `copy_row` → **422 `{ "code": "copy_row", "number", "name", "reason" }`**. **(qa's assumption: both statuses and the extra fields.)**
- `POST /api/v1/entities/{id}/accounts` with `number` in the body → 400 (strict body, ruling T5).
- Log: event `entity.created` with `entity_id`, `outcome: 'ok'`, and the copy's counts; no source account name anywhere in the log, no `dropped` key (W6).

**e2e hooks:** none new. The field is found by label "Chart of accounts template" (combobox), its options by role `option`, Preview by dialog title, the copy list's section by its heading text. Texts carry the app's typographic quotes (’ “ ”), as the drawing does; the spec's straight quotes are read as the same characters.

## Fixture identities (one per spec, letters-only names)

- db files: each builds its own entities through `ledgerFixture` / `cloneMigrated`; no shared rows between files.
- e2e: users `tpl-owner` (Tess Template) and `tpl-viewer` (Vic Viewer), used by no other spec. Entities: `Tpl Source Trust` (rows added, renamed, inactive, a contra), `Tpl Empty Holding` (nothing to copy), `Tpl Viewed Co` (Tess is viewer: absent from the list), `Tpl Gone Trust` (purged by the spec before Create), `Tpl Big Holding` (501 copyable rows), `Tpl Broken Co` (1605 made non-contra: `copy_row` `bad_number`).

## Existing tests that redden when 0060 lands (trust and business are no longer bare)

- `tests/db/chart-templates.test.ts`: the type-map and key-list pins (updated with the reds).
- `apps/web/tests/e2e/chart-fixtures.ts`: `Chart Trust` and `Accounts Co` are drawn as bare; after 0060 they seed the Trust and Corporation templates. Their specs (`chart.spec.ts`, `accounts.spec.ts`, `bank-categories.spec.ts`) are read at the gate; a fixture change there is recorded as a finding.
- Any `tests/db` file that counts a trust's or business's rows: the whole `tests/db` battery runs at the gate.

## Open with the lead

All three ruled by `ruling.md` Addendum 1 @ ac952b9c: the assumptions above stand, the code is `copy_source`, and `reason` is one of `bad_number`, `duplicate`, `bad_name`, `other` with the spec's texts @ 6bb8f313.


1. The brief says `not_found`; the ruling says `copy_source`. The reds pin `copy_source` (the ruling).
2. Status codes for `copy_too_large` and `copy_row`, and the `copy_row` body fields (above).
3. The `<reason>` of "… couldn’t be copied: <reason>." has no wording in the spec except the drawing's example ("there’s no free number left under 5900 Other deductions"); the e2e pins the sentence around it and the drawn example only for `range_full`.
4. `GET /api/v1/entities/chart-templates/{key}` with `base`, an unknown key or another case (`TRUST`): 404 `not_found`, as built. The lead's call (no ruling names it); pinned in `chart-preview-routes.test.ts`.
5. Active under a custodial parent (Addendum 8 §2) is unreachable; R5 is proved by `tests/db/account-guard-app.test.ts` ("R5: no child under a custodial sub-account …"). Active under an inactive parent: `chart-copy.test.ts` "Addendum 8".
