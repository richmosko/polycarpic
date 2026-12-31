<!-- The reader's table for this store, as written on 2026-12-31. What the lead placed, and what it left, is in review.md. -->
# POLY-284: architect memory, sorted

Source: `.claude/agent-memory/architect/` (28 files, MEMORY.md left out). Read on branch `feature/poly-284-memory-into-skills` at af26cfb67.

Counts: COVERED 14, PLACE 10, PLACE-UNRECORDED 1, ROSTER 3, STALE 0.

Skill paths are short: `architecture` = `.claude/skills/architecture/SKILL.md`, and so on. Record paths are under `process/cairn/reviews/` unless a full path is given.

| file | type | answer | where or target | one-line lesson |
|---|---|---|---|---|
| feedback_addenda_need_lead.md | feedback | ROSTER | n/a | Write no ruling addendum until the lead names it; a builder's direct question goes to the lead first. |
| feedback_answer-key-names-ambiguity.md | feedback | PLACE | `testing`, Gotchas | An expected-answer fixture names every answer the rows allow, as a group where two are equally right. |
| feedback_check-a-state-is-reachable.md | feedback | COVERED | `architecture`:18 | Name the statement that writes a state before designing for it, or call it unreachable. |
| feedback_check-passes-on-null.md | feedback | COVERED | `architecture`:27 (also `risk-review`:77, `ledger.md`:11) | Work every CHECK by hand with each nullable column NULL; NULL row is the first red test. |
| feedback_check-pg-syntax-in-docs.md | feedback | COVERED | `architecture`:28 | Open the PostgreSQL page for a DDL form before building on it. |
| feedback_count-rows-across-every-migration.md | feedback | PLACE-UNRECORDED | `architecture`, Read the database as it is now | Count a seeded table's rows across every migration that inserts into it. |
| feedback_deferred-trigger-blocks-force.md | feedback | COVERED | `architecture`:22 | A write to a table with a deferred constraint trigger blocks a later ALTER (55006); SET CONSTRAINTS IMMEDIATE, then DEFERRED. |
| feedback_every-trigger-under-every-bound.md | feedback | PLACE | `backend`, Gotchas | Every reason a job runs meets every bound; a run whose failure leaves no record is still counted. |
| feedback_gin-unusable-under-rls.md | feedback | COVERED | `architecture`:29 | Under forced RLS only a leakproof operator reaches an index; EXPLAIN as `poly_app`. |
| feedback_grep-a-sibling-definer.md | feedback | COVERED | `architecture`:33 (also `testing`:52) | Find a new definer's pins by grepping for an existing object of the same shape. |
| feedback_keyword-exemption-needs-shape.md | feedback | PLACE | `backend`, Gotchas | A scanner exemption keyed on a keyword requires the tokens that follow it. |
| feedback_ledger-triggers-version-the-drill-list.md | feedback | COVERED | `architecture`:35 (also `testing`:55) | A new ledger guard trigger is tagged in the drill's list with the migration count it arrives at. |
| feedback_lexer-bounds-need-edge-rows.md | feedback | PLACE | `testing`, Gotchas | Every fixed number in parsing code gets rows one under, at and one over it. |
| feedback_measure-edge-claims-before-ruling.md | feedback | PLACE | `architecture`, A constraint, a trigger form, an index | Measure a built-in's boundary case before building on it. |
| feedback_null-means-default-breaks-when-map-moves.md | feedback | COVERED | `architecture`:23 | "NULL means the default" needs a backfill when the same migration moves the default. |
| feedback_owner-reads-nothing-under-force-rls.md | feedback | COVERED | `risk-review`:75 and :76; `risk-review/references/migrations.md`:7 | The owner reads zero rows under forced RLS; name the reading role and add an independent postcondition. |
| feedback_pull-before-reissuing-a-ruling.md | feedback | ROSTER | n/a | Pull and read seceng's reconciled conditions and the build's commits before re-issuing a ruling. |
| feedback_read-that-feeds-a-write-check.md | feedback | COVERED | `architecture`:40 | If a write check decides from a read, leave its rows alone and add a read beside it. |
| feedback_read-the-latest-body.md | feedback | COVERED | `architecture`:16 (also `risk-review`:71, :83) | Read a function's latest CREATE OR REPLACE, highest migration number. |
| feedback_read-the-latest-grant.md | feedback | COVERED | `architecture`:17 (also `risk-review`:71) | Read the latest GRANT or REVOKE, never the first GRANT found. |
| feedback_refusable-commands-alone.md | feedback | ROSTER | n/a | A call a guard may refuse goes alone, before anything that depends on it (failure was a worktree guard on the shared memory store). |
| feedback_role-table-per-step.md | feedback | COVERED | `architecture`:34 | For each definer or trigger step, write the role it runs as and the grant behind each read and write. |
| feedback_rule-memory-by-growth-not-limit.md | feedback | PLACE | `infra`, Images | Set a memory cap from how the peak grows with input; a heap flag does not bound Buffers; `pids_limit` counts threads. |
| feedback_same-statement-visibility-is-not-a-guard.md | feedback | PLACE | `architecture`, A definer or a trigger | Never drop a control on "a statement cannot see a row it wrote earlier"; SQL-string built-ins take a fresh snapshot. |
| feedback_status-lives-on-the-branch.md | feedback | PLACE | `testing`, Gotchas | A fixture for code that reads tracker state through git gives each issue its own branch and commit, plus a stale `origin/` ref. |
| feedback_trace-every-opener-before-scoping-a-reader.md | feedback | PLACE | `architecture`, Gotchas | Before calling a component limited to one kind of row, quote the guard on the branch that opens it. |
| feedback_two-sides-same-source-not-a-check.md | feedback | PLACE | `testing`, Gotchas | A test comparing two values from one shared value cannot fail on that value; assert against an independent reading. |
| feedback_withheld-read-breaks-kept-control.md | feedback | COVERED | `architecture`:41 (controls) and :36 (`clock_timestamp()`) | Before skipping a read on a page, list every control still shown and what each needs. |

