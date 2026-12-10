# POLY-210 build review (architect) at f0dbca5c

**Verdict: approve after one fix (B1).** §1–§6, §8 and §11 are built as ruled. §7 is ruled only, and no read is built here (B2). B1 is a wrong hint that a refused write catches. A test plants a chart shape that production does not have, so the test misses it. Nothing in the build weakens the books.

Read: migrations 0051 and 0052, `packages/ledger/src/{chart,chart-types,reads,custodial,errors}.ts`, `packages/posting/src/{list,checks,bank-categories}.ts`, the two `accounts` routes, `rate-limit.ts`, `layers.json`, `definers.json`, `lists.json`, the OpenAPI document, and qa's fault table (23 faults; the four not red alone were recorded as equivalent with seceng). I ran nothing.

## Findings

| # | Severity | Where | Finding |
|---|---|---|---|
| B1 | fix before merge | `packages/ledger/src/chart.ts:335`; `tests/db/account-tree.test.ts:62` | `closed` treats 7990 as closed only when `root_key === 'legacy_expenses'`. In a migrated chart, 7990 sits **under 7000** (`0050_chart_rules.sql:573–576`), so its root is `living_expense`, and the tree offers Add account on 7990 and on every row under it. The write is refused (`bad_parent` in `createAccount`; P2 in the guard), so the books are safe. The menu still shows an action that cannot succeed. The tree test plants 7990 as a root (`parent: null`), a shape no migrated chart has, so the test passes over the fault. The other tests that plant it (`account-add.test.ts:115`, `account-guard-app.test.ts:100`, `account-postable.test.ts:43`) plant it under `living_expense`. **Fix:** carry a `legacy` flag down the recursive CTE (true at a row whose `system_key = 'legacy_expenses'`, inherited by its descendants), and close on it. Plant 7990 under `living_expense` in the tree test, and show that test red on the current line before the fix. How many staging entities hold 7990 is unmeasured. |
| B2 | not built; ruled for later | ruling §7 | The Balance Sheet's computed pair (Retained earnings, Net income) and "no closing entries" are ruled, not built. No read in this branch computes them (`git grep -i "retained\|net income"` over `packages` and `apps` finds nothing). This matches the ruling: the read and its test belong to POLY-206. **POLY-206.md does not mention the pair.** The lead should put ruling §7 on POLY-206 so the build there carries it. ARCH §3.2 and §2.4 describe the target, which is correct for a design document. |
| B3 | accepted deviation | `0052:557–559`, `0052:407–428` | `account.removed` is written by an AFTER DELETE trigger (`ledger_account_50_audit_account_del`, depth 1), not by `remove_ledger_account` from its RETURNING values. It fires in the same transaction, after the DELETE, with the ruled payload (`0052:535–540`). That meets K6.5. It also covers any future DELETE path, which the definer form would not. No change. |
| B4 | accepted deviation | `0052:84–102` | R6 runs only when a parent is set, so a root row with a nature class is not refused for every inserter. Roots come only from the seed and migrations. P1 refuses a parentless row from `poly_app`, and `account-guard-app.test.ts:78` pins the `poly_app` case. No change. |
| B5 | note | `0052:307–308` | `journal_line_12_postable` still lets the seeded keys Suspense, Cash in Transit, Opening Balance Equity and the two gains accounts post for system entries. `postableAccounts` and `check_import_entry` allow only Suspense. This is the ruling's "on top of today's refusal" (§3), and F21b pins it. The "one predicate" holds for hand lines, which is what K2.3 compares. |

## By section

- **§1** Built as ruled: `inactive_at` with its grants; the nature index narrowed (`0051:3`); `ledger_account_sibling_name_key` (`0052:14–15`); and the export list.
- **§2** R1–R6 hold for every inserter and P1–P7 for `poly_app`, with the ruled messages and codes. A non-custodial child under Credit cards is admitted (`0052:89–92`). P5 keeps shape (a).
- **§3** The predicate matches in `reads.ts`, `check_import_entry` (`0052:272–282`) and `journal_line_postable`, with the reversal exemption and the postcondition inside the NO FORCE window. The suggestion order needed no code change; `list.ts` adds `quiet`.
- **§4** `ledger_account_lifecycle` does L1–L4, takes the counter lock before the sum and stamps `statement_timestamp()`.
- **§5** `remove_ledger_account` checks `has_role` first and runs one DELETE. The guard branch nests `has_role` (`0052:460–466`), the delete policy carries the same predicate, and `definers.json` lists it.
- **§6** `addFor` matches the §6 table, and the held-at question uses the Principal's text (`copy-manage.ts:12`). The dialog's `types` prop and "Crypto exchange" are built.
- **§8** The routes, codes and statuses, the `account` bucket at 60, the removed categories routes, the ChartRow flags, a viewer's nulls, `pageCustodialTypes`, `ProviderCategoryAccount.inactive`, `none.quiet` and the audit payloads (no names) all match. The OpenAPI document carries the new paths and drops the old ones.
- **§11** `layers.json` takes the eight-layer order, and every allow-list still points down.
- **ARCH 1.55.0** agrees with the build. The one exception is the Balance Sheet pair, which ARCH states as design (B2).

## Addendum: B1 closed

- **The fix.** `bc1f45b1` carries a `legacy` flag down the tree's recursive CTE: it is true at a row keyed `legacy_expenses`, and every descendant inherits it. `closed` now reads that flag (`packages/ledger/src/chart.ts`), so the Add hint is closed wherever 7990 sits, which is the same thing the write's own `parent.legacy` check reads. The root anchor gives null for a root with no key, and null is falsy, so no root is closed by mistake.
- **The test.** `a27d6597` sets 7990 up under `living_expense`, as migration 0050 leaves it, with a row under it. It checks four things:
  - neither row offers Add;
  - the write answers `bad_parent` on both;
  - a control row still offers Add.
  qa records it red on f0dbca5c and account-tree at 24/0/0 after the fix. I read the test and the fix; I did not run them.
- **Ruling §4 wording.** The lock modes now match the code at the tip: `createAccount` uses `FOR NO KEY UPDATE`, and `createCustodialAccount` keeps `FOR UPDATE`. Both conflict with the lifecycle UPDATE's row lock, so the race argument holds. ARCH names no lock mode for these locks ("with the parent row locked"), so ARCH needs no change.

**Final verdict: approve.** B1 is closed. B2 (ruling §7 on POLY-206) is the lead's filing, and B3–B5 stand as accepted.
