---
id: POLY-189
title: Ledger follow-ups 1
status: done
milestone: POLY-M2c
parent: null
blocked_by: []
assignee: null
labels: [ledger, db, security]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/258
created: 2026-12-04
updated: 2026-12-17
---

Follow-ups from the POLY-107 loop (ledger core), none blocking at merge. Sources: `process/cairn/reviews/POLY-107/security-review.md` and `arch-ruling.md` §8.

## Acceptance criteria

- [x] U2: the database does not force a replacement entry to carry a matching reversal; decide whether to enforce it in a trigger, and build or record the decision. — built since (0054, 0055, 0057); confirmed as POLY-190 C14
- [x] U5: a lint that keeps journal SQL inside `packages/ledger`, so posting order is not left to raw SQL elsewhere. — done in POLY-108 (`poly/journal-sql-in-ledger`)
- [x] U5: an idle-in-transaction timeout (and a lock timeout) for `poly_app`, so an abandoned transaction cannot hold a journal counter lock. — moved to POLY-190 C6
- [x] ARCH line 348 describes `poly_govern` through a session setting that the settings pin does not allow; align the text with the build. — moved to the POLY-190 ruling
- [x] `packages/ledger/src/index.test.ts` is a stub; give the package entry a real test or remove the stub (architect F4). — done in POLY-108
- [x] The reversal's description text ("Reversal of <uuid>") goes to ux-designer for wording (architect F5). — done in POLY-211 ("Reversal of JE-…")
- [x] seceng's requirements for POLY-114 are carried onto that issue: the tombstone is one-way, it is set before the first delete, and the purge tests re-run through the purge function. — carried onto POLY-114, 2026-12-17

## Comments

### @team-lead — 2026-12-04

From POLY-108 (2026-12-04): the journal-SQL lint and the package entry test were built there and are ticked above. One item added from that loop's inventory (O11): `journal_line.currency` is not tied to its account's currency; nothing refuses a line in a currency other than the account's. To be ruled here.

### @team-lead — 2026-12-07