## Notes on single answers

- **ROSTER, three files.** `addenda_need_lead` and `pull-before-reissuing-a-ruling` are about rulings, addenda and crossing seceng's conditions: one session has no ruling to re-issue. `refusable-commands-alone` describes the worktree guard refusing a write to the main checkout's agent-memory store; `work-issue` step 1 stops on a linked worktree. Its general half ("never batch a call that may be refused with one that depends on it") still applies to the `skill_guard.py` hook, and I found no record of the failure (searched `process/cairn/issues/POLY-216.md`, `reviews/POLY-216/`, `process/DECISIONS.md` for dangling, MEMORY.md, agent-memory: no hits), so I drafted no line.
- **`measure-edge-claims-before-ruling`, dropped parts.** The status-code half ("grep the route's `refuse(` line; `bad_name` is 422, not 400") is dropped: `backend`'s nine pinned places already catch a wrong status. The idle-Postgres fact (no WAL without activity, so a restore-point check needs a heartbeat) is dropped as built: the walbeat units exist and `reviews/POLY-190/ruling.md`:16 states it.
- **`rule-memory-by-growth-not-limit`, dropped part.** "When a lifecycle bug repeats, rule one owner and a state table" is dropped: it is advice about ruling, and the three exit-70 bugs are not tied to one rule in a record I found.
- **`status-lives-on-the-branch`, dropped part.** The teammate half (teammates of a second loop fell back to the lead's branch) is roster. The code it bit is still live (`scripts/cairn/cairnlib/loopkey.py`, used by `otel_receiver.py`, `cairn.py` and `tests/test_poly281_single_session_cost.py`), so not STALE. No domain skill owns `scripts/cairn/`; `testing` is the nearest home because the rule is about the fixture.
- **`same-statement-visibility-is-not-a-guard`.** The specific route is closed and tested (PUBLIC's EXECUTE on the 17 built-ins is revoked, `process/cairn/issues/POLY-147.md`:61). The line kept is the general rule, not the route.
- **`owner-reads-nothing-under-force-rls`.** Covered only on the reviewer's side (`risk-review`). `architecture`:10 tells the author to read those questions and does not repeat them, so no author-side line is drafted.
- **STALE: none.** Every file, function and flag the 28 lessons name still resolves (checked: `packages/db/src/migrate.ts`, `migrations-check.ts`, `TransactionsView.svelte`, `loopkey.py`, `infra/backup/always-triggers.txt` by its citation in `architecture`:35).

## Drafted lines

### `.claude/skills/architecture/SKILL.md`

**Section: A constraint, a trigger form, an index**

- Measure a built-in's boundary case before building on it (POLY-190: `pg_walfile_name` of an LSN on a segment boundary names the next segment, so the restore check reads `lsn - 1`; the ruling had it the other way and was corrected in place).

  Record: `process/cairn/reviews/POLY-190/architect-build-review.md`:3, "as re-issued at ca2ed45f0 and later corrected (C8 returns 422; §1 reads `pg_walfile_name(lsn - 1)`)". The measured fact: `reviews/POLY-190/ruling.md`:22, "`pg_walfile_name` of an LSN on a segment boundary names the next segment (measured".

**Section: A definer or a trigger**

- Never drop a control because "a statement cannot see a row it wrote earlier": a built-in that runs an SQL string takes a fresh snapshot. Test the claim first (POLY-147: dropping the exact-call check was decided on that argument, then reversed when `query_to_xml` was found).

  Record: `process/DECISIONS.md`:661, "the architect then found the `query_to_xml` route and withdrew its case". Mechanism: `process/cairn/reviews/POLY-147/ruling.md`:113, "is VOLATILE and executable by PUBLIC. It runs SQL with a fresh snapshot".

**Section: Read the database as it is now** (PLACE-UNRECORDED; do not place without a record)

- A seeded table's row count is taken across every migration that inserts into it, and stated with the migration it is true at (POLY-243: the ruling miscounted the base chart template, because 0054 had added a row to it).

  Searched: `process/cairn/issues/POLY-243.md`, every file in `process/cairn/reviews/POLY-243/` (`ruling.md`, `verdict-architect.md`, `verdict-qa.md`, `verdict-seceng.md`, `security-ruling.md`, `seam-backend.md`, `design.md`, `ci-triage.md`, `preflight.sql`), and `process/DECISIONS.md`, for 18, 19, 3200, miscount, corrected. The ruling now reads 19 (`ruling.md`:36) with no note that it was wrong. The failure is stated only in a commit message, cf0318deb: "Miscount: base already held 18 rows before 0067, because 0054_linked_hand_entries.sql line 47 added 3200". The memory file's own numbers differ from that commit (it says the ruling said 18 and the truth was 19).

### `.claude/skills/backend/SKILL.md`

**Section: Gotchas**

- A job's every reason to run (schedule, user request, pending state, retry) meets every bound, and a run whose failure leaves no record is still counted (POLY-204: a first import a manager can re-cause by remapping needed the reserve; unrecorded failures needed an attempt log).

  Record: `process/cairn/reviews/POLY-204/ruling.md`:76, "a pending first import is also user-caused (a manager can map and unmap to cause one)". And `reviews/POLY-204/security-conditions.md`:26, "A run that calls the provider is counted even when its failure cannot be recorded."

- A scanner exemption keyed on a keyword also requires the tokens that must follow it; test the keyword as a variable name (POLY-134: the migration scan exempted `EXECUTE FUNCTION`, `function` is unreserved, and `EXECUTE function;` ran a built string and switched role unseen).

  Record: `process/cairn/reviews/POLY-134/verdict.md`:24, "Both are unreserved, so a PL/pgSQL variable may carry either name." Heading at :22, "`EXECUTE function;` passes the scan. Measured".

  Note: `backend`:29 ("Refuse by default and list what is allowed") is the neighbouring rule, not the same one: this is about how an allowed form is written.

### `.claude/skills/testing/SKILL.md`

**Section: Gotchas**

- A fixture that ships an expected answer names every answer the rows allow: where two are equally right, the key holds the group, not the generator's pick (POLY-202: two same-amount sends reached one account in 82 months, and the pinned pairing would have failed a correct matcher).

  Record: `process/cairn/reviews/POLY-202/arch-review.md`:19-20, "A correct matcher can pair either way; the answer pins the generator's pairing".

- Every fixed number in parsing code (a slice window, a lookahead, a length cap) gets rows one under, at and one over it, in each function that repeats it (POLY-131: a dollar tag longer than a 4096-character slice hid a later `SET ROLE` from the migration scan, at three sites).

  Record: `process/cairn/reviews/POLY-131/arch-review.md`:102, "a tag that does not end within the 4096-character slice is not seen as a quote". Third site: `reviews/POLY-131/security-review.md`:34, "at all three former sites, `callArguments` included".

- A test that compares two values computed from one shared value cannot fail on that value: mutate it, and assert against an independent reading (POLY-201: a card-payment test compared both sides of the same `owed`; a wrong-month fault stayed green over two real defects).

  Record: `process/cairn/reviews/POLY-201/arch-review.md`:26, "compares checking against the card, both computed from the same `owed`; M3 stayed green".

  Note: `infra`:17 and `security-read`:123 state the same family for a provisioning check and for a control's test. Neither is in `testing`, and neither covers an equality between two derived values.

- A fixture for code that reads tracker state through git gives each issue its own branch and commit, plus a merged branch left as a stale `origin/` ref; then run the code once on the real repository (POLY-265: open loops were read from one checkout, where another branch's issue reads backlog).

  Record: `process/cairn/reviews/POLY-265/arch-review.md`:14, "the open-loop set is read from the lead's checkout, where a second loop's issue is not open". And :65, "a merged branch that was never pruned still counts as live".

### `.claude/skills/frontend/SKILL.md`

**Section: Gotchas**

- Before calling a component limited to one kind of row (custodial only, asset only), quote the guard on the branch that opens it (POLY-215: the opening dialog in `TransactionsView.svelte` was listed custodial-only, opens for any account, and would have shown a contra asset as a liability).

  Record: `process/cairn/reviews/POLY-215/ruling.md`:136, "Inventory row 15 called this custodial-only, and that was wrong."

### `.claude/skills/infra/SKILL.md`

**Section: Images**

- Set a memory cap from how the peak grows with input (measure 1, 4 and 8 MiB), not from one size: a V8 heap flag does not bound Buffers, and `pids_limit` counts threads (POLY-196: the parser server recopied its buffer per chunk and was OOM-killed inside its caps).

  Record: `process/cairn/reviews/POLY-196/memory-design.md`:13, "This is why the server, not the child, was OOM-killed at 4.1 and 6.2 MB." Threads: `reviews/POLY-196/ruling.md`:149, "The pids cgroup counts threads, not processes."

  Note: `infra` and `frontend` were not on the list of skills you named; I read both in full before targeting them. If you would rather keep to the named skills, this line fits `backend` Gotchas (the parser is `apps/parser`, `packages/parse`), and the POLY-215 line fits `architecture` Gotchas beside line 41.
