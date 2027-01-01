---
id: POLY-319
title: Roster notes placed, team mode off
status: done
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/324
created: 2026-12-31
updated: 2026-12-31
---

Split from POLY-283. What is left once the files and the text match the one-session loop.

## Acceptance criteria

- [x] The 27 roster-only notes in the archive are each placed in a skill or dropped, by the Principal's word on the list. — the Principal's word "A" (comment of 2027-01-01): all 29 archived, none dropped; the technical part of each is placed per `process/cairn/reviews/POLY-284/`
- [ ] The archive at `~/.claude/projects/-Users-mosko-Projects-polycarpic/memory-archive-2026-12-31/` is deleted on the Principal's word. — deferred to POLY-320
- [x] Team mode is switched off by the Principal's own commit (`teammateMode`, `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS`, and the hooks that serve teammates only). — tests/workflow/test_poly319_roster_cleanup.py: test_settings_hold_nothing_of_team_mode, test_the_hooks_the_loop_uses_are_still_wired, test_each_check_bites_on_a_planted_settings_object; commit c0f3fde10; `process/cairn/reviews/POLY-319/spawn-test.md`
- [x] `/doctor` is compared with the POLY-275 baseline. — `process/cairn/reviews/POLY-319/doctor.md` (a file measurement of the start load; the use counts were not re-taken)
- [x] `scripts/cairn/check_feature_branch_invariant.py`, whose only callers were the deleted skills, is removed, and no script or hook that runs (`scripts/cairn/*.py`, `cairnlib/`, `.claude/hooks/`, `infra/ci/`) names a deleted skill; tests and docs under `scripts/cairn/` keep their history comments. Raised by the POLY-318 review. (Amended 2027-01-01 from the tree: `check_dist_freshness.py` and `ingest_ci_runs.py` have callers and stay; `pre_pr_record.py` reads a record that `infra/ci/pre-pr.mjs` writes, so the pair goes together in a follow-up.) — tests/workflow/test_poly319_roster_cleanup.py: test_the_script_with_no_caller_is_gone, test_no_script_or_hook_names_a_deleted_skill
- [ ] `process/STATE.md`'s Current Phase block no longer names a driver agent (a doc update: the merge gate refuses a STATE change outside the Active Feature block on an issue's pull request). Raised by the POLY-318 review. — deferred to POLY-320
- [x] `.claude/agents/mcp-broker.md` no longer carries the worktree protocol block or names a deleted skill, changed together with the worktree hooks it depends on. — tests/workflow/test_poly319_roster_cleanup.py: test_the_broker_file_holds_no_team_text; tests/workflow/test_poly283_backup_agent_files.py: test_the_broker_file_is_still_the_broker
- [x] A token backfill re-run over old transcripts still records `implementation-lead` for its suffixed names (`scripts/cairn/backfill_tokens.py` reads the roster from `.claude/agents/`, where the file no longer is), or this issue records why no re-run will happen. Raised by the POLY-283 review. — scripts/cairn/tests/test_backfill_tokens.py: RetiredRosterNamesTests (3 tests)

## Comments

### @team-lead — 2026-12-31

Plan (one session, `work-issue`).

Premise check against the tree, which changes two criteria's shape:
- `check_dist_freshness.py` is called by CI and by `work-issue/references/closing.md`; `ingest_ci_runs.py` is called by `metrics_sync.sh`. Both stay; only their comments change.
- `check_feature_branch_invariant.py` and `pre_pr_record.py` have no caller but their own tests. Default: both removed with their tests.

Criteria and proof:
1. 27 archived notes, and the 11 live roster-only notes found at the 2027-01-01 sweep: one table to the Principal, a keep-or-drop recommendation per row; their word recorded here. Placed rows get a line in a skill.
2. Archive deleted on the Principal's word, after 1.
3. Team mode off: one command for the Principal, run on this branch, removing `teammateMode`, `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS`, the `worktree` key and the PostToolUse `EnterWorktree` hook line. The tests that pin those lines change in the same pull request. Before the merge, a fresh headless session on the branch shows a named reviewer can still be started and sent a second message.
4. `/doctor` compared with the POLY-275 baseline: the Principal runs it; the comparison goes here.
5. Scripts: as above; a test scans `scripts/cairn/*.py`, `cairnlib/` and `.claude/hooks/` for the four deleted skill names.
6. STATE.md's driver-agent line: its own doc update after this merges (the merge gate refuses it here).
7. `mcp-broker.md`: the worktree block and the `EnterWorktree`, `ExitWorktree` tools removed; `worktree_identity.py` and its tests removed with the settings line.
8. Backfill: answered on this issue from the code.

Decisions (defaults):
- `message_cap.py` stays: it also caps the lead's messages to a reviewer.
- The `git config extensions.worktreeConfig true` SessionStart line stays: the metrics worktree is a linked worktree and existing per-worktree config would stop being read.
- `check_lead_not_in_worktree.py` stays: `work-issue` step 1 runs it.

Expected risk: high (gate, settings). Estimate: 150 minutes, $30 to $50.

### @team-lead — 2026-12-31

Plan amended after the first review read (2027-01-01).

- Item 7: `.claude/hooks/worktree_identity.py` and its tests stay in the tree, unwired. Three other tests import helpers from its test file (`test_poly224_skip_rule.py`, `test_poly224_chrome_gate.py`, `test_docs_mermaid_linebreaks.py`), so removing it is its own cleanup; it goes in the follow-up with `pre_pr_record.py` and its writer in `infra/ci/pre-pr.mjs`.
- Item 5: the scan covers code that runs. Tests and docs under `scripts/cairn/` keep their history comments (criterion amended in place).
- `settings.json` is never planted in: the settings checks are shown to bite on copies, inside the test.
- With team mode off, a reviewer was started and sent a second message in a fresh headless session: `process/cairn/reviews/POLY-319/spawn-test.md`.
- The reviewer's question for the Principal: `check_feature_branch_invariant.py` was cited in `process/cairn/reviews/POLY-79/security-read.md` as the finish-time catch for an extra branch on origin. It had no caller since POLY-283, and the merge gate has no equivalent.

### @team-lead — 2026-12-31

The Principal's decision on the roster-only notes, 2027-01-01: "A".

The option as put to them: move all 29 into the archive and keep the archive for as long as the backup agent files stay. The 29 are the 27 on the POLY-284 record (18 in the role folders, 9 in the lead's store) and two more live lead notes found at the 2027-01-01 sweep (`teammate-closing-text-one-line`, `leftover-processes-lead-handles`). Nothing is deleted. The criterion "the archive is deleted" moves to the issue that removes the backup agent files.

### @team-lead — 2026-12-31

PR opened: https://github.com/richmosko/polycarpic/pull/324. Closes when it merges. Review: three reads, no blocking finding, nothing open at c4fef4a030cc. Follow-ups on POLY-320.
