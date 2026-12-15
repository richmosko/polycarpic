# POLY-215 inventory: the account shape guard and every reader of `normal_side`

Read against `feature/poly-215-contra-accounts` @ 74040089. Migrations end at 0058; the next is **0059**.

## 1. The shape guard as built

**Trigger:** `ledger_account_30_shape` — `BEFORE INSERT ... FOR EACH ROW`, `ENABLE ALWAYS` (0050 l.284–286). Function `app.ledger_account_shape()`, SECURITY INVOKER (pinned `prosecdef = f` by `tests/db/account-catalog.test.ts` l.21 and `tests/db/chart-shape-catalog.test.ts`). The live body is **0054 §4** (0052's body plus `reconciliation_adjustments` in R5's key list). 0055–0058 do not touch it.

**It fires on INSERT only.** No UPDATE path re-checks class or side.

| Rule | What it checks | Who it binds | Contra changes it? |
|---|---|---|---|
| R1 | `class = parent.class` | every inserter, 23514 | No. A contra account keeps its parent's class. |
| **R2** | `normal_side = (asset, expense → debit; else credit)` — written once, outside the parent branch, so roots too | every inserter, 23514, text `ledger account % normal side does not follow its class` | **Yes — the rule this issue rewrites.** |
| R3 | under a category group a non-system, non-custodial account carries a tax tag | every inserter | No. |
| R4 | a tax tag belongs to its group | every inserter | No. |
| R5 | nothing under a custodial sub-account or a system-posted key | every inserter | No. |
| R6 | nature class follows the place in the chart | every inserter | No. |
| P1–P4, P6 | poly_app: no system key, has a parent with a number, not under legacy or an inactive parent, USD | poly_app, 42501 (row-policy text) | No. |
| **P5** | poly_app custodial sub-account: asset ⇒ `normal_side = 'debit'`; card liability ⇒ `normal_side = 'credit'` | poly_app | **Already pins the side for custodial rows**, independent of R2. Stays as-is unless custodial accounts may be contra (§4 Q5). |
| P7 | number form | poly_app | No. |

**Other ledger_account triggers** (none reads `normal_side`): `_05_refuse`, `_90_append_only`, `_91_no_truncate` (0034); `_40_parent_lock` BEFORE UPDATE (0036, body 0054 §3b); `_45_lifecycle` BEFORE UPDATE OF inactive_at (0052); `_50_audit_account_ins/_upd(name, inactive_at)/_del` (0052); `_95_write_seq_ins/upd/del` (0044).

**Writers of `normal_side`** (every INSERT, all computing it from the class today):

| Writer | File | Side from |
|---|---|---|
| `createAccount` (Add account, category dialog) | `packages/ledger/src/chart.ts` l.154–158 | **derived from `parent.class`** |
| `insertLedgerAccount` (custodial sub-account) | `packages/ledger/src/custodial.ts` l.63–66 | **derived from `a.cls`** |
| `app.apply_chart_template` / `app.seed_chart` | `0050_chart_rules.sql` l.330–336 | copies `chart_template_account.normal_side` (stored per row) |
| 0054 data step (Reconciliation adjustments, 3200) | `0054` l.46–57 | literal `credit` |

**Grants and policy today.** poly_app INSERT on `normal_side` (0034 l.19); poly_app UPDATE is exactly `{name, inactive_at}` (0034 l.20, parent_id revoked 0050 l.138, inactive_at added 0052 l.9) — pinned by `account-catalog.test.ts` l.32–34, `pgtap/02_rls_catalog.sql` l.44–48, `pgtap/11_poly_app_grants.sql` l.44–58. poly_journal INSERT includes `normal_side` (0036 l.49). Policy `ledger_account_update` is manager-only (0034 l.27). **So no login role can change `normal_side` today.** The POLY-216 seceng condition (§13) bites only if this issue grants an UPDATE that moves the side.

