---
kind: review
issue: POLY-65
sub-issue: POLY-65b
author: seceng
base: 5bb11456 (backend 644a481f, qa 90455960, frontend 3677e0d5 on origin)
conditions: security-conditions.md @ ccbbc2cb
---
# POLY-65 security build review

Read only. Nothing was run; qa-65 holds the container suite. The build was read at origin's tip 5bb11456: 0049, 0050, `packages/{import,ledger,posting}`, the new routes and pages, `tests/db/chart-*`, `posting-bank-basis`, `tests/layers/poly-65-chart-types`, the pins and the design.

**Verdict: no Principal risk. 35 of 38 conditions are met with a test. 3 are met in code but have a test gap (S3, S4, S12). P1 to P7 are met. 3 must-fix items, all qa's. 6 should-fix items.**

## Conditions

| # | Met? | Where (code; test) |
|---|---|---|
| S1 | met | One transaction. `chart-migration` l.165 and l.188: plant, then numbers unchanged, no tracking rows, FORCE on. |
| S2 | met | 0050 window l.~492–579, one DO block; `chart-migration` l.142; shown red by S34's plant. |
| S3 | met, test weak | Guard over every row (0050). `chart-migration` l.165 asserts only `P0001` and `/1/`, which any output matches. **M2.** |
| S4 | met in code, test partial | Every widened check is in 0050. Only "missing base row" is planted (l.188), and that test asserts `P0001` without the message. The tag-outside-group check is not triggered. Two of the checks are unreachable by a plant: the liability index fails first, and the number guard fails first. **M2, F1.** |
| S5 | met | `chart-export-recheck` l.51–52: export through the real route, `unchanged`. |
| S6 | met | `poly_journal` column grant widened; one statement per depth; fail closed. `chart-templates` l.118 (child before parent), `chart-migration` l.254 (unresolved parent), `chart-shape` l.196 (grants). |
| S7 | met | Invoker, `current_user` branch; `chart-shape` l.130 (prosecdef), l.64, l.71, l.80 (row-policy text, another entity's parent same text). |
| S8 | met | `REVOKE UPDATE (parent_id)`; `chart-shape` l.150, l.156, l.172. |
| S9 | met | `chart-shape` l.58, l.165, l.187–196. |
| S10 | met | `ledger_account_custodial_liability_key`; `chart-shape` l.206. |
| S11 / P6 | met | `ledger_account_name_text_check` NOT VALID; `custodialText` aligned (`schemas.ts` l.59); `chart-shape` l.242. Should-fix F3. |
| S12 / P1 | met in code, import branch untested | `journal_line_12_postable` is tested: `chart-postable` l.63–98. The `check_import_entry` branch (0050, "POLY-65 P1 (ruling §6): every other line …") has **no test**. **M1.** |
| S13 / P2 | met | `@poly/import` `text.ts`; `packages/posting/src/text.ts` re-exports. |
| S14 | met | `chart-provider-category` l.35 (code-point parity), `chart-provider-ingest` l.63. |
| S15 | met | `chart-provider-ingest` l.74, l.82. |
| S16 | met | `chart-provider-ingest` l.95; the `posting-list` canary is unchanged. |
| S17 | met | See "Bank-supplied text" below. |
| S18 / P7 | met | `chart-shape` l.191. |
| S19 | met | uuid PK, unique pair, cap 500 under an advisory lock; `chart-provider-category` l.81–121. Should-fix F2. |
| S20 | met | `chart-migration` l.235, l.241. |
| S21 | met | Payload keys exact, canary absent: `chart-provider-category` l.135, l.149; `chart-routes` l.263. The seed writes none (depth guard). |
| S22 | met | One 404 (`chart-routes` l.39, l.93, l.108, l.214, l.254); strict zod (l.254); `limit('category')` and `limit('map')` in the handlers. Should-fix F4. |
| S23 | met | Matrix rows; probes at the old l.172 and l.326 rewritten (16fb4376); `matrix.test` counts 21 rows. |
| S24 | met | `chart-postable` l.98 (catalog), l.113–134. A reversal of an *imported* entry is not separately tested (minor; the import check does not see a reversal). |
| S25 | met | `chart-shape` l.87–114. |
| S26 | met | `chart-templates` l.50. |
| S27 | met | `posting-bank-basis` l.38–79: every change gives `changed`, a passing twin, a forged basis identical to a stale one, saved lines win. |
| S28 | met | `posting-bank-basis` l.89. |
| S29 | met | Nothing to build; `check-bidi` is unchanged and passes over the moved file. |
| S30 | met | `bank-categories.ts` runs as `poly_app` under `withSession`; `chart-routes` l.178, l.205, l.214. |
| S31 | met | `errors.ts` l.41–45, whole-text anchored; `posting-text.test` "an unlisted 23514 → null" (that is, a 500); `posting-gates-db` l.107. |
| S32 | met | `tests/layers/poly-65-chart-types.test.ts` l.31, l.46 (`@poly/ledger/chart`). |
| S33 | met | The four-table window in one DO block. |
| S34 | met | Closing DO block `chart rules: % tables are not forced`; `chart-migration` l.205 (planted, red), l.233; gate-check `forced`, l.245. |
| S35 | met in code | 0050 takes `v_seq` before and compares after (l.555, l.613). `chart-migration` l.149 shows the move, but the postcondition's raise is not planted red (hard to plant; accepted). |
| S36 | met | Skip by `system_key`; unresolved parent raises; `poly_owner` EXECUTE revoked at the end of the file; gate-check `definers`. `chart-migration` l.188, l.235–254. |
| S37 | met | `chart-routes` l.147. |
| S38 | met | `chartTree` checks `has_role(viewer)` first, and an empty result throws (500), never 200 (`chart.ts` l.180–201); `chart-routes` l.158; `locked-routes` l.168–170 sweeps the new routes and the Rules page. |

## Pins (pin-review items 1 to 30, as pushed)

All 30 are as reviewed. Item 17: the four `_91_no_truncate` triggers are `ENABLE ALWAYS` and in `LEDGER_TRIGGERS`. Item 29: the outsider's tag read is pinned positively, with the columns pinned, at `chart-templates` l.161 and l.164. Item 30: the key CHECK refusals and passing keys are at `chart-templates` l.144–153.

**The `noGrant` matrix flag (`tests/db/helpers/matrix.ts` l.197–198) is sound.** On a `noGrant` row a denied SELECT must be the privilege error, not an empty result, so "no grant" can no longer pass as "a policy hid the rows". It is used once, on `read-chart-templates`. Should-fix F5.

## The NO FORCE window in 0050 and its closing check

The window is exactly as ruled in S33. The closing DO block (S34) names the nine tables and raises P0001. Because the whole migration is one transaction, a failure between the lift and the restore rolls the lift back (S1). This is shown at `chart-migration` l.188 and l.205.

## Bank-supplied text in the frontend (S17)

- It is rendered only as text: `BankView.svelte` l.72 and l.84 (a component `label`, not a URL), and `ReviewDialog.svelte` l.200 and l.219. No `{@html}` or `innerHTML` in `lib/categories`, `lib/transactions`, `routes/general-ledger` or `routes/transactions`.
- No display transform was built. The stored, cleaned text is shown as it is, so S17's transform condition does not arise.
- `provider` is our id. The log lines in the new routes carry `entity_id` and the outcome only.

## Design (final at cf489e0b, as built)

No security finding. The bank text, the source line, the viewer states (`#bank-viewer`, the chart for a viewer) and the blocked-card text show only what S30 and S37 allow.

One note for the SECURITY fold: `ChartTree` gives a viewer a `postable` flag per account. That is derived from chart columns the viewer already reads. But §4.2.1's sentence "A viewer gets no postable-account list" must be narrowed to the Transactions account picker.

## Security tests not shown red on their fault

Tests that plant their fault inside the test, with a passing twin, show it themselves: S1, S3, S34, S6 (child before parent, unresolved parent), S27 and S28, the S14 parity, the S19 cap, and S21's canary. For the following, no red-on-fault record exists in the tree or in qa's temp. Their pre-build red was "object missing", not the fault (**M3**):

1. `chart-shape` l.130 `prosecdef = false`: make `ledger_account_shape()` SECURITY DEFINER.
2. `chart-shape` l.139: wrong-group tag refused for the superuser. Move the tag check inside the `poly_app` branch.
3. `chart-postable` l.98: the ENABLE ALWAYS pins. Plant `ENABLE TRIGGER` (origin) on `journal_line_12_postable`.
4. `chart-postable` l.134: "the mirror decides". Exempt by `replaces_entry_id` too, or disable `journal_entry_30_mirror`.
5. `chart-provider-ingest` l.95: payload unread. Have ingest fall back to `payload.category`.
6. `chart-routes` l.158 and l.214: one identical 404. Make `chartTree` and `setBankCategory` answer a viewer's write or a non-member with 403.
7. The M1 test, once written: drop the P1 branch from `check_import_entry`.

## Must-fix (qa-65)

- **M1.** Test `check_import_entry`'s postability branch. An imported entry whose manager line is on Cash in Transit, `opening_balance_equity`, `st_gain` or a group root fails at commit with 23514 `journal line posts to account %, which takes no postings`. Bypass the app check by writing as the owner, as `posting-gates-db` does. Passing cases: a category, Suspense and an other asset.
- **M2.** Exact messages on the migration plants:
  - l.165: `chart renumbering: 1 accounts hold a number outside the old chart …`.
  - l.188: `chart renumbering: 1 live entities do not hold each base account exactly once`.
  - A bare `P0001` is met by any guard, so it does not pin the one under test.
- **M3.** Run items 1 to 7 above, each planted, red, then reverted. Record each result (fault, the failing assertion, the revert) in `process/cairn/reviews/POLY-65/mutation-check.md`. It needs a container slot from the lead.

## Should-fix (not blocking)

- **F1** (qa): plant a row tagged `st_gain` under the old `5` at 0048. 0050 must then fail on `… tagged accounts are outside their tag's group`.
- **F2** (qa): `provider_category_map_stamp`'s refusal of a non-session marker (42501 `bank category mappings need a signed-in user`) has no test. Insert under a job marker; the passing case is a session.
- **F3** (qa): the custodial create route answers 400, not 500, for an institution holding U+200E. This proves `custodialText` matches the new name CHECK.
- **F4** (qa): the category and map write routes answer 429 at the limit.
- **F5** (qa): a `matrix.test` canary showing that `noGrant` is enforced: a `noGrant` row probing a table the actor can SELECT reports a problem.
- **F6** (seceng, at the verdict): fold §8 of the conditions into `docs/SECURITY/index.html`, with the §4.2.1 sentence above narrowed.

## Two points from the architect's build review (7963f24f)

**(1) PUT `…/provider-categories` without `mapVersion` overwrites or clears an existing map** (`packages/posting/src/bank-categories.ts`, `setBankCategory`: both the clear and the remap branch check the version only `if (i.mapVersion !== undefined)`).
- **Not covered by my conditions.** S19 bounded the table and S27 the Post, but I set no condition on a write that omits the version, so this is a miss in my review, not only in the build.
- **Harm, bounded.** Only a manager can do it, and the change is audited with the old and new account (S21). It changes a suggestion, never a posted line: S27 refuses a Post whose shown `mapVersion` no longer matches. So a silent remap cannot post to an account its poster never saw. This is a lost-update integrity defect, not an access breach. No Principal risk.
- **The fix needs three things beyond "refuse as stale":**
  - **M4 (backend).** When a row exists for the pair, `mapVersion` is required. Absent or different, both the remap and the clear answer `409 stale` and write nothing: no row change, no audit row, no write-sequence bump. `mapVersion` stays optional only for a first map of an unmapped pair. The existing `FOR UPDATE` read keeps this race-free for an existing row.
  - **M5 (backend).** Two managers mapping the same unmapped pair at once: today the second INSERT fails with 23505 on the unique pair and answers 500. It must answer `409 stale`, mapped by SQLSTATE 23505 and that constraint's name only. Any other 23505 stays a 500.
  - **Tests (qa):**
    - the remap and the clear without `mapVersion` on a mapped pair each give 409 `stale`, with the row, `audit_event` and `entity_write_seq` unchanged;
    - the passing cases: a first map without a version, and a remap and a clear with the right one;
    - two concurrent first maps: one 200, one 409, and exactly one row.

**(2) Untagged old children of 7990: the database and the app disagree.**
- **Which side is stricter.** These rows were created under the old `5` before tags existed, so they are untagged, `system_key` null, expense.
  - The app is stricter: `postableAccounts` requires a tag, so G2 refuses them.
  - `check_import_entry`'s P1 branch requires `tax_tag IS NOT NULL` too, so the database also refuses them on an **imported** entry.
  - Only `journal_line_12_postable` admits them: it refuses `system_key` accounts and nothing else (S12, by design).
  - So the gap is: a non-imported line, from any inserter, on an untagged expense account.
- **Can a posting reach one today by an app path?** No. The only posting path in `web` is the import Post (`packages/posting/src/write.ts` → `postEntry`). It is gated by G2 at the server and by `check_import_entry` at commit, and it is a manager line on an account from `postableAccounts`. There is no manual-entry, Split, Group or Correct route in `apps/web/src/routes` (searched at this sha). A reversal of an old entry on such an account is exempt by S24, and should be.
- **Can it wait for POLY-210?** Yes, with one condition. POLY-210 brings manual entries and accounts anywhere. Its ruling must decide that an untagged account under a category group takes no postings at the database, for every inserter (or tag the old rows, or move them out of the groups). Its security review must check that before any manual-entry route ships.
  - Whether such rows exist outside fixtures can be read on staging after the deploy: `SELECT count(*) FROM ledger_account a JOIN ledger_account p ON p.id = a.parent_id WHERE p.system_key = 'legacy_expenses' AND a.tax_tag IS NULL`. No product path made them, so I expect 0.
  - No Principal risk now.

## M4, M5 and the `bank_category` rate bucket (2cdda030)

- **M4: met.** `bank-categories.ts` l.108 and l.113: on an existing pair, any `mapVersion` other than the row's, absent included, is `BankCategoryStale` before any write, for the clear and the remap alike. The row is read `FOR UPDATE`. Test: `chart-routes` l.241.
- **M5: met.** l.128: only SQLSTATE 23505 on `provider_category_map_entity_provider_category_key` becomes `BankCategoryStale`, found by walking the cause chain; any other error is rethrown, and the transaction rolls back. Test: `chart-routes` l.261 (one 200, one 409, one row, no 500).
- **The `bank_category` bucket: sound. It was unruled, and I accept it.**
  - **Number.** 60 per account per minute; the address limit is 180, the fixed ratio of 3. That is the same as `category`, and below `post` (60) and `save` (120) in effect. A manager's first mapping session on the Rules page can touch dozens of pairs, so the 10 per minute of `map` would refuse ordinary use. `map` stays at 10 for POLY-64's provider-account mapping, which changes where bank data *posts*; a bank-category map changes only a suggestion (S27 guards the Post).
  - **Ceiling.** The row cap of 500 per entity (S19) bounds the table. Each write is audited, and `audit_event` is kept indefinitely, so a manager can add at most about 60 audit rows a minute on their own entity. That is the same exposure `category` already has, and it stays inside the manager's own entity.
  - **Key.** It is the same as every neighbour: one bucket per signed-in user (across entities, not per entity) and one per client address. An unresolved address counts per account only (`rate-limit.ts`, `take`). `limit()` runs after the body is read and before anything of the target is read (`provider-categories/+server.ts` l.34).
  - **Doc.** S22 said "rate-limited as `map` is". SECURITY will record `bank_category` at 60 when I fold this loop in at the verdict.
- **F4, updated.** The number for both write buckets is 60, so the tests are:
  - **Unit (`rate-limit.test.ts`):** pin `POSTING_PER_ACCOUNT.category` and `.bank_category` at 60. The 61st `take` in one window is refused, and the 181st from one address across accounts is refused too.
  - **Route:** one handler per bucket answers `429 too_many` once its limiter is spent, and writes nothing. Use the injected clock or a pre-spent limiter, not 61 live requests.
  - This stays a should-fix, not a must-fix.

## Addendum 11 (b3d38780): how S4 and S36 are proved. Confirmed

- **S36: failing closed on the shape guard is an acceptable proof.**
  - **What S36 asked.** A skip by `system_key` must never let a short chart through. What the plant now shows: a missing base child (Suspense, or Opening Balance Equity) is re-added under a parent id that is never inserted. The shape guard refuses it with 23514 `ledger account % parent is not visible`, and the whole run rolls back.
  - **Why that is enough.** That is S6's fail-closed walk doing its job, and the outcome S36 needs: no migration with a missing base row.
  - **Conditions on the test:**
    - it asserts that exact message and SQLSTATE, not a bare 23514;
    - it keeps S1's checks: numbers unchanged, no tracking rows, FORCE on.
  - **Why this is no defect.** `apply_chart_template` does not resolve a skipped parent to the existing row. That only matters when a base row is missing. A new entity never skips anything, and in the migration the refusal is the safe outcome.
- **S4: still proved by its own check.** The new plant deletes the old `3` and `31` together. `apply` re-adds both whole, and the run reaches the count check, which fails with P0001 "hold an account count other than before plus the seeded rows". This is the S4 check firing on a planted fault. The test asserts the full message text. If the plant cannot delete the pair, qa reports it and the first plant stands, as Addendum 11 says.
- **"Each base account exactly once" as an unplanted backstop: acceptable.**
  - No data can reach it. `ledger_account`'s unique `(entity_id, system_key)` makes "more than once" impossible, and `apply` either restores a missing row or raises, so "less than once" cannot reach the check.
  - The architect records that reason in Addendum 11, so the gap is ruled, not silent.
  - **Recommended, not must-fix:** add it to M3 as item 8, using the file-copy plant `chart-migration` already uses for S34. In a copy of 0050, make `apply_chart_template` skip the `suspense` row without re-adding it. The run must then fail on `… do not hold each base account exactly once`.
- **M2** (exact messages on the l.165 and l.188 plants) carries over to the new assertions: the full text, never the echoed SQL.
