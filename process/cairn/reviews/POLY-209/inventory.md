# POLY-209 inventory — chart templates

Read against the tree at `37c190de` (main after PR #243; migrations to 0058). POLY-215 takes 0059; this loop's migration is 0060.

## Shape guard: the answer first

- **(a) balance-sheet rows, (b) per-type label, (d) chooser, (f) remove/deactivate: none reaches the account shape guard or a posting path.**
- **(c) contra rows: no guard edit by this loop, on one condition.** The rows go in through POLY-215's rewritten guard as `poly_journal`. If POLY-215 admits a contra side for every inserter, this loop only copies a flag. If its rule admits contra for `poly_app` alone, this loop would have to edit the guard, and the tier rises. Checked when POLY-215's 0059 is on main, before the ruling.
- **(e) the full version reaches the guard** (see (e)). The smallest honest version below does not.

## How POLY-65 built the mechanism

| Part | Where |
|---|---|
| Tables `chart_template` (key), `chart_template_account` (template_key, number, name, parent_number, class, normal_side, nature_class, tax_tag, system_key; unique per template+number), `chart_template_for_type` (entity type system_key → template), `tax_tag` (code → one of four groups) | `packages/db/migrations/0049_chart_tables.sql`; Drizzle `packages/db/src/schema/ledger.ts:71` |
| Rows: templates `base`, `person`, `bare`; mapping person/household → `person`, trust/business/holding → `bare`; `bare` has no rows; `base` holds the 17 root and system rows (3200 Reconciliation adjustments added by 0054) | `0050_chart_rules.sql:21-123`; `0054_linked_hand_entries.sql:30-66` |
| Who writes them: migrations only. PUBLIC holds nothing; `poly_journal` holds SELECT; no login role writes any template table | `0050_chart_rules.sql:124-131` |
| Applied at entity creation: trigger `seed_chart` (definer) on entity INSERT runs `app.apply_chart_template(id,'base')`, then the template mapped from the entity's type (`bare` when none, as for a user's own type) | `0050_chart_rules.sql:294-360` |
| `apply_chart_template` (definer, `poly_journal`): refuses an unknown key (22023) and an orphan row (23514); inserts depth by depth so the guard finds each parent; skips rows whose system_key the entity already holds; a parent outside the template is a `base` row found by system_key | `0050_chart_rules.sql:294-344` |
| Entity creation passes no template: `createEntity` inserts type_id, name, tax_classification | `packages/tenancy/src/entities.ts:139-150` |
| Guards on the inserted rows: shape guard R1-R6 for every inserter (class follows parent, normal side follows class, tag inside its group, nothing under system/custodial accounts, nature class follows place); P1-P7 for `poly_app` only | `0052_account_lifecycle_rules.sql:19-153`, replaced by `0054:92` (R5 key list only) |
| Postable: one predicate — non-root, active, non-custodial; income/expense with a tag and no system_key; asset/liability/equity with no system_key (or Suspense) | `packages/ledger/src/reads.ts:63-71`; `0052:272-280`; `journal_line_12_postable` `0052:287-326` |

## Criteria

| Criterion | State | Shown by |
|---|---|---|
| Trust and Corporation templates exist, lists approved | open | only `base`, `person`, `bare` exist (`0050:21`); lists in product-manager's `template-rows.md` |
| Template chosen at setup, type's preselected | open | `seed_chart` picks by type alone (`0050:347-360`); `createEntity` and `apps/web/src/lib/entities/NewEntityDialog.svelte` carry no template |
| Edit a template; save an entity's chart as a template | open | no login role writes a template table (`0050:124`) |
| Chooser designed first | open | ux-designer-209 drawing |

## The Principal's picks against the mechanism

**(a) Balance-sheet rows.** The table already holds class, side, parent and nature per row; only the person template's INSERT derives class from the digit. Trust/Corporation rows are listed with explicit class and side. Untagged non-system rows under 1000/2000/3000 pass R1-R6 as `poly_journal` (R3 needs a tag only under the four category groups; R4 forbids a tag outside them, so the trust principal-receipts rows moved to Equity carry no tag). They are postable by the existing predicate, parents included. **No schema change; no guard or posting-path change.** Numbers must avoid the base rows (1100-1500, 1900, 2100, 3100, 3200).

**(b) Per-type label on the 5000 group.** The 5000 row is a `base` row with system_key `investment_expense`; `apply_chart_template` skips a row the entity already holds, so a type template cannot rename it today. The guard does not read `name`, and the sibling-name index excludes system rows. **No table change; one function change** (see open point 4). `poly_app` holds UPDATE(name) (`0034:20`) but `renameAccount` refuses system rows (`packages/ledger/src/chart.ts:179`), so a user cannot change the label.

**(c) Contra rows.** Need the column POLY-215 adds to `ledger_account`, mirrored on `chart_template_account`, and `apply_chart_template` copying it. **Schema change on a system table**; guard per the top section.

