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

## Open points

1. **Live Trust and Business entities.** Recommend: the new templates seed new entities only; live entities keep their charts (a backfill meets user-added numbers and sibling names). Alternative: apply in 0060 with a collision refusal like 0054's 3200 seed.
2. **Which business classifications preselect Corporation.** Recommend: every `business` (`business_pass_through` and `business_c_corp`), since one list serves 1120 and 1120-S and the chooser offers the others; Holding preselects bare. Alternative: `business_c_corp` only, pass-through preselects bare (a partnership has no capital stock).
3. **How the choice reaches `seed_chart`.** Recommend: `entity.chart_template` column, insert-only for `poly_app`, FK to `chart_template`, `base` refused; `seed_chart` reads it, falling back to the type map. It also records which template seeded the entity. Alternative: a transaction-local setting read by the definer: no schema change, but an unrecorded caller-set input to a definer.
4. **Per-type label storage.** Recommend: the Corporation template carries a row with system_key `investment_expense` and the name "Operating expenses"; `apply_chart_template(…,'base')` takes a base row's name from the entity's chosen template when it holds the same system_key. Alternative: a display-only map in the app (stored name, exports and reports keep the old label).
5. **Contra column on templates.** Recommend: the same column name and rule as POLY-215, plus a CHECK on `chart_template_account` that the side follows the class unless contra; contra rows and the ruling wait for 0059 on main. Alternative: ship (a) without contra rows now and add them in a follow-up.
6. **(e) scope.** Recommend: no template editing in this loop; criterion 3 moves to a follow-up beside POLY-212, and the lead names which issue is "the chart-editing issue" the criterion cites. Alternative: the smallest version above in this loop.
