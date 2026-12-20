# POLY-243 options paper: five top levels

Architect, 2026-12-19, against `feature/poly-243-five-top-levels` @ e4d7b3f80. Options only, no ruling. Line numbers are from that commit.

## 1. Inventory: where the shape lives and what an Expenses root above 5000/6000/7000 does to it

How the chart works now: a "root" is any account with `parent_id IS NULL`. Today the roots are 1000 Assets, 2000 Liabilities, 3000 Equity,
4000 Income, and 5000, 6000 and 7000, the three expense groups. Every guard finds an account's group by walking up to the **topmost** ancestor
and reading its `system_key`. So an Expenses root above the three groups makes that topmost key `expenses` for every expense account, and each
reader below that takes "root = group" breaks. The **Changes?** column says what happens if the rows move and the reader is left alone.

| # | Where (file:line) | What it reads | Changes? |
|---|---|---|---|
| 1 | `0049_chart_tables.sql:25-54` | `chart_template_account` (number, parent_number, class, tax_tag, system_key); `tax_tag.chart_group` CHECK in (income, investment_expense, deductible_expense, living_expense) | Template rows yes: one new base row, and every row whose `parent_number` is `5000` changes if 5000 moves. `tax_tag` no: the tags stay with the three groups |
| 2 | `0050_chart_rules.sql:12-20`, `0060_chart_templates.sql:17-23` | Tag to group map (37 tags) | No. This is where a category's tax treatment comes from: `ledger_account.tax_tag` → `tax_tag.chart_group`, one of the three groups (or income) |
| 3 | `0050_chart_rules.sql:25-42` | `base` template: 17 rows; 5000/6000/7000 have `parent_number NULL` | Yes: an `expenses` row, and the groups' parent becomes it |
| 4 | `0050_chart_rules.sql:45-121` (person/household), `0060:30-85` (trust, 55 rows), `0060:87-158` (corporation, 70 rows) | Category rows with parents named by number (`'5000'`, `'6000'`, `'7000'`) | Only if a group's number changes (Decision 1) |
| 5 | `0060_chart_templates.sql:160-163` | Corporation **label rows**: base system_keys renamed "Operating expenses", "Deductible contributions", "Non-deductible expenses"; `apply_chart_template` (`0060:240-299`) names base rows from them | Decision 3. The mechanism carries over as it is |
| 6 | `0060_chart_templates.sql:303-321` `seed_chart` | Applies base, then the type's template | No (the new base row comes along automatically) |
| 7 | `0063_drill_and_db_rules.sql:182-401` `ledger_account_shape` (latest body) | `v_root` = topmost key (266-285). R3 "under a group needs a tag" (303), R4 "tag belongs to its group" (321-326), P7 numbers by parent and grandparent key (378-390), move branch (334-357) | **Yes, breaks.** With an `expenses` root, R4 refuses every tagged expense account (`v_root` ≠ tag's group) and R3 stops applying. Must read the group on the path, not the root |
| 8 | `0061_account_move.sql:336-372` `ledger_account_move_plan` | Same root walk; M6 tag/group check (366-372); numbering by `v_steps` from the root (385-386) | **Yes, breaks** the same way; the step count is off by one under Expenses |
| 9 | `0054_linked_hand_entries.sql:251-258` `journal_line_postable` (latest body) | An untagged income/expense account whose root is a group or `legacy_expenses` takes no postings | **Yes, fails open.** The topmost key becomes `expenses`, so the untagged legacy accounts under 7990 Uncategorized expenses become postable again. Real data holds these |
| 10 | `0061:239-253` `refuse_custodial_reparent` (trigger `ledger_account_40_parent_lock`, ALWAYS) | Refuses a parent change on a system row or a root | Blocks the migration's own re-parent of the three groups (see §5) |
| 11 | `0061:595-599` audit trigger `WHEN OLD.system_key IS NULL` | No audit event for system rows | The re-parent and renames of system rows write no `audit_event` unless the migration writes one itself |
| 12 | `0050:578`, `0050:612` | Number form `^[1-7][0-9]{3}(-[0-9]{3})*$` | Only Decision 1 option B touches it |
| 13 | `packages/ledger/src/chart.ts:86, 167-195` (add) | `root_key`, `steps` from the root; tag/group check against `root_key` | Yes: the app refuses every tagged expense add (`bad_tag`) |
| 14 | `chart.ts:384-399` (chart tree), `chart-types.ts:7, 21` | `group_key` set only at roots; "flat and in number order (which is tree order)" | Yes: group_key must be set one level down. Number order is the tree order only while every parent sorts before its children |
| 15 | `apps/web/src/lib/accounts/view.ts:4, 12, 25` | `ROOT_GROUP` keyed by root **number** ('5000' etc.); `byNumber` sort | Yes: key by system key and parent; sorting depends on Decision 1 |
| 16 | `apps/web/src/lib/accounts/picker.ts:45-76`; `packages/ledger/src/reads.ts:48-80`, `manual-reads.ts:66-97` | Picker header = **root** number and name (`group_number`, `group_name`) | Yes: every expense pick falls under one "Expenses" header. The header must be the group |
| 17 | `apps/web/src/lib/accounts/move.ts:101-104`, `copy-move.ts:118`, `copy.ts:17, 88-90` | "belongs to 5000"; "5000 Investment and income-producing expenses" strings | Text changes with Decisions 1 and 3 |
| 18 | `CategoriesView.svelte:47, 72, 200, 263`; `TemplatePreview.svelte:41, 62, 105-111` | Shading and indent for `parentId === null`; groups sorted by number | Yes: five shaded roots, groups one level in |
| 19 | `packages/ledger/src/gl-reads.ts:148-188, 219` | Totals roll up from children to parents; income/expense by class | No change in sums. Expenses gets a total automatically |
| 20 | `apps/web/src/lib/gl/map.ts:147-283`, `figures.ts:41-75` | Balance sheet map: asset/liability/equity only; reads the Equity root's stored **name** | Only the Equity name (Decision 2) |
| 21 | `packages/ledger/src/dashboard.ts:166-185` | Balance sheet: children of the assets and liabilities roots | No |
| 22 | `search.ts:72, 89`, `reads.ts:53` paths | Path strings from the root | Every expense path gains "Expenses › " (text only) |
| 23 | `chart-copy.ts:95-223` | Matches roots and seeded rows by system key, the rest by number | New root matched by key; investment-group number change follows the key |
| 24 | `0058_combine_imported.sql:283` (chain line fields) | The hash covers `account_id`, not number, parent or name | **No hash changes** under any option |
| 25 | `packages/ledger/src/export.ts:218-237` | sha256 over the file bytes, recorded at export time; `recheck_export` checks the chain head | Stored shas stay valid. The **next** export of an entity differs (one more account, three parents, any renamed rows) |
| 26 | `tests/db/*` (~50 files name the group keys), `tests/infra/backup/ledger-seed.ts` | Fixtures that build or count roots | Test cost, not risk |

Nothing stores a group number or a parent id outside `ledger_account`, the templates and audit payloads: `provider_category_map` and journal
lines hold account ids (`0049:62`). Posted entries are untouched under every option below.

## 2. Decision 1: the Expenses number, and whether 5000/6000/7000 keep theirs

The constraint: every reader sorts the chart by number (`reads.ts:79`, `chart.ts:399`, `manual-reads.ts:97`, `dashboard.ts:185`,
`search.ts:89`, `view.ts:25`, `picker.ts:38-53`, `CategoriesView.svelte:47`, `TemplatePreview.svelte:41`, `chart-copy.ts:46, 101`) and relies on
"number order is tree order" (`chart-types.ts:21`). A parent has to sort before its children. No four-digit number sorts after the 4xxx accounts
and before 5000, so either one group's number moves or that rule goes.

**A. Expenses takes 5000; the investment group moves to 5010; 6000, 7000 and every category keep their numbers.** Number order stays tree
order: 5000 Expenses, 5010 Investment expenses, 5050…5950 its categories, 6000…, 7000…. 5001–5049 are never handed out today (P7 gives a
group's children +50 steps and a category's children +1…49), so 5010 is free by construction. The migration checks that.
*Migration:* one stored number per entity (a system row) plus template `parent_number` '5000'→'5010' on the investment rows of four
templates. *Later:* P7 and the move plan take the investment group's number block from its first digit (5000), not from its own number (one
expression in two SQL bodies and `chart.ts`). A category under the investment group numbered `5000-NNN` (the fallback when all 19 slots are
full) would now read as a child of Expenses. The migration counts these and refuses if any exist.
*Finished app:* every future reader (P&L, tax exports, iOS) keeps sorting by number with no special case. Cost: "5010" is the one
off-pattern group number, and it is visible.

