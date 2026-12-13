# POLY-216 security conditions (seceng)

Against `ruling.md` @ `e4a78198`, my preconditions @ `d0218ef5`, the design at `daf6206c`/`48ab6d35`, and the tree at `e4a78198`. Ids are `SC1…`; the ruling's own ids (R1–R15, L0–L5, O1, F1, A1, §10.n) are kept. Each condition names the test that shows it red on the fault. **Two blockers on the ruling text (SC1, SC2); the rest bind the build.**

## 1. Preconditions answered

| P | Answered by | Holds? |
|---|---|---|
| P1.1–P1.3 account, shape, marker | R1, R2, R3, L5, A1 | yes |
| P1.4 reason | R5 (description, chained) | yes; SC9 |
| P1.5 visibility | card `adjustments {count, net, last}` (§4), Posted row | yes |
| P1.6 pending imports | card `staged` and `#adjust-pending`: a warning, not a refusal | accepted: advisory, the adjustment is chained and visible beside the staged count |
| P1.7 dating | R1 (D1) | yes; no period lock until POLY-217 |
| P2.1 later import | R8 / `check_import_opening` | yes; SC2 adds the case it misses |
| P2.2 O2 | R7 | yes |
| P2.3 replaced functions | §3.4–3.7 | yes; diffs at build (SC6) |
| P3 resolve transfer | R11, split to POLY-71 | yes; Cash in Transit closed to every line (SC5) |
| P4 who | R14 | yes; §2 below |
| P5 duplicate | R10 advisory, under RLS | yes; SC10 |
| P6.1–P6.3 reach, import path | §2 CHECK + revokes | **SC1** |
| P6.4 writers | §2 Type, §11 | yes; SC8 |
| P6.5–P6.6 form, restore | CHECK NOT VALID | yes; SC1, SC7 |
| P6.7 R-46 | closes | §4 below |
| P7 existing rows | §2 Existing rows | yes |
| P8 edge cases | R6, R13 (POLY-67) | yes |
| P9 carried | §5 "as POLY-211" | yes; SC11 |

## 2. Every drawn action against §4.2.1

| Action (drawn states) | Route | viewer | manager / owner | non-member, unknown or malformed entity, locked seat | step-up |
|---|---|---|---|---|---|
| Adjust balance (`#ca-menu`, `#chart-menu`, `#adjust*`) | `POST …/journal-entries` `{kind:'adjustment'}` | 403 `forbidden`; menu item absent (`canAdjust` false) | 201 | one identical 404 `not_found` | none |
| Set opening balance on a linked account (`#opening*`) | same, `{kind:'opening'}` | 403; not offered | 201 | 404 | none |
| Correct entry on an adjustment (`#adjust-popover`) | `POST …/journal-entries/{entryId}/correct` `{kind:'adjustment'}` | 403 | 201 | 404, and the same 404 for an unknown, foreign or malformed `entryId` | none |
| Duplicate check (`#adjust-dup*`) | `GET …/custodial-accounts/{ca}/duplicates` | 403 | 200 | 404, and the same 404 for an unknown, foreign or malformed `ca` | — |
| Read adjustments: Posted row, popover, card rows (`#posted`, `#viewer-posted`, `#viewer-popover`, `#ca-viewer`) | page loads | read; `postedBy: {kind:'manager'}`, no actor id | read with names | page's existing 404 | — |
| For review mirror / before-opening lines (`#for-review-mirror`, `#for-review-before-opening`) | review list | as the review list today | read | 404 | — |
| Open that entry (O2 pick) | read only | — | — | — | — |

**Step-up: none, agreed (D12).** An adjustment moves no money and touches no credential; it is chained, attributed by the database (C-23), shown on Posted and on the card, and undone only by a visible correction, the same exposure as a hand entry or an import post. If the Principal picks step-up, §9's D12 row applies and the matrix cells gain it.

`permission-matrix.json` gains the duplicates GET row and the adjustment note on the hand-entry row; `upload-csv-ofx` becomes manager deny. Test: the matrix test runs the probes for each row above (SC11).

## 3. Conditions

**SC1 (blocker on the ruling) — the CHECK as written admits an unmarked entry.** A CHECK passes when its expression is NULL. For `reverses_entry_id IS NULL AND source_ref IS NULL`: `(TRUE AND NULL) OR (FALSE AND TRUE)` = `NULL OR FALSE` = `NULL` → **the row is admitted**. `source_ref IN (…)` is NULL on a NULL marker. The constraint as written refuses only a non-null marker outside the four and a marked reversal; it does not refuse the one thing criterion 6 names. Required form (or any form that is never NULL):