Follow-ups from POLY-109 (merged via PR #202), to batch here:
1. seceng N1: the app.sign_in_record and app.tx_identity guards are not ENABLE ALWAYS.
2. Show the chain-break notice in the app; design-first (ux-designer styles it before the build).
3. F1: an entity tombstoned while the verifier runs can read as a break (false SEV1).
4. @poly/mail has no importer confinement.
5. The verifier's `downgrade` branch is untested until alg_version 2. The loop that adds version 2 changes verify-v1.sql:89 to the set of known versions, tests 1,2,1 giving downgrade at 3 and a clean 1 to 2 chain giving ok, and shows the test red with :91 removed (seceng-build-review.md @ 6a2f615a).
6. The backup tests inject an unreadable L4 by matching the query text `from pg_trigger`; tag each restore-lib query (`/* L4 */`) and match the tag.
7. Status line "N entities verified, none checked yet" contradicts itself when no entity has been checked; reword.
8. CI: the db job read 10.6, 12.1 and 12.9 min against a 15 min cap on 2026-12-07; shard or raise before the next db-heavy loop.
9. CI: test_print_pdf_cleanup failed once in run 47799009252 ("timeout waiting for DevTools endpoint", 20 s); a second occurrence makes it a class.
10. The staging runbook's Docker dry-run needs sudo on the simulated install (INFRA §8, if the step is written there).
11. The pushed stale-verifier alert is with POLY-103 (SECURITY R-44).

### @team-lead — 2026-12-08

From POLY-110 (seceng O1): an off-box verifier. A script the owner runs on their own machine, with no database, that takes two export files and confirms the later file's entries 1 to n recompute the earlier file's chain head, from the public spec (`packages/ledger/chain/ENCODING.md`, `fields-v1.json`, `vectors.json`). Without it the check POLY-110 makes possible needs a programmer, and SECURITY R-1 is reduced only for an owner who can run the spec by hand. The in-app re-check is no evidence against the operator, who runs the box.

### @team-lead — 2026-12-08

From POLY-110 (seceng's optional idea, 2026-12-09), with the off-box verifier tool already noted here: the export page computes no hash, so it cannot tell the owner that a chosen file is the one a receipt describes. Hashing the file in the browser and comparing it with the receipt's SHA-256 would do that. Not built in POLY-110, where the re-check sends only the file's first line.

### @team-lead — 2026-12-09

From POLY-110 (merged 2026-12-09, PR #206), four export follow-ups. (1) Measure the peak memory of one cap-size (64 MiB) export in the real web image under staging's 384m limit, one 500-row FETCH batch included (seceng BR-1, BR-5; qa measured +119 MiB for a 54.9 MiB file on the Mac only); if under 64 MiB is left, lower the byte cap or raise the container limit. The harness has no step that runs the built image under a memory limit. (2) A connection wait before the export's callback runs is outside the 120 s timer, so the one export slot stays taken and later exports get 429 until it clears (seceng's BR-1 closing review; fails closed). (3) BR-2: widen the exporter-name strip in the owners' mail (\p{Cc}, U+2028/9, U+061C). (4) BR-3: a matrix definer deny cell should need an error, not zero rows. Also unmeasured (architect M2): a deadlock between two transactions writing two entities in opposite order; no such writer exists today.

### @team-lead — 2026-12-09

Pointer (2026-12-09 temp sweep): the POLY-110 measurement harness this issue's first follow-up repeats is experiment code, kept untracked in the main checkout at `temp/poly-110-measure/` (`measure.tmp.test.ts.txt`, `measure.txt`, `measure-run.txt`), held until this issue is built.

### @team-lead — 2026-12-09

From POLY-200's measurement (2026-12-09, `process/cairn/reviews/POLY-200/hot-path.md`): the 200-line journal post under the MFA lock sits at the 1.25 limit (1.245 to 1.270, no headroom). Candidate for this loop, on the Principal's word at its start: the per-row journal policies that call `app.has_role` take the once-per-statement form `audit_event_select` uses (`app.role_entities`), measured before and after with the same harness (`temp/poly-166-handoffs/qa-166/poly-166-bench/` in the main checkout; three arms).

### @team-lead — 2026-12-09

From seceng's POLY-194 build review (2026-12-09, `process/cairn/reviews/POLY-194/security-review.md` A1; the architect's review, advisory 7, says the same). Project-wide and older than POLY-194: `infra/postgres/gate-check.sql`'s `trig` list accepts only `tgenabled = 'O'`, so no deploy-gate step looks at any ENABLE ALWAYS trigger. A dropped one fails the catalog tests and drill DR9, but a live `DISABLE TRIGGER` on an ALWAYS guard shows only at the next drill. Candidate for this loop: a gate-check step asserting `tgenabled = 'A'` for every entry of the drill's `LEDGER_TRIGGERS`, read from one shared list.

### @team-lead — 2026-12-10

From POLY-65: the suggestion order (rule, then bank category, then none) is decided in two places, suggestAccount in packages/posting/src/rules.ts and the proposal chain in packages/posting/src/list.ts. qa's fault had to swap both before tests/db/posting-list.test.ts went red. One of them should own the order.

### @team-lead — 2026-12-10

From POLY-210 (ruling §6.5, 2026-12-10): the custodial account type's label became "Crypto exchange" (the Principal: a self-held wallet is not custodial), but the stored key stays `crypto_wallet`. Rename the key: the CHECK on `custodial_account.account_type`, `ACCOUNT_TYPES`, posting's `AccountType`, and the OpenAPI enum. Also: an existing sub-account still named "<institution> crypto wallet" keeps that name and gets no mask when a sibling exchange is added later.

From POLY-210 (design hand-off Q4): no screen lists or deletes rules, so an account a rule points at can never be removed, only made inactive. A rules management screen is needed.

### @team-lead — 2026-12-10

From POLY-210 (seceng, 2026-12-10): fault injection found two row-level-security policies whose weakening no test turned red, because a trigger refuses first (`ledger_account_journal_delete`, and `ledger_account_insert` from 0034). POLY-210 adds one exact `pg_policies` pin over every policy on `ledger_account` and the three journal tables. Extend the same whole-table pin to every table under row-level security in `public`, each shown red on a weakened policy.

### @team-lead — 2026-12-10

From POLY-210 (seceng, 2026-12-10, optional hardening): `suggestAccount` (`packages/posting/src/rules.ts`) takes the first bank-category map that matches and only then checks that its account takes postings. No foreign map can be loaded today (`categoryMapsOf` filters on the entity, with row-level security underneath), but if one ever were, it would hide the entity's own mapping. Filter on the postable set inside the find, in both places that decide the order (`rules.ts` and `list.ts`), with a unit test.

### @team-lead — 2026-12-10

From POLY-210 (seceng's build review, 2026-12-10): migration 0052 replaced `app.refuse_journal_row` and its first draft dropped 0042's chain-head rules; only behaviour tests caught it. Add a catalog pin that each guard function's source (`pg_proc.prosrc`) still carries every ruled refusal message, so a later `CREATE OR REPLACE` cannot drop a branch unseen. Cover at least `refuse_journal_row`, `refuse_journal_statement`, `ledger_account_shape`, `journal_line_postable` and `check_import_entry`.

### @team-lead — 2026-12-12

From POLY-211 (2026-12-12): ruling Q5, a request key so a retried post never posts twice, with a Void action, is filed here (lead's recommendation; the Principal has not ruled). The Q1 database form moved to the "Hand entries on linked accounts" issue.

### @team-lead — 2026-12-13

From POLY-216: (1) the provider-reported balance is not stored, so Adjust balance cannot show the difference it is closing; storing it is a follow-up. (2) At phone width the Posted row truncates the account name "Reconciliation adjustments". (3) Open with the Principal: whether correcting an adjustment should make the manager retype the reason.

### @team-lead — 2026-12-15

From POLY-218's inventory, both on guarded ledger paths and so not for a Light loop: C11, the Posted read's two extra queries (entryTrails, bankLinesOf) — ruled "watch in the suite-time delta, no threshold"; C15, fold the two amount parsers (import-ungroup.ts units() and pair.ts unitsOf()).

### @team-lead — 2026-12-15

Follow-up from POLY-209 (seceng, seceng-209-read.md @ f0ba2d53): an account name may hold a zero-width space. The name rule refuses the characters that reorder text (T-109) but lets U+200B through, so a lookalike name passes the sibling-name unique index. Accepted for POLY-209: only a manager or owner of the entity can write it, and it reaches no other entity.
To do: refuse U+200B, U+2060, U+FEFF, U+00AD and U+180E in the route rule and in the CHECK (added NOT VALID, after counting stored rows), keep ZWNJ and ZWJ, and widen `TEXT_CONTROLS` to match.

### @team-lead — 2026-12-15

From POLY-209 (architect, ruling Addendum 8 @ 8f57e8b3): an active account can sit under an inactive one. Mark the child inactive, then the parent, then reactivate the child: the lifecycle rule L4 (POLY-210) reactivates with no condition on the parent. POLY-209's chart copy skips such an account with its parent. To decide here: refuse the reactivation while the parent is inactive, or reactivate the parent with it; and what the chart shows for rows already in that state.

### @team-lead — 2026-12-15

From POLY-209's CI run 49716897884 (backend-lead's reading): a race in ungroup, from POLY-222, not from POLY-209. `ungroupImportEntry` (packages/ledger/src/import-ungroup.ts) reads `reversed` at step 3 and the drafts at step 4 in separate READ COMMITTED statements. When the other caller commits between them, the loser gets 422 `ungroup_groups` ("the groups don't split this entry") where 409 `already_corrected` is right. Nothing is written and no data is wrong; only the refusal is.
It shows as a rare red of tests/db/ungroup-routes.test.ts:100 ([201, 422] for [201, 409]).
Smallest fix: before throwing `ungroup_groups` or `ungroup_unmatched`, read again whether a reversal of the entry exists, and if so throw `already_corrected`. Wider: take the lock that serializes the two calls before step 3, as import-correct does.

### @team-lead — 2026-12-16

From POLY-206 (qa-measure.md): the chart read misses the 150 ms guard on a ledger of 100,000 lines. `chartTree` took 149 ms at p50 and 154 ms at its slowest, read as a manager; a viewer's read was not measured. Two manager-only checks that predate POLY-206 take 66.6 and 50.5 ms, each a full pass over `journal_line`; the balances take 47 ms. An index would not help, since every one reads every line.
To do: have the two checks share the balances' one pass, then re-measure on the same bench. Not urgent: no ledger is near that size.

### @team-lead — 2026-12-16

From POLY-225's architecture verdict: search signs hand-entry amounts with one linkedLegs read per entity on the page (packages/ledger/src/search.ts, decorate). Bounded by a page of at most 50 rows; one statement over the bound entity list would make it constant.

### @team-lead — 2026-12-16

Split by the Principal's approval of the cut list, 2026-12-17 ("approve, file the later items and start loop 1"). Every open item now has one home, and this issue closes with POLY-190.

- **POLY-190 (loop 1, Full):** transaction timeouts, imported lines' currency, zero-width characters, reactivation under an inactive parent, the gate-check and ALWAYS guards, the policy and guard-source pins, the verifier's false break, the status line, the mail importers, the query tags.
- **POLY-244 (loop 2, Standard):** the chart read's shared pass and the ungroup race, with POLY-238's follow-ups.
- **Own issues:** POLY-246 (double-post guard and Void), POLY-247 (chain-break notice), POLY-248 (export memory), POLY-249 (bank-reported balance), POLY-250 (export checker). The rules screen is POLY-197.
- **POLY-245 (tidy-ups):** the rest. **POLY-187:** the CI items.
- **Met since they were filed:** U2, the reversal wording, the db job's split (POLY-214), the `downgrade` tests (chain version 2, POLY-223). Dropped: the Posted read's two extra queries, ruled "watch" in POLY-218.

### @team-lead — 2026-12-17

Closed with POLY-190 (https://github.com/richmosko/polycarpic/pull/258); the other items moved to POLY-244 to POLY-250 and POLY-187.
