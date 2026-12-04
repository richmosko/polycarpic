# POLY-108 architecture ruling (architect)

Read against `feature/poly-108-custodial-accounts` at 4e949472. It rules within:
- the Principal's decisions (issue comments: O3 A, O4 A, P1 A, P2 B);
- the lead's three design points;
- seceng's `security-conditions.md` (S0 to S7), whose names and texts are used unchanged here;
- DESIGN 0.35.0 (`styled-screens/custodial-accounts.html`, states `#empty`, `#empty-viewer`, `#no-prices`, `#viewer`).

Each claim cites a tree file or is tagged `(unmeasured)`. Tests take every text from here or from S6, never from a builder's output.

## 1. Database objects

Two forward-only migrations, as POLY-107 did:
- **`0035_custodial_tables.sql`**, generated from `packages/db/src/schema/ledger.ts`;
- **`0036_custodial_rules.sql`**, custom.

Both run under the same rules as 0034: poly_owner owns, there is no PUBLIC grant, and CREATE on `app` is granted to poly_journal for the file and revoked at its end.

### 1.1 `public.custodial_account` (new)
```
  id             uuid PK DEFAULT gen_random_uuid()
  entity_id      uuid NOT NULL  FK custodial_account_entity_id_entity_id_fk → entity(id), NO ACTION
  created_at     timestamptz NOT NULL DEFAULT now()
  name           text NOT NULL  CHECK custodial_account_name_check         (char_length(name) BETWEEN 1 AND 80)
  institution    text NOT NULL  CHECK custodial_account_institution_check  (char_length(institution) BETWEEN 1 AND 80)
  account_type   text NOT NULL  CHECK custodial_account_account_type_check (account_type IN
                   ('checking','savings','brokerage','crypto_wallet','credit_card','tax_authority'))
  number_mask    text NULL      CHECK custodial_account_number_mask_check  (number_mask ~ '^[0-9A-Z]{4}$')
  currency       text NOT NULL DEFAULT 'USD' CHECK custodial_account_currency_check (currency ~ '^[A-Z]{3}$')
  UNIQUE custodial_account_entity_id_id_key (entity_id, id)
```
- **No provider column.** POLY-64's `provider_account` carries the mapping (ARCH §3.1). A tax authority is a row with `account_type = 'tax_authority'`. Nothing has a provider link in this loop, which meets criterion 6's "no provider link".
- **Currency is fixed at `'USD'`.** No entity has a base currency (no `currency` column on `entity` in 0000–0034), and the PRD defers multi-currency (PRD :89). `currency` is not in poly_app's INSERT grant, so the default is the only value.
- **RLS:** ENABLE and FORCE. Policies `custodial_account_select` (viewer+), `custodial_account_insert` and `custodial_account_update` (manager+), per S1.1 to S1.3.
- **poly_app grants:** SELECT. INSERT (entity_id, name, institution, account_type, number_mask). UPDATE (name) only. No DELETE.
- **poly_purge:** SELECT, DELETE, with policies `custodial_account_purge_select` and `custodial_account_purge_delete` `USING (true)` (S1.5).
- **Triggers** (S1.5, S0.4), all ENABLE ALWAYS, reusing 0034's functions:
  - `custodial_account_05_refuse` BEFORE DELETE FOR EACH STATEMENT → `app.refuse_journal_statement()`;
  - `custodial_account_90_append_only` BEFORE DELETE FOR EACH ROW → `app.refuse_journal_row()`;
  - `custodial_account_91_no_truncate` BEFORE TRUNCATE → `app.refuse_truncate()`.
- **Not in the drill's L4** (S3.4).