**(d) Chosen at setup.** `seed_chart` runs inside the entity INSERT, so the choice must reach that trigger. **Needs a schema change on `entity`** (open point 3) or a transaction-local setting. Touches the tenancy grants (`0003:301`, INSERT columns for `poly_app`), not the shape guard.

**(e) Edit a template; save a chart as a template.**
- Full: a tenant-owned template table under RLS, an editor, and an applier. Applying user-authored rows through the `poly_journal` definer would bypass P1-P7 (system_key, numbers, places); keeping them safe means inserting as `poly_app` or re-stating P1-P7 in the applier, which **reaches the shape guard**. Full tier, seceng; cost (unmeasured) about a Full loop of its own, $60-100.
- Smallest honest version: "Start from another of my entities' charts" at setup: copy that entity's active, non-system, non-custodial rows as `poly_app` through the existing Add-account path, so P1-P7 apply unchanged. No schema change, no guard change; (unmeasured) +$15-25. It is not "edit a template".

**(f) Remove or deactivate an unused template category.** Met today. Template rows are ordinary rows (system_key NULL): a manager makes one inactive (children first; a balance-sheet row must hold nothing) or removes one nothing has used. `0052:350-431`; API `apps/web/src/routes/api/v1/entities/[id]/accounts/[accountId]/+server.ts`; UI `apps/web/src/lib/accounts/ActionsMenu.svelte`, `RemoveDialog.svelte`.

**New tax tags** (template-options.md "Tags to add") are `tax_tag` data rows inside existing groups: the guard reads the table, so no guard change; each needs a label in `apps/web/src/lib/accounts/copy.ts`.

## template-rows.md checked (@ 24fdcc93)

