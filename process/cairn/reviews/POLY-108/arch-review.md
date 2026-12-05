# POLY-108 build review (architect)

**Verdict on c872fa15: go, after one fix (F1).** F1 is a one-line page defect, not a design question. The build follows `arch-ruling.md` and Addenda 1 and 2.

This review read the diff `main...c872fa15`. It ran no container suite. The test evidence is qa's `red-run.md`:
- Build run 2 (on c53073f4 and 37ea5fe1);
- Build run 3 (on 43caba17): the six custodial db files, 161 of 161.

The full gate run is still to come.

## Ruling against build

| Ruled | Build | Result |
|---|---|---|
| §1.1 `custodial_account`: columns, CHECK names, grants, policies, purge pair, TRUNCATE trigger, ENABLE ALWAYS | `0035:1-16`, `0036:7-26` | as ruled |
| §1.2 three columns, two partial indexes, three CHECKs, composite FK `ledger_account_custodial_fk` | `0035:18-28` | as ruled |
| §1.2 / O1: poly_app UPDATE stays (name, parent_id); INSERT gains 3 | `0036:29` | as ruled; `02_rls_catalog.sql` pins the exact columns |
| §1.2 / O2: `ledger_account_40_parent_lock`, invoker, S6 row 7 text, ENABLE ALWAYS | `0036:31-45` | as ruled |
| §1.3: `entity_91_seed_chart` / `app.seed_chart()`, definer owned by poly_journal, 15 rows, no SELECT, no RETURNING; policy `ledger_account_seed_insert` | `0036:47-88`, `definers.json` | as ruled; the 15 rows match §1.3 row for row |
| §1.3 / Addendum 1 M1: pre-check `P0001` text, temporary grants and policies dropped in-file, set-based backfill with no `ON CONFLICT` | `0036:90-140` | as ruled; build run 2: the 9 backfill cases and the M1 cleanup mutants pass |
| §2 O6: sub-accounts by type | `custodial.ts` `subAccountPlan` | as ruled |
| §2 naming, sibling key, exact-base rename, null mask | `custodial.ts` `siblingsOf`, `createCustodialAccount` | as ruled |
| Addendum 1 M2: order insert → lock → siblings → subs → renames; missing parent → `LedgerRefused` | `createCustodialAccount`, `lockParents` | as ruled |
| Addendum 1 A1: `subAccountFor` takes the parent lock and re-reads after it | `subAccountFor` | as ruled |
| §3 `custodialSummary` (tax_authority excluded, card cash null, `nonCash` rule, `asOf`), `natureTotals`, `createOtherAsset` | `custodial.ts` | as ruled |
| §3 / Addendum 1 items 5–7 / Addendum 2: `rollUp`, `createdAt`, empty totals, `TYPE_GROUP_LABELS`, `net`/`netOf` | `custodial.ts` `rollUp` | as ruled |
| §4 route: strict body, upper-casing, 400/404/401, `LedgerRefused` → 404, log fields | `api/v1/entities/[id]/custodial-accounts/+server.ts`, `schemas.ts` | as ruled |
| §5 load: strict item without `createdAt`; cookie `custodial:group`; `canManage` for copy only; `asOf` UTC | `+page.server.ts`, `lib/custodial/view.ts`, `group-by.ts` | as ruled |
| §5 states: `#empty`, `#empty-viewer` and `#no-prices` copy; no owed line when `owed` is null; mask whenever on file | `+page.svelte`, `AccountCard.svelte`, `display.ts` | as ruled, except F1 |
| §5 money: 2 places, half away from zero, no floats | `lib/format/money.ts` | as ruled |
| §6 U5 rule (`.ts`, `.js`, `.mjs`, `.cjs`, `.svelte`), F4 export list | `plugin.mjs`, `layers.json`, `generate.mjs`, `index.test.ts` | as ruled |
| §7 drill: `LEDGER_TRIGGERS` +2 in S3.4's order | `restore-lib.sh:278` | as ruled |
| O10 matrix rows | `permission-matrix.json` | as ruled |