`CHECK (CASE WHEN reverses_entry_id IS NULL THEN source_ref IS NOT NULL AND source_ref IN ('import','manual','opening','adjustment') ELSE source_ref IS NULL END) NOT VALID`

Tests, each as `poly_app` with a manager session **and** as superuser under `session_replication_role = replica` (§10.3): a non-reversal with `source_ref` NULL → 23514 naming `journal_entry_marked` (red against the ruling's text); `'Manual'`, `''` and `'other'` → 23514; a reversal carrying `'import'` → 23514; a reversal with NULL → passes the CHECK. The pin compares `pg_get_constraintdef` whole and asserts `convalidated = false`.

**SC2 (blocker on the ruling) — feed start can be moved by a relink, so the opening can double-count posted history.** `poly_app` keeps `UPDATE (custodial_account_id)` on `provider_account` (`0038:62`, policy `0038:66–67`; audited by `provider_account_50_audit`, not refused). A manager can unlink the provider account whose rows are already posted to a locked account; F1's feed start (min `posted_date` over provider accounts *currently* linked) then has no rows, or later ones; an opening dated after the posted imports passes F1; relinking restores the provider account. The posted imports stay, and R8 checks only *later* imports, so the opening and the posted history both count. Reach: a manager, attributed and audited, by product routes (the map route), no SQL needed. Required: F1 also refuses an opening dated on or after the earliest `posting_date` of any live (not reversed, not a reversal) line already on the locked account. Text: the F1 text. Test: post an import on the locked account dated D; unlink its provider account; opening dated D+1 → 23514 F1 (red against F1 as written); dated D−1 → commits.

**SC3 — the revokes are exact and nothing re-grants them.** 0054 revokes from `poly_app` exactly the four grants in §2 and drops `raw_transaction_insert`, `raw_transaction_payload_insert`, `import_batch_insert`. Tests (§10.8, red before 0054): each INSERT as `poly_app` with a manager session → 42501, the `provider_category` column alone too; the worker's ingest still inserts; pgTAP `11_poly_app_grants` lists the surviving `poly_app` grants on the five import tables exactly (a later re-grant fails it). `poly_worker`'s grants are unchanged.

**SC4 — the adjustment's shape holds at each line and at commit.** L5 per line (`BEFORE INSERT`, ENABLE ALWAYS), A1 at commit. Tests (§10.7), each with the planted fault named: locked + 3100; locked + Cash in Transit; locked + 4100; locked + another entity's account; locked + another custodial's locked account; 3200 + a hand account (no locked line); a third line after two good ones with `SET CONSTRAINTS ALL IMMEDIATE`; the first line on 3100 → each 23514 with the L5 text at `insert`. A1 with `_13` dropped in a rolled-back transaction: one line; same side twice (balance answers first; assert which); locked + 3200 + a third → A1 text at commit. Locked account of an inactive custodial → refused.

**SC5 — closed accounts stay closed to every marker.** After 0054: 3100 takes only an `opening` line; 3200 only an `adjustment` line (refused for `manual` by L3, for `import` by `_postable`'s key list, for `opening` by L4/O1); Cash in Transit, 4100, 4200 take no line from any marked entry. Test: a matrix of marker × account, each refused with its text; 3200 cannot be made inactive, re-parented or given a child as `poly_app` (L1 at `0052:371`, the shape guard's key list).

**SC6 — replaced functions keep every earlier rule.** Each `CREATE OR REPLACE` in §3.4–3.7 is diffed in the build review against its latest prior body (0052 for the shape and postable functions, 0053 for the two manual functions). The diff may only (a) add `'reconciliation_adjustments'` / `'adjustment'` to the listed sets, (b) widen L4/O1 by the locked-account branch, (c) add L5, F1, A1. Any other changed line fails the review. Test: the `prosrc` pin carries every POLY-211 text and every new text; POLY-211's guard tests run unchanged and green.

**SC7 — restore and replica mode.** A restore of a dump holding an unmarked non-reversal entry loads, and the constraint is present afterwards with `convalidated = false` (`tests/infra/backup`, CI). `pg_restore --disable-triggers` does not remove the CHECK: an unmarked insert after such a restore is refused. The lead runs the §2 staging count (expected 0) before merge and reports it.

**SC8 — every writer carries a marker.** `EntryInput.sourceRef` is required and typed to the four values (compile-time); `correctEntry`'s replacement requires it; `writeReversal` writes NULL. Test: a type test that omitting `sourceRef` fails to compile; `poly-211-unmarked-writers.test.ts` stays green unchanged.

**SC9 — the reason.** 1–500 code points of NFC, no control or bidi, refused and never cut, checked in `postAdjustment` and in the route (§10.10). The Posted name is composed on read; no column stores it. Test: a viewer's page data holds the reason only as the description it already reads.

**SC10 — the duplicate read discloses nothing new and costs no posting.**
  - Runs as `poly_app` under RLS, no definer; filters `entity_id` and the custodial account of that entity; a foreign `ca` → the one 404 (§10.9's cases).
  - The query string (date, amount) appears in no log line: Caddy drops it (`infra/caddy/Caddyfile:6`); the app logs no URL for this route. Test: capture the log on a 200 and assert the amount is absent.
  - The page calls it at most once per Post press (or per field commit), never per keystroke, so the shared `entry` limit (60/min) is not spent by typing. Test (e2e or unit): typing an amount sends no request; one Post sends one.
  - It is advice only: SECURITY says so, and no condition relies on it.

**SC11 — POLY-211's route conditions carry over to the new kind and the new GET.** SC6 (one 404, four causes, role before entry, 42501 re-read on the SQLSTATE), SC8 (error bodies: `before_feed` adds only `feedStart`, a date the manager already reads on the card; `not_adjustable` and `no_imports` are `{code}` alone), SC9 (128 KiB cap; log keys exactly `entity_id`, `entry_kind`, `line_count`), SC12 (a refusal uses no number), SC7 (synchronous disable; no-answer text names "the adjustment" and claims nothing). Tests: the POLY-211 route tests parametrised over `kind: 'adjustment'` and opening-on-locked.

**SC12 — R8 and F1 at their edges, and racing.** §10.5 and §10.6 as written, plus: the R8 race on two connections held open (opening commits, then the import is refused at commit; and the reverse order: import commits, then the opening is refused by F1 or SC2's rule). The definer `check_import_opening` reads under `poly_journal`'s `USING (true)` policies; catalog pin: prosecdef, owner `poly_journal`, `search_path=''`, no EXECUTE for any login role, `tgenabled = 'A'`, on `LEDGER_TRIGGERS`, `gate-check.sql`, `definers.json`.

**SC13 — the 3200 seed.** §3.3 and §10.11–12 as written; the seed reads as `poly_owner` under NO FORCE and restores FORCE in the next statement; a postcondition failure aborts the migration. Test: after 0054, `relforcerowsecurity` is true on `ledger_account`; a new entity created after 0054 holds 3200 from the template.

## 4. Guard exemptions (mine to rule; §11's fixture work)

1. **Tests that need a line no marker admits** (FX or zero-base lines, `'src-1'`): change marker where a marker fits. Otherwise POLY-211 §7's containment, extended: a per-file cloned database (`cloneMigrated`), a superuser transaction opened with an explicit `BEGIN`, the named hand triggers disabled and, if needed, `journal_entry_marked` dropped, **inside that transaction only**, ending in `ROLLBACK` from a `finally`; serial group; an `afterAll` that asserts `tgenabled = 'A'` on every hand trigger and that `journal_entry_marked` exists with the pinned definition. Each such test names, in a comment, the guard it switches off and why no marker fits.
2. **Not exempt:** a helper that drops or disables the CHECK outside such a transaction; a shared (non-cloned) database; any test helper under `packages/*/src`.
3. **E2E fixtures** (`custodial-fixtures.ts:49`, `export-fixtures.ts:33`): as §11 says, through `postOpeningBalance`. The one raw row inserted as superuser to set feed start is a fixture, not an exemption: it is dated after the opening and its file says so.
4. The build review lists every file using item 1, with the guard named.

## 5. R-46 (recommendation to the lead; the closure is the Principal's)

With SC1 fixed, the revokes (SC3) and SC8 built: no entry without a marker can be written by any role, superuser included, short of dropping the constraint; an `import` entry is bound to bank rows that only the worker (`poly_worker`, under a job grant for its own connection) or the owner can write. The two paths R-46 names are closed. What remains is the worker's credential and the owner's, which are outside R-46's scope (SECURITY's secret-management and host controls). **I expect to recommend closing R-46** at the build review; file import (POLY-77) reopens the bank-row path by design and carries its own criterion @ `1a8aa7bd`.

## 6. Against Addendum 1 (`ruling.md` @ `b4b30e57`)

**Pass. SC1 and SC2 are met; the ruling with Addendum 1 gates the build.**
- **SC1:** the expression is never NULL. The CASE test `reverses_entry_id IS NULL` is non-NULL; the first branch is `FALSE AND …` = FALSE on a NULL marker; the second is `IS NULL`, non-NULL. The pin compares `pg_get_constraintdef` whole.
- **SC2:** the clause binds to lines already on the locked account, not to provider links, so a relink moves nothing. Excluding `opening` lines and reversed entries is right: a corrected opening's original and its reversal cancel, and the replacement opening is the entry being checked. It also refuses an opening dated on or after a live adjustment on the account, which is intended: an opening comes before every hand or imported line.
- SC3–SC13 and §4 stand unchanged.
- **At `de5cc7ad`: the pass stands.** The diff from `b4b30e57` adds only SC10's cadence (as SC10 states it, now a frontend rule) and the counts table; the SC1 and SC2 text is unchanged.

## 7. Exemption ruling: `withLineGuardOff` (`qa-fixture-changes.md` @ `584a255b`, `tests/db/ledger-tables.test.ts`)

**Accepted, as a second permitted form beside §4.1's, under the conditions below.** §4.1 asked for one superuser transaction so that a disabled guard is never visible to another session. Here the `poly_app` write needs its own connection, so a single transaction cannot hold both. The autocommit bracket is safe because no other session can reach that database: `ledgerFixture` builds a fresh database per file (`freshDb`, `tests/db/helpers/api.ts:38`), the file has no `concurrent` test, and the CHECK `journal_entry_marked` stays on throughout. The difference from §4.1 is that the planted rows **commit** in that file's database. That is contained to the file, and the database is discarded.

Conditions (the build review checks each):
1. `withLineGuardOff` is used only in files whose fixture is a fresh per-file database (`ledgerFixture` or `cloneMigrated`), never on a shared or template database. Today that is `ledger-tables.test.ts` only. Each new user is listed in `qa-fixture-changes.md` with the guard named.
2. It disables exactly `journal_line_13_manual` and `journal_entry_45_manual` and nothing else. It never touches `journal_entry_marked`, the balance, chain or append-only triggers.
3. The re-enable is in `finally` and uses `ENABLE ALWAYS` (not `ENABLE`), and a failed re-enable throws (`must`). Every calling file's `afterAll` runs `expectGuardsArmed` before `close` (present at `ledger-tables.test.ts:22`).
4. No later test in the same file asserts a count, sum, opening or number that the rows committed under the bracket would change, unless it accounts for them. A later test in that file that needs the guards' refusals passes only with the guards re-armed (the bracket's `finally` provides that).
5. No test in the file uses `.concurrent`, and the file does not share its database with another file.

## 8. SC12's reverse-order race without the unlink (`closed-accounts-markers.test.ts` @ `aa26f971`)

**SC12 is met as the test stands.** SC12 asked that the import committing first leave the racing opening refused "by F1 or SC2's rule". The race shows that through clause 1 (the import's raw row sets feed start). Clause 2 is isolated in the sequential cases in `linked-opening.test.ts:105–`, which keep a second provider account linked with a later row, so only clause 2 can refuse: D at the database with the F1 text at commit, and D+1 at the route with 409 `before_feed`.

**No concurrent clause-2 case is needed.** The hang is the reason. A `provider_account` UPDATE takes the entity's write-sequence lock, which the opening's transaction holds from its first insert until it ends (POLY-110). An unlink therefore cannot land inside a running opening; it lands before the opening's first insert or after it ends. Before is the sequential case. After it, the opening has already been checked. An unlink committed before the race starts is the sequential case again, so it adds nothing.

## 9. Guard-off uses and the POLY-211 pins at `b8e7a15e`

| Use | Why no marker fits | Ruling |
|---|---|---|
| `tests/db/custodial-service.test.ts:267, :322` (`withLineGuardOff`) | balances on securities sub-accounts, which no marker admits (L3; lots are POLY-67) | **accepted** under §7. Per-file `ledgerFixture`, `expectGuardsArmed` in `afterAll` (`:32`), each case on its own scratch entity. |
| `tests/db/ledger-chain-text.test.ts:123` | random FX lines, outside L2 under every marker | **accepted** under §7 (`ledgerFixture`, `:71–72`). |
| `tests/db/posting-gates-db.test.ts:170` | proves the older draft-side guard (`links drafts but is not marked imported`) still answers behind the hand guards, for `manual` and `adjustment` | **accepted** under §7. Each call is refused, so nothing commits. Per-file `cloneMigrated` (`:15`), pinned in `afterAll` (`:16`). |
| `apps/web/tests/e2e/custodial-fixtures.ts:63` (`HAND_GUARDS_OFF`) | securities and alternative sub-accounts | **accepted**, one condition below |
| `apps/web/tests/e2e/export-fixtures.ts:33` (`HAND_GUARDS_OFF`) | three `opening` entries on one locked account | **accepted**, one condition below |

**The e2e seeds.** Both run in `serve.ts` on its own `cloneMigrated()` database (`:38`), at `:227–272`. That is before the sign-in service and `vite preview` are spawned (`:285–`), so no server or worker exists while the guards are off. Each re-arms them in `finally`. **Condition:** the guard-off seeds stay before the first `spawn` in `serve.ts`. A seed that runs once a server is up must use a marker the guards admit, or it is refused.

**The worker path is not stricter here.** No `import` entry can place a balance on a securities or alternative sub-account: `check_import_entry`'s locked leg is the cash sub-account or the card's liability. For the export seed it would change only the shape of the test data, and the guards are off for no longer and on no shared database. Not required.

**`tests/db/manual-entry-guards.test.ts`:**
- **Q1 → refused, accepted.** The pin now asserts R-46's closure at the insert with the constraint's own text.
- **F6 "unmarked replacement of manual": dropping it is accepted.** A non-reversal with no marker is refused by `journal_entry_marked` before S1 is reached, and `journal-entry-marked.test.ts` pins that.
- **F6 "manual replacement of unmarked": dropping it leaves a rule unguarded. Restore it.** Unmarked originals still exist on any ledger restored from before 0054: the CHECK is NOT VALID, and ruling §2 says such rows "cannot be replaced" because S1 forbids a hand marker on a non-hand original. Without this case, a build whose S1 compared markers only when the *original* is a hand marker would pass. Required form:
  1. Plant the legacy original the way a restore does. In this file's own database, as superuser, drop `journal_entry_marked`, insert the unmarked entry and its lines, and add the constraint back exactly, `NOT VALID`.
  2. Then, as `poly_app`, write its reversal and a `manual` replacement → 23514 `T.S1(id)` at commit. The same for an `adjustment` replacement.
  3. Assert `pg_get_constraintdef` and `convalidated = false` after the plant, in the same test.
- **New hand-marker pairs: add them.** S1 has no case with `'adjustment'` anywhere in `tests/db`. Add `adjustment` replacement of `manual` and `manual` replacement of `adjustment` (each 23514 `T.S1`), plus `adjustment` replacement of `adjustment` on the same custodial account, which commits (R15).

## 10. The golden-vector clone drops `journal_entry_marked` (`tests/db/ledger-chain-text.test.ts:35` @ `58eff733`)

**Accepted, option (a). Do not regenerate the vectors.**
- **Why the vectors must stay.** They are the chain's encoding spec (`packages/ledger/chain/ENCODING.md`, shared with `packages/ledger/src/chain-vectors.test.ts`). Their free-text `source_ref` values prove that field 11 hashes any text exactly. That still matters after 0054: restored ledgers keep their older unmarked and free-text rows (the CHECK is NOT VALID), and DR12 must verify them. Regenerating with only the four markers would lose that coverage and change a spec fixture to get a test past a guard.
- **Why it is contained.** The describe already writes rows as a restore would. It is in replica mode with the stamp, open-entry and chain-guard triggers off, and the memo CHECK is dropped. It runs on its own `cloneMigrated()` database that no other describe or file uses, and it asserts chain hashes only, never a guard.
- **Conditions.**
  1. The drop stays in that `beforeAll`, on that clone only.
  2. No test in that describe asserts a refusal.
  3. The CHECK's own coverage stays in `journal-entry-marked.test.ts`, where it is never dropped.

**Noted:** the adjustment S1 cells of §9 are red until the 3200 seed lands (build part 2). That is expected and not a fault.

## 11. `adjustment-shape.test.ts:32–34` @ `ea23ec77`: `ledger_account_45_lifecycle` off to plant an inactive locked account

**Accepted on two conditions.** No product path makes a locked account inactive: `0052`'s L1 refuses it for every custodial or system account. So the "inactive locked account is refused" branch of L5 and A1 is defence in depth, and it can only be reached through a plant. The plant runs on this file's own `cloneMigrated()` database. It touches only the lifecycle trigger, never a journal guard, and it re-arms with `ENABLE ALWAYS`.

1. **One transaction.** Wrap the three statements in `BEGIN; … COMMIT;` within the same `must` call. As written they run one by one, so an UPDATE that fails stops the list with the trigger left disabled for the rest of the file. Inside a transaction, a failure rolls back the DISABLE too, because DDL is transactional in Postgres.
2. **Pin re-arming.** Add an `afterAll` that asserts `tgenabled = 'A'` for `ledger_account_45_lifecycle` on this clone, before `disconnect`.

The test's comment should say the branch is unreachable through the product (defence in depth), so that a later reader does not take it for a product path.

## 12. Re-parenting system accounts (SC5's "cannot be re-parented"), re-ruled

**My first §12 was wrong.** It read `poly_app`'s grant at `0034:20` and missed the later revoke. The facts, checked at `fbb2ffeb`:
- `0050_chart_rules.sql:138` revokes it: `REVOKE UPDATE (parent_id) ON public.ledger_account FROM poly_app` (S8: "no login role moves an account to another parent").
- No later migration grants it back. The only UPDATE grants `poly_app` holds on `ledger_account` are `(name)` (`0034:20`, less `parent_id`) and `(inactive_at)` (`0052:9`).
- No definer role holds UPDATE on `ledger_account` at all: `poly_journal` has SELECT, INSERT and DELETE only.
- qa's manager attempt gets 42501 at the grant, before any trigger runs.

**So SC5's cell held all along, through the grant.** No manager, by SQL or by any route, can re-parent any account: not a system account, not a root, not a hand-added one. Only the database owner or a superuser can, which is outside this threat model (host and migration access). The gains I listed (hiding through a cycle, mislabelling, no audit row) cannot be reached by any login role. **Nothing is left for the Principal to accept. The deferral question I raised is withdrawn.**

**The lock in 0054 (Addendum 2, built at `d8c8dcde`) stays, as defence in depth. It is no longer a required control.** It costs three lines. It holds the seeded tree's shape if a future migration or a definer gets a parent-changing path: POLY-212 will add one for hand-added accounts, and this lock then keeps system accounts and roots fixed whatever that path allows. Because it is ENABLE ALWAYS, it also catches an owner-run migration that moves one by mistake. SC6's diff against `0050` still applies to it in the build review. Its tests stay: the superuser replica-mode case and the no-op case exercise the trigger itself. The `poly_app` cases now assert 42501 at the grant, not the trigger text.

**The test that matters for SC5** is the grant: pgTAP `11_poly_app_grants.sql` lists `poly_app`'s UPDATE columns on `ledger_account` exactly (`name`, `inactive_at`), so that a re-grant of `parent_id` fails it.

**SC5 reads:** 3200 cannot be made inactive (L1, `0052:371`), cannot take a child (R5's key list, §3.4), and cannot be re-parented: no login role holds `UPDATE (parent_id)` (`0050:138`), and the 0054 lock holds system accounts and roots against owner paths.
- **Addendum 2 as aligned (`ruling.md` @ `5dfde0d9`) matches this re-ruling:** it is defence in depth, it cites `0050:138`, the `poly_app` case asserts 42501 at the grant, and the trigger cases run as superuser. The same commit's `duplicateCandidates` amount note (`raw_transaction.amount` with the bank's sign) discloses nothing new, because a manager already reads that row. Pass.

## 13. `adjustment-shape.test.ts:36–43` @ `3f3c61ae`: the contra plant (ruling §10.2)

**Accepted, with one change: drop the DISABLE/ENABLE of `ledger_account_30_shape`.**
- **The disable does nothing.** `ledger_account_30_shape` is `BEFORE INSERT` only (`0050:284`), and the side check at `0052:81` runs only at insert. A superuser `UPDATE … SET normal_side = 'credit'` passes with the trigger armed. Switching a guard off and on for no effect makes the file claim an exemption it does not use. The comment's "0052 forces normal_side from class on every insert, so the plant switches off …" also reads as if the update needed it.
- **What the plant is.** A superuser write to a column that no login role can update: `poly_app` holds `UPDATE (name)` and `(inactive_at)` on `ledger_account` only (`0034:20` less `0050:138`, and `0052:9`). It runs on this file's own `cloneMigrated()` database and models the contra account that POLY-215 will allow. That is a fixture, not a guard exemption. Keep it in one transaction. The comment says it is a superuser write that no login role can make.
- **The `afterAll` pin** may keep `30_shape` in its list; it costs nothing. It must keep `45_lifecycle` (§11).
- **No finding behind it.** `normal_side` has no update-time guard, and none is needed while no login role holds UPDATE on it. POLY-215 must add one when it grants that column.

## 14. SC12's forward race (an opening commits first, then an import is refused) @ `a94bf28a`

**Drop the two-connection forward race. Replace it with one test that pins why the race cannot happen.**

**Why it cannot be built.** For the import to be refused, a raw row dated on or before the opening must exist when the opening commits.
- If the row was committed before the opening's F1 read, F1 refuses the opening, because it counts rows of any status.
- So the row would have to be written while the opening's transaction is open. But every `raw_transaction` insert bumps `app.entity_write_seq` for its entity, taking `FOR UPDATE` on that entity's row (`0044:53`, trigger `raw_transaction_95_write_seq_ins`). The opening's transaction holds that row lock from its first insert until it ends.
- So the worker's insert waits for the opening to commit. Posting that row is then a later transaction that sees the committed opening, which is the sequential R8 case.

The window qa names, between F1 and COMMIT, does not exist for a raw row. The same lock serializes it, as for the unlink in §8.

**What replaces it (required).** One test in `import-opening.test.ts`:
1. Connection A, a manager, inserts an `opening` entry and its lines on a locked account and stays open.
2. Connection B, a superuser who sets the worker's job context or runs as `poly_worker` as the ingest does, sets `lock_timeout = '500ms'` and inserts a `raw_transaction` row for that entity, dated before A's opening. It gets **55P03** (`lock_not_available`).
3. A commits. B retries and succeeds. Posting that row is then refused with the R8 text.

Step 2 is the assertion the race rested on. If a later change moves `raw_transaction` off the entity write-sequence lock, step 2 goes red, and the forward race becomes real and needs its own test.

With that test and the sequential R8 cases at `a94bf28a`, SC12 is met.
- **B as superuser (`import-opening.test.ts` @ `16a2e237`) is accepted.** The lock is taken by `app.bump_write_seq()`, a `SECURITY DEFINER` trigger (`0044:47–48`) on `raw_transaction_95_write_seq_ins`, ENABLE ALWAYS (`0044:106`). It fires the same for every inserting role, replica mode included, so a worker connection would prove nothing more. The pin stands as long as B's insert really reaches the table: if a later change refuses a superuser insert before the trigger, B gets a different error code, and the test fails rather than passing.

## 15. F2: no adjustment before the feed (`architect-points.md` §5 @ `b3aca92e`, the Principal's pick)

F2 closes a real gap: itemised pre-feed history through the adjustment door, which a later backfill would double-count. It needs four conditions and no new race test.

**The cases the lead named:**
- **Unlink.** With no linked provider account left, no raw row is found, so F2 refuses. That fails closed.
- **Relink to a later feed.** It raises the floor, which is the safe direction.
- **Relink to a provider account with older rows.** It lowers the floor, and adjustments can then be dated earlier. This is a manager action on the map route, audited by `provider_account_50_audit`. The adjustments it admits are chained, attributed, and counted on the card. A computed floor can move this way; a stored floor that cannot is POLY-220's `feed_start`. **Accepted for this loop**, because the reach is one manager's own books, visible in two places, and no login role can do more than post adjustments it could already post inside the window.
- **The race with a raw-row insert, or with an unlink.** It is serialized. The adjustment's `journal_entry` insert takes the entity's write-sequence row lock (`journal_entry_95_write_seq_ins`, `0044:79`) and holds it until commit. A `raw_transaction` insert (`0044:106`) and a `provider_account` UPDATE (§8) both wait on that lock. So F2's commit-time read sees exactly the rows and links committed before the adjustment's first insert, and §14's lock pin already proves the wait. **No new race test.**
- **An early fire.** `SET CONSTRAINTS journal_entry_45_manual IMMEDIATE` before both lines are in makes A1 refuse, because it requires exactly two lines. F2 can therefore never run on a partial entry.

**Conditions:**
1. **One feed-start read.** F1 and F2 compute feed start with the same SQL: min `posted_date` over raw rows of **any status**, on provider accounts whose custodial is line A's custodial, read under `poly_journal`'s `USING (true)` policy. Use either one shared helper or identical text. The `prosrc` pin asserts it in both branches, so they cannot drift apart. **Test:** a feed start set only by an **unposted** row binds the adjustment.
2. **Correction is bound too.** `correctManualEntry` with kind `adjustment`: the replacement is checked by F2 in the database and at step 5. **Test:** correct an in-window adjustment to a date before feed start → 409 `before_feed` at the route, and 23514 with the F2 text from raw SQL.
3. **Fail closed.** No raw row gives a refusal, never a pass: the code must not read a NULL minimum as "no bound". **Test:** a locked account with its only provider account unlinked → refused with the F2 text.
4. **SC6 holds.** The 0054 `check_manual_entry` diff against 0053 may now also add F2 in the adjustment branch. Nothing else changes in that branch. The backend's changed lines are diffed in the build review.

**Product note, not security (for the architect):** an adjustment that later falls before feed start, after an unlink, is not re-checked. It stays valid, but correcting it is refused until the account is linked again, because the replacement must pass F2. The custodial account that never had a feed, and so cannot have its balance set by hand at all, is POLY-220's to solve.

**On the re-issued ruling:** I pass it if it carries F2 as in `architect-points.md` §5 with conditions 1–4 above and changes nothing else. I review it at its sha when the architect sends it.
- **F2 as built (`2553574f`), against conditions 1–4: met.** Read from the diff; no database run yet (backend's run is pending).
  1. **One read.** The database's F2 feed-start SELECT (0054 l.440–442) is the same text as F1's (l.466–468). In the ledger, `feedStartOf()` is shared by `checkFeed` (the opening) and `writeAdjustment`. It reads any status. The `prosrc` pin must carry both copies (qa).
  2. **Correction is bound.** The correction (`manual.ts:359`) and the new adjustment (`:380`) both go through `writeAdjustment`. The database check binds any `adjustment`-marked replacement.
  3. **Fail closed.** `v_feed IS NULL` refuses. A NULL `v_cust` (no locked line) gives a NULL `v_feed`, so it refuses as well, never passes. The ledger answers `no_imports` on a NULL feed.
  4. **Diff scope.** The diff adds 10 lines in the adjustment branch only, after A1's count, before its `RETURN NULL`. It reuses `v_cust` and `v_feed` there, and that branch returns before F1's use of them, so the two do not interfere.
  - **Nit, not blocking:** the internal messages in `manual.ts` read backwards ("an adjustment is dated on or after the feed starts", and the opening's "dated before the feed starts"). They are not shown to users (the code and `feedStart` are). Fix them when next touching the file.

## 16. The re-issued ruling (`ruling.md` @ `41051d82`)

**Pass.** Each of these is checked in the text:
- the never-NULL CHECK, exactly SC1's (l.32);
- the revokes and policy drops, with R-46 closing (l.38);
- F1 with SC2's clause (R8, l.20);
- F2 with §15's conditions 1–4 (R9, l.64, correction at l.97, unlinked refused at l.197);
- the parent lock, as defence in depth citing `0050:138` (l.72–74);
- `check_import_opening` as a definer with no EXECUTE (l.67);
- the duplicates GET under RLS, one 404, its query string in no log, and the per-field-commit cadence (l.24, l.113);
- no step-up (R15);
- five replaced functions with their diff rule (l.77).

**The header names my §4, §9, §12 and §15. The rulings in §7, §10, §11, §13 and §14 bind as well.** They govern the test exemptions (`withLineGuardOff`, the golden-vector drop, the two `adjustment-shape` plants) and the SC12 lock pin. They live in this file, and the build review checks them from here.
- **At `e435c9c9`: the pass stands.** The diff from `41051d82` makes two changes. R16 gains my §15 product note: a posted adjustment is never re-checked, and its correction is refused until the account is linked again. The F2 line names the `prosrc` pin for the shared read (§15.1). Neither changes a rule.
- **At `11a0ecc0`: the pass stands.** The diff from `e435c9c9` adds the A2 route answer.
  - A single post answers 409 `{code: 'before_opening'}`, writing nothing. In Post selected, that row is reported `needs_review` (G3), and the other rows go on through the existing per-row path.
  - The body is `{code}` alone. The manager already reads the same fact as `beforeOpening` on the For review row, so nothing new is disclosed.
  - `refusalOf` maps only the exact R8 text, and any other 23514 keeps its current answer. That is the existing posting-gate pattern, and the §8 route cases pin it.
  - No rule changes.
