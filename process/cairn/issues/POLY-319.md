---
id: POLY-319
title: Roster notes placed, team mode off
status: todo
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

Split from POLY-283. What is left once the files and the text match the one-session loop.

## Acceptance criteria

- [ ] The 27 roster-only notes in the archive are each placed in a skill or dropped, by the Principal's word on the list.
- [ ] The archive at `~/.claude/projects/-Users-mosko-Projects-polycarpic/memory-archive-2026-12-31/` is deleted on the Principal's word.
- [ ] Team mode is switched off by the Principal's own commit (`teammateMode`, `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS`, and the hooks that serve teammates only).
- [ ] `/doctor` is compared with the POLY-275 baseline.
- [ ] The scripts under `scripts/cairn/` whose only callers were the deleted skills (`check_feature_branch_invariant.py`, `pre_pr_record.py`, `check_dist_freshness.py`, `ingest_ci_runs.py`) are each given a caller in `work-issue` or removed, and no script comment names a deleted skill. Raised by the POLY-318 review.
- [ ] `process/STATE.md`'s Current Phase block no longer names a driver agent (a doc update: the merge gate refuses a STATE change outside the Active Feature block on an issue's pull request). Raised by the POLY-318 review.
- [ ] `.claude/agents/mcp-broker.md` no longer carries the worktree protocol block or names a deleted skill, changed together with the worktree hooks it depends on.
- [ ] A token backfill re-run over old transcripts still records `implementation-lead` for its suffixed names (`scripts/cairn/backfill_tokens.py` reads the roster from `.claude/agents/`, where the file no longer is), or this issue records why no re-run will happen. Raised by the POLY-283 review.
