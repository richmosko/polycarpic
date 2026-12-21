# POLY-265 cause: why loop tokens land on the wrong loop

Measured 2026-12-20 from `process/cairn/metrics/token-usage.jsonl` (read-only, metrics worktree) and the teammates' transcripts under `~/.claude/projects/*worktrees-*-<id>/`. Token counts below are input + cache_write + cache_read + output.

## (a) How a record gets its issue today

1. **Live (otel) path: one issue per flush, from the main checkout's branch.**
   `otel_receiver.py` `_do_flush` (about line 2030) calls `_current_branch(branch_repo_root)`, the branch the *lead's main checkout* is on, then `resolve_issue` (line 620: branch, else `cairn.issue` hint, else milestone, else `main`). `flush` (line 749) takes that single `issue` and files every accrued delta of every series under it: the bucket key is `(issue, role, model)` (line ~903). `session.id` is used only for role. Nothing about the datapoint's own worktree or branch reaches the issue.
2. **Role** comes per session from the transcript header (`_resolve_role_from_session`, line ~660 -> `backfill_tokens._transcript_path_for` line 170 -> `_scan_header_fields` -> `_normalize_role` line ~385, which strips `-<digits>` from `agentName`, e.g. `qa-engineer-231` -> `qa-engineer`). The loop suffix is read here and then thrown away.
3. **Backfill** (`backfill_tokens.py` ~595-620): a teammate record whose `gitBranch` is `worktree-*` or `HEAD` is resolved through the lead's main-checkout branch *timeline* (`_branch_at`, POLY-45): again a time window, not the teammate's own loop.
4. **`cairn close`** (`cairnlib/estimate.py` line 459) calls `token_actuals(data_dir, parent, role=assignee, since=from_ts, until=...)` (`cairnlib/actuals.py` line 22). It keeps `source == "otel"` rows whose `issue == parent` and `role == assignee`, inside the `generated` window. So it reads whatever the receiver credited to the parent id; `role` is the plain role, so two teammates of one role in two loops are indistinguishable.
5. **`loop-stats`** (`loop_stats.py` ~800) reads `token_actuals(data_dir, issue_id)` and per role, same seam, no window: cost = every row credited to that issue.

Fault: the issue on a row is "what the lead's checkout was on at flush time". With loops side by side the lead moves between branches, so a flush that carries teammates of three loops is credited whole to one of them.

## (b) Replay of 2026-12-20 (238 otel rows that day)

Spent per loop = the loop's own teammate transcripts (their worktree dir carries the suffix), 2026-12-20 only:

| loop | teammates found | own spend |
|---|---|---|
| POLY-231 | architect-231 9.5M, frontend-231 24.0M, qa-231 29.9M | 63.4M |
| POLY-252 | devops-252 7.4M | 7.4M |
| POLY-254 | implementation-lead-254 7.2M, qa-254 31.7M, seceng-254 3.9M | 42.8M |

Credited to each issue id by the receiver (teammates only, lead `Polycarpic-Mini-M2` aside):

| issue | credited | what it holds |
|---|---|---|
| POLY-231 | 3.5M (architect 0.7, devops 1.6, qa 1.2) | no frontend-lead; qa 1.2M of 29.9M spent |
| POLY-252 | 0.5M (qa-engineer only) | devops-252's 7.4M is not on it; a qa row it never ran |
| POLY-254 | 46.8M (architect 3.8, devops 3.8, frontend-lead 12.3, impl-lead 4.5, qa 24.4, seceng 2.1) | frontend-lead and architect are POLY-231's; devops is POLY-252's; impl-lead/seceng under-credited |

So POLY-231 is credited 3.5M against 63.4M spent (about 5%: the $1.15 close); POLY-252 0.5M against 7.4M; POLY-254 gets 46.8M against 42.8M spent but made of the wrong teammates (about 16M belong to 231 and 252). The total is roughly conserved; the split is wrong, and no figure on the issue says so. The rest of the day went to POLY-187/188/243/262 and `milestone:POLY-M2c` (66 lead rows), the same mechanism.

## (c) Proposed attribution key

**Key: the numeric suffix of the session's `agentName`, mapped to the issue id** (`qa-engineer-231` -> `POLY-231`), read where the receiver already reads role.

