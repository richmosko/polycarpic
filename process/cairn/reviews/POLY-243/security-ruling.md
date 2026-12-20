# POLY-243 security ruling: five top levels (POLY-243c)

Seceng, 2026-12-19, on `feature/poly-243-five-top-levels` @ 3d4f1896c, read with `ruling.md` (architect, same day) and `options.md`.
A ruling on a plan, not a review of code: the build's sha gets `/security-review` at Validate. Conditions are numbered **SC1–SC16**; each
names what proves it. Line numbers are from 3d4f1896c. Nothing here accepts a risk; §6 lists what goes to the Principal.

## 1. R3: getting past `ledger_account_30_shape` and `ledger_account_40_parent_lock`

**Ruling: `ALTER TABLE public.ledger_account DISABLE TRIGGER <name>` inside 0067's transaction, around the two windows of `ruling.md` §2
step 4 only, then `ENABLE ALWAYS TRIGGER <name>` straight after each window. No lasting migrator branch.** The architect's preferred route
holds, with the conditions below.

Who can reach what, under each route:

| | DISABLE inside the transaction | Lasting `current_user = 'poly_owner'` branch |
|---|---|---|
| New standing reach | None. Only the table owner may ALTER the table, and the owner (and the operator superuser) can already do this today (SECURITY T-24, R-1). After commit nothing is different from before. | A permanent exception in two invoker bodies that every writer runs. Anyone who becomes `poly_owner` later (a future migration, an operator at a psql prompt as `poly_migrator`, or a future SECURITY DEFINER function owned by `poly_owner`, inside which `current_user` *is* `poly_owner`) passes the guard silently. No such definer exists at 3d4f1896c (every app definer is owned by poly_authz, poly_govern, poly_journal, poly_purge or poly_verify), but nothing stops one being added. |
| A later mistake | A window left open, or reopened with plain `ENABLE` (mode `O`, which replica mode skips), or a statement added to a window by a later edit. SC2–SC5 catch each before commit; `gate-check.sql` check 27 catches a non-`A` mode again at deploy. | A later migration that re-parents or renumbers a system row by mistake is no longer refused. That is the class of error the shape guard has caught in every chart migration since 0050. |
| Visible to other sessions | No. Trigger state is transactional, and the FORCE toggles of step 0 already hold ACCESS EXCLUSIVE on `ledger_account` to commit, so no other session reads or writes it while a window is open. | Not applicable: always on. |

Conditions:

- **SC1 Name the triggers.** Each DISABLE names exactly one trigger. Window A disables `ledger_account_30_shape` alone (the parent does
  not change, so the lock is not needed). Window B disables `ledger_account_30_shape` and `ledger_account_40_parent_lock`. Never `ALL`,
  never `USER`, never `session_replication_role`: the write-sequence triggers (`_95_write_seq_*`), append-only, lifecycle, contra and
  audit triggers on `ledger_account` stay on throughout. *Proof:* a source test over 0067 that finds every `DISABLE TRIGGER` and refuses
  `ALL`/`USER`/`session_replication_role`, and refuses any name other than these two.
- **SC2 Close every window.** Each DISABLE is followed, before the next statement that is not part of the window, by `ENABLE ALWAYS
  TRIGGER` of the same name. *Proof:* the same source test pairs each DISABLE with its ENABLE ALWAYS; plain `ENABLE TRIGGER` fails it.
- **SC3 Nothing else in a window.** Window A holds one UPDATE (the investment group's number); window B holds one UPDATE (the three groups'
  parent). The Expenses INSERT runs with every trigger on (`ruling.md` §2 step 4.2). Each window UPDATE matches rows by `entity_id`
  *and* `system_key`, and checks `ROW_COUNT` (GET DIAGNOSTICS) against a count taken before it: one row per reshaped entity in A, three
  in B. A mismatch raises.
- **SC4 Re-check what the disabled guard would have checked.** For the four rows written in the windows, a postcondition re-asserts what
  `ledger_account_shape` checks on them: class `expense` equal to Expenses', `normal_side` debit, `contra` false, `nature_class` NULL,
  `custodial_account_id` NULL, same currency as Expenses, depth 1 under Expenses, and the number form. Raises unless 0.