**Templates.** `chart_template_account` has `class` and `normal_side` columns (0049 l.25–39) and a CHECK on `normal_side IN (debit, credit)` but **no guard tying side to class**; the shape guard catches a wrong template row only when it is applied to an entity. No template row today is credit-normal under Assets or debit-normal under Equity.

## 2. Readers of `normal_side` or "the class's side"

**Stored** = reads `ledger_account.normal_side`. **Class** = derives the side, or the direction of a sentence, from the class (wrong for a contra account). **Inverse** = derives the class from the stored side (wrong for a contra account).

| # | File | What it reads | Source | Contra-safe? |
|---|---|---|---|---|
| 1 | `packages/ledger/src/chart.ts` l.154 | side written by Add account / category | **Class** | No — must take the contra flag. |
| 2 | `packages/ledger/src/custodial.ts` l.65 | side of a custodial sub-account | **Class** | Yes while custodial may not be contra (Q5). |
| 3 | `packages/ledger/src/chart.ts` l.296, l.366 | chart list `normalSide` (the row the list badge will read) | Stored | Yes. Row shape is pinned (`chart-routes.test.ts` l.131); a `contra` key changes it. |
| 4 | `packages/ledger/src/manual.ts` l.112, l.213, l.286 | opening balance's sign (`setOpening`) | Stored | Yes. |
| 5 | `packages/ledger/src/manual.ts` l.267 | adjustment's sign on the locked account | Stored | Yes (custodial only). |
| 6 | `packages/ledger/src/manual-reads.ts` l.31–36 | adjustment's draft match | Stored | Yes (custodial only). |
| 7 | `packages/ledger/src/manual-reads.ts` l.65–74, l.230–243 | entry account trail and posted legs `normalSide` | Stored | Yes. |
| 8 | `packages/posting/src/checks.ts` l.131, l.177 | types only | Stored | Yes. |
| 9 | `apps/web/src/lib/journal/EntryLines.svelte` l.147, l.195 | Dr/Cr badge (stored) **and** per-line sentence `effectSentence(acct.class, side, …)` | Badge stored; **sentence Class** | Sentence wrong (Q4). |
| 10 | `apps/web/src/lib/journal/model.ts` l.51–66 | `effectSentence`: up/down from class and side | **Class** | No — crediting Accumulated depreciation reads "What you own in … goes down". |
| 11 | `apps/web/src/lib/journal/model.ts` l.148–150 | `openingSentence`: "What you own in" / "What you owe on" by class | **Class** | No — a contra asset reads "What you own in Accumulated depreciation starts at …". |
| 12 | `apps/web/src/lib/journal/OpeningDialog.svelte` l.55, l.82, l.197 | `asset` flag from class (l.55), line sides from stored side (l.82), badge stored | Mixed | l.82 and badge yes; l.55 and sentence (via #11) **Class**. |
| 13 | `apps/web/src/lib/journal/AdjustDialog.svelte` l.52, l.91, l.263, l.287; `adjust.ts` l.15–16, l.73, l.78, l.90–96 | sides stored; sentence via `effectSentence` (class) | Mixed | Custodial only; safe while Q5 holds. |
| 14 | `apps/web/src/lib/journal/adjust.ts` l.114 | builds `class` from `normalSide` | **Inverse** | Custodial only; safe while Q5 holds. |
| 15 | `apps/web/src/lib/transactions/TransactionsView.svelte` l.677 | builds `class` from `normalSide` for the hand-row OpeningDialog | **Inverse** | Custodial hand rows only; safe while Q5 holds. |
| 16 | `apps/web/src/lib/accounts/CategoriesView.svelte` l.89 | OpeningDialog option: `normalSide ?? (class === asset ? debit : credit)` | Stored, **Class fallback** | Fallback is dead (field is required in `chartRow`) but wrong if reached; drop it. |
| 17 | `apps/web/src/lib/custodial/linked.ts` l.59 | passes class and stored side through | Stored | Yes. |
| 18 | `apps/web/src/lib/journal/model.ts` l.48 | `normalSide(cls)` helper | **Class** | No callers outside tests; delete or leave unused. |
| 19 | `apps/web/src/lib/api/schemas.ts` l.337 (`chartRow.normalSide`); `createAccountBody` (strict: parentId, name, taxTag) | API shapes | — | `createAccountBody` gains `contra`; `chartRow` gains `contra`; `openapi.json` regenerates. |
| 20 | `apps/web/src/lib/accounts/AddDialog.svelte` l.96; `accounts/api.ts` l.31 | Add account and the category dialog (one component, `cat-add-form`) | — | Gains the toggle and the "Normal balance Dr/Cr" line. |
| 21 | `apps/web/src/lib/accounts/ActionsMenu.svelte` l.49; `chart.ts` l.369 `canOpen` | Set opening balance offered for class asset/liability | Class (offer only) | Yes: a contra asset still gets the offer; the drawing shows it. |
| 22 | `packages/ledger/src/dashboard.ts` l.70–80, l.137, l.161–189 | net worth, series, balance sheet: signed sums by class (assets `+sum`, liabilities `−sum`) | Class (sign of a rollup) | **Yes** — a contra asset's credit lines already subtract from its group. No change. |
| 23 | `packages/ledger/export/lists.json` l.148; `packages/ledger/src/export-tables.ts` | export column list | — | A new column joins the list (`export-lists.test.ts`, `account-catalog.test.ts` l.54). |
| 24 | `packages/tenancy/permission-matrix.json` l.180, l.264 | probe inserts with class-side | — | Unchanged (non-contra probes). |
| 25 | `packages/db/src/schema/ledger.ts` l.65, l.94, l.113 | drizzle schema of both tables | — | Gains the column and CHECK; drizzle snapshot 0059. |

No reader in import, posting (`packages/posting/src`) or the categorize path reads the side: posted amounts are signed debit-positive and never consult it.

## 3. Standing guards a change here trips

- **Grants:** `tests/db/account-catalog.test.ts` l.32–34 (poly_app UPDATE exactly `{inactive_at, name}`); `tests/db/chart-shape.test.ts` l.190 (poly_app INSERT exact list); `tests/db/pgtap/02_rls_catalog.sql` l.44–48 and `tests/db/pgtap/11_poly_app_grants.sql` l.44–58 (column-grant lists and counts). Any new INSERT or UPDATE column edits all four.
- **R2's text:** `tests/db/account-guard-all.test.ts` l.27–31 (three R2 refusals) and `tests/db/ledger-bounds.test.ts` l.131 (R2 speaks before the CHECK on a bad side). A rewritten R2 keeps or deliberately changes that text.
- **Trigger catalog:** `account-catalog.test.ts` l.21 and `chart-shape-catalog.test.ts` (shape is invoker, ENABLE ALWAYS); l.15–18 for `_45_lifecycle`; the policy set l.67–98.
- **DR9 trigger list:** `infra/backup/restore-lib.sh` l.270–320 (`LEDGER_TABLES` includes `ledger_account`). A new trigger on `ledger_account` carries `@59`; a new CHECK does not. `tests/infra/backup/drill-dr9.test.ts` (CI-only).
- **Gate check:** `infra/postgres/gate-check.sql` l.15–16 (table list), l.85–141 (function owners). A new definer function is listed there.
- **Row shapes:** `tests/db/chart-routes.test.ts` l.131 (chart row keys, exact); `tests/db/account-routes.test.ts` l.40 and `tests/db/account-add.test.ts` l.21 (the stored shape of a new account).
- **Export:** `tests/db/export-lists.test.ts`, `tests/db/combine-export.test.ts`, `account-catalog.test.ts` l.54–56 (lists.json columns); the export fingerprint covers `ledger_account` rows.
- **Templates:** `tests/db/chart-templates.test.ts` l.122–156 (template inserts name their columns; a NOT NULL column with a default leaves them valid).
- **Helpers that insert accounts with a side:** `tests/db/helpers/{account,chart,custodial,ledger,manual,posting}.ts`, `tests/infra/backup/ledger-seed.ts`.
- **Layers/lint:** nothing in `layers.json`, `scripts/layers/` or `eslint.config.js` names `ledger_account` or `normal_side`.

## 4. Open points to decide before the ruling

1. **Stored flag or derived.** *Recommend:* a stored `contra boolean NOT NULL DEFAULT false` on `ledger_account` and `chart_template_account`, with a table CHECK `normal_side = CASE WHEN (class IN ('asset','expense')) <> contra THEN 'debit' ELSE 'credit' END` on both. A CHECK runs on INSERT **and** UPDATE, so it is the update-time consistency guard the POLY-216 condition asks for, and a template row is checked when written, not when applied. R2 in the shape guard is rewritten to the same predicate so its 23514 text still speaks first. *Alternative:* no column; contra means "`normal_side` differs from the class", R2 is dropped. Fewer moving parts, but the database then accepts any side from any inserter and "marked contra" in the acceptance criterion has no meaning beyond the side itself.
2. **Changing to or from contra later** (mine to rule; recorded here for the lead). *Recommend:* allowed only while no journal line posts to the account and it has no sub-account; refused otherwise. The ledger's amounts would survive a flip (they are signed debit-positive), but an opening balance posted on the old side would read as a negative balance, and every past sentence would invert. Built as a poly_app UPDATE grant on `contra` alone plus a BEFORE UPDATE OF contra trigger that sets `normal_side` from the CHECK's predicate and refuses with lines or children (taken under the per-entity lock), so no role ever writes `normal_side` by UPDATE. *Alternative A:* creation only, no UPDATE grant at all — smallest surface, but an account made wrong before this ships can be fixed only by Remove and re-add. *Alternative B:* always allowed — pure presentation, but it silently rewrites what past entries say.
3. **Children of a contra account.** *Recommend:* a sub-account takes its parent's contra flag (the shape guard checks `NEW.contra = parent.contra` for a non-root under a contra parent; the toggle is shown on and locked). A contra account directly under a class root or an ordinary parent may be either. *Alternative:* each account chooses freely, so a debit-normal child can sit under credit-normal Accumulated depreciation.
4. **Sentences for a contra account** (per-line, opening, adjust). *Recommend:* speak of the account's own balance, not the class: "Accumulated depreciation, which offsets Assets, goes up by $X" for a line on its normal side, "… goes down by $X" otherwise; opening: "Accumulated depreciation, which offsets Assets, starts at $X". `effectSentence` and `openingSentence` take `normalSide` and a contra flag. Exact texts go to the ux-designer before the ruling. *Alternative:* keep the class wording ("What you own in Accumulated depreciation goes down") — true of the class total, confusing for the account.
5. **Custodial accounts.** *Recommend:* never contra; P5 stays as written, the custodial create path sends no flag, and rows 2, 13–15 stay safe without change. *Alternative:* allow it, which reopens P5 and the three Inverse readers.
6. **Sign of a contra account's balance under its parent** (POLY-206 reads this). *Recommend:* the account's own row shows its balance on its own side, positive in the usual case (Accumulated depreciation $5,000, badge "Contra · Cr"); the parent's total nets it (class-signed, as `dashboard.ts` already does). *Alternative:* show the child class-signed as −$5,000 so the column adds visibly; reads as an error to a non-accountant.
7. **Chart templates carry contra.** *Recommend:* yes, via the column in Q1; `apply_chart_template` copies it; POLY-209 adds the four rows. No template row in 0059 itself. *Alternative:* templates stay class-sided and the four accounts are left to Add account.
8. **API shape.** *Recommend:* `createAccountBody` gains optional `contra: boolean` (default false); `chartRow` gains `contra: boolean` beside `normalSide`; the server still derives the side. A PATCH body `{ contra: boolean }` only if Q2 allows a change later.
9. **Opening balance on a contra asset or liability.** *Recommend:* offered as today (the POLY-232 drawing shows it: Cr read-out, Dr Opening Balance Equity, Cr the account); `setOpening` already signs from the stored side. *Alternative:* withhold it for contra accounts.
