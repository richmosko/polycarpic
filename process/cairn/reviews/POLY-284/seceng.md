<!-- The reader's table for this store, as written on 2026-12-31. What the lead placed, and what it left, is in review.md. -->
# POLY-284: seceng memory, sorted

Source: `.claude/agent-memory/seceng/` (39 files besides MEMORY.md), read 2026-12-31 against the skills on `feature/poly-284-memory-into-skills` @ af26cfb67.

Counts: COVERED 23, PLACE 10, PLACE-UNRECORDED 1, ROSTER 3, STALE 2.

Skill paths are under `.claude/skills/`. `rr` = `risk-review`, `sr` = `security-read`.

| file | type | answer | where or target | one-line lesson |
|---|---|---|---|---|
| feedback_accepted-risk-is-the-principals.md | feedback | COVERED | `sr/SKILL.md:41` (step 5, rationale holds the Principal's own reason), `:117`; `rr/SKILL.md:67`; `work-issue/SKILL.md:36`, `:120` | A new or wider accepted risk is the Principal's; never extend an R- entry under an earlier signature. |
| feedback_backfill-reading-role.md | feedback | COVERED | `rr/SKILL.md:75`; `rr/references/migrations.md:7`; one case per guard: `testing/SKILL.md:30` | A backfill under forced RLS names its reading role; a role with no policy reads zero rows silently. |
| feedback_check-passes-on-null.md | feedback | COVERED | `rr/SKILL.md:77`; `rr/references/ledger.md:11`; `architecture/SKILL.md:27` | A CHECK passes on NULL; `x IN (...)` admits the NULL row. |
| feedback_confirm-in-place.md | feedback | COVERED | `rr/references/auth.md:8`. Dropped as roster: "run the unit file before trusting qa's reported green" (a reviewer now runs nothing; `rr/SKILL.md:35` ties a read to its sha) | A confirm button that changes in place is confirmed by a double click or a held Enter. |
| feedback_constant-filter-loop-count.md | feedback | PLACE | `architecture/SKILL.md` → Gotchas | A filter rewrite that returns the same rows can change the plan to a per-row re-read; a per-loop row cap misses it. |
| feedback_copy-script-ancestors-and-case.md | feedback | PLACE | `rr/SKILL.md` → Gotchas. Symlinked parent is half there (`rr/references/box.md:6`, root only). Dropped as roster: the carry script's own probes (index line carrying orders, what the lead is shown) | A copy script that refuses symlinked files can follow a symlinked parent; on APFS an exact-name exclusion misses a case variant. |
| feedback_cross-entity-plant-needs-dual-member.md | feedback | PLACE | `testing/SKILL.md` → Gotchas, after line 50. The dual-member half is already at `testing/SKILL.md:49-50` and `rr/references/tenancy.md:13` | Plant a dropped entity filter where the foreign id enters; a read keyed on already-filtered ids cannot leak. |
| feedback_deferred-check-early-fire.md | feedback | COVERED | `rr/SKILL.md:78`; `rr/references/ledger.md:7`. Not carried: the Drizzle `tx` proxy must also proxy `transaction()` (test-helper detail) | A deferred entry check can be fired early over zero lines; rules about lines need a per-line BEFORE INSERT guard. |
| feedback_delta-range-from-pulled-tip.md | feedback | COVERED | `sr/SKILL.md:37`; `rr/SKILL.md:50`, `:35` (range from the sha last read). Dropped as roster: pull before diffing, own push rebased | Name every sha in the range read. |
| feedback_delta-read-runs-source-scans.md | feedback | COVERED | `frontend/SKILL.md:22` (not in the list given, but it states the rule and cites POLY-219) | A new timer, listener or request in browser code runs `keepalive-source.test.ts`; the fix is a state write, never a prop call. |
| feedback_duplicate-normalisation-plant.md | feedback | COVERED | `testing/SKILL.md:33` (a survivor may be a second guard: name both); leak beyond status: `rr/references/tenancy.md:9` | A plant that removes one of several normalisations stays green; find every site first. |
| feedback_exec-tree-not-ppid-zero.md | feedback | PLACE | `rr/references/imports.md` → Questions (new 7). Low value: both faults are already planted in `apps/parser/src/residue.test.ts` (plants.md SC5) | A stray-process scan exempts an exec by ancestry to a ppid-0 non-PID-1 process, never by ppid 0 alone or by cmdline. |
| feedback_first-word-classifiers.md | feedback | COVERED | `rr/SKILL.md:69` | A test covers what its selector selects; a first-word classifier skips a statement with a leading comment. |
| feedback_fk-masks-definer-entity-match.md | feedback | COVERED | `rr/references/tenancy.md:9`, `:13`; `testing/SKILL.md:50` | A composite FK hides a dropped definer entity match; test with a member of only the other entity, expect 404. |
| feedback_flag-restore-and-exemptions.md | feedback | PLACE | `architecture/SKILL.md` → "A definer or a trigger", after line 36. Already covered and not redrafted: `clock_timestamp()` (`architecture/SKILL.md:36`), exemption names its invariant (`rr/references/tenancy.md:10`) | Walk a self-clearing flag through a rebind of its key (replace, retire, return) and test that sequence. |
| feedback_generated-column-before-trigger.md | feedback | COVERED | `rr/references/migrations.md:11`; bound entity filter on every read: `rr/references/tenancy.md:8`, `testing/SKILL.md:72`. Not carried: seqscan and JIT off for a timing fix (measurement detail) | A stored generated column reads NULL in a BEFORE trigger's `to_jsonb(NEW)`; every read, joins included, carries the entity bound. |
| feedback_glob-to-list-coverage.md | feedback | COVERED | `rr/SKILL.md:69`; `rr/references/box.md:10`; `infra/SKILL.md:34` | A computed list that replaces a glob can drop a file from every run. |
| feedback_grant-read-latest.md | feedback | COVERED | `rr/SKILL.md:71`; `rr/references/migrations.md:9`; `architecture/SKILL.md:17`; `sr/SKILL.md:126` | A claim about a role's reach rests on the latest GRANT or REVOKE. |
| feedback_locked-reread-every-column.md | feedback | PLACE | `infra/SKILL.md` → "Shell that runs on the box or the laptop". The lock-then-read half is covered at `rr/SKILL.md:80` | A restore with a WAL segment missing mid-set still promotes; check where replay ended, not only when. |
| feedback_log-absence-tests.md | feedback | COVERED | `rr/SKILL.md:81`; `rr/references/secrets.md:7`. Not carried: a declared integer key still passes a numeric leak (needs a key-set pin) | A "not logged" test is blind unless it asserts nothing was counted as dropped. |
| feedback_name-codes-from-the-tree.md | feedback | ROSTER | Conditions written for builders crossing the architect's ruling. The one solo-useful part, codes come from `respond.ts`, is at `rr/references/auth.md:10` | Names in a condition come from the tree and the ruling, never coined. |
| feedback_null-cap-fails-open.md | feedback | COVERED | `rr/references/auth.md:9`; `rr/references/imports.md:9` | A nullable limit fails open; every served source declares its cap. |
| feedback_pin-red-for-its-own-reason.md | feedback | COVERED | `rr/SKILL.md:68`; `testing/SKILL.md:31`, `:70`. Dropped as roster: the node_modules symlink trick for a worktree | A red must come from the assertion the test's title names. |
| feedback_plant-run-needs-green-control.md | feedback | COVERED | `testing/SKILL.md:28` (exit 2: tests red before the plant), `:32` | A plant run proves a red only against a green run of the same suite on the parent. |
| feedback_postcondition-same-source.md | feedback | COVERED | `rr/SKILL.md:76`; `rr/references/migrations.md:7`; 55006 and SET CONSTRAINTS: `architecture/SKILL.md:22` | A postcondition reading through the same filtered join passes 0 = 0; use an independent source. |
| feedback_read-existing-design-rule-first.md | feedback | ROSTER | Both corrections are about rulings and condition lists others built from. Solo, the red step runs each "must be red" case (`testing/SKILL.md:12`) | Read DESIGN's rule before ruling a dialog; run the current check before listing a gap. |
| feedback_read-full-settings-entry.md | feedback | STALE | `grep -n "sandbox\|strictAllowlist" .claude/settings.json`: no hit. `process/DECISIONS.md:1623`: the shell sandbox is off for this repository and POLY-274 removed the block | Read a setting's whole reference entry; `strictAllowlist` drops a repository's host list. |
| feedback_refused-path-refused-for-bash.md | feedback | ROSTER | Where a teammate in a worktree writes memory. The general rule (do not use the shell to get past a refused edit) is at `work-issue/SKILL.md:44` | Memory written in a worktree stays in the worktree; the lead places it. |
| feedback_replaced-function-drops-branches.md | feedback | COVERED | `rr/SKILL.md:83`; `rr/references/migrations.md:6`; `architecture/SKILL.md:16`; `sr/SKILL.md:77` | A replaced function is diffed branch by branch against its latest earlier body. |
| feedback_same-message-plant-pins-where.md | feedback | PLACE | `testing/SKILL.md` → Gotchas, after line 69 | When two guards raise the same message, pin `err.where` and whether INSERT or COMMIT raised. |
| feedback_session-holder-has-the-mailbox.md | feedback | COVERED | `rr/references/auth.md:7` | An emailed link is no proof against someone holding the signed-in session. |
| feedback_slot-anchor-and-pass-rows.md | feedback | PLACE | `testing/SKILL.md` → Gotchas, beside line 74. The "grep `.github/` and `infra/` too" part is covered at `testing/SKILL.md:61` | A new refusal pattern is run against the existing pass rows and the nearest legitimate shape; a tree with no instance proves nothing. |
| feedback_trigger-when-and-test-roles.md | feedback | PLACE | `architecture/SKILL.md` → "A definer or a trigger". Not redrafted: "every role" tests on a forced-RLS table run as the superuser (the fact is at `rr/SKILL.md:75`); a NULL CASE falls to ELSE (`architecture/SKILL.md:27` is the neighbour) | Widening a trigger's OF list leaves its WHEN filter as it was. |
| feedback_two-bounds-plant-both.md | feedback | COVERED | `testing/SKILL.md:33` (a second guard covers the same case: name both) | A read with two entity bounds stays green when one is dropped; the plant drops both. |
| feedback_unsandboxed-hook-write-targets.md | feedback | STALE | The boundary it guards (a teammate inside the shell sandbox steering a hook outside it) is gone: `process/DECISIONS.md:1623`, sandbox off; no `sandbox` key in `.claude/settings.json`. The hooks remain (`.claude/hooks/worktree_identity.py`, `test_run_record.py`) and keep their own tests. Also roster | A hook outside the sandbox never picks its write target from files a teammate can write. |
| feedback_update-policy-using-skips-locks.md | feedback | COVERED | `rr/SKILL.md:79`; `rr/references/tenancy.md:7` | A row filter in an UPDATE policy's USING skips rows and locks silently; it belongs in WITH CHECK. |
| feedback_verify-pins-without-containers.md | feedback | PLACE | `work-issue/SKILL.md` → Gotchas, for the cited-sha half only (low value: this loop merges, it does not rebase). The pin-against-upstream half has no recorded failure: see the unrecorded draft below | Check each pinned digest and hash against upstream; check every cited sha is an ancestor of the branch. |
| feedback_xid-markers-and-restore.md | feedback | COVERED | `rr/SKILL.md:82` | A transaction-id "no write since" marker fails open after a dump and restore. |
| user_principal_non_expert.md | user | PLACE-UNRECORDED | `work-issue/SKILL.md` → "6. Merge", the `ask` row, or "What always needs the Principal". The lead's own memory already holds most of it (`user-security-first.md`, `user-decision-style.md`): keeping it there is the cheaper answer. Dropped as roster: P1 numbering, "SecEng-only calls" | A security question to the Principal is in plain words, with each option's day-to-day cost and one recommendation. |

## Drafted lines

### `.claude/skills/architecture/SKILL.md` → Gotchas

- A filter rewrite that returns the same rows can still change the plan. Before it ships, read loops × rows per scan node on tables with no statistics (POLY-238: constant entity filters made the Dashboard re-read the entity's journal once per row; the review had passed it on equal results).
  - Record: `process/cairn/reviews/POLY-238/security-review.md:7-8`: "its constant filters made the Dashboard re-read the entity's own journal per row".
  - From `feedback_constant-filter-loop-count.md`. The memory's timings (67 ms to 1,350 ms) and "cap total rows per statement" were not checked against the record and are left out.

### `.claude/skills/architecture/SKILL.md` → "A definer or a trigger"

- A flag that clears itself is walked through a rebind of its key before the clear (replace, then retire, then return), and that sequence is a test (POLY-205: a replaced key's connections went back to `ok` after a later retire and return; their grants still could not open).
  - Record: `process/cairn/reviews/POLY-205/security-review.md:51`: "a replaced key's connections are restored after a later retire and return"; `:54`: "covers replace then the old bytes again, not replace → retire → return".
  - From `feedback_flag-restore-and-exemptions.md`.

- Widening a trigger's `UPDATE OF` list: read its WHEN clause too, and how many rows its function writes per statement (POLY-215: adding `contra` to OF alone left a contra-only UPDATE filtered out of the audit).
  - Record: `process/cairn/reviews/POLY-215/seceng-conditions.md:35`: "Adding `contra` to the `OF` list alone leaves a contra-only UPDATE filtered out."
  - From `feedback_trigger-when-and-test-roles.md`.

### `.claude/skills/infra/SKILL.md` → "Shell that runs on the box or the laptop"

- A restore check proves where replay ended, not only that the base promoted: compare the segment holding `pg_last_wal_replay_lsn()` with the newest one listed (POLY-190: a segment missing from the middle ends recovery there and the base still promotes).
  - Record: `process/cairn/reviews/POLY-190/security-conditions.md:9`: "A segment missing from the middle of the set ends recovery there and the base still promotes".
  - From `feedback_locked-reread-every-column.md`. The check exists today at `infra/backup/restore-lib.sh:473` (DR4R).

### `.claude/skills/testing/SKILL.md` → Gotchas

- Plant a dropped entity filter on the read where a foreign id first enters. A read keyed on ids from rows already loaded under the filter cannot leak, so its plant survives (POLY-222: the cut-group read's term could not go red; the focus read was the entry point).
  - Record: `process/cairn/reviews/POLY-222/seceng-conditions.md:97`: "`short` holds only entry ids of rows already loaded under A's filter."
  - From `feedback_cross-entity-plant-needs-dual-member.md`.

- When two guards raise the same message, the test asserts `err.where` naming the function, and whether the INSERT or the COMMIT raised, or it switches the sibling off (POLY-243: with the postable check removed, the import check refused the line with the same text).
  - Record: `process/cairn/reviews/POLY-243/security-ruling.md:147-148`: "under the plant the line is still refused, only by another guard."
  - From `feedback_same-message-plant-pins-where.md`.

- A new refusal pattern is run against the existing pass rows and the nearest legitimate shape before it is adopted. Zero hits in a tree with no such site says nothing about over-refusal (POLY-188: a slot-then-SET anchor refused a pinned pass row and every `UPDATE ${tbl} SET`).
  - Record: `process/cairn/reviews/POLY-188/ruling.md:108`: "Anchoring every SET on the slot refuses W2's pass row"; `:1`: "reissued whole".
  - From `feedback_slot-anchor-and-pass-rows.md`. The record states what the plain anchor refuses and that the ruling was reissued; that seceng had first recommended that anchor is in the memory only.

### `.claude/skills/risk-review/SKILL.md` → Gotchas

- A script that copies from a folder someone else can write checks every folder above the file for a symlink, and compares reserved names casefolded: this Mac's disk treats `memory.md` and `MEMORY.md` as one file (POLY-254: both got an outside file into shared memory with exit 0).
  - Record: `process/cairn/reviews/POLY-254/security-review.md:27`: "`src_root.is_dir()` follows the link"; `:30`: "The exclusion compares exactly with `MEMORY.md`."
  - From `feedback_copy-script-ancestors-and-case.md`. The script itself (`.claude/skills/merge-pr/carry_agent_memory.py`) is a roster tool; if it is deleted with the roster the line still holds for any copy script.

### `.claude/skills/risk-review/references/imports.md` → Questions

- 7. Does the parser's stray-process scan exempt a `docker exec` by ancestry (a ppid chain that reaches a ppid-0 process other than PID 1), never by ppid 0 alone, command line or user? (POLY-196: "ppid 0" flagged the health check's own children as strays.)
  - Record: `process/cairn/reviews/POLY-196/security-conditions.md:51`: "exempt ppid 0 only (no walk) → the exec tree's 41 and 42 are residue, red (today's bug)".
  - From `feedback_exec-tree-not-ppid-zero.md`. The memory's "exit 70 after 252 of 300" was not found in the POLY-196 records (grepped `252`, `of 300`, `subshell`, `dirname`, `here=` in `reviews/POLY-196/*` and the issue). Both faults are planted in `apps/parser/src/residue.test.ts`, so the line may be judged not worth its place.

### `.claude/skills/work-issue/SKILL.md` → Gotchas

- A sha cited in a criterion or a review is checked as an ancestor of the branch before it is written: `git merge-base --is-ancestor <sha> HEAD` (POLY-234: criterion 1 cited a pre-rebase sha that was not on the branch).
  - Record: `process/cairn/reviews/POLY-234/security-review.md:53`: "That is a pre-rebase sha that is not on the branch."
  - From `feedback_verify-pins-without-containers.md`.

## Unrecorded drafts (no failure found in a record)

### `.claude/skills/infra/SKILL.md` → Images (from `feedback_verify-pins-without-containers.md`)

- Check each pinned input against its upstream before the pull request, with no container run: `docker buildx imagetools inspect <tag>` for a digest, `sum.golang.org/lookup/<mod>@<v>` for a module hash, the upstream's signed `SHA256SUMS` for an archive (POLY-234).
  - Searched: `process/cairn/reviews/POLY-234/security-review.md` (lines 29-31 show the checks being done and passing; no pin was found wrong), `process/cairn/issues/POLY-234.md`. It is a method, not a failure.

### `.claude/skills/work-issue/SKILL.md` → "6. Merge", the `ask` row (from `user_principal_non_expert.md`)

- A security question to the Principal is put in plain words: what goes wrong and how it would feel to them, each option's day-to-day cost, one recommendation first. Control and risk ids go on a closing line, not in the prose.
  - Searched: `process/DECISIONS.md`, `docs/project_kickoff.md`, `process/cairn/issues/*.md` and `process/cairn/archive/issues/*.md` for "security expert", "non-expert", "not an expert"; DECISIONS for "plain language", "plain words". No record of the Principal's 2026-11-07 statement. The lead's `user-security-first.md` and `user-decision-style.md` hold the same preference.
