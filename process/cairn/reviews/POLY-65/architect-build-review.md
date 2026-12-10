# POLY-65 architect build review

- **Build reviewed:** the branch at 5bb11456. It holds backend 644a481f, qa 90455960 and frontend 3677e0d5.
- **Measured against:** the ruling at 902e5a90 (Addenda 1–10) and the issue's acceptance criteria.
- **Method:** reading only, with no suites run.

## Must-fix (2, backend)

1. **A save without `mapVersion` overwrites an existing map.**
   - **Where:** `packages/posting/src/bank-categories.ts:107` (clear) and `:111–116` (remap). Both check the version only `if (i.mapVersion !== undefined)`.
   - **What happens:** a PUT that omits `mapVersion` while a map row exists remaps or clears it silently.
   - **What the ruling says:** Addendum 7 (e) rules that "a first map with no `mapVersion` when a map row now exists" is `409 stale`.
   - **Fix:** when `cur` exists, a missing `mapVersion` throws `BankCategoryStale`.
2. **Two concurrent first maps end in a 500.**
   - **Where:** `packages/posting/src/bank-categories.ts:119–121`.
   - **What happens:** the INSERT has no handler for the unique violation, 23505 on `provider_category_map_entity_provider_category_key`. The second of two concurrent first maps therefore throws through the route as a 500.
   - **What the ruling says:** Addendum 7 (e) names this exact case as `409 stale`.
   - **Fix:** catch 23505 on that constraint and throw `BankCategoryStale`. Add a test with two transactions.

## Should-fix (3)

1. **backend: the number-form constraint is outside the Drizzle schema.**
   - The constraint is `ledger_account_number_check2` (`packages/db/migrations/0050_chart_rules.sql:578`).
   - `packages/db/src/schema/ledger.ts:106` still declares only the old `char_length 1..20` check, so the schema file no longer describes the table.
   - The name `_check2` is also opaque.
   - **Fix:** declare the form check in `ledger.ts` under one name, for example `ledger_account_number_form_check`, in a migration that renames it. Keep or drop the length check deliberately.
2. **backend: the provider-category wire type has two definitions that already disagree.**
   - `packages/ledger/src/chart-types.ts:66–71` declares `ProviderCategoryItem.map.account` as non-null.
   - `packages/posting/src/bank-categories.ts:35` declares it `| null`, which is right when the mapped account is gone from the tree.
   - The web works around the difference with an `Omit` (`apps/web/src/lib/categories/bank.ts:5`).
   - **Fix:** make the `@poly/ledger/chart` type say `account: … | null` and drop the `Omit`, or move the type to a browser-safe posting subpath.
3. **architect: ARCH names do not match the build.**
   - §2.2's posting row names "the provider-category map" where the functions are `bankCategories()` and `setBankCategory()`.
   - §2.4 names the DTO `ProviderCategories` where the type is `BankCategoryList`.
   - **Fix:** mine, in the ARCH fold at the verdict.

## Follow-up (3)

1. **The shared subnav sits under `connections/`.** `apps/web/src/lib/connections/SectionNav.svelte` now serves Transactions too. Move it to `lib/shell/` when next touched.
2. **The DB and the app disagree on untagged legacy children.**
   - Children of the old `5` (now `7990-NNN`, untagged, no `system_key`) pass `journal_line_12_postable` (`0050:368`).
   - `postableAccounts` (`packages/ledger/src/reads.ts`) and `check_import_entry` exclude them.
   - The effect is harmless: only a manual entry could post there, and none exists on staging. Close it when POLY-210 touches postability.
3. **`PUT …/provider-categories` accepts a pair no row has ever carried.**
   - `bank-categories.ts:119` maps any `(provider, providerCategory)` that is within the DB checks.
   - This is bounded by the 500-row cap and the manager role.
   - Decide in POLY-197 whether a map must name a pair the entity has seen.

## Confirmed (no finding)

- **Migrations:**
  - 0049/0050 order, with FORCE off only around the renumber block, then the S34 proof and the S36 revoke.
  - The renumbering map and its S3/S4 postconditions.
  - 7990 gets `legacy_expenses`, is unpostable and sits under 7000.
- **No code finds an account by its digits:**
  - `custodial.ts` locks parents by `system_key`;
  - `grep` finds no number literal in a lookup in `packages/` or `apps/`;
  - 0036's digit seed is replaced by `seed_chart`.
- **Numbering:**
  - `chart.ts:93–112` matches Addendum 2: multiples of 50, then P+1..P+49, then P-NNN, and `range_full` past 999 (`internal.ts`);
  - 7990 is excluded from the level-1 candidates.
- **Shape guard** (`0050:173–282`): the three Addendum 6 shapes, the tag-in-group check, and invoker security. `createOtherAsset` is admitted under `assets` as 1000-NNN.
- **Postability:** `journal_line_12_postable` refuses lines on `system_key` accounts other than the five ledger-owned ones, with reversals exempt. `postableAccounts` and `check_import_entry` share one predicate.
- **Templates:**
  - `apply_chart_template` seeds one level per statement;
  - person and household get `person`, and every other type gets `bare` through the `coalesce`;
  - the 71 person rows match `person-template.md`.
- **Suggestions:** `suggestAccount` tries the rule, then the map, and the post recomputes it (`write.ts`). The audit carries no bank text (0050 step 7).
- **Routes:**
  - `…/chart`, `…/categories` and `…/provider-categories` return the Addendum 4/7/9 statuses and codes;
  - a viewer's write ends as 404 through RLS `FOR UPDATE`.
- **`@poly/ledger/chart`:** `chart-types.ts` imports nothing; web imports it as types only; `chartTree` loads server-side only.
- **Pages:**
  - `/general-ledger` is the Chart of accounts tab;
  - `/transactions/rules` holds Bank categories;
  - `SectionNav` is generalised (Addendum 8);
  - the stale state re-reads through `invalidateAll` (`BankView.svelte:29–31`).
- **ARCH:** §3.2 and §3.6 describe the build. The only gap is should-fix 3.

## Follow-ups to file

- **Shared subnav location (P3):** move `apps/web/src/lib/connections/SectionNav.svelte` to `apps/web/src/lib/shell/`, since Transactions and Custodial Accounts both use it. This is a web tidy-up and fits a web tidy-ups umbrella.
- **Postability for untagged legacy children (P3):**
  - `journal_line_12_postable` admits untagged `7990-NNN` accounts that `postableAccounts` and `check_import_entry` refuse.
  - The fix is to align the DB trigger with the app predicate.
  - This fits POLY-210 (Manual accounts anywhere), which reworks postability.
- **Unseen bank categories (P3):** decide whether `PUT …/provider-categories` may map a `(provider, providerCategory)` pair that no raw row of the entity has carried. Today it can, bounded by the 500-row cap and the manager role. This fits POLY-197 (the Rules page's rule list).