**Number clash: 3200.** Base holds 3200 Reconciliation adjustments (system_key `reconciliation_adjustments`, `0054:46`), so every entity has it. Trust 3200 "Contributions to principal" and Corporation 3200 "Capital stock" break `ledger_account_entity_id_number_key`. The rows hold no system_key, so `apply_chart_template` does not skip them. The insert inside `seed_chart` fails (23505) and the entity INSERT fails with it: a Trust or Business could not be created. Proposed (the product-manager's call): Trust 3300 Contributions to principal (children 3305-3320), 3400 Distributions to beneficiaries; Corporation 3300 Capital stock, 3400 Additional paid-in capital, 3500 Shareholder distributions. The build's test applies each template to a fresh entity of each type.

**Otherwise sound.** 125 rows (Trust 54, Corporation 71). No number repeats within a template. Every parent is in its own template or is a base root (1000-7000). Children under base groups need no system_key (`apply_chart_template` resolves a base parent by number → system_key). 1600, 2200, 3300, 3400 and 3500 are free in base.

**Q10: Fixed assets 1600 under 1000 with nature_class NULL, 1605 beneath it.**
- Guard: accepted. As `poly_journal`, R1 (class asset = parent's), R2 (debit for 1600; 1605 under POLY-215's contra rule), R3/R4 (no tag outside the four groups), R5 (1000 and 1600 are neither custodial nor posted-by-key), R6 (NULL = parent 1000's NULL) all hold. The P rules bind `poly_app` only. The same shape already exists: an "other asset" 1000-NNN (`0052` P7).
- Postable: both 1600 and 1605 (asset, system_key NULL, parent set; `reads.ts:63`), so both appear in the manual-entry and recategorize pickers. The parent is postable too, as every non-system balance-sheet parent is today.
- Dashboard: `balanceSheet` (`packages/ledger/src/dashboard.ts:165`) makes one group per direct child of Assets, so "Fixed assets" is its own asset group. Its book is the subtree's signed sum, net of 1605 (correct net book value). Net worth counts both (class asset).
- Allocation: left out. `natureTotals` and `accountGroups` read nature_class NOT NULL only. The chart's counts label reads "outside allocation" (`apps/web/src/lib/accounts/view.ts:97`). This is today's behaviour for other assets.
- Adding a child under 1600: Add account takes nature NULL from the parent and numbers it 1600-NNN (P7 fallback). Whether a user may add a contra child is POLY-215's rule.

## Copy another entity's chart: what it skips and refuses

It runs as `poly_app` through `createAccount` (`packages/ledger/src/chart.ts:134`), so P1-P7 and R1-R6 apply unchanged. The target is seeded `base` + the source's template (below), and the copy runs in the transaction that creates the entity: a refusal rolls back the whole setup.

**Refuse (no copy, the entity is not created):**
- The source is not visible to the caller, is purged, or the caller is not a manager or owner on it (`app.has_role(source, 'manager')`, read in the same transaction). All of these give one refusal, `not_found`, so the response does not reveal whether an entity exists.
- A source row the target cannot take: any refusal `createAccount` raises (`bad_parent`, `bad_tag`, `range_full`, `duplicate`). It surfaces as is; no row is skipped silently.

**Skip (not copied, no refusal):**
- System rows (system_key set). The target already holds them from `base`. A copied row whose source parent is a system row is placed under the target's row with the same system_key.
- Custodial sub-accounts (custodial_account_id set). Nothing sits under them (R5), so no subtree is lost. No custodial account, feed, provider map or `provider_category_map` row is copied.
- Inactive rows. L2 means an inactive row's children are all inactive, so the skip takes whole subtrees.
- The legacy group's subtree (`legacy_expenses`): P1 refuses any insert there.
- Contra rows: none can exist before 0059 (R2). After 0059, a contra row is copied with its flag only if POLY-215 lets `poly_app` set contra through Add account. Otherwise it is skipped and the skip is reported on the screen.
- Nothing from the ledger: no entries, balances or opening balances.

**Carried:** name and tax tag. Parents are copied before their children (depth order), with each parent's new id mapped by source id.

**Numbers and labels: template, then copy on top (recommended).**

*Why the plain path renumbers.* `createAccount` takes no number. It picks one in `nextCategoryNumber`/`nextChildNumber` (`chart.ts:103`):
- under a group root, the first free N050-N950 by 50;
- under a level-1 category, P+1 to P+49;
- otherwise the next free P-NNN.

The guard's P7 admits any number in those forms, not only the next one. So most source numbers would pass if passed in. The exception is template rows outside the four groups (1600, 1605, 2200, Trust/Corporation equity 33xx-35xx). `poly_journal` seeded them, and P7 refuses a 4-digit number there to `poly_app`. Carrying them as `poly_app` would need a guard change, and the tier rises.

*The shape that keeps every number with no guard change:*
1. The target is seeded `base` + the source's template (`entity.chart_template` := the source's). The `seed_chart` path is unchanged. The target gets the source's template rows with their numbers, contra flags and group labels.
2. Walk the source rows (skip rules above) in depth order:
   - Same number already in the target (a template row): rename it to the source's name if they differ (`renameAccount`).
   - Otherwise: `createAccount` with a new optional `number` input. The app checks it against the P7 forms for that parent and refuses `bad_number` (P7 refuses it in the database anyway).
3. Template rows the source no longer has, or holds inactive, are removed from the target (`removeAccount`; nothing has used them yet).

The copy then matches the source's active chart, numbers and labels included.

*Needs:*
- An optional `number` on `CreateAccountInput`, validated by the same rules.
- 0060 backfills `entity.chart_template` for live entities from `chart_template_for_type`. That map is what 0050 applied to every live entity, so the value is true. It is an owner UPDATE on `entity`, under the NO FORCE / FORCE bracket 0054 uses.
- No other schema change and no guard change.

*Cost* (unmeasured): about +$10-15 over the renumbering copy (the number input and its refusal tests, the rename-and-remove pass, one fidelity test that copies a chart and compares number, name, tag and parent row by row).

*Alternative:* copy with new numbers and base labels. Cheaper, but the Principal's expectation is the same chart.

**Bound:** the source holds at most a few hundred chart rows, and each insert writes one `account.created` audit row. The ruling sets a row cap and its own refusal (unmeasured: the cap is set from a timed copy of the largest test chart).

## Open points

1. **Live Trust and Business entities.** Recommend: the new templates seed new entities only; live entities keep their charts (a backfill meets user-added numbers and sibling names). Alternative: apply in 0060 with a collision refusal like 0054's 3200 seed.
2. **Which business classifications preselect Corporation.** Recommend: every `business` (`business_pass_through` and `business_c_corp`), since one list serves 1120 and 1120-S and the chooser offers the others; Holding preselects bare. Alternative: `business_c_corp` only, pass-through preselects bare (a partnership has no capital stock).
3. **How the choice reaches `seed_chart`.** Recommend: `entity.chart_template` column, insert-only for `poly_app`, FK to `chart_template`, `base` refused; `seed_chart` reads it, falling back to the type map. It also records which template seeded the entity. Alternative: a transaction-local setting read by the definer: no schema change, but an unrecorded caller-set input to a definer.
4. **Per-type label storage.** Recommend: the Corporation template carries a row with system_key `investment_expense` and the name "Operating expenses"; `apply_chart_template(…,'base')` takes a base row's name from the entity's chosen template when it holds the same system_key. Alternative: a display-only map in the app (stored name, exports and reports keep the old label).
5. **Contra column on templates.** Recommend: the same column name and rule as POLY-215, plus a CHECK on `chart_template_account` that the side follows the class unless contra; contra rows and the ruling wait for 0059 on main. Alternative: ship (a) without contra rows now and add them in a follow-up.
6. **(e) scope.** Recommend: no template editing in this loop; criterion 3 moves to a follow-up beside POLY-212, and the lead names which issue is "the chart-editing issue" the criterion cites. Alternative: the smallest version above in this loop.