- **SC5 Trigger state before commit (P10).** After the last window: every trigger on `ledger_account` whose `schema.table:name` is in
  `infra/backup/always-triggers.txt` has `tgenabled = 'A'`, and the count of `ledger_account` triggers equals the count before step 0
  (nothing was added or dropped). Read from `pg_trigger`, not from the migration's own variables. *Plant:* a migration copy whose window B
  ends with plain `ENABLE TRIGGER ledger_account_40_parent_lock` must fail P10 (red on its P10 message, not on another check).
- **SC6 FORCE back on, and proven.** After step 6, a final read-only block checks `relforcerowsecurity` is true on every table step 0 or
  the audit step turned off (`ledger_account`, `entity`, `entity_type`, `tax_tag`, `chart_template`, `chart_template_account`,
  `chart_template_for_type`, and `audit_event` if SC9 takes that route) and raises otherwise. The migration ends on `poly_owner`
  (`migrate.ts` already refuses any other role).
- **SC7 Guard tests after the migration.** On a migrated database each guard is reached by a writer that gets past the layer before it,
  so each test shows one window shut on the real catalog, not only P10's reading of it. Triggers fire in name order, so the shape guard
  (30) runs before the parent lock (40).
  1. `poly_app`, re-parent of the investment group: 42501 "permission denied for table ledger_account". `UPDATE (parent_id)` was revoked
     from it in `0050:138`. This is the grant layer, not a trigger.
  2. `poly_journal` with `app.moved_account` set to the group's id, the same re-parent: the shape UPDATE branch refuses it 23514 with its
     system-row text. At 0063:242 that text is "ledger account % is a system or custodial account; it cannot be moved". Pin the text the
     0067 body actually raises, read from the body.
  3. Superuser, with only `ledger_account_30_shape` disabled inside the test's own rolled-back transaction, the same re-parent: the
     parent lock refuses it 23514 "ledger account % is a system account; its parent cannot change". The test asserts that the
     transaction rolled back and that `30_shape` reads `tgenabled = 'A'` afterwards.
  4. `poly_journal` with no move named, renumber of Expenses: 23514 "ledger account % renumbered outside a move".
  A test that matches a refusal by code alone does not meet SC7. Each test names its trigger's message.

## 2. R2: the audit event

**Ruling: write one `audit_event` per reshaped entity, kind `chart.reshaped`.** The audit trigger skips system rows (`0061:595`) and also
returns early when no user is signed in (`audit_account_change`, `pg_trigger_depth` / `current_user_id() IS NULL`), so without it the
reshape, the 5000→5010 renumber and the guarded renames leave no record in the entity's history or in its next export.

- **SC8 Contents.** `entity_id` the entity; `actor_user_id` NULL; `actor` `'system:migration'` (the `system:` form `tx_identity` uses for
  a non-user writer, so no reader takes it for a user or for `'none'`); `kind` `'chart.reshaped'`; `payload`:
  `{"migration": "0067", "expenses_account_id": <id>, "parented": [{"account_id", "system_key", "from_parent_id": null, "to_parent_id"}, ×3],
  "renumbered": [{"account_id", "from_number": "5000", "to_number": "5010"}], "renamed": [{"account_id", "system_key"}, …]}`.
  No names, old or new (POLY-212 §8: no payload carries a name). `renamed` lists only rows the guarded rename actually changed.
- **SC9 How it is written.** Either `SET ROLE poly_govern` for the INSERT (its policy allows it, `0003:289`; the payload is built as the
  owner first, e.g. in a temp table poly_govern is granted SELECT on for the statement), or NO FORCE on `audit_event` around one INSERT as
  the owner, as 0023 did. Either way SC6 checks the FORCE flag at the end. The role returns to `poly_owner`.
- **SC10 Postcondition from another source.** Exactly one `chart.reshaped` per reshaped entity, and its ids equal the rows the snapshot
  (P4) says changed: Expenses' id, the three group ids, the investment id, and the renamed ids, compared against `ledger_account` and the
  snapshot, not against the variables that built the payload.