**B. Expenses is a real root with no visible place in the number order (stored 8000, with the form widened to `^[1-8]`, or NULL); 5000, 6000,
7000 and every category keep their numbers.** *Migration:* small. *Later:* the twelve sort sites above switch to tree order (a path key carried
through each recursive read), and every future reader has to as well, for good. A NULL number also means `number` becomes nullable
(`0033:61`), and a CHECK passes on NULL, so the form check and the unique index need explicit NULL handling. *Finished app:* the costs keep
coming in every new read.

**C. Renumber the whole expense block under 5000** (for example groups at 5100/5400/5700 with ten-step categories). *Migration:* every
expense account in every entity is renumbered (account ids unchanged, so no hash moves). The 50-step and 1…49 rules are rewritten, and the
person and corporation templates may not fit 30 slots per group. It breaks criterion 2's "keeps its account number". *Finished app:* cleanest
numbers, but a renumber of real books that someone has printed, exported or memorised.

(A display-only heading with no ledger row was considered and dropped: every reader and export would rebuild it on its own, and criterion 5
asks exports to follow the shape.)

**Recommendation: A.** It keeps every category number, every posted entry and the sort rule. It moves one system-row number per entity. The
Principal picks the exact digit (5010, or 5001 / 5005); anything from 5001 to 5049 works.

