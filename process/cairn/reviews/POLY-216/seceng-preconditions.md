# POLY-216 security preconditions (seceng)

What the architect's ruling must answer before I can write conditions against it and pass it. Read at `fc523fc6`: the issue, SECURITY C-96, R-46 and the §4.2.1 row "Post, Split, Group, + New journal entry, Correct entry", migration 0053, `tests/db/manual-entry-guards.test.ts`, `tests/layers/poly-211-unmarked-writers.test.ts`, `process/cairn/reviews/POLY-211/` and DECISIONS of 2026-12-12. Each item is a question; an answer is a rule plus the test that shows it red on the fault. An item answered "(unmeasured)" cannot gate the build.

## P1. A hand adjustment must not hide a real discrepancy or a missing import

1. **The account.** Name the reconciliation-adjustments account: number, class, `system_key`, one per entity or per linked account, created by migration (backfill for existing entities) or on first use. If a backfill: the role it reads as under FORCE RLS and a postcondition that every entity has exactly one.
2. **The shape.** Exactly two lines, one on the linked account and one on the adjustments account? Or free lines with at least one on the adjustments account? Can an adjustment touch two linked accounts at once (that is a transfer, and belongs to resolve transfer)? The database rule, per line (the `_13` pattern, so an early `SET CONSTRAINTS` fire cannot let a later line past it) and at commit.
3. **The marker.** A new `source_ref` value (`adjustment`?), set only in `@poly/ledger`, never from the request. Is it a hand marker for S1 (replacement keeps the marker), L0 (no reversal carries it) and the per-line currency rule? Is an adjustment correctable, and by what?
4. **The reason.** Is a reason required, its limits (C-96's 1–500 NFC code points, no control or bidi), and where it is stored: in the chained row (part of the hash) or beside it? A reason outside the chain can be lost in a restore without DR12 noticing.
5. **Visibility.** Where an adjustment shows apart from imports: Posted's marker, the account register, and the balance it plugs. Is the running total of adjustments per linked account shown anywhere, so a steady drift (a feed that stopped importing) is seen instead of absorbed? If no total is shown, say so; I will weigh it as an open risk.
6. **Against the feed.** Is an adjustment refused, warned or allowed when the account has unposted drafts or a feed that has not synced since a date? A plug written while imports are pending hides exactly the missing import the Principal's case 1 is about.
7. **Dating.** D1 (no later than UTC today + 1) still applies? Back-dated adjustments into a period the feed covers: allowed? (No period lock exists until POLY-217.)

## P2. Opening balance on a linked account

1. "Dated before its feed starts": the date the rule compares to (first imported posting date, the provider account's history start, or a stored field), read by the definer under which grant, and what happens when the feed later imports a transaction dated on or before the opening (refused, posted, flagged?). A later backfill of older history must not double-count against the opening.
2. O2 (one live opening per account) holds unchanged for linked accounts? The O1 shape (two lines, one on 3100) unchanged?
3. 0053's M1 and O1 exclude custodial accounts. Which branch of `check_manual_line` / `check_manual_entry` changes, written as `CREATE OR REPLACE`: the diff of each replaced function against its latest prior body (0053) goes in the ruling, and every refusal it keeps is listed.

## P3. Resolve transfer

1. What "stuck" and "mispaired" are, in data: the rows the action reads and writes (Cash in Transit lines, a pairing table?). What the action posts, the marker it carries, and the exact lines it may write.
2. Cash in Transit stays closed to `manual` lines (M1 unchanged). The database rule that admits a resolve-transfer line on Cash in Transit and nothing else: which marker, which line shape, enforced per line and at commit. A resolve that can post an arbitrary amount to Cash in Transit is a free hand line under another name.
3. The amount: copied from the stuck transfer by the server, or typed? If typed, what bounds it.
4. The reason: required, as P1.4.
5. Concurrency: two managers resolving one transfer, and a resolve racing the import that would have paired it. Which lock serializes them; what the loser gets.
6. Is a resolve undoable, and how (reversal only, C-21)?

## P4. Who may act (§4.2.1)

For each action — post an adjustment, set an opening balance on a linked account, resolve a transfer, and any correction of these — the matrix cells (viewer, manager/owner, non-member, locked seat), the route, the step-up column, and the route's row in `permission-matrix.json`. My default is C-96's: manager, no step-up, viewer 403, every other caller one identical 404. Any action that changes a linked account's ledger balance against the bank is a reason to argue for step-up; if the ruling says none, give the reason in one line so I can agree or not.

## P5. The possible-duplicate warning

1. Advisory or a control? My reading: advisory — a manager who confirms past it posts, and nothing in the database refuses a duplicate. If so, it is a UX aid, not a control, and SECURITY will say so; no condition will rely on it.
2. What it compares (amount, date window, account), where it runs (server read under RLS, never a definer), and what it discloses: only rows the caller already reads on Posted.
3. If it is a control (the server refuses until confirmed), the confirm token: per request, bound to the entry's content, not replayable.

## P6. The database refusal of an unmarked, non-reversal entry

1. **Exact reach.** The rule as written: which `source_ref` values are admitted and under what check each falls. At `fc523fc6` the values in use are `manual`, `opening` (C-96 rules) and `import` (`posting/src/write.ts:168`; `_postable` requires a draft link, `0052:186–193`). Name every other value the new loop adds.
2. **What stays outside it.** `poly_app` holds `INSERT (entity_id, raw_transaction_id, memo)` and `UPDATE (memo, entry_id)` on `draft` (`0040:12–13`). So SQL as `poly_app` with a live session can write an entry marked `import` and link a draft to it. State what an `import`-marked entry may post to after this loop (the linked account and 3100? Cash in Transit? the realized-gain accounts?), and whether that path reaches the accounts R-46 names. If it does, the refusal moves the gap from "no marker" to "the `import` marker"; say so and size it.
3. **Is the draft link strict?** One draft per entry, the draft's raw transaction on the entry's linked account, the entry's amount equal to the raw transaction's? If not, an `import` entry is a free entry with a borrowed draft.
4. **Every existing writer carries a marker.** The list, counted at the ruling sha (files that insert a journal entry or call `postEntry`/`postEntries`/`correctEntry`/`reverseEntry`), split into production writers and test helpers/fixtures, and what each fixture's unmarked opening on a linked account against 3100 becomes (`apps/web/tests/e2e/custodial-fixtures.ts`, `export-fixtures.ts`, `tests/db/helpers/*`, `tests/infra/backup/ledger-seed.ts`). `postEntry`'s marker becomes required in its type?
5. **Trigger form.** Per line (`BEFORE INSERT`, like `_13`) and at commit, `ENABLE ALWAYS`, on `LEDGER_TRIGGERS`, the catalog pin, `gate-check.sql`. Can a test disable it, and under which containment (POLY-211 §7: superuser, explicit BEGIN, ROLLBACK in `finally`, serial group, `afterAll` pin of `tgenabled`)?
6. **Replica mode and restore.** ENABLE ALWAYS fires under `session_replication_role = replica`. Does a restore of a dump that holds unmarked rows insert them through this trigger, and is it refused? State how `restore-lib.sh` loads `journal_entry` and that a restore of today's staging dump passes.
7. **Closes or narrows R-46.** Say which, with the remaining paths named. My recommendation to the lead depends on P6.2: if an `import`-marked entry can still reach a linked account against 3100 or a system account from `poly_app` SQL, R-46 narrows and stays open.

## P7. A ledger that already holds unmarked rows

1. The rule is on INSERT only, so existing unmarked rows stay. Confirm it never re-reads existing entries (an UPDATE is already refused; a re-check over history would refuse nothing but cost time).
2. A **reversal or replacement of an existing unmarked entry**: allowed? The replacement carries which marker? S1 compares markers only when one is a hand marker; an unmarked original replaced by a marked entry, or by an unmarked one (now refused), needs a stated rule, or existing unmarked entries become uncorrectable.
3. Staging and any self-hosted ledger: count the unmarked non-reversal entries at the ruling (a read-only query the lead can run on staging), and say whether any is a linked-account opening against 3100. Is there a migration that marks or annotates them? There must not be one that rewrites them (append-only, chain).
4. Export (0044 fingerprint row 11 carries `source_ref`) and the DR12 chain are unchanged: no backfill touches a chained column.

## P8. The use cases at the edge

1. Bond premium or discount amortisation (case 2): hand entry here or a lot adjustment under POLY-67. If here, which account it posts to; the securities accounts under 1200/1300 stay off the hand predicate unless the ruling says why.
2. Pre-feed history (case 3): a single opening (P2) or many back-dated `manual` entries on the linked account? If the latter, the double-count with a later import is P2.1's question again.

## P9. Carried from POLY-211

The ruling keeps or restates, for every new route: role before entry; one 404 body; the 42501 re-read on the SQLSTATE; savepoint and no number used on a refusal (SC12); strict body, no marker field; 128 KiB cap; rate limit `entry` shared; log keys only `entity_id`, `entry_kind`, `line_count`; synchronous button disable and the no-answer text; reads under RLS, no definer; a viewer sees no actor id. Any new definer: owner, `search_path ''`, EXECUTE revoked, the exact column grants listed.

## P6.2 finding: `poly_app` can write the whole import chain (read at `2d4ad852`)

**Yes, `poly_app` can insert bank rows, with every business column; it cannot alter them.**
- `raw_transaction`: `GRANT INSERT (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, memo, provider_txn_id, dedup_hash)` to `poly_app` (`0038_import_rules.sql:77–78`), plus `(provider_category)` (`0050_chart_rules.sql:140`). The policy is `WITH CHECK (app.has_role(entity_id, 'manager'))` (`0038:81`), with no job or connection binding; the worker's twin binds `job_entity_id()` and `job_connection_id()` (`0038:120–121`). No UPDATE or DELETE grant; `raw_transaction_90_frozen` refuses both (`0038:342–344`).
- The parents are insertable too, each as a manager: `provider_connection` (`0038:54`), `import_batch` (`0038:70`), `provider_account` (`0038:61`), and `provider_account.custodial_account_id` is updatable (`0038:62`), so the forged rows can be pointed at any linked account of the entity.
- `draft` insert and `draft.entry_id` update (`0040:12–13`) complete the chain.
- No product path uses the `raw_transaction` grant: the only inserter is `packages/import/src/ingest.ts`, run by the worker under a job grant; no file in `apps/web/src`, `packages/posting/src` or `packages/ledger/src` inserts into it (grep at `2d4ad852`). The grant is wider than any use.
- `raw_transaction` carries no actor column (`packages/db/src/schema/import.ts:93`); the forged entry's `actor_id` is still stamped (C-23), the forged bank row's author is not.

**What follows for A5 and R-46.** The architect's A5 `CHECK` closes the unmarked path. It does not close SQL as `poly_app`: a manager session can mint a bank row of any amount and date on a linked account, draft it, and post an `import` entry whose lines pass `check_import_entry` because it is checked against a bank row the same session wrote. The offset is limited to import-postable accounts (no 3100, Cash in Transit or realized gains, as the architect states), so the remaining reach is: **a linked account's ledger balance moved by any amount against a tagged category, Suspense or an other asset, under the `import` marker, looking like a feed transaction.** That is R-46's first harm, under a label that hides it better than "no marker" did.

**What the ruling must answer (adds to P6.2/P6.3):**
1. Narrow the grant: revoke `poly_app`'s `INSERT` on `raw_transaction` (and on `raw_transaction_payload`, `import_batch`, `provider_connection`/`provider_account` if no route needs them), keeping only what a route uses, listed with its route. The test: as `poly_app` with a manager session, `INSERT INTO public.raw_transaction …` → 42501. This is my recommended form; it costs whatever fixtures insert bank rows as `poly_app`.
2. Or bind the policy as the worker's is (`connection_id` of a live connection, a batch of a job), and say why that holds against a session that can also insert the connection and the batch (it does not, at `0038:54, 70`).
3. Either way, say whether R-46 then closes. With (1) and A5 both built, I expect to recommend closing it; with A5 alone, R-46 narrows and stays open with the `import` path named.

**On architect-points @ `d176eb7b`:**
- **A2 (P2.1):** refusing an import dated on or before the opening answers P2.1. The deferred check on `import` entries must read the opening under `poly_journal` (`USING (true)`), not under RLS, and the test plants a raw row dated on the opening's date (the boundary), not only before it.
- **A4 (P1.4):** the reason in `description` is chained and exported, which is what P1.4 asked. The reason is then required (1–500 NFC code points, C-96's text rules), and the composed payee cell is never stored.
- **A5 (P6.5, P6.6):** a `CHECK … NOT VALID` answers P6.5 and P6.6 better than a trigger: it fires in replica mode, cannot be disabled by `DISABLE TRIGGER`, and a dump restores. Conditions: the check names `'adjustment'` only if that marker has its own per-line and commit rules (P1.2–P1.3) in the same migration; the catalog pin asserts `convalidated = false` and the exact expression; a restore test loads a dump holding an unmarked row. It does not answer P6.2; the grant above does.
