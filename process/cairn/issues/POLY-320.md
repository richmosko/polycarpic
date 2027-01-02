---
id: POLY-320
title: Roster leftovers 2
status: backlog
milestone: POLY-S
parent: null
blocked_by: []
assignee: null
labels: []
priority: null
pr: null
created: 2026-12-31
updated: 2026-12-31
---

Follow-ups grouped from POLY-319 (split from POLY-283). All are code or notes that only the roster used. Highest risk among them: high (a hook, `infra/ci/pre-pr.mjs`).

## Acceptance criteria

- [ ] `scripts/cairn/pre_pr_record.py`, the record `infra/ci/pre-pr.mjs` writes for it, `tests/ci/pre-pr-record.test.ts` and the record's format note are removed together, or the record gets a caller in `work-issue`.
- [ ] `.claude/hooks/worktree_identity.py` and its test are removed; the helpers three other tests import from that test file (`_sandboxed`, `_sleeper`) move or go with the sandbox-era skip rules they serve.
- [ ] When the backup agent files under `.claude/agents/` are removed (the Principal's word), the archive at `~/.claude/projects/-Users-mosko-Projects-polycarpic/memory-archive-2026-12-31/` is deleted on the Principal's word, and `retired-roles.txt` lists each removed role.
- [ ] Whether a reviewer needs a shutdown request with team mode off is read from the agent list after the first review, and the `work-issue` gotcha is kept or reworded.
- [ ] `process/STATE.md`'s Current Phase block no longer names a driver agent (a doc update: the merge gate refuses a STATE change outside the Active Feature block on an issue's pull request). From POLY-319.
- [ ] The receiver test files that derive the real metrics folder from `TESTS_DIR` (`test_otel_receiver.py`, `test_otel_receiver_watchdog_attribution.py` and their siblings) use `helpers.real_metrics_dir()`, and that helper finds the main checkout from a linked worktree with `CLAUDE_PROJECT_DIR` unset. From POLY-317's review.
- [ ] The testing skill's line on `must` and the comment in `tests/db/helpers/sql.ts` both say what a failed statement in the `BEGIN; SET LOCAL ROLE r; ...; COMMIT;` form leaves (the shared session in an aborted transaction until a ROLLBACK), or neither names that form. From POLY-309's review.