- Source of truth: the transcript header `agentName`, the same field and the same read (`_scan_header_fields`) the receiver does today for role, once per `session.id`, cached. No new file read, no content, nothing persisted per session.
- Rule: if `agentName` ends `-<digits>` with a roster stem before it, issue = `<prefix>-<digits>`. The rows get a new field `loop_key: "agent-suffix"` beside `issue`.
- Lead (`agentName` absent, role `team-lead`): its tokens cannot be tied to one loop. Stated rule: while more than one loop has live teammates the lead's rows are credited by a split. Proposed: the lead's rows keep today's flush-time issue and get `loop_key: "lead-flush-branch"`; `loop-stats` prints them as "lead: shared across loops, credited by branch at flush". The lead's share is reported, never silently given. (Lead may prefer a pro-rata split; I recommend report-as-shared.)
- Old rows (no `loop_key`) keep today's reading; the scorecard prints one line per figure: `rule: agent-suffix | flush-branch (legacy)`.
- Teammates with no suffix (`implementation-lead` run bare) fall back to flush-branch, tagged as such.
- Open point for the lead: sub-issue ids. My own spawn is `implementation-lead-265` for POLY-265b, so the suffix gives the parent loop `POLY-265`, which is also what `close` reads (`parent`). Fine as is; the sub-issue split stays the window as today.

### Fields the key needs

| field | today |
|---|---|
| `agentName` with suffix | present in transcript header; receiver already reads it, drops the suffix (`_normalize_role`) -> derivable, one function |
| `session.id` on the datapoint | present |
| `gitBranch` / `cwd` in transcript | present, but `worktree-<name>` is not an issue and the worktree name may differ from the spawn name (mine is `impl-265b`); rejected as the key |
| per-row loop field in `token-usage.jsonl` | absent; new `loop_key`, plus the row `issue` set from the suffix. Buckets become `(issue, role, model, loop_key)` |
| `compact` (line ~960) | merges by `(issue, role, model)`; must include `loop_key` or a legacy and a keyed row would merge |

Changes land in `otel_receiver.py` (so a receiver restart after merge), a new `cairnlib/loopkey.py` (+ test file), `actuals.py` (read the key), `loop_stats.py` (rule line, lead-shared line).

## Confirmed key and seams (lead's go, three conditions)

Conditions: (1) suffix counts only if `<prefix>-<n>` is an existing issue with status in-progress/in-review at flush time (flush runs within one interval of the record, so "at the record's time" = flush time); else the row falls back to today's rule, `loop_key: "fallback"`. No numeric suffix = fallback, never a guess. (2) Lead rows: one open loop -> that loop (`loop_key: "lead-single"`); two or more open -> `issue: "shared:<n>"`... precisely `issue: "lead-shared"`, `loop_key: "lead-shared"`, `loops: <N>`, counted in no loop's total, printed on their own line "lead, shared across N loops". No pro-rata. (3) Spawn-naming rule goes into WORKFLOW with a test pinning the text.

Seams (module `scripts/cairn/cairnlib/loopkey.py`, test `scripts/cairn/tests/test_loopkey.py`):
- `loop_issue_from_agent_name(agent_name, roster, prefix) -> Optional[str]`: `"qa-engineer-231"` -> `"POLY-231"`; None when no `-<digits>` suffix or stem not in roster.
- `open_loop_ids(data_dir) -> List[str]`: issue ids whose status is in-progress or in-review (parent issues only, no `parent:` set).
- `attribute_session(agent_name, roster, prefix, open_ids, flush_issue) -> Tuple[str, str]`: returns `(issue, loop_key)`; loop_key in `agent-suffix | fallback | lead-single | lead-shared`. Lead = `agent_name` falsy.
- Row fields added to `token-usage.jsonl` otel lines: `loop_key` (str); `loops` (int, only on `lead-shared`). Legacy rows lack `loop_key`.
- `otel_receiver.flush` buckets on `(issue, role, model, loop_key)`; `compact` likewise.
- Reader: `token_actuals(...)` result gains `rules: {"agent-suffix": n, "fallback": n, "lead-single": n, "legacy": n}` (row counts) and ignores `lead-shared` rows; new `lead_shared_actuals(data_dir, since, until) -> {tokens, cost_usd, loops_max, lines}`. `loop-stats` prints the `rules` line and the lead-shared line.
- WORKFLOW text pinned by `test_loopkey.py::test_workflow_names_suffix_rule`.