### 1.2 `public.ledger_account` (columns added; nothing rewritten)
```
  nature_class          text NULL  CHECK ledger_account_nature_class_check (nature_class IN ('cash','fixed_income','marketable','alternative'))
                                   CHECK ledger_account_nature_asset_check (nature_class IS NULL OR class = 'asset')
  custodial_account_id  uuid NULL  FK ledger_account_custodial_fk (entity_id, custodial_account_id) → custodial_account(entity_id, id), MATCH SIMPLE, NO ACTION
  tax_tag               text NULL  CHECK ledger_account_tax_tag_check (tax_tag IN ('st_gain','lt_gain'))
  UNIQUE INDEX ledger_account_custodial_nature_key ON (custodial_account_id, nature_class) WHERE custodial_account_id IS NOT NULL AND nature_class IS NOT NULL
  UNIQUE INDEX ledger_account_entity_nature_key    ON (entity_id, nature_class)            WHERE custodial_account_id IS NULL AND nature_class IS NOT NULL
```
- **Tax tag (O8).** The vocabulary is the two realized-gain tags. The tax issue widens the CHECK by migration.
- **`ledger_account_entity_nature_key`** makes "the entity's Marketable securities account" a single row, so code finds a nature parent by `(entity_id, nature_class)`.
- **No UPDATE widening (O1; S3).** poly_app's INSERT grant gains exactly `nature_class, custodial_account_id, tax_tag`. Its UPDATE grant stays `(name, parent_id)`, as at `0034:20`.
- **Parent lock (O2; S3.2).** Trigger `ledger_account_40_parent_lock`, BEFORE UPDATE FOR EACH ROW, SECURITY INVOKER, ENABLE ALWAYS. Function: `app.refuse_custodial_reparent()`.
  - It refuses `NEW.parent_id IS DISTINCT FROM OLD.parent_id` when `OLD.nature_class IS NOT NULL OR OLD.custodial_account_id IS NOT NULL`.
  - Refusal: SQLSTATE `23514`, `ledger account <id> is a custodian sub-account; its parent cannot change` (S6 row 7).
- **Where a sub-account sits at INSERT** (seceng left this to me) is enforced by `packages/ledger` (§3), not by a trigger. A manager may already edit the chart (§4.2.1 `chart-rules-edit`). A misplaced account misreports Allocation; it does not widen anyone's access. The CHECKs above stop the shapes that would corrupt a read: a non-asset nature account, or two sub-accounts of one nature for one custodial.

### 1.3 The per-entity chart: a new trigger (S4)

**`entity_91_seed_chart`**, AFTER INSERT ON public.entity FOR EACH ROW, ENABLE ALWAYS, calling **`app.seed_chart()`**.
- The function is SECURITY DEFINER, owner poly_journal, `SET search_path = ''`, takes no argument, reads only `NEW.id`, `RETURN NULL`, and has EXECUTE revoked from PUBLIC.
- It fires after `entity_90_journal_counter`, by name order.
- poly_journal gains INSERT (id, entity_id, number, name, parent_id, class, normal_side, currency, nature_class, tax_tag) on ledger_account, under policy `ledger_account_seed_insert FOR INSERT TO poly_journal WITH CHECK (true)` (S4.2; the column grant leaves out `custodial_account_id`, so poly_journal cannot set it). It gains no SELECT, UPDATE or DELETE: ids are generated in the function (`pg_catalog.gen_random_uuid()`), and there is no `RETURNING`.
- `app.seed_chart()` joins `packages/db/sql/definers.json` and the S0.2 allowlist, pinned to `entity`.

The chart has 15 rows, all `currency 'USD'`. `parent` is the parent's number. Each class has one normal side: asset and expense are debit; liability, equity and income are credit.

| number | name | class | parent | nature_class | tax_tag |
|---|---|---|---|---|---|
| 1 | Assets | asset | — | — | — |
| 11 | Cash and cash equivalents | asset | 1 | cash | — |
| 12 | Fixed income securities | asset | 1 | fixed_income | — |
| 13 | Marketable securities | asset | 1 | marketable | — |
| 14 | Alternative investment assets | asset | 1 | alternative | — |
| 15 | Cash in Transit | asset | 1 | — | — |
| 19 | Suspense | asset | 1 | — | — |
| 2 | Liabilities | liability | — | — | — |
| 21 | Credit cards | liability | 2 | — | — |
| 3 | Equity | equity | — | — | — |
| 31 | Opening Balance Equity | equity | 3 | — | — |
| 4 | Income | income | — | — | — |
| 41 | Realized gains, short-term | income | 4 | — | st_gain |
| 42 | Realized gains, long-term | income | 4 | — | lt_gain |
| 5 | Expenses | expense | — | — | — |

