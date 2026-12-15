# POLY-215 ruling: contra accounts

Inputs: `inventory.md`; the decisions on `POLY-215.md` @ 6d09681e; DESIGN, `styled-screens/contra-accounts.html` and `design-system-spec.md` § Contra accounts @ f314c57e; the sentence form as settled on the issue @ d5929cf0 (the spec's text table is what tests pin). Counts in §9 were taken against the tree at the sha this file lands in.

## 1. The rule

An account has a stored flag `contra`. Its normal side is its class's side when `contra` is false and the opposite when it is true. A sub-account of a contra account is contra. A custodial account is never contra. The flag can change only while the account has no journal line, no sub-account and a parent that is not contra. Nothing else about an account depends on the flag: posted amounts stay signed debit-positive, and every rollup by class (dashboard, balance sheet) already nets a contra account.

## 2. Migration 0059 (`packages/db/migrations/0059_contra_accounts.sql` + `meta/0059_snapshot.json`, `_journal.json`)

1. **Columns.** `ledger_account.contra boolean NOT NULL DEFAULT false`; `chart_template_account.contra boolean NOT NULL DEFAULT false`. Drizzle: `packages/db/src/schema/ledger.ts`.
2. **CHECKs**, on both tables, named `ledger_account_side_check` and `chart_template_account_side_check`:
   `normal_side = CASE WHEN (class IN ('asset','expense')) <> contra THEN 'debit' ELSE 'credit' END`.
   A CHECK runs on INSERT and UPDATE for every role, so this is the update-time consistency guard of POLY-216 §13. Validation of existing rows is not under RLS; a failing row aborts the migration.
3. **Grants.** poly_app: `INSERT (contra)`, `UPDATE (contra)`. poly_journal: `INSERT (contra)`, `SELECT (contra)` on `ledger_account` (the template writer inserts it; the shape guard, run as poly_journal on apply, and the contra trigger read the parent's flag). No role gets `UPDATE (normal_side)`.
4. **Shape guard** `app.ledger_account_shape()`: 0054 §4's body, SECURITY INVOKER kept, with exactly these changes:
   - The parent SELECT also reads `a.contra` into `v_pcontra`. The poly_app-only number read becomes `SELECT a.number, a.contra INTO v_pnum, v_pcontra … FOR SHARE` (it re-reads the flag under a lock that waits on a concurrent contra change; poly_app holds `UPDATE (name)`, which `FOR SHARE` needs).
   - **R2** becomes `NEW.normal_side <> CASE WHEN (NEW.class IN ('asset','expense')) <> NEW.contra THEN 'debit' ELSE 'credit' END`, **text unchanged**: `ledger account % normal side does not follow its class`.
   - **R7** (new, after R1, inside the parent branch): `v_pcontra AND NOT NEW.contra` → 23514 `ledger account % is under a contra account and must be contra too`.
   - **R8** (new, before the poly_app branch, every inserter): `NEW.contra AND NEW.custodial_account_id IS NOT NULL` → 23514 `ledger account % is a custodial account and cannot be contra`.
   - P5 unchanged.
5. **Contra trigger.** `app.ledger_account_contra()`, plpgsql, SECURITY DEFINER, owned by poly_journal, `SET search_path = ''`; trigger `ledger_account_46_contra BEFORE UPDATE OF contra ON public.ledger_account FOR EACH ROW`, `ENABLE ALWAYS`. 0052 §5's sequence: as poly_journal create the function, `REVOKE EXECUTE … FROM PUBLIC`, `GRANT EXECUTE … TO poly_owner`; as poly_owner create the trigger and `ENABLE ALWAYS`; as poly_journal `REVOKE EXECUTE … FROM poly_owner`. End state: EXECUTE on `app.ledger_account_contra()` held by its owner only. Every query in the body names `OLD.entity_id`. Body, in order, each refusal 23514:
   - C0: `NEW.contra IS NOT DISTINCT FROM OLD.contra` → `RETURN NEW`.
   - C1: `OLD.system_key IS NOT NULL OR OLD.custodial_account_id IS NOT NULL` → `ledger account % is a system or custodial account; it cannot change to or from contra`.
   - C2: the parent's `contra` is true → `ledger account % is under a contra account; it cannot change to or from contra`.
   - C3: any row with `parent_id = OLD.id` (inactive included) → `ledger account % has sub-accounts; it cannot change to or from contra`.
   - C4: `PERFORM 1 FROM public.entity_journal_counter c WHERE c.entity_id = OLD.entity_id FOR UPDATE;` then, as a separate statement, any `journal_line` with `account_id = OLD.id` (reversals and reversed lines included) → `ledger account % has entries; it cannot change to or from contra`. Same serialisation as `ledger_account_lifecycle` L3.
   - C5: `NEW.normal_side := CASE WHEN (OLD.class IN ('asset','expense')) <> NEW.contra THEN 'debit' ELSE 'credit' END; RETURN NEW;`
   Column privilege is checked on the statement's SET list, not on what a BEFORE trigger assigns, so poly_app needs no grant on `normal_side` (unmeasured; qa test A5 measures it).
6. **Audit.** Under `SET ROLE poly_govern`, `CREATE OR REPLACE app.audit_account_change()`. On UPDATE the function writes one `audit_event` row for each attribute that changed, in the order inactive, contra, name (`account.inactivated`/`account.reactivated`, `account.contra_changed` with payload `{account_id, contra}`, `account.renamed`). `account.created` payload gains `contra` (keys `account_id, class, contra, number, parent_id, tax_tag`). The trigger is dropped and recreated as `ledger_account_50_audit_account_upd AFTER UPDATE OF name, inactive_at, contra ON public.ledger_account FOR EACH ROW WHEN (OLD.system_key IS NULL AND OLD.custodial_account_id IS NULL AND (NEW.name IS DISTINCT FROM OLD.name OR NEW.inactive_at IS DISTINCT FROM OLD.inactive_at OR NEW.contra IS DISTINCT FROM OLD.contra)) EXECUTE FUNCTION app.audit_account_change()`, `ENABLE ALWAYS`. Grants as 0052 §7: EXECUTE to poly_owner for the trigger's creation, revoked from poly_owner after it.
7. **Templates.** `CREATE OR REPLACE app.apply_chart_template(uuid, text)`: 0050's body with `contra` added to the INSERT column list and copied from `x.contra`. Owner poly_journal as before. No template row changes here (POLY-209 adds the four).
   **Schema CREATE.** poly_journal (items 5, 7) and poly_govern (item 6) create functions in `app`: the migration opens with `GRANT CREATE ON SCHEMA app TO poly_journal, poly_govern` and ends with its `REVOKE`, as 0052 l.4 and l.566.
8. **Standing lists.** `infra/backup/restore-lib.sh`: add `public.ledger_account:ledger_account_46_contra@60` (60 = the migration count with 0059). `infra/postgres/gate-check.sql`: `('app.ledger_account_contra()', 'poly_journal')` in the function-owner list. `packages/ledger/export/lists.json`: `contra` under `public.ledger_account` (format_version stays 1, as when `inactive_at` was added).

## 3. Ledger and API (`packages/ledger`, `apps/web/src/routes/api`)

- **`createAccount`** (`chart.ts`): input gains `contra?: boolean`. `lockParent` also reads the parent's `contra`. Stored flag = `parent.contra || (i.contra ?? false)`: under a contra account the server makes it contra whatever was sent. Side = class side flipped when contra. A custodial parent is already `bad_parent`.
- **`editAccount(tx, entityId, accountId, { name, contra })`** (new, `chart.ts`): locks the row as `renameAccount` does; `not_editable` as today; one transaction, two statements: `UPDATE … SET name` only if the cleaned name differs, then `UPDATE … SET contra` only if it differs. Trigger messages map to codes: `has entries` → `contra_has_entries`, `has sub-accounts` → `contra_has_children`, `under a contra account` → `contra_parent`; the name's codes as `renameAccount`. Any refusal rolls back the name too. `renameAccount` stays for the `{ name }` body.
- **Routes.** `POST …/accounts`: `createAccountBody` gains `contra: z.boolean().optional()`. `PATCH …/accounts/[accountId]`: `patchAccountBody` gains a third member `z.strictObject({ name: z.string().max(400), contra: z.boolean() })` → `editAccount`; `contra_has_entries` and `contra_has_children` answer 409, `contra_parent` 422; log `account.edited`. `apps/web/openapi/openapi.json` regenerates.
- **Reads.** `chartTree` row gains `contra: boolean` and `contraLock: 'parent' | 'entries' | 'children' | null` (first that applies, in that order; null on a row that is not editable). `postableAccounts` (`reads.ts`) gains `contra` and `normalSide`. `entryAccounts` (`manual-reads.ts`) gains `contra`. Types: `chart-types.ts`, `reads.ts`, `posting/src/checks.ts` `ManualTrailEntry`, `apps/web/src/lib/journal/types.ts` `EntryAccount`, `schemas.ts` `chartRow`.
- **Dashboard:** no change (inventory row 22). A contra group directly under 1000 or 2000 nets into its summary row by its signed sum; how it is shown as its own row is POLY-206's.

## 4. Who builds what

| Builder | Paths |
|---|---|
| backend-lead | `packages/db/migrations/0059_contra_accounts.sql`, `packages/db/migrations/meta/0059_snapshot.json`, `packages/db/migrations/meta/_journal.json`, `packages/db/src/schema/ledger.ts`, `packages/ledger/src/{chart.ts,chart-types.ts,reads.ts,manual-reads.ts,index.ts}`, `packages/ledger/export/lists.json`, `packages/posting/src/checks.ts`, `apps/web/src/routes/api/v1/entities/[id]/accounts/**`, `apps/web/src/lib/api/schemas.ts`, `apps/web/openapi/openapi.json`, `infra/backup/restore-lib.sh`, `infra/postgres/gate-check.sql` |
| frontend-lead | `apps/web/src/lib/accounts/{AddDialog,EditDialog (new, replaces RenameDialog),ActionsMenu,CategoriesView,CategoryPicker,ContraBadge (new),BankView}.svelte`, `apps/web/src/lib/accounts/{copy.ts,copy-manage.ts,types.ts,api.ts}`, `apps/web/src/lib/journal/{model.ts,copy.ts,types.ts,EntryLines.svelte,OpeningDialog.svelte,AdjustDialog.svelte}`, `apps/web/src/lib/transactions/*.svelte` (picker items only), `apps/web/src/routes/general-ledger/**`, `apps/web/src/routes/transactions/rules/+page.svelte` |
| qa-engineer | `tests/db/**` (new `contra-*.test.ts`; edits to the guards of inventory §3), `apps/web/src/lib/**/*.test.ts`, `apps/web/tests/e2e/{chart,journal-entry}.spec.ts` and a new `contra.spec.ts` |

Delete `model.ts` `normalSide(cls)` and `CategoriesView.svelte`'s class fallback (inventory rows 16, 18). The inverse readers (rows 14, 15) stay: they see custodial accounts only, which are never contra.

## 5. Texts tests pin

Characters as drawn: ’ (U+2019), – (U+2013), · (U+00B7). `<Class>` is Assets, Liabilities, Equity, Income or Expenses (an expense group); possessive "Assets’", "Liabilities’", "Expenses’", "Equity’s", "Income’s".

- Switch label: **Contra account** · offsets its class.
- Explanation: "Its balance reduces <Class> instead of adding to it, so its normal balance is the opposite side. For <example> and the like." Examples: Assets "accumulated depreciation"; Liabilities "a discount on a loan"; Equity "owner draws"; Income "sales returns and discounts given"; Expenses "reimbursements and purchase discounts".
- Dr/Cr line off: "Normal balance <Dr|Cr> · like every <Class> account. A <debit|credit> raises it." On: "Normal balance <Cr|Dr> · the opposite of <Class>. A <credit|debit> raises it, and its balance comes off <Class possessive> total."
- Before Under: "Choose Under first. The class it offsets comes from the account it’s under."
- Under a contra account (Add and Edit): "**On, because <parent number> is a contra account.** An account under a contra account offsets the same class, so it is one too."
- Badge: "Contra · Cr" / "Contra · Dr"; tooltip "Contra account: normal balance <credit|debit>, the opposite of <Class>".
- Line sentences, after "Normal balance <Dr|Cr> · ": on the account's normal side "<name>, which offsets <Class>, goes up by <amount>."; on the other side "<name>, which offsets <Class>, goes down by <amount>." Ten cells (five classes × two sides), the spec's "The texts, to pin in tests" table. `effectSentence` and the opening line take the stored side and the flag; a plain account's sentences are unchanged.
- Opening: help "What it takes off Assets on that date: for accumulated depreciation, the depreciation taken so far." / "What it takes off what you owe on that date."; live line "<name>, which offsets <Assets|Liabilities>, starts at <amount>." (amount bold mono; the lead stands alone while the amount is empty or invalid).
- Gloss paragraph: "A **contra account** takes the opposite side of its class, so its balance comes off the class’s total. Its line says what happens to its own balance: “Accumulated depreciation, which offsets Assets, goes up by $500.00.”"
- Edit: menu item "Edit"; title "Edit account"; footer Cancel, **Save**. Locked, `contraLock = 'entries'`: "**Can’t be changed: it has entries.** The name can. If it’s wrong, add a new account with the right setting and move the entries to it with Correct entry." Locked, `'children'`: "**Can’t be changed: it has accounts under it.** The name can." Locked, `'parent'`: the Add line above. Refused, `contra_has_entries`: "**Not saved.** <number> <name> got its first entry after this opened, so it can’t change to or from contra now and nothing was saved. The name wasn’t saved either; close and rename it again."; `contra_has_children`: the same with "got an account under it after this opened".

## 6. DESIGN states → route → data

| State | Route | Data source |
|---|---|---|
| `#chart` | `/general-ledger` (Chart of accounts) | `chartTree` row `contra`, `normalSide`, `class` |
| `#picker-under` | `/general-ledger`, Add account, Under | `chartTree` rows |
| `#picker-je` | `/general-ledger` and `/custodial-accounts`, New journal entry | `entryAccounts` `contra`, `normalSide` |
| `#tree` | not built here: POLY-206's General Ledger tree | `chartTree` `contra`, `normalSide` (this loop) |
| `#add-no-under`, `#add-asset-off`, `#add-asset-on`, `#add-liability-on`, `#add-equity-off`, `#add-equity-on` | `/general-ledger`, Add account (No) | Under's `chartTree` row: `class`, `contra` |
| `#add-under-contra` | `/general-ledger`, row menu "Add account under it" on a contra row | parent row `contra` |
| `#cat-off`, `#cat-on`, `#cat-expense-on` | `/general-ledger`, Add account under a group or category | Under's row; tax tags as today |
| `#opening-contra`, `#opening-contra-liability` | `/general-ledger`, row menu Set opening balance | row `normalSide`, `contra`; `setOpening` signs from the stored side |
| `#je-contra-asset`, `#je-contra-equity`, `#je-contra-income`, `#je-gloss` | `/general-ledger`, New journal entry | `entryAccounts` `class`, `normalSide`, `contra` |
| `#edit-unused` | `/general-ledger`, row menu Edit | row `contra`, `contraLock = null` |
| `#edit-locked` | same | `contraLock = 'entries'` |
| `#edit-refused` | same, PATCH answers 409 `contra_has_entries` or `contra_has_children` | — |
| Edit, `'children'` and `'parent'` locks (spec text, not drawn as states) | same | `contraLock` |

Badges in Transactions' pickers (review line 2, Change category, Correct entry, Ungroup, Combine): `/transactions`, `postableAccounts` `contra`, `normalSide`. Bank categories: `/transactions/rules`, `chartTree`.

## 7. Assertions that would pass a wrong build

- A1. Contra inserts tested as superuser or poly_journal only: the CHECK passes while R2/R7/R8 or the poly_app grant are wrong. Test as poly_app, by `createAccount` and by raw INSERT.
- A2. Badge asserted as containing "Contra": a side derived from the class passes. Pin "Contra · Cr" on a contra asset **and** "Contra · Dr" on a contra equity account, from the stored side.
- A3. Contra change refused only through `editAccount`: a TS-only check passes. Run raw `UPDATE … SET contra` as poly_app on an account with one line → 23514 C4 text.
- A4. C4 tested with lines only on a sub-account: C3 refuses first. Test an account with lines and no children, and one with children and no lines.
- A5. The success path checks only `contra`: a trigger that refuses but never sets the side fails the CHECK and reads as "refused". Assert `normal_side` flipped (raw read) after a poly_app `UPDATE … SET contra = true`.
- A6. "poly_app cannot set normal_side" tested by an inconsistent UPDATE: the CHECK refuses it anyway. Assert the exact UPDATE column list `[contra, inactive_at, name]` and a 42501 on a consistent `SET normal_side`.
- A7. Sentences tested on the asset row only: test the ten contra cells, the two contra opening lines and the ten existing plain cells as a pure-function table; one contra case whose class is not asset but whose stored side is credit (contra expense) catches a side derived from the class.
- A8. Opening balance checked by "the entry balances": a class-signed build balances too. Assert the contra account's line is the credit (asset) / debit (liability).
- A9. R7 race untested: open two sessions; session 1 `UPDATE … SET contra = true` on a childless parent, uncommitted; session 2 poly_app INSERT of a plain child under it blocks; commit 1; session 2 ends in R7's refusal. And the reverse order ends in C3's.
- A10. Template contra tested only at apply: insert a template row with a side that does not match its class and flag → `chart_template_account_side_check` refuses at INSERT.
- A11. Inheritance through the API only: `createAccount` with `contra: false` under a contra parent stores `contra = true`; raw poly_app INSERT of the same → R7 text.
- A12. R8: a raw poly_app INSERT of a custodial sub-account with `contra = true` and a consistent side ends in R8's 23514 text, not 42501; the same row inserted as the superuser (the every-inserter role of `account-guard-all.test.ts`) ends in R8's text. A raw poly_app `UPDATE … SET contra = true` on a custodial sub-account ends in C1's text. Red on a build that moves R8 into the poly_app branch or drops it.
- A13. Audit (seceng S1): a raw poly_app `UPDATE … SET contra = true` with the name unchanged writes exactly one row, `account.contra_changed`, keys `[account_id, contra]`; a raw `SET name = 'x', contra = true` writes `account.contra_changed` and `account.renamed`; an Edit Save with the name unchanged writes no `account.renamed`. Red on a build that widens only `OF`, and on a one-branch function.
- A14. `contraLock` tested from the UI only: a read that always returns null passes. Test all three values and null on `chartTree`.
- A15. seceng-conditions.md S2 and S4–S13 @ f48c8a16 are tests of this ruling, each to show red on its plant. **Role:** wherever S4 or S8 say "as poly_owner", run as the superuser. `ledger_account` is FORCE RLS (0054 l.65) with no poly_owner policy (`account-catalog.test.ts` l.67–98), so a poly_owner UPDATE touches no row and raises nothing, and a poly_owner INSERT stops at the shape guard's "parent is not visible" before NOT NULL or the CHECK. `chart_template_account` (FORCE, 0054 l.66) gets the same treatment.

## 8. What this loop does not build

The `#tree` deduction row, the register and the balance sheet's contra rows (POLY-206). Contra template rows (POLY-209). Contra custodial accounts (never).

## 9. Counts checked against the tree

Migrations 0000–0058 = 59 files; 0059 is the 60th, so the DR9 tag is `@60`. poly_app INSERT on `ledger_account` 10 → 11; UPDATE 2 → 3. poly_journal INSERT 11 (0036's 10 plus `system_key`, 0050) → 12. DESIGN states 23 at f314c57e: 22 built here, `#tree` to POLY-206. Sentence cells 10 contra lines + 2 contra openings + 10 plain. Readers in the inventory 25.

## Addendum 1 (frontend-lead-215's two points)

1. **`adjust.ts`.** Yes. `apps/web/src/lib/journal/adjust.ts` joins frontend-lead's paths in §4 for one change: `adjustEffect` passes `t.account.normalSide, false` to the new `effectSentence`. Adjust balance is custodial only, and a custodial account is never contra (§1, R8, C1), so the flag is always false there. qa: no new row. The existing `adjust.test.ts` sentence cases stay green **without edits**; a changed expectation there is a regression.
2. **Edit on system and custodial rows.** Yes. The Edit item shows only where `canRename` is true, as Rename did; system and custodial rows have no Edit, so the switch on them needs no text. `contraLock` stays null on those rows (§3). qa: one row. On `/general-ledger`, the actions menu of 1900 Suspense and of a custodial sub-account (1100-001) has no "Edit" item, and a category's menu has one. This goes red on a build that shows Edit everywhere and leaves the switch on locked rows without a reason.
3. **Sentence signatures** (`apps/web/src/lib/journal/model.ts`; recipients: frontend-lead-215 and qa-engineer-215). The account's facts are one **required** object, the last argument. They are not optional, because a missing argument would quietly fall back to the class's side, the fault A7 catches. They are not two loose positional arguments either: `side` and `normalSide` are both `Side`, and a swap would still type-check.
   ```ts
   export type SentenceAccount = { normalSide: Side; contra: boolean };
   export function effectSentence(cls: EntryClass, side: Side, name: string, amount: bigint, acct: SentenceAccount): string;
   export const openingSentence = (cls: 'asset' | 'liability', name: string, shown: string | null, acct: SentenceAccount): string | null;
   export const openingTail = (cls: 'asset' | 'liability', name: string, shown: string | null, acct: SentenceAccount): string;
   ```
   With `contra: false` the result is exactly today's sentence. With `contra: true` the account goes up when `side === acct.normalSide` and down otherwise, in the §5 text with `cls` naming the class. `adjust.ts` passes `{ normalSide: t.account.normalSide, contra: false }`. Every other caller passes the account's stored `normalSide` and `contra`, never values worked out from the class. qa's seam (`test-seam.md` lines 26–27) is replaced by this form: the same object, required. A7's table calls these three functions in exactly this form.

## Addendum 2 (Edit account's texts; `errors.ts`)

Recipients: frontend-lead-215, backend-lead-215, qa-engineer-215.

1. **Texts.** The Save toasts and the `contra_parent` refusal are the table "Edit account's texts, to pin in tests" in `design-system-spec.md` § Contra accounts @ a94680d6 (DESIGN 0.53.2), verbatim. That covers: only the name changed; only the switch changed, turned on or off; the name and the switch changed, on or off; nothing changed; and refused with 422 `contra_parent`, where the dialog stays open, the switch shows on and locked, and Save stays enabled.
2. **"Nothing changed sends no request" against §3.** The two agree. The rule is the dialog's own. The server needs nothing new: `editAccount` already writes neither field when it is unchanged, so a stale or forged no-op request writes no row and no audit event, and still answers 200. The dialog compares `name.normalize('NFC').trim()` (AddDialog's form) with the row's name, and the switch with the row's `contra`. Without that, a name that differs only by surrounding spaces would send a request and toast "Renamed" while the server, which trims, writes nothing.
3. **Reachability of `contra_parent`.** The Edit dialog cannot send it. A sub-account of a contra account shows the switch locked on, and a parent with sub-accounts cannot flip (C3), so no stale page can produce it either. It answers only a raw API call. qa covers it at the route and with a mocked 422 in the dialog test, not end to end.
4. **`packages/ledger/src/errors.ts`** joins backend-lead's paths in §4. `LedgerInputCode` gains `contra_has_entries`, `contra_has_children` and `contra_parent`, and nothing else.
5. **qa rows.** (a) Dialog unit tests, one per row of the a94680d6 table, toast text exact. On "nothing changed", assert the fetch mock was called zero times, including when the name differs from the row only by surrounding spaces. (b) The mocked 422 `contra_parent`: the note text exact, the dialog still open, the switch `aria-disabled` with the lock line, Save enabled. (c) Route (with §7 A15/S11): a raw PATCH `{ name, contra: false }` on a sub-account of a contra account answers 422 `contra_parent`, and nothing is written: name, `contra` and audit unchanged. (d) Ledger: `editAccount` with both fields equal to the row writes no `audit_event` and bumps no `write_seq`. This goes red on a build that runs an unconditional UPDATE.
6. **`ManualLineDTO` and `ManualTrailEntry`** (`packages/posting/src/checks.ts`), against the file. `ManualTrailEntry` carries no account fields of its own; its account facts are its `lines: ManualLineDTO[]`. **`ManualLineDTO` gains `class` and `contra`**, read from the account beside `normal_side` in `manual-reads.ts` (the posted-legs read). The trail's lines take them through the same type. The reason: Transactions → Posted → an opening row → `hand.kind === 'opening'` (`TransactionsView.svelte` l.672–677) opens OpeningDialog for **any** account, not only a custodial one (`linked` is null when `hand.row.custodial` is null). It builds `class` from `leg.normalSide`, so a contra asset (Cr) would open as a liability: "What you owe on…", with no contra sentence and no badge. Inventory row 15 called this custodial-only, and that was wrong. The fix: l.677 passes `class: leg.class` and `contra: leg.contra` and no longer infers the class. `apps/web/src/lib/journal/types.ts` `ManualLeg` gains both. `adjust.ts` l.114 stays as it is: `targetOfAdjustment` needs `row.custodial`, so its leg is custodial and never contra (Addendum 1 point 1 stands). The Posted list and the Journal ID popover still show no badge (§5 places). qa row: open an opening entry made on a contra asset from Transactions → Posted with Correct. The dialog reads "<name>, which offsets Assets, starts at <amount>." with the contra-asset help text and the badge in the subtitle. The same path on a plain liability opening still reads "What you owe on <name> starts at <amount>.". This goes red on a build that keeps the class inference.
7. **`apps/web/src/lib/api/registry.ts`** joins backend-lead's paths in §4, for the PATCH body's summary and the 409 `contra_has_entries`/`contra_has_children` and 422 `contra_parent` entries in the OpenAPI registry. `apps/web/src/lib/transactions/TransactionsView.svelte` l.677 is frontend-lead's, as point 6 says.
8. **`apps/web/src/lib/accounts/ContraField.svelte`** (new): yes, frontend-lead's. It is the switch, its explanation, its lock line and its Dr/Cr line, shared by AddDialog and EditDialog, so the §5 texts live in one place.
9. **`OPENING_SIDES`** (`model.ts` l.141): yes, delete it. A grep of `apps`, `packages` and `tests` finds no caller and no test. It works the opening's sides out from the class, the fault §1 removes. qa row: a dialog unit test of OpeningDialog for a contra asset (`normalSide: 'credit'`, `contra: true`) reads the two read-only lines as Dr Opening Balance Equity, then Cr the account, and the same for a contra liability the other way round (`#opening-contra`, `#opening-contra-liability`). A8 covers the posted lines; this row covers the dialog. It goes red on a build that picks the sides by class.

## Addendum 3 (four db tests whose setup 0059 makes impossible)

Recipient: qa-engineer-215; seceng reads part 1.

1. **`tests/db/adjustment-shape.test.ts`.** Retire the plant (beforeAll l.45–50, the superuser `SET normal_side = 'credit'` on a custodial asset) and the describe at l.253, "the direction follows the stored normal_side". It cannot be rebuilt legally: the plant is custodial, and a contra custodial account is refused on every path (R8 on INSERT for every role, including the superuser, since it is `ENABLE ALWAYS`; C1 on UPDATE; the CHECK on a side alone). Dropping the CHECK in setup is rejected: it would test a row no role can write. The property itself no longer needs this row. For every account the adjustment writer can reach, the stored side equals the class's side, so a writer that signed by class could not post differently. That equality is what `contra-guard.test.ts` (A12, R8) and `contra-change.test.ts` (C1) now pin, and the card row (l.92) keeps a credit-normal direction under test. The other `it`s in the file stay unchanged.
2. **`tests/db/manual-entry-disabled.test.ts`, the row at l.361.** Rebuild it as a contra account, which is now legal: the same superuser INSERT of 1495 "Accumulated depreciation" under the assets root with `contra = true` and `normal_side = 'credit'`, with the shape guard **left enabled** (no disable for this row), still in the rolled-back transaction. The assertions stay unchanged (`-25.0000` on the account; `entryAccounts` reports `credit`), and one is added: `entryAccounts` reports `contra: true`. The afterAll check at l.30–33 stays unchanged and still holds: the row is rolled back, and the CHECK refuses any committed asset whose side is credit and whose flag is false.
3. **`tests/db/combine-migration.test.ts` (cut before 0058) and `tests/db/correct-import-migration.test.ts` (cut before 0056).** Neither an SQL seed nor a route-free setup. An SQL seed would rewrite through raw inserts the imports, ungroups and corrections the files exist to plant "through the product". A route-free setup still calls the same ledger reads, which read `contra`. Instead: a **schema shim** around the planting, in `beforeAll`, as the superuser:
   - after the first `migrateCli` (the cut): `ALTER TABLE public.ledger_account ADD COLUMN contra boolean NOT NULL DEFAULT false; GRANT INSERT (contra) ON public.ledger_account TO poly_app;`
   - after the planting, before `setJournal(dir, full)` and the second `migrateCli`: `ALTER TABLE public.ledger_account DROP COLUMN contra;` (the grant goes with the column).
   It supplies only what HEAD's code reads or writes, with the value 0059 gives every existing row. It is gone before the migration under test runs, so 0058 (or 0056), and then 0059, run on the schema they were written for. If anything else in HEAD's code still answers 500 at the cut, qa reports it and does not widen the shim. Unmeasured: that the superuser `ALTER TABLE` and `DROP COLUMN` run with no DDL guard refusing them.
   **Unchanged:** every `it` in both files, with its assertion and its "red if"; the `snapshot()` tables; the planting calls. One `it` is added to each file: after the second `migrateCli`, `ledger_account.contra` exists, `NOT NULL`, every row false. This also exercises S13 (0059's CHECK validating a populated ledger).