- **SC11 Not renamed out of the record.** No `account.*` event is written for these rows (the trigger's skip stays as it is); the reshape's
  record is the one `chart.reshaped` event. A test asserts one event and no `account.moved`/`account.renumbered`/`account.renamed` for
  the migrated entity.

## 3. The postability fault: tests red before the fix

Today `journal_line_postable` (0054:231-266) refuses an untagged, non-system, non-custodial income/expense account only when its
**root's** key is a group or `legacy_expenses`. After the reshape the root of every expense account is `expenses`, so the untagged
children of 7990 Uncategorized expenses (real data holds these) would take postings, with no tax treatment.

- **SC12 The predicate.** K3's "any ancestor is a group or `legacy_expenses`", **plus `expenses` in that set.** On today's data the two
  give the same answer (no untagged account sits directly under Expenses; P6 proves it), but with `expenses` in the set an account that
  ever lands directly under Expenses (a K4 regression, or an operator edit) is refused, not postable. The walk binds `entity_id` on every
  step, as now, and the reversal exemption is unchanged.
- **SC13 Red on the fault.** qa writes these first and shows them red on a build where 0067 reshapes the data but `journal_line_postable`
  keeps 0054's body (the plant), and green on the fix. Each must fail for its own reason (the line is accepted), not on setup:
  1. A non-reversal manual line to an untagged child of 7990, on a migrated entity, is refused 23514 "takes no postings".
  2. The same for a grandchild (7990 → untagged child → untagged grandchild), so the walk is not only one step.
  3. The same through the import path (a draft posted to the 7990 child), so the trigger, not the app, refuses.
  4. With `expenses` removed from the set (second plant), an untagged account placed directly under Expenses by the test as superuser
     with both triggers disabled is accepted; with it, refused.
  5. Controls, green under plant and fix: a reversal of an old line on the 7990 child is accepted; a tagged category under each of the
     three groups and under 4000 accepts a line; an untagged asset account accepts a line.
  6. P6 plant: 0067 run with the old postable body left in place raises P6 (red on P6's message).
- **SC14 The other fail-open readers.** The same root-reading fault opens two more doors, and each gets a red-first test against a plant
  that keeps the old root walk:
  - `ledger_account_shape` R3: with the root read, "under a category group needs a tax tag" never fires, so an untagged account can be
    added under 5010, 6000 or 7000 (as `poly_app` through the API, and as `poly_journal`). Refused, under each group.
  - `ledger_account_move_plan` M6 (and the shape move branch): an untagged account moved under a group is refused "needs a tax tag".
  - The app add check (`chart.ts:191`) reads `root_key`; with it, the app lets an untagged add through to the database. The API test in
    the first bullet covers it end to end.

## 4. Other weakenings found

- **SC15 Nothing new under Expenses (K4), tested both ways.** Expenses is the first expense-class account in the chart that is neither a
  group nor under one. Without K4, a manager could (a) add an untagged `5000-NNN` category directly under it through the API (P7's
  fallback number fits; `chart.ts:191` sees no group, so the app allows it) and post to it with no tax treatment, or (b) move an untagged
  7990 child out from under `legacy_expenses` to Expenses (M4 only refuses moving *into* legacy; M6 needs a group on the path). Tests:
  each of (a) add, (b) move, (c) a tagged add under Expenses, and (d) an insert as `poly_journal` with no system key, is refused; a seed of a
  new entity of each type (person, household, trust, business, holding, bare) still inserts the three groups under Expenses (the system-key
  exception holds, and only for those three keys). *Seam note for the architect:* R5 runs before the `poly_app` block in the shape body, so
  as written a `poly_app` insert under Expenses gets R5's 23514, not K4's 42501. Either is a refusal; the test pins whichever the ruling
  settles.
- **SC16 Rows the migration does not reach.** P1 and P5 read live entities. Precondition: `ledger_account` holds 0 rows of a purged entity
  (the drill already expects this, `restore-lib.sh` L3A); if not 0, the migration refuses rather than leaving old-shape rows behind. And a
  postcondition over the **whole table**: no row with a group key has `parent_id IS NULL`, and no account has two group ancestors.
  *Reachability, and why it stays a hard refusal.* No product code sets `entity.purged_at` at the tip. The only planned writer is
  `app.purge_entity` (POLY-114, backlog). Its ruled shape sets the tombstone and deletes every row in one transaction, and asserts zero rows
  before commit (ARCH §3.4, guard 8). `poly_purge`'s delete exception (`refuse_journal_row`, 0034:79-83) admits only a tombstoned entity's
  rows. So a committed tombstone that still holds accounts arises only from a hand-written superuser UPDATE, as in the
  `tests/db/chart-migration.test.ts` fixture (line 76) and the e2e `chart-templates.spec.ts` fixture. That state is a purge left half-done,
  not data. Skipping it would leave old-shape rows that P7 and SC16's whole-table check then misread. Reshaping it would write to a tombstone.
  So 0067 refuses, and its message names the count and says the purge is incomplete. Conditions: (a) the migration-test fixture makes its
  tombstone the way the purge would. It deletes the entity's rows as `poly_purge` after setting `purged_at`, or it holds no tombstone, and
  one separate test keeps a tombstone with accounts to show the refusal (red on its own message). (b) Before deploy, the lead counts
  `ledger_account` rows on purged entities on staging and production, as for R6. If the count is not 0, the Principal is told before
  anything is deleted. The migration never deletes them itself.
- **Write sequence moves (no new condition, a check).** Because SC1 keeps `_95_write_seq_*` on, every reshaped entity's `entity_write_seq`
  moves, so an export or backup marker taken before reads as older than the books (R4). A test asserts the sequence moved for each
  migrated entity. A route that silenced those triggers would let a pre-reshape export pass as current.
- **Exports and the chain.** The chain hash covers `account_id` only (`0058:283`); stored export shas and `recheck_export` are unaffected.
  The next export carries the new rows and the `chart.reshaped` event. No condition beyond K10's byte-for-byte check.
- **RLS.** No `ledger_account` policy reads the chart's shape (`0034:24-27`, `0036:50`, `0040:47`, `0052:404`); the reshape changes no
  policy or grant. The one RLS hazard is step 0's FORCE toggle reading zero rows, which `ruling.md` step 0 and SC6 cover.
- **SECURITY text to correct later** (not now, per brief): SECURITY says `DISABLE TRIGGER` "needs an ACCESS EXCLUSIVE lock". PostgreSQL
  takes SHARE ROW EXCLUSIVE for ENABLE/DISABLE TRIGGER (the architect's lock note is right). The point SECURITY makes (DDL, owner only)
  stands; the lock level is wrong. Fold in at the post-merge docs bump.

## 5. What Validate will check on the build sha

SC1–SC16 each by its named proof; the `/security-review` diff read of 0067 against the latest bodies (0063 shape, 0061 move plan, 0054
postable), every branch of each carried over except the ruled lines; the plant runs read against a green parent run.

## 6. For the Principal (not accepted here)

- **R1, rollback after deploy.** Mechanism: 0067 has no down migration; undoing it means a new migration that does the same trigger
  windows in reverse and deletes the Expenses rows past the append-only guard, or a restore of the pre-deploy backup, which loses every
  write since. The old app image refuses every expense category add on the new schema. Reach: no attacker gains anything; the cost is
  availability and lost writes if something goes wrong after deploy. The architect's conditions (staging first with P1–P11 read, a fresh
  backup just before production) are the mitigation. Needs the Principal's acceptance.
- **R3, for the Principal to hear, not to accept.** For two statements inside the migration, two ledger guards are switched off. No other
  session can read or write the accounts while they are off, nothing after commit is weaker than before, and the migration refuses to
  commit unless both are back on (SC5); the deploy gate checks again. This is the same power the database owner already has (SECURITY
  R-1), used once and proven closed. No acceptance needed if SC1–SC7 hold; if the build cannot meet them, it comes back here.
- **R2** needs no acceptance if SC8–SC11 are built: the reshape is then on the record.
- **R4** (exports differ after) and **R5** (5000→5010) carry no security reach; the lead records them as the architect recommends.