**Numbering (O7).** A seeded number is 1 or 2 digits. A child of account P is numbered `P-NNN` (3 digits, zero-padded, next after the highest existing suffix under P): `11-001`, `21-001`, and `1-001` for a property.
- No seeded number collides with the 4-digit numbers the existing fixtures use: `tests/db/helpers/ledger.ts:62` ('1000', '4000' plus a tag), `tests/infra/backup/ledger-seed.ts:23-25` ('1000', '4000', '5000'), and `tests/db/ledger-bounds.test.ts:107` ('9' plus a counter). Collision-free with those fixtures (unmeasured beyond these three files).
- **Suspense is an asset** (debit normal): ARCH names it but gives it no class.
- **Not seeded:** per-jurisdiction tax accounts. The tax issue makes them, which corrects ARCH §3.1 (D4).

**Backfill (S4.5, S4.6).** In 0036, as poly_journal, under a temporary `entity_seed_backfill` SELECT (id, purged_at) policy (`purged_at IS NULL`) that is dropped and revoked in the same file, as 0034:290-296 did. The clash pre-check also reads `ledger_account`, under a second temporary grant and policy (Addendum 1, M1).
- It is one set-based INSERT of the same 15 rows for every live entity, with no callable function that takes an argument.
- There is no `ON CONFLICT`. A clash fails the migration.
- **A clash, and what it does.** A clash is a live entity that already holds an account whose number is one of the 15 seed numbers.
  - Before the INSERT, 0036 counts the live entities that hold such an account. If the count is above 0 it raises `P0001` with `chart seed: <n> live entities already hold an account numbered as the seeded chart (1, 11, 12, 13, 14, 15, 19, 2, 21, 3, 31, 4, 41, 42, 5); renumber them and migrate again`, where `<n>` is the count.
  - The migrator applies every pending migration in one transaction (`packages/db/src/migrate.ts:118`), so 0035 and 0036 both roll back and the database stays at 0034.
  - The new image then reads `behind` (`packages/db/src/startup.ts:62-69`), so staging's deploy stops at the migrate step and the old release keeps serving (unmeasured on the box).
  - Recovery is an operator renumbering the clashing accounts as superuser, then migrating again. `number` is not in any login role's UPDATE grant.
  - Expected on staging: none. No screen or API creates a ledger account before this loop, and nothing in the tree writes `ledger_account` outside tests (grep of `ledger_account` in `packages/*/src` and `apps/*/src`: only the schema file).
  - A tombstoned entity's accounts are not counted. An account with any other number, such as `1000`, is not a clash.

## 2. Open points ruled (O5 to O8)

- **O5. Group-by persistence.** A client-written cookie `custodial:group` (`institution` | `type`), `Path=/; SameSite=Lax; Max-Age=31536000`, plus `Secure` on https, written as `apps/web/src/lib/shell/sidebar-state.ts:8-12` writes `sidebar:state`.
  - The page load reads it for the first render. Any other value means `institution`.
  - This is **per device, not per user**, a gap from DESIGN's "persists per user". A per-user setting waits for the Settings preferences store (ARCH §2.4).
  - No server `Set-Cookie`.
- **O6. Sub-accounts a create makes**, by type. `brokerage`'s other natures, and any nature a later posting needs, come from `subAccountFor` (§3) on first need (ARCH §3.6).

  | type | sub-accounts at create |
  |---|---|
  | checking, savings, brokerage | Cash (under 11) |
  | crypto_wallet | Alternative (under 14) |
  | credit_card | one liability under 21, `nature_class` null |
  | tax_authority | none (the tax issue makes prepaid and refund accounts) |

