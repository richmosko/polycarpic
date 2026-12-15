# POLY-215 seceng conditions: contra accounts

Read against `ruling.md` @ 711ff01b (b1c810a4 changes only its design citation and §9's sha; §2–§7 are the same) and the migrations as built: 0034 (grants, policies, `_05`/`_90`/`_91`), 0036 (poly_journal INSERT list, `_40_parent_lock`), 0040 (poly_journal SELECT policy `USING (true)`), 0042 (chain), 0044 (`_95_write_seq_*`), 0050 (shape guard, template apply), 0052 (`_45_lifecycle`, `audit_account_change`, `_50_audit_account_*`), 0054 §4 (the live shape-guard body). `chart.ts` `lockParent` and `manual.ts` `writeOpening` as on the branch.

## Verdict

The design holds: a stored flag, a CHECK that binds every role on INSERT and UPDATE, no role ever writing `normal_side` by UPDATE, a change only while the account is unused. Three lines of the ruling must change before the build (S1, S2, S3). The rest are tests that must show red on a faulty build.

## Attacker reach

| Holder | What the loop adds | Stopped by |
|---|---|---|
| Viewer's session | nothing writable. `PATCH …/accounts/{id}` with `contra` | route: 404 below manager; policy `ledger_account_update` (manager) makes a raw UPDATE touch 0 rows, so no trigger fires |
| Manager's session | mark a new or unused account contra; flip an unused one back | C0–C5; nothing posted can be re-read, since C4 refuses an account with any line |
| Raw SQL as poly_app | `INSERT (contra)`, `UPDATE (contra)`; still no UPDATE of `normal_side`, `class`, `parent_id`, `custodial_account_id` | CHECK `ledger_account_side_check` (every role); R2, R7, R8 (ENABLE ALWAYS, superuser included); C1–C4 |
| Another entity | none: the shape guard reads the parent with `entity_id = NEW.entity_id`; `editAccount` locks by `(entity_id, id)`; the UPDATE policy is per entity | S9 |

A flip changes no posted line, no chain hash (0042 hashes entries and lines, never `normal_side`), and no past sentence, because an account with a line cannot flip. The export reads `ledger_account` as poly_app with table SELECT, so `contra` exports once `lists.json` names it; the account UPDATE bumps `write_seq` through `_95_write_seq_upd` (AFTER UPDATE, all columns), so a fingerprint taken before a flip goes stale as it should.

## Claims tested

- **§2.5 privilege claim (unmeasured in the ruling).** PostgreSQL checks column UPDATE privilege against the statement's SET list; a BEFORE ROW trigger's assignment to `NEW` is not checked. I agree, but it gates the build only once measured: S5.
- **Trigger order.** BEFORE UPDATE triggers on `ledger_account` today are `_40_parent_lock` (all UPDATEs) and `_45_lifecycle` (OF inactive_at); `_46_contra` sorts after both. Neither reads or writes `contra` or `normal_side`, and `_45` may run in the same statement (`SET contra, inactive_at`) without conflict. The CHECK runs after all BEFORE triggers, then RLS WITH CHECK, then `_50_audit_account_upd` and `_95_write_seq_upd`. As intended. `UPDATE OF contra` fires on the SET list only, so a later trigger that set `NEW.contra` would skip C1–C5: S7 pins the list.
- **R7 against C3.** The app path is already serialised: `lockParent` takes `FOR NO KEY UPDATE` on the parent. The raw path relies on the shape guard's new `FOR SHARE`, which conflicts with the flip's row lock. Order flip-then-insert: the insert waits and re-reads `contra = true` → R7. Order insert-then-flip: `ExecBRUpdateTriggers` locks the row before `_46` runs, so the flip waits for the inserter's share lock and C3 (a new statement, new snapshot) sees the committed child. Holds under READ COMMITTED only; S6 measures both orders.
- **C4 against a concurrent post.** As `_45`'s L3: the counter `FOR UPDATE`, then the line read as a separate statement. Holds; S6.
- **Opening balance against a flip.** `writeOpening` reads `pre`, takes the counter through `insertEntry`, then re-reads `facts` and signs from `f.normalSide`. The flip's C4 holds the same counter, so the opening signs from the side that committed. Holds while the sign comes from the post-lock read: S6c.
- **Definer function.** Owner poly_journal, `search_path ''`, schema-qualified. Its reads: the parent's `contra` (0059 grants `SELECT (contra)`), children by `parent_id`/`entity_id` (0050, 0040), `journal_line` (0034 table SELECT, policy `USING (true)`), the counter `FOR UPDATE` (UPDATE `last_number`, policy `counter_journal_update`). Enough; nothing more is granted. The policies are `USING (true)`, so every query in it must name `OLD.entity_id`: S9.
- **POLY-216 §13.** Met by the CHECK, which binds UPDATE for every role, table owner included: S8.
- **SECURITY §4.2.1.** The "Edit the chart of accounts" row covers the new body: manager and owner, no step-up, one 404 below manager. No step-up is right: the change is refused once anything is posted, so it can alter no figure. S11.

## Conditions

**Must-fix in the ruling before the build**

- **S1 — the audit never fires on a contra change (ruling §2.6).** 0052's `ledger_account_50_audit_account_upd` carries `WHEN (… AND (NEW.name IS DISTINCT FROM OLD.name OR NEW.inactive_at IS DISTINCT FROM OLD.inactive_at))`. Adding `contra` to the `OF` list alone leaves a contra-only UPDATE filtered out. And `audit_account_change` writes one row per statement, by first matching branch, so a raw `SET name = …, contra = …` loses one event. Replace §2.6's second sentence with: "The function writes one `audit_event` row for each attribute that changed, in the order inactive, contra, name (`account.inactivated`/`account.reactivated`, `account.contra_changed`, `account.renamed`). The trigger is recreated as `AFTER UPDATE OF name, inactive_at, contra … WHEN (OLD.system_key IS NULL AND OLD.custodial_account_id IS NULL AND (NEW.name IS DISTINCT FROM OLD.name OR NEW.inactive_at IS DISTINCT FROM OLD.inactive_at OR NEW.contra IS DISTINCT FROM OLD.contra))`, `ENABLE ALWAYS`." Test: raw poly_app `UPDATE … SET contra = true` (name unchanged) writes exactly one row, `account.contra_changed`, payload keys `[account_id, contra]`; raw `SET name = 'x', contra = true` writes `account.contra_changed` and `account.renamed`; red on a build that only widens `OF`, and on a single-branch function.
- **S2 — EXECUTE on the definer (ruling §2.5).** `REVOKE … FROM PUBLIC` alone leaves poly_owner unable to create the trigger on a poly_journal-owned function. Use 0052 §5's sequence: grant EXECUTE to poly_owner, create and `ENABLE ALWAYS` the trigger, revoke it from poly_owner. Add to §2.5: "End state: EXECUTE on `app.ledger_account_contra()` held by its owner only." Test (catalog): `prosecdef`, owner `poly_journal`, `proconfig = {search_path=""}`, and `has_function_privilege(r, 'app.ledger_account_contra()', 'EXECUTE')` false for poly_app, poly_owner, poly_worker, poly_govern and PUBLIC; `gate-check.sql` lists it. Red on a build that leaves poly_owner's grant.
- **S3 — A12 cannot run as written (ruling §7).** poly_journal holds no INSERT on `custodial_account_id` (0036 l.49, 0050 l.136), and R8 sits before the poly_app branch, so for poly_app R8 speaks before P5. Replace A12 with: "R8: a raw poly_app INSERT of a custodial sub-account with `contra = true` and a consistent side ends in R8's 23514 text, not 42501; the same as poly_owner ends in R8's text. And a raw poly_app `UPDATE … SET contra = true` on a custodial sub-account ends in C1's text." Red on a build that moves R8 into the poly_app branch or drops it.

**Tests that must show red on a faulty build (qa; checked at the build review)**

- **S4 — CHECK over every role and both tables.** As poly_owner: `UPDATE ledger_account SET normal_side = 'credit'` on a plain asset → 23514 `ledger_account_side_check`; `SET contra = true` on a plain asset with `_46` disabled in a test transaction (superuser `ALTER TABLE … DISABLE TRIGGER`) → the CHECK refuses. Template: INSERT a `chart_template_account` row, asset, `contra = false`, credit → `chart_template_account_side_check`. Red if either CHECK is missing.
- **S5 — the §2.5 claim, measured.** As poly_app, raw `UPDATE … SET contra = true` on an unused plain asset succeeds and a raw read shows `normal_side = 'credit'`; `has_column_privilege('poly_app', 'public.ledger_account', 'normal_side', 'UPDATE')` is false; poly_app's UPDATE column list is exactly `[contra, inactive_at, name]`; a consistent `SET normal_side = 'debit'` is 42501. If the first fails with 42501, the ruling's design is wrong and the build stops (no grant on `normal_side` is an acceptable fix).
- **S6 — races, both orders, two sessions as poly_app.** (a) R7/C3: flip P uncommitted, raw INSERT of a plain child under P blocks, commit → R7 text; reverse → C3 text. Plant: the shape guard's read without `FOR SHARE` → the first order inserts a plain child and the test goes red. (b) C4: post a line on X uncommitted, raw flip of X blocks, commit → C4 text. Plant: C4 without the counter lock → red. (c) Opening: flip X (unused contra asset) uncommitted, `postOpeningBalance` on X blocks, commit → X's line is the credit. Plant: sign from `pre` → red.
- **S7 — trigger catalog.** BEFORE UPDATE triggers on `ledger_account` are exactly `_40_parent_lock`, `_45_lifecycle`, `_46_contra` (`tgenabled = 'A'`, `_46` on column `contra` only); `_50_audit_account_upd` is on `name, inactive_at, contra`. Red on any added BEFORE UPDATE trigger, so a future one that writes `NEW.contra` or `NEW.normal_side` is read by seceng first.
- **S8 — NOT NULL.** `contra` is `attnotnull` on both tables. A nullable `contra` makes `(class IN (…)) <> contra` NULL and the CHECK passes on any side. Test: poly_owner INSERT with `contra` NULL → 23502 on both tables. Red on a build without `NOT NULL`.
- **S9 — entity scope.** Every query in `app.ledger_account_contra()` and in the shape guard's new reads names `OLD.entity_id` / `NEW.entity_id` (read at the build review). Route: `PATCH` on another entity's account id with a manager's session of entity A → 404 `not_found`, and the other account's `contra` and audit unchanged.
- **S10 — the change only while unused.** A3, A4 as ruled; plus an account whose only line is a reversed line, and one whose only line is in a reversal entry → C4 (reversals count). An inactive sub-account counts for C3.
- **S11 — route matrix for the new PATCH body.** Viewer, non-member, locked seat, unknown entity, unknown account → one 404; `{ name, contra }` with an extra key → 400; `contra_has_entries`/`contra_has_children` 409, `contra_parent` 422; the `account` rate-limit bucket; `account.edited` logs `entity_id` and outcome only, never the name (a log-absence test asserts no `dropped` key). No step-up.
- **S12 — standing lists.** `lists.json` gains `contra` (`export-lists`, `account-catalog`); `restore-lib.sh` gains `ledger_account_46_contra@60` and DR9 runs in CI at the first push that touches it; `gate-check.sql` gains the owner row. Red: DR9 with the trigger missing from the list.
- **S13 — the migration's CHECK on existing rows.** `ADD CONSTRAINT` validates every row and aborts on one off its class's side. Before the merge, the lead reads on staging, as the migrator, `SELECT count(*) FROM ledger_account WHERE normal_side <> CASE WHEN class IN ('asset','expense') THEN 'debit' ELSE 'credit' END` → 0, so the deploy cannot stall.

**Forward (POLY-209)**

- **S14.** For a non-poly_app inserter the shape guard reads the parent's `contra` without a lock. That is safe while poly_journal inserts accounts only from the entity-insert trigger, before any manager can see the entity. If POLY-209's chart copy, or any later path, inserts as poly_journal into a live entity, it locks each parent `FOR NO KEY UPDATE` first, as `lockParent` does. Template contra rows are bound by `chart_template_account_side_check` at INSERT.

## Accepted as is

A manager holding an open transaction after a flip holds the entity's counter lock and stalls that entity's postings until timeout; `_45`'s L3 does the same today, and only the app server holds poly_app.

## SECURITY doc

Waits for the build review: the doc states what is built. At that review C-95 gains the contra rules (CHECK, R7, R8, C1–C5) and §4.2.1's "Edit the chart" row gains `contra` in poly_app's UPDATE list and `account.contra_changed`, with a version bump and PDF.