## Deviations, each against the line it departs from

1. **Nature parents are found by number, not by `(entity_id, nature_class)`.** §1.2 says code finds a nature parent through `ledger_account_entity_nature_key`. `lockParents` selects `number IN ('11', …)` instead.
   - The two are equivalent because the seed fixes the numbers, `UNIQUE (entity_id, number)` holds them, and no login role may UPDATE `number`.
   - The number form also serves the non-nature parents (`21`, `1`) with one query.
   - **Accepted.**
2. **`errors.ts` split** (backend's call). It is not in §3, which names only `custodial.ts`. It avoids an import cycle, and the export list is unchanged and pinned by F4. **Accepted.**
3. **U5 also covers `scripts/**` and `infra/**` JavaScript** (`eslint.config.js`). §6 scopes the rule to source files under the layer blocks. This is stricter, nothing in either tree names a journal table, and `tests/layers` passes. **Accepted.**
4. **The sibling key is computed twice:** SQL `lower(btrim(institution))` in `siblingsOf`, and JS `trim().toLowerCase()` in `rollUp`.
   - The two agree on every value the API can store, because `entityName` trims first.
   - They differ only on a row written directly with a leading tab or a non-ASCII case pair, which only a superuser can write.
   - **Accepted as is; no change.**

## Fix before merge

- **F1 (frontend-lead).** `+page.svelte` builds `id="group-{g.key}"` and `aria-labelledby="group-{g.key}"` from the group key.
  - An institution key is the case-folded institution, so "Bank Y" gives `id="group-bank y"`.
  - That id is not valid HTML, and `aria-labelledby` splits on the space, so the section loses its accessible name.
  - Fix: an id built from the grouping and the index (`group-{by}-{i}`).
  - Test: an e2e or SSR assertion that each group section's accessible name equals its label, for a two-word institution.

## Advisory (not blocking; lead's browser check)

- **A-1.** When an entity holds only cards, the totals' book and cash are `null` (Addendum 1 item 6). The page draws "—" with the label "No price yet", but the reason is that there are no asset accounts. ux-designer to word it, or leave it.
- **A-2.** The styled screen subtitles a credit card with its type ("Visa — Bank Y · Credit card"). `AccountCard.svelte` subtitles every card with its institution. ux-designer to confirm which.

## ARCH (§8), edited in this commit, version 1.44.0

Edits:
- **§2.4:** the Custodial Accounts row now has `CustodialAccountList` in ledger, the API command, and the M2, M3 and M4 split.
- **§3.1 `ledger_account`:** set at creation; parent lock; the indexes; no tax accounts in the seed.
- **§3.1 `custodial_account`:** the columns, mask rule, rights, and no provider column.
- **§3.2:** the seed trigger, parent lock and custodial triggers are ENABLE ALWAYS.
- **§3.4:** purge order.
- **§3.6:**
  - the seeded chart table and its numbering;
  - the sub-accounts made at creation, and the lock order;
  - the sibling key and the exact-base rename;
  - the mask always shown on the card;
  - the rule while there are no prices;
  - tax authorities listed on Tax.
- **§4.5:** tax accounts are created per jurisdiction, not seeded.
- **§6.1:** the masking row names its guards.

Checks run: `node scripts/layers/check.mjs` exit 0; `tests/layers/structure.test.ts` 47 of 47; `node infra/ci/check-bidi.mjs` exit 0.

**F1 re-read @ 4209d590: met.**
- The fix: ids are `group-{by}-{i}` on both the section and its heading.
- `page.ssr.test.ts` passes 3 of 3.
- With 4209d590^'s `+page.svelte` restored locally, the institution case is red for the right reason: `one id, no whitespace: expected 'group-bank y' not to match /\s/`, 1 failed and 2 passed. The type case stays green there because its keys hold no space.