- **O7. Numbering.** As in §1.3.
- **O8. Tax tag.** As in §1.2.
- **Naming (criterion 1; ARCH §3.6; lead's point).**
  - Base name: `<institution> <type word>`, where the type word is checking, savings, brokerage, crypto wallet, credit card or tax authority.
  - Siblings are the entity's custodials with the same `account_type` and the same `lower(btrim(institution))`.
  - When a create leaves two or more siblings, the new account's sub-accounts get ` ··<mask>`. In the same transaction, each sibling sub-account whose name **equals its base name exactly** is renamed to base + ` ··<mask>`. A user-edited name is left alone.
  - A custodial with a null mask keeps the base name.
  - `subAccountFor` applies the same rule to the accounts it makes.
- **Concurrency.** After inserting the custodial row and before reading siblings (Addendum 1, M2), a create locks the parent row of every sub-account it will make, in number order, `SELECT … FOR UPDATE` (poly_app holds UPDATE (name, parent_id), and the manager UPDATE policy admits the lock). The numbering and the sibling read then see any create that committed first.

## 3. `packages/ledger`: new module `src/custodial.ts`, re-exported from `src/index.ts`

- `ACCOUNT_TYPES`, `NATURE_CLASSES` (const tuples, in the orders of §1).
- `createCustodialAccount(tx, { entityId, name, institution, accountType, numberLast4? }) → { id }`.
  - The steps run in this order: insert the custodial row (mask stored upper-cased); lock the parents; read the siblings; insert the sub-accounts; rename the siblings (Addendum 1, M2).
  - A 42501 from the database becomes `LedgerRefused` with `code: 'not_found'` (a new exported class), and so does a parent the lock does not find. Neither is ever a 500.
  - Input outside the §1.1 bounds is `LedgerInputError` `bad_custodial`, raised before any statement.
- `subAccountFor(tx, custodialId, nature) → ledger account id`: get or create. It takes the same parent lock before numbering a new child (Addendum 1, A1).
- `createOtherAsset(tx, entityId, name) → id`: real estate (criterion 3). Parent `1`, nature and custodial null, class asset, debit.
- `custodialSummary(tx, entityId, asOf) → CustodialItem[]`. One item per custodial **excluding `tax_authority`** (tax authorities belong on Tax). Sums are taken in SQL over lines with `posting_date <= asOf`.
  - `book`: the sum of `base_amount` over all its ledger accounts. A card owing money is therefore negative, with no sign flip.
  - `cash`: the balance of its `cash` sub-account, `'0.0000'` if it has none. `null` for `credit_card`.
  - `nonCash`: any non-cash nature sub-account with a balance ≠ 0.
  - `market`: `null` if `nonCash`, else `book`.
  - `unrealized`: `null` if `nonCash` or `credit_card`, else `'0.0000'`.
- `natureTotals(tx, entityId, asOf) → { nature, book }[]`: the sum over accounts with a non-null `nature_class`. It is the book reading Allocation will use (ARCH §3.6); real estate is absent by construction.
- `rollUp(items) → { byInstitution, byType, totals }`. It is pure, decimal strings summed as scaled bigints (`index.ts:61`), never floats.
  - **Group:** `{ key, label, count, market|null, book, cash|null, accounts }`.
    - `book` is the sum over all members, cards included.
    - `market` is `null` if any member's is `null`.
    - `cash` sums the non-null members and is `null` when every member's is.
  - **Institution groups:**
    - key `lower(btrim(institution))`, label the earliest-created member's spelling;
    - groups sorted by `book` descending, then label ascending (with no prices: lead's point; DESIGN `#no-prices`);
    - accounts inside a group sorted by `book` descending, then name, then id.
  - **Type groups:** the fixed order checking, savings, brokerage, crypto_wallet, credit_card; a type with no account draws no group.
  - **Totals** (DESIGN index :416-417, the styled screen's totals card):
    - `count` covers every item, cards included;
    - `market`, `book`, `cash` and `unrealized` cover non-card items only, each `null` if any of those is `null`;
    - `owed` is the sum of card `book`, `null` with no card;
    - `net` = (`market` ?? `book`) + `owed` when `owed` is not null, with `netOf: 'market' | 'book'`.
  - **Check against the drawn `#no-prices` figures:**
    - Bank Y group: market 17430.75, book 17430.75, cash 18634.75.
    - Totals: book 229644.75, cash 36139.73, owed −1204.00, net book 228440.75.
- **F4 (POLY-189).** `src/index.test.ts` becomes a real test: the exact export list, and `formatJournalId`.

## 4. The create command and the list (O3 A: API only)

`apps/web/src/routes/api/v1/entities/[id]/custodial-accounts/+server.ts`, both methods registered in `lib/api/registry.ts` and published in `apps/web/openapi/openapi.json`.
- **`POST`.** Body `createCustodialBody = z.strictObject({ name, institution, accountType, numberLast4? })`.
  - `name` and `institution` use the existing `entityName` rule (`schemas.ts:22`: trimmed, 1 to 80, no control or bidi characters; digits allowed, per P1 A).
  - `accountType` is `z.enum(ACCOUNT_TYPES)`.
  - `numberLast4` is `z.string().regex(/^[0-9A-Za-z]{4}$/)`, upper-cased by the route (S2.2).
  - Answers:

    | Case | Answer |
    |---|---|
    | created | `201 {"id": "<uuid>"}` (`created` schema) |
    | body not that shape | `400 {"code":"invalid"}` (S6 row 9) |
    | `[id]` not a uuid, or `LedgerRefused` (viewer, non-member, unknown entity) | `404 {"code":"not_found"}` (S6 row 10) |
    | no session | `401 {"code":"unauthenticated"}` (`respond.ts:33`) |

  - Anything else is thrown (500).
  - It logs `custodial.created` `{ outcome: 'ok', entity_id }` only, and a refusal logs nothing (S2.5).
- **`GET`.** `200 CustodialAccount[]`, the §5 item schema, viewer+. A non-member gets `[]`: RLS filters, which is the same answer as an empty entity, so nothing leaks.
- **No PATCH or DELETE** in this loop.

## 5. The page load (`custodial-accounts/+page.server.ts`)

- `const { current, switcher } = await parent()`, then one `withSession(locals.handle, tx => custodialSummary(tx, current, asOf))`.
- `asOf` is today's UTC date. There is no entity time zone (unmeasured against a late-evening Pacific user).
- Each item is parsed through `custodialAccount = z.strictObject({ id, name, institution, accountType, numberLast4: string|null, book, cash|null, market|null, unrealized|null })` before it is returned (S2.4). Amounts are 4-decimal strings.
- The load returns:
  - `{ entityId, canManage, groupBy, pricesAvailable: false, totals, byInstitution, byType }`;
  - `canManage` is true when the current entity's `switcher` role is owner or manager, and only picks the empty-state copy.
- Display formats amounts to 2 places, rounding half away from zero, from the string, in `apps/web/src/lib/format/money.ts`.

| Drawn state | What the load gives | What the page draws |
|---|---|---|
| `#empty` (owner, manager) | `totals.count = 0`, groups empty, `canManage` true | the totals card's chrome, the title "All custodial accounts", DESIGN's paragraph ending "Adding accounts from this page is not set up yet." |
| `#empty-viewer` | the same, `canManage` false | the same, ending "An owner or manager of this entity adds them." |
| `#no-prices` | items, groups, totals as in §3 | figures, dashes, the prices line on the totals card, the owed line ending "net book value"; no badges, no chevron |
| `#viewer` | the same as `#no-prices` | identical to the owner's page (no More menu for any role: the page has no action) |
| group-by toggle | `groupBy` from the cookie; both groupings in the data | client-side switch, writes the cookie |
| card mask | `numberLast4` | `··<mask>` after the name whenever a mask is on file, for every role (Principal, a49bc848). The sibling rule of §2 applies to derived ledger names only |

Not drawn this loop: link-health and reconciliation badges, the chevron details, the lots sub-card, the provider dialog, and the price date (POLY-64, POLY-67).

## 6. POLY-189 items in scope

- **U5: the journal-SQL lint.** A rule `poly/journal-sql-in-ledger` in `scripts/layers/plugin.mjs`, configured in `layers.json` as `"journalSql": { "tables": ["journal_entry","journal_line","entity_journal_counter"], "allow": ["packages/ledger/src/", "packages/db/src/schema/ledger.ts"] }`.
  - It reports any non-test source file (`.ts`, `.js`, `.mjs`, `.cjs`, `.svelte`) outside `allow` whose string literal, template literal or `sql` tag text (comments stripped by `sql-text.mjs`) names one of the tables as an identifier: bare, `public.`-qualified, or double-quoted.
  - Test files and `packages/db/migrations/` are out of its scope.
  - qa writes the case table in `tests/layers/`.
- **F4.** As in §3.

## 7. Who builds what (proposed sub-issues; the lead files)

| Owner | Builds | `paths` |
|---|---|---|
| backend-lead | 0035, 0036, the schema, `packages/ledger/src/custodial.ts` and its index export, F4, the U5 rule | `packages/db/migrations/**`, `packages/db/src/schema/**`, `packages/db/sql/definers.json`, `packages/ledger/src/index.ts`, `packages/ledger/src/index.test.ts`, `packages/ledger/src/custodial.ts`, `scripts/layers/**`, `layers.json`, `eslint.config.js` |
| frontend-lead | the page, the route, the schemas, the registry, the OpenAPI file, the money formatter and its unit test, the cookie module and its unit test | `apps/web/src/routes/custodial-accounts/**`, `apps/web/src/routes/api/v1/entities/[id]/custodial-accounts/**`, `apps/web/src/lib/custodial/**`, `apps/web/src/lib/format/**`, `apps/web/src/lib/api/schemas.ts`, `apps/web/src/lib/api/registry.ts`, `apps/web/openapi/openapi.json` |
| qa-engineer | red tests: db, API, ledger unit (`rollUp`, `custodialSummary`), lint cases, e2e; the existing tests in §9.2; DB_AREAS | `tests/db/custodial-*.test.ts`, `tests/db/ledger-append-only.test.ts`, `tests/db/pgtap/**`, `tests/db/helpers/**`, `packages/ledger/src/custodial.test.ts`, `tests/layers/**`, `apps/web/tests/e2e/custodial-*.ts`, `infra/ci/changes.mjs`, `tests/ci/db-areas.test.ts` |
| devops-engineer | `LEDGER_TRIGGERS` plus 2, the PASS count 18→20, two L4 fault rows | `infra/backup/restore-lib.sh`, `tests/infra/backup/**` |
| architect (108b) | ARCH (§8), `permission-matrix.json` (O10) | `docs/ARCH/**`, `packages/tenancy/permission-matrix.json` |

- **Overlap.** qa's `packages/ledger/src/custodial.test.ts` sits beside backend's files. The paths are listed file by file so no glob covers both, but whether guard-push accepts two sub-issues in one directory is (unmeasured).
- **DB_AREAS.** New `tests/db/custodial-*` files join the `tenancy` area (`infra/ci/changes.mjs:31`, where the ledger files are), with the pins in `tests/ci/db-areas.test.ts`.
- **Drill texts (devops)** are seceng's `security-conditions.md` S3.4 @ cfcde5f1, unchanged here:
  - the two `LEDGER_TRIGGERS` entries in order: `ledger_account:ledger_account_40_parent_lock`, then `entity:entity_91_seed_chart`;
  - the PASS text `20 ledger triggers armed`;
  - three L4 fault rows per trigger (modes `O`, `absent`, `D`), plus the "both at once" row.
  - The texts this ruling first gave equal S3.4's.

## 8. ARCH edits (architect, after green)

- **§2.4 Custodial Accounts row:**
  - `CustodialAccountList` → **ledger**, M2: book and cash, with market and Unrealized under the no-prices rule;
  - `ReconciliationStatus` and link health → posting and import (POLY-64, M3);
  - `LotsCard` M4;
  - the create command `POST /api/v1/entities/{id}/custodial-accounts` (no screen control until POLY-64's dialog).
- **§3.1 `ledger_account`:**
  - "class, normal side, currency, number, nature_class, custodial_account_id and tax tag are set at creation; name and parent stay editable, and the parent is fixed on nature and custodian accounts";
  - the 15-row seed, by reference to §3.6;
  - no tax accounts in the seed.
- **§3.1 `custodial_account`:**
  - the columns of §1.1 and the type list;
  - the mask is 4 characters, `[0-9A-Z]`, never a full number;
  - no provider column;
  - only `name` is editable; no delete outside the purge.
- **§3.2:**
  - `ledger_account_40_parent_lock` and `entity_91_seed_chart` join the ENABLE ALWAYS list;
  - purge order: lines, entries, ledger accounts, custodial accounts, counter.
- **§3.6:**
  - the chart table and numbering;
  - Suspense an asset;
  - the sub-accounts made at create by type;
  - the sibling key (case-insensitive, trimmed institution) and the exact-base-name rename.
- **§6.1 masking row:** "guarded by `custodial_account_number_mask_check` and the API schema".
- **Version bump.** No history text.

## 9. For qa

### 9.1 Assertions that would pass a wrong build (seceng's S7 holds as well)

1. Seed checked by count: wrong parents or numbers pass. Assert all 15 rows (number, name, class, normal_side, currency, nature_class, tax_tag, parent's number) against §1.3.
2. Backfill checked against its own list: drift from the trigger passes. Assert a backfilled entity's chart equals a trigger-seeded entity's chart row for row.
3. Masks checked only with two same-type accounts at one institution: "always add the mask" passes. Add the negatives (checking plus savings at one institution; two checkings at two institutions) and the case variant ("Bank Y" and " bank y" are siblings).
4. Only the new account's name asserted: an unrenamed sibling passes. Assert both, and that a sibling sub-account with a user-edited name keeps it.
5. Sub-accounts per type checked by "at least": assert the exact set per type (§2 O6), including none for `tax_authority`.
6. Book and cash checked on a cash-only account: "book = cash" passes. Use a brokerage with cash and marketable balances, and a card with charges and a payment. Assert the card's book as an exact negative string.
7. Totals with no card, or with the card asserted by absolute value: use the drawn `#no-prices` figures (§3) as the fixture and assert every group and total string, including `null`.
8. Dash propagation checked one way: a group of cash-only members must keep `market`, and one non-cash member must null the group and the total.
9. No entry after `asOf`: a summary that ignores the date passes. Post one dated tomorrow.
10. Real estate: assert it appears in `balances` and not in `natureTotals`, with `nature_class` and `custodial_account_id` null and parent `1`.
11. `tax_authority` present in the summary or the empty-state decision: an entity with only a tax authority shows `#empty`.
12. Concurrency: two creates of a checking at one institution on two connections, the second blocked until the first commits. Expect distinct numbers and both masked.
13. Group-by: reload keeps the choice; a cookie value `x` gives `institution`.
14. U5 lint shown red on its mutant (rule off).
    - Positive cases: `packages/ledger/src`, a test file, `packages/db/src/schema/ledger.ts`.
    - Negative cases: an `apps/web` route with `` sql`… public.journal_line` ``, with `"journal_entry"`, and with a concatenated string.
15. F4: the export list asserted exactly, so a dropped export fails.
16. API: a manager of A who is a viewer of B posts to B → `404 {"code":"not_found"}`, and B's custodial count is unchanged.
17. Backfill clash checked only on a clean database: a backfill with `ON CONFLICT DO NOTHING` passes. Planted rows, migrating 0034 → 0036 in one run:
    - (a) a live entity holding an account numbered `19` → the run fails with the §1.3 `P0001` text and `<n>` = 1. No seeded row exists in any entity, and `drizzle.__drizzle_migrations` has no 0035 or 0036.
    - (b) the same account on a tombstoned entity → the run succeeds, and the live entities are seeded.
    - (c) a live entity holding `1000` → the run succeeds, and the entity has 16 accounts.

### 9.2 Existing tests this build changes (to the lead before the red run)

- `tests/db/ledger-append-only.test.ts:193, 200, 259`: `rows(B)` expects `[2, 1, 1, 2]`. The seed adds 15 ledger accounts, so the last becomes 17.
- `tests/db/pgtap/04_tenancy.sql:68`: refuse_truncate goes 25 → 26 (S0.4).
- `tests/db/pgtap/11_poly_app_grants.sql`: poly_app's INSERT columns on ledger_account gain 3; custodial_account added (S0.5).
- The definer allowlist gains `app.seed_chart()`.
- Every test pinning poly_journal's grants (files naming poly_journal: `ledger-rules`, `ledger-migration`, `ledger-numbering`, `ledger-mirror`, `ledger-append-only`, `gate-check-membership`, pgtap 01, 03, 04, 07) may move by the new INSERT grant. Which of them actually pin it is (unmeasured): qa's red run lists them.
- `tests/infra/backup/ledger-check.test.ts:70, 76`: 18 → 20 (devops).

## Addendum 1 (seceng's ruling review, M1 and M2, and the advisories A1 and A3)

1. **M1. The pre-check's read.** In 0036 the pre-check and the backfill run as poly_journal.
   - For their duration only, 0036 grants `SELECT (entity_id, number) ON public.ledger_account TO poly_journal`, with policy `ledger_account_seed_backfill FOR SELECT TO poly_journal USING (true)`, beside `entity_seed_backfill`.
   - Before the file ends, both policies are dropped and both grants revoked.
   - Pin after 0036: poly_journal holds no SELECT on `ledger_account` (`has_table_privilege` and every `has_column_privilege` false), and `pg_policies` has no policy named `%_backfill` on `ledger_account` or `entity`.
   - The §9.1 item 17a text is unchanged.
2. **M2. Order in `createCustodialAccount`.** The order is fixed:
   - (1) the `custodial_account` INSERT, so a viewer or non-member is refused there with 42501, which becomes `LedgerRefused` `not_found` and then 404;
   - (2) the parent locks;
   - (3) the sibling read;
   - (4) the sub-account inserts;
   - (5) the sibling renames.

   A parent not found at (2) is `LedgerRefused` `not_found`, never a 500. qa adds a viewer of the **same** entity to §9.1 item 16: 404, and the custodial count is unchanged.
3. **A1, adopted.** `subAccountFor` locks the nature parent `FOR UPDATE` before numbering a new child. Test: two `subAccountFor` calls for one new nature, on two connections, give one account and no 23505.
4. **A3, adopted.** U5 scans `.ts`, `.js`, `.mjs`, `.cjs` and `.svelte`. §9.1 item 14 gains a `.svelte` negative, a `<script context="module">` or server block naming `public.journal_entry`.
5. **`createdAt` on `CustodialItem` (qa's seam).** Yes: `createdAt: string`, the row's `created_at` as ISO 8601.
   - `rollUp` uses it for the institution group label: the earliest member's spelling, with ties broken by `id`.
   - It stays out of the §4 API item and the §5 page DTO. The page load maps each item to the strict `custodialAccount` shape, `createdAt` dropped, before returning.
6. **`Totals` over no non-card items** (an empty entity, or cards only): `market`, `book`, `cash` and `unrealized` are `null`, and `owed` and `net` follow §3. With one or more non-card items, `book` and `cash` are never `null`. The seam's `book: Decimal | null` matches this.
7. **Order inside a type group** is the same as inside an institution group: `book` descending, then name, then id.

## Addendum 2 (qa's two gaps)

1. **Type group labels.** `rollUp` sets them, so `Group.label` is display text in both groupings. The texts are exported as `TYPE_GROUP_LABELS` from `packages/ledger`:
   - `checking` → `Checking`
   - `savings` → `Savings`
   - `brokerage` → `Brokerage`
   - `crypto_wallet` → `Crypto wallets`
   - `credit_card` → `Credit cards`

   The type group's `key` is the `account_type` value. `tax_authority` has no label because it is never in the list (§3). The page draws `label` as given.
2. **`net` and `netOf` with no card.**
   - When `owed` is `null`, `net` is `null`.
   - `netOf` is always set by the same rule: `'market'` when `totals.market` is not `null`, else `'book'`. So an empty entity gives `'book'`.
   - With `owed` null, the page draws no owed line at all: neither "Assets only." nor "net …".
   - With `owed` set, the line is DESIGN's, ending "net" (when `netOf` is `'market'`) or "net book value" (when `'book'`), followed by `net`.

## Addendum 3 (design review must-fix (a): totals over no asset items; supersedes Addendum 1 item 6)

1. **Zeros for both cases.** Over no non-card items, `rollUp` returns `market`, `book`, `cash` and `unrealized` as `'0.0000'`. That covers an empty entity and a cards-only one alike. The `some` guard goes.
   - `market` and `unrealized` are `null` only when an included non-card item's are `null` (§3).
   - `book` and `cash` are never `null`; the type may stay nullable.
2. **`net` and `netOf`**, by the unchanged rule of Addendum 2:
   - Cards-only: `owed` is the cards' sum, `netOf` is `'market'` (market is `'0.0000'`), and `net` equals `owed`. The owed line reads "… net −$X".
   - Empty (count 0): `owed` and `net` are `null`, and `netOf` is `'market'`. The page draws no figures and no owed line.
3. **One source for the empty view.** frontend's `EMPTY_VIEW` (`lib/custodial/view.ts`) becomes `viewOf(rollUp([]))`, so a page with no current entity and an empty entity get the same totals.
4. **qa pins three cases:**
   - `rollUp([])`: count 0, four `'0.0000'`, `owed` null, `net` null, `netOf` `'market'`.
   - Cards-only, one card with book `-1204.0000`: four `'0.0000'`, `owed` `-1204.0000`, `net` `-1204.0000`, `netOf` `'market'`.
   - One card plus one non-cash asset: `market`, `unrealized` and `net` follow the asset (`null`, `null`, book + owed), and `netOf` is `'book'`.
