<!-- The reader's table for this store, as written on 2026-12-31. What the lead placed, and what it left, is in review.md. -->
# POLY-284: backend-lead memory store, sorted

Read 2026-12-30 on `feature/poly-284-memory-into-skills` at af26cfb67. 19 files in `.claude/agent-memory/backend-lead/` (MEMORY.md left out). Skills read in full: `backend`, `architecture`, `testing` (+ `references/suites.md`, `fixtures.md`), `work-issue`, `infra`. Records searched: `process/cairn/issues/`, `process/cairn/archive/issues/`, `process/cairn/reviews/`, `process/DECISIONS.md`. No test was run.

Counts: COVERED 3 · PLACE 7 · PLACE-UNRECORDED 4 · ROSTER 5 · STALE 0.

Every file's frontmatter type is `feedback` (`metadata.type`).

| file | type | answer | where or target | one-line lesson |
|---|---|---|---|---|
| `feedback_build_to_qa_seam_names.md` | feedback | ROSTER | — | Build to the seam names qa committed; no counter-proposal. One session writes both the tests and the code. |
| `feedback_drizzle_desc_nulls_last.md` | feedback | PLACE-UNRECORDED | `architecture` → "A constraint, a trigger form, an index" | drizzle-kit writes `.desc()` as `DESC NULLS LAST`; a plain `DESC` is `.desc().nullsFirst()`. Still true in the tree (`packages/db/src/schema/import.ts:119`, `:151`). |
| `feedback_edit_tool_unicode_escapes.md` | feedback | PLACE | `architecture` → "Read the database as it is now" | A `\uXXXX` escape copied through the Edit tool can be stored as the literal character; diff a copied function body and run `check-bidi`. Record is under POLY-129/134, not POLY-166. |
| `feedback_fresh_worktree_install.md` | feedback | ROSTER | — | `pnpm install` in a fresh worktree before any check. The one-session loop works in the main checkout and enters no worktree (`work-issue/references/guards.md`). |
| `feedback_lint_anchor_crosses_old_pass_rows.md` | feedback | COVERED | `.claude/skills/testing/SKILL.md:73` | A new refusal is run against every older test holding texts of that shape, not only the new file. Dropped as roster: sending a crossed ruling to seceng and the lead. |
| `feedback_measure_before_second_fix.md` | feedback | PLACE | `backend` → "Gotchas" | After one guessed fix fails, log fixed fields and capture a failing run before a second patch; shared lifecycle state gets one owner. |
| `feedback_migration_entity_update_deferred_trigger.md` | feedback | COVERED | `.claude/skills/architecture/SKILL.md:22` | Write to a table with a deferred trigger, then ALTER: `SET CONSTRAINTS <trigger> IMMEDIATE`, then `DEFERRED`; plant rows first. Its second point (FORCE off before the UPDATE, or 0 = 0 passes) is in `risk-review/SKILL.md:76` and `risk-review/references/migrations.md:7`. |
| `feedback_new_fields_cross_the_contract.md` | feedback | PLACE | `architecture` → "A data step in a migration" (drizzle-kit half) and `backend` → "Gotchas" (schemas half, unrecorded) | Two lessons. Recorded: a column-adding migration uses plain `drizzle-kit generate`, never `--custom`. Unrecorded: a new answer field goes into `schemas.ts` and openapi in the same push. |
| `feedback_new_hold_keeps_gate_precedence.md` | feedback | PLACE | `backend` → "A guard that compares a request with stored rows" | A hold placed before a posting gate is conditioned on the gate's own read, never on a typed list of account types. `lockedLegAccounts` and `review-reads.ts` still exist. |
| `feedback_new_table_infra_lists_paths.md` | feedback | COVERED | `.claude/skills/architecture/SKILL.md:33` and `:35` | A new table, trigger or definer also edits `gate-check.sql` and `always-triggers.txt` (tagged with the migration count). Dropped as roster: asking for those paths on the sub-issue so `guard-push` passes. |
| `feedback_new_wire_field_carries_its_fixtures.md` | feedback | PLACE-UNRECORDED | `backend` → "Gotchas" | A new required field on a shared wire type: run the web typecheck and svelte-check before the push and fix the fallbacks and fixtures it breaks. Dropped as roster: asking the lead whose files they are. |
| `feedback_pathspec_skips_untracked.md` | feedback | PLACE-UNRECORDED | `work-issue` → "Gotchas" | A pathspec commit skips untracked files; strip-only Node TypeScript refuses constructor parameter properties. Dropped as roster: pushes racing on a busy branch, the worktree guard. |
| `feedback_push_per_part_red.md` | feedback | ROSTER | — | Push a part only after qa's red for that part is on the branch. The one-session form is already `testing/SKILL.md:12` (red tests committed alone, first). |
| `feedback_repeated_expr_group_by_position.md` | feedback | PLACE-UNRECORDED | `backend` → "Gotchas" | An interpolated expression in both SELECT and GROUP BY gets two bind parameters and raises 42803; group by position. The tree does it (`packages/ledger/src/dashboard.ts:368`). |
| `feedback_report_after_result.md` | feedback | ROSTER | — | Never send the message that claims an action in the same tool batch that performs it. Only a teammate's SendMessage can be batched with the action. Nearest solo rule: `work-issue/SKILL.md:128`. |
| `feedback_reset-onto-own-base.md` | feedback | ROSTER | — | Soft-reset onto your own last-pulled base, or teammates' commits show as reversed. One writer per branch has no moved tip. |
| `feedback_role_lock_timeout_second_meaning.md` | feedback | PLACE | `architecture` → "Gotchas" | A role-level `lock_timeout` gives every existing 55P03 mapping a second meaning and breaks test lock-holders. Weak record: it states the rule and its red, not an incident. Dropped, unrecorded: a migration body extracted by line range cut a function short. |
| `feedback_run_package_units_before_push.md` | feedback | PLACE | `backend` → "Gotchas" | `packages/ledger/src/index.test.ts` pins the exact export list. The headline (run touched packages' unit suites) is already `testing/SKILL.md:13` with `suites.md:7`. Dropped: plpgsql `<> CASE` needs parentheses (unrecorded); writes outside the worktree (roster). |
| `feedback_unanalyzed_entity_filter_joins.md` | feedback | PLACE | `architecture` → "Gotchas" | Without statistics a per-row `journal_line` lookup repeats a whole index read per row; read each set once and look entries up by key. |

## Drafted lines

### `.claude/skills/architecture/SKILL.md`

**Section "Read the database as it is now"** (from `feedback_edit_tool_unicode_escapes.md`)

> - After copying a function body into a new migration, diff it against its source and run `node infra/ci/check-bidi.mjs`: a `\u202A` escape passed through an editor can be stored as the literal character (POLY-129: literal bidi characters were written into a migration where escapes were typed). (enforced: the `guard` job)

Record: `process/cairn/issues/POLY-134.md:43` — "A builder's editor wrote literal U+202A–U+202E / U+2066–U+2069 into source where escapes were typed, including a migration".
The memory names POLY-166 (0043); no POLY-166 record states it (grepped `bidi|U\+20|check-bidi` in `issues/POLY-166*.md` and `reviews/POLY-166/`: one unrelated hit).

**Section "A data step in a migration"** (from `feedback_new_fields_cross_the_contract.md`, drizzle-kit half)

> - A migration that adds a column is made with plain `drizzle-kit generate --name <x>`, and the hand-written SQL is appended to it. `--custom` copies the old snapshot, so the column never ships and the freshness check fails (POLY-102: measured on a copy of `packages/db`).

Record: `process/cairn/reviews/POLY-102/ruling.md:17` — "`drizzle-kit generate --custom --name x` writes `meta/0004_snapshot.json` *without* the column".

**Section "A constraint, a trigger form, an index"** (from `feedback_drizzle_desc_nulls_last.md`) — PLACE-UNRECORDED

> - drizzle-kit writes `.desc()` on an index column as `DESC NULLS LAST`, and `pg_get_indexdef` prints it back. For a plain `DESC`, write `.desc().nullsFirst()` and read the generated SQL against the intended index text before the first database run (POLY-225: an exact index pin was red on the generated migration).

Searched: `NULLS LAST|nullsFirst|indexdef|unposted_idx` over all four record locations. Hits only state the ruled index (`reviews/POLY-225/ruling.md:41`) and that the snapshot passed (`verdict.md:10`); none states the red.

**Section "Gotchas"** (from `feedback_role_lock_timeout_second_meaning.md`)

> - A role-level setting changes what an existing SQLSTATE mapping means. Before setting `lock_timeout` on a role, grep every 55P03 mapping and every test that holds a lock: match the raised message as well as the code, and have a holder release its lock before the next read (POLY-190).

Record: `process/cairn/reviews/POLY-190/architect-build-review.md:48` — "`refusal()` matches code and message. `export.test.ts` is red with code-alone matching." Also `:49` — "ends the holder's backend and waits for its lock to go before the next read".
Weak: these lines state the rule as built and its red on a plant, not a failure that happened. The lead may rather count this PLACE-UNRECORDED. The second half of the memory (a function body extracted by line range was cut short in 0063's first draft) is in no record: grepped `line range|cut .*short|truncat` in POLY-190's issue and reviews.

**Section "Gotchas"** (from `feedback_unanalyzed_entity_filter_joins.md`)

> - A read must hold on a book with no statistics. A per-row `journal_line` lookup can become a whole index read per row: read each set once, look entries up by key in a `LATERAL … OFFSET 0`, and plan it unanalyzed (POLY-244: `recentHandEntries` took 44 s on 100,000 lines).

Record: `process/cairn/reviews/POLY-244/parent-findings.md:24` — "journal_line_account_idx matched 100,000 entries in each of 40,000 loops (4 x 10^9) … 44.4 s". Also `reviews/POLY-244/security-review.md:55` — "(recentHandEntries, 44 s unanalyzed)", and the fix form in `reviews/POLY-244/build-notes.md:35-37`.
Not carried into the line: `= ANY(ARRAY(…))` for small id sets and tie-break values only for the `WITH TIES` candidates (both in `build-notes.md:37` and `:60`, as the fix, with no failure of their own).

### `.claude/skills/backend/SKILL.md`

**Section "A guard that compares a request with stored rows"** (from `feedback_new_hold_keeps_gate_precedence.md`)

> - A hold or refusal placed before an older gate applies only where that gate would pass the row: call the gate's own read (for G5, `lockedLegAccounts`), never a typed list of account types (POLY-221: a no-range hold took over rows G5 refuses, and the fix took two tries).

Record: `process/cairn/reviews/POLY-221/verdict-qa.md:17` — "C7's hold first took over rows G5 refuses: crypto wallet, tax authority, and a card with no liability account." The two fixes are named there (19c2f9ad9, efd2f6e8d); the ruling is `process/cairn/issues/POLY-221.md:80`.

**Section "Gotchas"** (from `feedback_measure_before_second_fix.md`)

> - When a fix written from a guessed cause does not hold, write no second guess: log fixed fields (reason, ids, state, the rule that failed, never input content) and capture a failing run first. State with several writers gets one owner (POLY-196: every connection cleared the running child's record).

Record: `process/cairn/reviews/POLY-196/ruling.md:164` — "`live` has many writers. Every `handle()`'s `finally` sets `live = null`, including a ping". Also `process/DECISIONS.md:1557` — "A single owner for the child's lifecycle replaced bookkeeping that had exited the service three ways."
Not in a record: that three patches were guessed first, and the lead's words "measure the cause before another patch" (grepped `guess|three patch|before another patch|intermittent` in POLY-196's issue and reviews).

**Section "Gotchas"** (from `feedback_run_package_units_before_push.md`)

> - `packages/ledger/src/index.test.ts` pins the exact list of `@poly/ledger` exports. Keep a new helper module-private, or add its name to the pin in the same commit, and run the package's own tests before the push (POLY-215: a new export reached CI red in `unit`).

Record: `process/cairn/issues/POLY-209.md:107` — "POLY-215's first CI run was red because neither did", with "the export pin in `packages/ledger/src/index.test.ts`" in the same comment's list of pins a ruling misses.
The helper's name (`sideOf`) is in no record.

**Section "Gotchas"** (from `feedback_new_fields_cross_the_contract.md`, schemas half) — PLACE-UNRECORDED

> - A route answer that gains a field gets it in `apps/web/src/lib/api/schemas.ts` and a regenerated openapi in the same push as the route (POLY-253: the routes sent four new fields the schemas lacked, and the screen's tests stayed red).

Searched: `schema|openapi|four fields|held|red` in `issues/POLY-253*.md` and `reviews/POLY-253/`, and every `POLY-253` mention in other issues and DECISIONS. Nothing states it.

**Section "Gotchas"** (from `feedback_new_wire_field_carries_its_fixtures.md`) — PLACE-UNRECORDED

> - After adding a required field to a type in `packages/ledger` or `packages/posting`, run the web typecheck and svelte-check before the push: empty-state fallbacks and test fixtures in `apps/web` break on it at once (POLY-262: `accountParents` and `parentId` broke a fallback and two fixtures, and one more fixture was missed).

Searched: `fixture|fallback|accountParents|parentId|typecheck|svelte-check` in `issues/POLY-262*.md` and `reviews/POLY-262/`. Nearest record is a different failure of the same change: `reviews/POLY-262/ci-triage.md:7-9`, three database key-list pins red in CI ("the key list lacks `parentId`"), which `testing/SKILL.md:61` already covers.

**Section "Gotchas"** (from `feedback_repeated_expr_group_by_position.md`) — PLACE-UNRECORDED

> - An expression interpolated into both SELECT and GROUP BY gets a bind parameter per copy, and Postgres raises 42803. Group by column position (`GROUP BY 1, 2`), and run a new read's database test before pushing it (POLY-226: a dashboard read failed on its first database run).

Searched: `42803|GROUP BY 1|by position|column position|bind` over all four record locations, and `db run|database run|GROUP` in `issues/POLY-226*.md`. No hit for POLY-226.

### `.claude/skills/work-issue/SKILL.md`

**Section "Gotchas"** (from `feedback_pathspec_skips_untracked.md`) — PLACE-UNRECORDED, two lines

> - A commit by pathspec skips a file git has never seen. `git add` each new file, and read `git status --porcelain` as empty before the push: a local green on files origin lacks says nothing about the branch (POLY-205: two new files stayed untracked and origin's worker did not build).

> - A script run with `node file.ts` is stripped, not compiled: constructor parameter properties (`constructor(readonly x)`) are refused. Declare the field and assign it.

Searched: `untracked|pathspec|did not build|git add|two (new )?files` for POLY-205 in its issue, sub-issues and reviews, and across issues and DECISIONS; `parameter propert|strip-only|strip only|erasable` everywhere. No hit for either. The first rule is carried today only by the agent files' "Shared machine rules", which go away with the roster; `work-issue/SKILL.md:46` says "Commit by pathspec" without it, and `references/guards.md` says the stray-file guard does not run for the session. The second line has no issue to cite at all and may fit `backend` → "Gotchas" better (beside the `apps/web` has no `tsx` line, `backend/SKILL.md:37`).

## Notes for the edit

- No file is STALE: every path and symbol named was found (`infra/ci/check-bidi.mjs`, `packages/ledger/src/review-reads.ts` with `lockedLegAccounts`, `packages/ledger/src/index.test.ts`, `infra/postgres/gate-check.sql`, `infra/backup/always-triggers.txt`, `apps/web/scripts/openapi.ts`, `.nullsFirst()` in the schema).
- Two COVERED answers rest partly on skills outside the list I was given to read: the FORCE / 0 = 0 point is in `risk-review`, not `architecture`.
- `feedback_lint_anchor_crosses_old_pass_rows.md` is COVERED by a line recorded from another issue (POLY-251). Its own record exists if a second citation is wanted: `process/cairn/reviews/POLY-188/ruling.md:108` — "Anchoring every SET on the slot refuses W2's pass row `db.query(prefix + ' SET x = 1')`".
- Three memories cite an issue whose record does not hold the failure, while another issue's record does: bidi (POLY-166 → POLY-129/134), `--custom` (POLY-253 → POLY-102), package unit suites (POLY-215 → a comment on POLY-209).