## 3. Decision 2: "Equity" or "Equity (Capital)"

Today every template has 3000 **Equity** (`0050:35`). No template relabels it (the Corporation label rows cover only the expense groups,
`0060:160-163`). Users may rename a root (`chart.ts:466`). The name shows in paths, pickers and the balance-sheet map (`map.ts:188, 226`).

- **A. "Equity" everywhere.** No cost.
- **B. "Equity (Capital)" everywhere.** The base row's name changes, and each entity's stored root is renamed only where it still reads
  "Equity" (a user's own name is kept). There is no audit event (row 11). Parentheses pass the name check. Cost: one UPDATE plus text in
  copy and tests.
- **C. Per entity type, through label rows** (the 0060 mechanism): e.g. Person/Household "Equity (Capital)", Trust "Trust principal
  (Equity)", Corporation "Shareholders' equity". Cost: one label row per template plus the same guarded rename. This matches what a
  1041/1120 balance sheet says, which matters in the finished app once statements go to an accountant.

**Recommendation: B now**, the Principal's term with the industry term in it. C stays cheap to add later, because label rows already carry
per-type names.

## 4. Decision 3: Corporation's names (and the names under Expenses generally)

Today, base/person/trust/bare say "Investment and income-producing expenses", "Deductible personal and itemized expenses" and "Non-deductible
living expenses". Corporation says "Operating expenses", "Deductible contributions" and "Non-deductible expenses". Corporation's 5000 group
holds cost of goods, wages and officer pay (`0060:109-158`), so "Investment expenses" is wrong for a corporation.

- **A. Keep every template's current names** under Expenses. No cost; the Principal's short names are not used.
- **B. The Principal's short names ("Investment expenses", "Deductible expenses", "Non-deductible expenses") for base/person/trust/bare;
  Corporation keeps its own three under Expenses.** Cost: the base rows' names, plus a guarded rename of stored rows that still carry the old
  seeded name. Corporation entities keep theirs (they were seeded from the label rows).
- **C. The short names everywhere, Corporation included.** Cost as B plus dropping or rewriting the Corporation label rows. It mislabels
  a corporation's operating costs.

**Recommendation: B.** The tax treatment does not depend on the name (row 2), so this choice is about wording only.

## 5. Migration sketch for A / B / B

**One custom migration (0067), one transaction.** Any failure rolls back all of it. Order:

0. **Preconditions** (FORCE off on `ledger_account`, `entity`, `entity_type`, checked as 0063 does, because the owner reads nothing under
   FORCE): each live entity has exactly one root each of the three groups; no number `5010…` or `5000-…` exists; the deepest chain is under 12.
   Snapshot into a temp table: (id, number, parent_id, name, tax_tag) for every account, journal line count, sum per account, chain head
   (number, hash) per entity, and each account's postable answer **under the old function body**. That last one is an independent reading
   taken before the body changes, not a value both sides share.
1. **System data:** base gets `('5000','Expenses',NULL,'expense','debit',…,'expenses')`. The investment row goes to 5010 and the three group
   rows get parent '5000'. Template rows with parent '5000' go to '5010'. The corporation label row goes to 5010. Names per Decisions 2 and 3.
   Then the template row-count checks (`0060:164-173`).
2. **Function bodies** (each from its latest migration): `ledger_account_shape` and `ledger_account_move_plan` read **the group on the path**
   (the one ancestor key in the group list; groups never nest) for R3/R4/M6, and number by group block. `expenses` takes nothing under it
   but the three seeded groups (added to R5 and `v_closed`). `journal_line_postable` refuses when **any** ancestor is a group or
   `legacy_expenses`. Tax treatment stays tied to the three groups one level down because `tax_tag.chart_group` is unchanged and the guards
   read the group, not the root.
3. **Data, per live entity:** investment group number 5000→5010, INSERT the Expenses root (5000, `system_key 'expenses'`), the three groups'
   `parent_id` → it, guarded renames (`WHERE name = <old seeded name>`). The parent lock and the shape UPDATE branch refuse this (rows 7 and 10).
   Recommended route: `ALTER TABLE … DISABLE TRIGGER ledger_account_40_parent_lock, ledger_account_30_shape` for these statements only, then
   `ENABLE ALWAYS` again inside the same transaction. The ALTER holds ACCESS EXCLUSIVE, so no other session sees the gap. Alternative: a
   permanent migrator-only branch in both bodies. **Seceng to rule between them.**
4. **Postconditions** (each raises unless 0): five roots per live entity (assets, liabilities, equity, income, expenses); the groups'
   parent is Expenses; every tagged account's path group equals its tag's group; every snapshot row is unchanged apart from the four named
   changes; line count, per-account sums and chain heads are identical; the postable answer **under the new body** equals the snapshot's for
   every account (7990's children stay refused); both triggers have `tgenabled = 'A'` and still match `infra/backup/always-triggers.txt`;
   the number form validates.
5. FORCE back on. App code ships in the same PR: rows 13–18, 22.

**Rollback.** Before commit: automatic. After deploy: there is no down migration. The options are a forward revert migration (it needs the
same trigger bypass, plus a DELETE of the Expenses rows past `ledger_account_90_append_only`) or a restore from the pre-deploy backup, which
loses writes made since. **The previous app image is not safe on the new schema**: its add check (row 13) refuses every expense category.
An image-only rollback therefore leaves categories unaddable until the schema is reverted too.

**What could go wrong on a box with real data:**
- Users renamed a group or Equity: the rename is guarded, so their name stays and only the untouched seeded names change.
- A `5000-NNN` or `5010` number already exists: the precondition refuses and names the count, and the Principal decides a renumber.
- Item 9 is missed: legacy expense accounts become postable again. The postcondition catches it.
- A chain already 12 deep: it becomes 13 and further moves refuse. The precondition catches it.
- ACCESS EXCLUSIVE on `ledger_account` for the length of the migration: seconds at today's sizes.

## 6. Risks the Principal would have to accept (not accepted here)

- **R1:** After deploy, rollback is a forward migration or a backup restore, and the old app image must not run on the new schema.
- **R2:** The reshape writes no `audit_event` for the system rows it changes (row 11), unless the migration writes one event per entity
  itself (for example `chart.reshaped`, if the audit kind list allows it). Recommended: write it.
- **R3:** The migration temporarily disables two ALWAYS triggers inside its own transaction (or adds a lasting migrator branch). Seceng
  rules on which; the Principal hears the result.
- **R4:** An export taken after the change differs from one taken before, for the same books. Stored export shas and the chain recheck are
  unaffected.
- **R5 (Decision 1 A only):** one visible group number changes, 5000→5010, in every entity, along with any notes or exports that cite it.
