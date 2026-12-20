# Cairn — the file-based issue tracker

> Spec for the template's project-management backend. Replaces Linear as the default.
> Status: **built and in use.** See [Rulings](#rulings) for how decisions are recorded.

## Purpose

Cairn replaced Linear, whose free tier imposed limits the template couldn't design around: a 250 active-issue cap, a 1-month minimum auto-archive, one user (so nine agents shared an identity), and an MCP server verbose enough that the template shipped a firewall agent (`mcp-broker`) to keep its payloads out of the team-lead's context. Three moving parts existed *only* to work around the cap and the archive policy; cairn's arrival let the template shed them.

What Linear got right and this design keeps: a **post-and-comment issue database**, a **major → milestone → issue → sub-issue hierarchy**, and **Kanban + list** visualisation.

**Cairn** is that, as files in git. The name was chosen because `grep -rn cairn` never collides
with prose — unlike "tracker", which the docs use as ordinary English constantly — and because
it is short enough to serve as directory, CLI, and ID prefix. Write it as "cairn (the file-based
issue tracker)" on first mention in any doc.

### Principles

1. **The files are the database.** One markdown file per issue, YAML frontmatter, comments appended to the body — in the project's own repo, next to the code it describes.
2. **Git is the engine.** History, blame, audit trail, undo, branching, and conflict detection come free. No second store to sync, nothing to back up.
3. **Agents never need a server.** Agents use `Read` / `Write` / `Edit` / `Grep` and one thin local CLI. **Zero MCP, zero HTTP, zero JSON payloads in context.** The core design goal — it *deletes* the context-bloat problem rather than firewalling it.
4. **The server is a lens, not a source of truth.** It parses the issues directory **at request time**, holds no state, has no build step, and runs only while a human is looking. Killing it loses nothing.
5. **No caps, no expiry.** Archiving is moving a file to `archive/` — hygiene, never a quota.
6. **Boring stack.** Python 3 stdlib + a static page. Nothing to install on macOS.

### Non-goals

- **Not a backend abstraction.** Cairn is *the* backend. There is no pluggable-provider layer and no dual-write to Linear.
- **Not multi-user or networked.** Binds `127.0.0.1`. Collaboration is git.
- **Not cross-project by default.** Cairn is per-repo by construction. An opt-in, **read-only** multi-root mode aggregates sibling repos into one board (ruled 2026-08-19 as an accepted v1 regression, then built 2026-08-21). Cross-root **writes stay out of scope** — `POST` endpoints are structurally scoped to the primary root, and a foreign-root mutation is refused with `403 read_only_root`. See [API surface](#api-surface).
- **Not a Session-Cycle tracker.** Session Cycles are a session-planning heuristic with deliberately no tracker artifact (ruled 2026-07-23, with the version hierarchy). Nothing here re-opens it.

---

## Data model

### Directory layout

```
process/cairn/
├── config.yml               engine + project config (committed — no secrets)
├── majors/PT-V1.md          major version line
├── milestones/
│   ├── PT-A.md · PT-B.md    definition milestones
│   └── PT-1.0.md            development milestone, named by target version
├── issues/PT-1.md           feature (and sub-issues — same file type)
├── archive/issues/PT-1.md   same schema; moved here as hygiene   (PT-50)
└── metrics/token-usage.jsonl   token counts only, not tracker data  (PT-77)

scripts/cairn/            THE ENGINE — self-contained, spin-off-ready
├── cairn                 bash shim → cairn.py
├── cairn.py              CLI + parser + server (stdlib only)
└── board/                board.html · board.js · board-logic.js · board.css · vendor/
```

**Data under `process/`** because it *is* process state — sibling to `STATE.md`, `DECISIONS.md`, and still a distinctive grep root.

**The layout is fixed at `process/cairn/` in v1 — no `data_dir` key (ruled 2026-08-20).** Such a key would be circular: `config.yml` lives *inside* the directory it would declare, so the engine must find the directory before it can read where the directory is. Relocation, if ever wanted, belongs to an env var or a flag.

**A missing or config-less data dir is an error, never an empty result.** If the engine can't resolve a directory containing `config.yml` it says so and exits non-zero — it does not report zero issues. "No tracker here" and "no issues here" are different facts and must never render identically. **`load_config` itself enforces this (PT-80)** — it raises naming the path when `config.yml` is absent, rather than returning built-in defaults, so every caller inherits the rule even if it reaches the loader directly instead of through the CLI's own resolver.

**Engine under `scripts/cairn/`** and nowhere else. It touches no project file outside `process/cairn/`, so `git subtree split --prefix=scripts/cairn` extracts it cleanly — a combined `cairn/` would drag every project's issue history into the extracted repo.

**`metrics/token-usage.jsonl` is data, not a tracker record.** It holds token-usage counts only (input/cache-write/cache-read/output per issue × role × model), never issue content, and lives outside `issues/` `milestones/` `majors/` `archive/` so no cairn loader or `cairn check` ever scans it. `scripts/cairn/backfill_tokens.py` (PT-77) wrote it **once**, scraping the local Claude Code transcripts before their retention window pruned the history; PT-78 owns appending to it going forward from live OTel data, in the same schema, so the two sources merge without translation. A branch touching more than one issue (`feature/pt-7-8-9-13-*`) attributes its whole contribution to the first id only — the transcript carries no finer signal. The backfilled data starts at 2026-08-18 because Claude Code's own retention window had already pruned everything earlier by the time PT-77 ran; PT-79's chart must not present it as complete history.

**Ongoing collection (PT-78): a local OTel receiver, off by default.** `/setup-tracker` opts a project in by adding this `env` block to the user's own settings file (`$CLAUDE_CONFIG_DIR/settings.json`, else `~/.claude/settings.json`) — Claude Code >= 2.1.282 ignores all five of these keys in project or local settings:

```json
"env": {
  "CLAUDE_CODE_ENABLE_TELEMETRY": "1",
  "OTEL_METRICS_EXPORTER": "otlp",
  "OTEL_LOGS_EXPORTER": "none",
  "OTEL_EXPORTER_OTLP_PROTOCOL": "http/json",
  "OTEL_EXPORTER_OTLP_ENDPOINT": "http://127.0.0.1:4318"
}
```

`OTEL_LOGS_EXPORTER` stays `none` and `OTEL_LOG_RAW_API_BODIES` stays unset — the logs stream is where prompt-adjacent content would ride; this project only ever collects metrics (counts), never content. `scripts/cairn/otel_receiver.py` is a separate long-lived local HTTP server (**not** inside `cairn serve`, which dies on `/exit`) started idempotently by the `SessionStart` hook — pidfile + a port probe, a second start is a no-op. It decodes `claude_code.token.usage` OTLP/JSON, counts it correctly under either delta or cumulative aggregation temporality (max within a (series, `startTimeUnixNano`) group, summed across groups, in memory only — a receiver restart drops whatever accrued while it was down, never reconstructed), and appends `source: "otel"` lines to the **same** `token-usage.jsonl`, under the same file lock, in the same 12-key schema PT-77 writes (minus the two optional `cache_write_5m`/`cache_write_1h` fields OTel doesn't split).

**Lifecycle (PT-86): the receiver starts with the first session on the repo and stops with the last** (see the upgrade note immediately below for the one-time transition window). Every `SessionStart` (main session or teammate) registers its session id in `process/cairn/metrics/.sessions/`: one file per id, holding a liveness-probe pid (`$PPID`, the Claude Code session process). Every `SessionEnd` deregisters it; a teammate's `SessionEnd` fires on `shutdown_request`. A watchdog thread inside the receiver owns the stop decision. When the registry drains from non-empty to empty, it arms a grace window (`--grace-period-seconds`, default 10s). A new registration cancels the window; otherwise the receiver flushes, removes its pidfile, and exits. On every watchdog tick, before the drain check, a pid probe (`os.kill(pid, 0)`) drops each session whose process is gone. A `pid: null` entry is never dropped. `--periodic-reap-seconds` is accepted and has no effect. `--stop` stops the receiver manually. `--status` reports the live-session count and each id's liveness: `alive`, `dead` (pid gone, dropped on the next tick), or `unknown` (no pid).

**Upgrading an existing checkout to PT-86 (one-time, not steady state — this is what the lifecycle paragraph above's opening qualifier refers to):** a receiver already running before this change has no handler for the nudge signal PT-86 introduces — run `python3 scripts/cairn/otel_receiver.py --stop` once after pulling, before the next session ends, so the old daemon's existing `SIGTERM` handler flushes cleanly instead of being torn down mid-flush by something it doesn't understand. Separately: any session that was already running when the upgrade landed started before the `SessionEnd` hook line existed, so it is not in the new registry — if a session that starts *after* the upgrade then starts and ends, the registry can go 1 → 0 and the receiver can stop while those older sessions are still live, and their exports go nowhere until their own sessions eventually turn over. That window can also close earlier than a session's own exit: `SessionStart` re-fires on `resume`, `clear` and `compact`, reading whatever hook lines are on disk at that moment — so a session that began before the upgrade registers itself the first time it compacts or resumes, without ever restarting. The catch is that its *end* then drains the registry, stopping the receiver while any sessions that have not yet compacted are still live and still unregistered. If `--status` shows the receiver stopped while sessions are still live, restart it bare (`python3 scripts/cairn/otel_receiver.py --ensure-running`, no session id) — a registry that has never been non-empty never arms the shutdown timer, so it stays up until the next natural session cycle picks it back up correctly.

**PT-81 hardened three receiver hazards, each verified by construction with two fake project roots.** One of them produced a real contamination during PT-79: a payload POSTed from an unrelated directory was accepted and written into this repo's committed `token-usage.jsonl` under a PT-79 row (removed before commit). `otel_port` in `process/cairn/config.yml` is the single source of truth for which port the receiver binds — `/setup-tracker`'s telemetry step (below) writes it and `OTEL_EXPORTER_OTLP_ENDPOINT` from **one** answer, so the two can never independently drift the way they did here:

1. **Telemetry gate (H1).** `ensure_running` registers the calling session first. It then requires `CLAUDE_CODE_ENABLE_TELEMETRY` to be truthy (`"1"`/`"true"`/`"yes"`/`"on"`, case-insensitive) in its own environment before spawning. Otherwise it spawns nothing and prints one stderr line saying that Claude Code >= 2.1.282 reads the var from `~/.claude/settings.json`; the hook still exits 0. Hook-spawned processes inherit `CLAUDE_CODE_ENABLE_TELEMETRY` from the user env block but never the `OTEL_*` vars, which is why H3 resolves the endpoint itself.
2. **Bind verification (H2).** `ensure_running` doesn't just check the child is alive — it polls the port and distinguishes two failure shapes: a **different** process already holding `otel_port` (refuses to spawn a doomed second instance; very plausibly another project sharing the same default port) from a spawn that never actually came up (the child may have exited immediately — see the log). Either way it names the port and `otel_port`, prints to stderr, and returns `False`. The `SessionStart` hook line still always exits 0 (telemetry must never fail a session) but no longer redirects stderr to `/dev/null`, so these messages are visible instead of only ever reaching the gitignored log. `python3 scripts/cairn/otel_receiver.py --status` reports whether a receiver is running, its port, and its `--out-file` (exit 0 running / 1 not — see POLY-10 below for a third, `2`, exit code) — an operator-facing health check, distinct from `--ensure-running`.
3. **Port/endpoint agreement (H3).** Before spawning, `ensure_running` resolves the expected endpoint via `_exporter_endpoint(environ, user_settings_path)`: `environ["OTEL_EXPORTER_OTLP_ENDPOINT"]` first, else `env.OTEL_EXPORTER_OTLP_ENDPOINT` inside the user's own settings file (`$CLAUDE_CONFIG_DIR/settings.json` else `~/.claude/settings.json`), else `_effective_endpoint_port`'s OTLP default (4318) — project settings are never consulted. If the resolved port disagrees with `otel_port`, it refuses to start and names both ports plus the resolution source (`env`/`user-settings`/`default`). `--status` reports a matching `exporter-endpoint: <url> (source: ...)` line from the same resolver.

**The watchdog flushes on its own tick, every `--flush-interval`, independent of exports** — not only when `_on_export`'s own elapsed check fires, so an otherwise-quiet interval still advances `--out-file`'s `last-flush` marker. **A datapoint whose `session.id` has no transcript anywhere `backfill_tokens._transcript_path_for` looks (this repo, or a worktree sibling of it) is dropped before folding** — the exporter's destination is a single user-global endpoint, so every project on the machine with telemetry on shares the same port; a flush that dropped any prints one count-only stderr line (`dropped <n> datapoint(s) from <k> session(s) with no transcript in this repo`), never by session id.

**Issue attribution is branch-first, not `cairn.issue`-first** — the repo's current branch, through the exact same regex `backfill_tokens.py` uses, wins whenever it resolves to something other than `main`; the `cairn.issue` resource attribute (set via `OTEL_RESOURCE_ATTRIBUTES`) is only consulted as a fallback when the branch itself is `main`. This is a deliberate departure from the original design (`/start-feature` setting `cairn.issue` for a session): `OTEL_RESOURCE_ATTRIBUTES` is read once at process start and a long-running session would otherwise carry a stale value that could silently override a correct, live branch signal.

**Loop key (POLY-265): a teammate's rows are credited by its name, not by the lead's branch.** The branch-first rule above decides a flush's *fallback* issue only. When the receiver holds a session's `agentName` (read once per `session.id` from the transcript header, the same scan role uses) and it ends `-<n>` after a roster stem, the session's rows go to `<prefix>-<n>` if that loop is open, and carry `loop_key: "agent-suffix"`. A loop is open when a branch `feature/<id-lower>-*` exists, local or `origin/`, and the issue file at that branch's tip is in-progress or in-review (`cairnlib/loopkey.open_loop_ids`, read at every flush); the lead's own checkout and an in-review issue with no live branch do not count. Anything else keeps the flush-time issue with `loop_key: "fallback"`. The lead's session (no `agentName`) goes to the one open loop (`lead-single`), or, with two or more open, to `issue: "lead-shared"` with `loop_key: "lead-shared"` and `loops: <N>`: it is in no loop's total and `loop-stats` prints it on its own line, "lead, shared across N loops". `loop_key` and `loops` follow the 12 keys only on rows written with the key on; `transcript-backfill` rows are never keyed (they still resolve teammates through the lead's branch timeline), and per the rule below the key is prospective only for `otel` rows: a row without `loop_key` counts as `legacy` and reads as before. `token_actuals` returns `rules` (row counts) and `rule_tokens` per rule; the scorecard prints both on its `rules:` line. The naming rule the key rests on is in `process/WORKFLOW.md` (spawn names end in the loop's issue number).

**PT-82's worktree isolation does not disturb attribution, because the receiver never runs from a worktree.** Every teammate worktree sits at its feature branch's tip in a **detached** HEAD (git will not check the same branch out twice), which the branch-regex above would resolve to `main` if the receiver ran there. It doesn't: the receiver is started by the `SessionStart` hook, and hook commands resolve `${CLAUDE_PROJECT_DIR}` to the main checkout regardless of which worktree a teammate's own tool calls are `cwd`-scoped to — the main checkout stays on the feature branch for the session's whole life, so branch-first attribution keeps resolving correctly. This is a property of where the daemon starts, not of anything a worktree does; it would break only if the receiver were ever launched from inside a worktree instead.

**Every CLI invocation anchors on the main checkout.** `main()` resolves `repo_root` once via `worktree_root.main_checkout_root(...)`. `--ensure-running`, `--session-ended`, `--status`, `--flush-now` and `--stop` all derive their pidfile, sessions dir, out-file and logfile from it. A failed `--flush-now`/`--stop` names the pidfile it resolved: `error: no running receiver (<label>): pidfile <abs path> absent or stale`.

**The receiver strips identity on an allow-list, not a deny-list.** The real export carries `user.email`, `user.id`, `user.account_id`, `user.account_uuid`, `organization.id`, `terminal.type`, `effort`, and `session.id` on every datapoint — none of it is ever written to disk; `session.id` is held in memory only, as the in-process series key and the role resolver's lookup key, and discarded at flush. Only `agent.name`, `model`, `query_source`, `cairn.issue`, and `type` are read past the allow-list boundary.

**Role resolves per `session.id`, through a transcript-header lookup, not from the OTel payload directly — and `agentSetting`, not `agentName`, is the primary field (PT-87).** Measured (amendment B, 25d7a42): `agent.name` is absent on real teammate-process exports, so the receiver reads `<transcripts-dir>/<session.id>.jsonl` (same slug derivation `backfill_tokens.py` uses) via the shared `backfill_tokens.resolve_role_from_header`. Precedence: `agentSetting`, present and non-empty, wins **verbatim** — no roster gate, no `-<digits>` strip, since it is the harness's own `subagent_type`, never a spawn nickname (a built-in type like `claude-code-guide` has no roster file and would otherwise lose to a spawn nickname, which is why the gate was dropped rather than kept); a **non-roster `agentSetting` is still kept, and still reported on the same unmapped-names paper trail** `agentName` always had. Absent `agentSetting`, falls back to the pre-existing `agentName` path unchanged (PT-77's roster-anchored `-<digits>` stripping). Neither field present resolves to `team-lead`; no transcript at all resolves to `subagent-unattributed` — a loud guard, never a silent fold into `team-lead` — and that miss is deliberately **not** cached, since a session's transcript appears on its first turn and a later lookup should retry rather than pin an early false negative. **This is a forward-looking fix, not a retroactive one:** a live `source: "otel"` line flushed before PT-87 keeps the role it was flushed with permanently — `session.id` is discarded at flush by design (the privacy allow-list), so the identity needed to re-resolve an already-committed `otel` line was never persisted, and no future backfill re-run can reach it. Only `source: "transcript-backfill"` lines are re-bucketed by a re-run; PT-0.12's "live and backfilled lines alike" is true from PT-87 forward, not for lines committed before it.

**Measured (architect's PT-87 ruling, 69 real transcripts): `agentSetting` and `agentName` never share a record.** `agentSetting` lives exclusively on `type: "agent-setting"` records (541 occurrences, zero on `assistant`); `agentName` appears on `user`/`attachment`/`assistant`/`system` records but never on an `agent-setting` one. Both consumers therefore scan **every record type** within the first 50 records — `assistant` records included — for the header fields — a separate, narrower question from the `type == "assistant"` filter usage accumulation still uses, which is unchanged. First `agentSetting` occurrence measured at line 1 (52 of 69 files) or line 2 (2 of 69) — a 25× margin over the 50-record window, which also doubles as `agentName`'s own fallback budget (one shared constant, not two). Both fields are measured **session-constant** (`agentSetting` varies within a file in 0 of 69, `agentName` in 0 of 53), so resolving once per session/file — cached for the receiver's lifetime, recomputed once per file for the backfill — is correct, not merely convenient. If a future Claude Code version ever emits `agent.name` directly on a teammate's own OTel datapoints, that value wins outright over the transcript lookup entirely (one condition to flip, unrelated to `agentSetting`/`agentName` precedence within the lookup itself).

**Verified end-to-end (2026-09-04, first telemetry-on session after the opt-in in #162): a real spawned teammate's live export resolves to a non-`team-lead` role through the running receiver.** Procedure — env block active at session start, receiver up from the SessionStart hook, one real teammate spawned for a single turn, `--flush-now` two minutes later — produced fresh `source: "otel"` lines for the teammate (`role` neither `team-lead` nor `subagent-unattributed`) and for the lead's own session; the run is recorded as a comment on PT-78. Two things the check established that are easy to get wrong when repeating it: the env block only takes effect for a session started *after* it is written, so the check cannot be run retroactively in an already-running session; and the `OTEL_*` variables are applied by the harness to its own exporter and are **not** visible in Bash subprocesses of either the lead or a teammate, or in hook-spawned processes (measured 2026-09-24, POLY-10) (only `CLAUDE_CODE_ENABLE_TELEMETRY` is) — `env | grep OTEL_` is not a liveness test; a fresh `source: "otel"` line after `--flush-now` is.

**Watchdog survival and health (POLY-10, gate-1 ruling `process/cairn/reviews/POLY-10/ruling.md` @ 3d83a20).** The watchdog thread treats an absent `.sessions/` registry dir as *unknown*, never *empty* — it holds (no reap, no grace-deadline change) for up to `--registry-absent-recreate-seconds` (default 60s; comfortably longer than `ensure_metrics_worktree.py`'s swap-aside window), then recreates the dir and its two startup markers rather than hold forever. Any OTHER watchdog exception (not the absent-dir case, not a caught `.closing`-open race) exits the whole receiver loudly — code 3, port freed, pidfile removed, a `watchdog: fatal` stderr line — rather than leave a silently-dead thread under a still-listening socket; the next `SessionStart`'s `--ensure-running` respawns it. `--status` gained a `watchdog: alive|stale|absent (last beat <iso>)` line (freshness judged by the heartbeat file's own mtime, written at most once per second, skipped while the registry dir is absent) and a `last-flush: <iso> (<n> lines)` line, plus a third exit code, **2**, for the one actionable forbidden state: running with a *stale* heartbeat (the dir is present but the watchdog has stopped ticking). An *absent* heartbeat — including the legitimate hold window above — does **not** trigger exit 2, deliberately: PT-86 §0's own asymmetry (a false stop costs a live session's telemetry; a false "everything's fine" costs nothing this ticket didn't already accept) applies the same way to `--status`'s own alarm.

**Teammate attribution resolves through worktree-sibling transcript dirs.** A team-agent session's transcript lives under `<main-slug>--claude-worktrees-<name>/`. `_transcript_path_for` checks `<transcripts_dir>/<id>.jsonl` first, then the first matching `<transcripts_dir.name>--claude-worktrees-*/<id>.jsonl`. Role resolution and the foreign-session export filter both use it. `backfill_tokens.scan_transcripts` walks the main dir plus every `_worktree_sibling_dirs` match. Known gap: teammate records carry `gitBranch: worktree-<name>`, which `_bucket_for_branch` maps to `main` rather than the issue (POLY-45).

**Main-branch usage is attributed to the milestone active at the record's own timestamp, never to an undifferentiated `main` bucket (PT-84).** A milestone's window is `[creation commit of its file, creation commit of the next milestone's file)` — half-open, so a record landing exactly on a boundary belongs to exactly one window (the later one) by construction. Measured against all 14 real milestones (architect's ruling, 81a9d96): issue-derived dates fail on coverage (`PT-0.3` has zero issues) and on collision (`PT-0.4`/`PT-0.5`/`PT-0.5.1` all share `created: 2026-08-20`); archive-move timestamps are retroactive bulk-commit bookkeeping (five milestones archived in one commit, two days after a sixth was archived separately) and overlap six ways — creation-commit timestamps are the only source that is unique, non-overlapping, and defined for every milestone, including one with no issues at all. The window's own start/id lookup is deliberately split by source of truth (`cairn.milestone_windows`): the milestone **id** comes from the file's *current* HEAD frontmatter (never a historical git blob — the first six milestone files were committed with an unprefixed, quoted id in their own creation-commit content as well as an unprefixed filename), while the **timestamp** comes from a per-file `git log --follow --diff-filter=A`, oldest entry — `--follow` is what walks a renamed or archived file back to its true origin commit. Ordering (both the on-disk `token-usage.jsonl` sort and the `/api/tokens` payload) ranks milestone buckets **after** all issue buckets and **before** `main`, by the milestone's own creation timestamp — never by string-comparing the id (`PT-0.10` sorts before `PT-0.5` lexicographically). A matching record's `issue` value is `milestone:<id>` verbatim from frontmatter, in the existing `issue` field — no new schema key.

**A collision (two milestone files resolving to the same, or an inverted, creation timestamp) degrades rather than aborts.** `git log --follow`'s own content-similarity rename detection can, in principle, mis-pair two near-identical milestone files (never observed against this repo's real milestones, whose `name` and definition-of-done prose differ substantially — reproduced only in a synthetic fixture built to differ *solely* in id/name). `milestone_windows` detects this (a duplicate id, or two ids sharing one timestamp after sorting) and, by default, **drops the colliding windows, warns loudly by name on stderr, and lets any record that would have matched a dropped window fall back to `main`** — under-attributed, never mis-attributed, never a stopped receiver. The alternative (raising) was the original ruling and was corrected specifically because it runs inside the receiver's own flush path: a milestone-file naming coincidence must never be able to abort telemetry collection outright (the same asymmetry PT-86 §0 already established — a loud, degraded result beats a silent stop). `strict=True` restores the raise as an isolated test seam for the detector itself, never used by a real collector.

**General rule, established twice now: an attribution-logic change is retroactive for `source: "transcript-backfill"` lines and prospective-only for `source: "otel"` lines.** A backfill re-run re-derives every `transcript-backfill` line from the raw transcripts under the new rule, so historical data is corrected. A live `otel` line, once flushed, keeps whatever attribution it was given at flush time permanently — the receiver only appends, and the identity/context needed to re-derive an already-committed line (a role's `session.id`, a record's own original timestamp-to-milestone mapping) is either discarded at flush by design (PT-87, the privacy allow-list) or simply never re-visited by anything downstream. PT-87 hit this first: three spawn-named `otel` lines, flushed before that ruling landed, can never be corrected. PT-84 hits it again: the 2026-09-04 AC 2 re-run left **6** pre-existing `otel` `main` lines dated on/after the first milestone's creation — each is *repairable in principle* (single-day windows, wholly inside one milestone's span, no straddling) but was deliberately **left as `main`, not repaired**, per the architect's call: six lines don't justify a one-off migration whose method only generalizes to the single-day case, and a repair invites reuse where it isn't sound. These are repairable but not repaired — not lines that will resolve on their own, since restarting a receiver changes what *future* lines get flushed as; it does not, and cannot, touch a line already on disk.

**Adopter remedy, same shape as PT-86's — and precisely what it does not do.** After pulling PT-84, restart any already-running receiver once (`python3 scripts/cairn/otel_receiver.py --stop`, then let the next session's `--ensure-running` bring it back) so the daemon picks up milestone-aware attribution for lines it flushes from that point forward — a receiver process already running in memory does not hot-reload the new `resolve_issue`/`milestone_windows` logic just because the code on disk changed underneath it. **This prevents further mis-bucketed lines; it does not fix existing ones.**

**Stopping the receiver before re-running the backfill, then restarting it bare (no session id) afterward, remains the recommended practice — but is no longer the only protection against loss (PT-89).** A backfill re-run moves the data file's `generated` stamp forward, past whatever the daemon has already buffered. `flush()` classifies each `(series, start_time)` group against that stamp individually: a group entirely before it is dropped (the backfill already counted those tokens), a group entirely after it is flushed normally, and a group whose own datapoints straddle the stamp is dropped whole and counted separately in the flush's log line — its aggregate value cannot be split, and keeping it would inflate a bucket with tokens the backfill already counted. The receiver keeps flushing in every case; a regen while it is running no longer breaks every subsequent flush for the life of the process the way it once did (measured during PT-84's own AC 2 run, architect's ruling 6304afd, and fixed by PT-89: the earlier guard's `raise` sat before the pending-state reset, so one refused flush poisoned every flush after it, silently, until the daemon exited). Stopping the receiver first still avoids the straddling case entirely — real, bounded data is genuinely lost there, not merely deferred — which is why it stays the recommended practice even though it is no longer the last line of defense.

**`/api/tokens` carries an explicit `kind: "issue" | "milestone" | "main"` per bucket, computed server-side** (`_token_bucket_kind`, from the raw `issue` string) **— the chart must never infer a bar's kind by string-sniffing the `milestone:` prefix itself**, since that couples the client to a storage-form convention the server owns and can change. The payload also carries `milestone_caption`, a one-clause, server-composed explanation of what milestone bars are — `null` when the payload has no milestone bucket, appended verbatim (never recomposed) by the chart's own caption when present. On the chart, milestone bars get the same treatment `main` already had: excluded from the top-N ranking cut applied to real issues, never re-ranked by value (they stay in the payload's own creation-time order), and rendered with `main`'s existing muted opacity — but still individually labelled by milestone id, and still their own bars, not folded into `main`.

**Tokens are exact; dollars are estimated.** The receiver does not persist `claude_code.cost.usage` (Claude Code's own client-side estimate) — dollars are recomputed from token counts for *both* sources (backfilled and live) using PT-79's one dated price table, so the chart never mixes two costing methods with a discontinuity at the boundary that looks like a real cost change and isn't. Token counts themselves are the API's own usage numbers and are exact for both sources.

**The price table lives at `scripts/cairn/prices.json`, beside the engine — not under `process/cairn/`.** The rates are identical for every project that ever uses cairn (engine data, not this project's state): `git subtree split --prefix=scripts/cairn` must carry the table with the engine, and a spun-off cairn must never drag a project's usage history along with it.

**To update a rate:** edit the model's entry directly and bump `retrieved` to today's date. **Rates are explicit per-model numbers, never multipliers derived from a base rate** — the published docs express caching as multipliers (5m = 1.25×, 1h = 2×, cache read = 0.1× input), and that is measurably wrong for at least one model in this table (Claude Fable 5.1's cache read is 0.025× input, not 0.1× — a multiplier-derived table would overcharge it 4×). Always copy the vendor's *published number* for each field, never compute one.

**This is one flat snapshot, not a dated history.** `retrieved` records when the numbers were last checked; there is no `effective_from`/`effective_to` range. **Consequence: editing a rate here silently re-prices every past bucket that used that model, backfilled and live alike** — the dashboard has no way to know a rate changed on a particular date and will price August's tokens at today's number. If a rate ever actually changes (a re-verification at the same value is not a change), the fix is to promote each model's value to a list of `{effective_from, rates}` entries and have the one consumer (`build_tokens_payload` in `cairn.py`) pick by the contributing line's own `window_end` — a schema change, not a data edit. Until that's built, only edit this file when a rate is *unchanged but re-verified*, or accept that you are re-pricing history.

**An unpriced model never renders as free.** A model absent from `models` gets `cost_usd: null` on every bucket it contributes to (propagating up: a bucket with even one unpriced contribution has a `null`, not partial, total) — never `0`. Its token counts still render normally. `/api/tokens`' `prices.unpriced_models` names every such model so the dashboard's caption can say so, rather than silently under-counting the total. **The same posture holds for `cairn close`** (POLY-15 AC2, gate-1 ruling `process/cairn/reviews/POLY-48/ruling.md` §1(a)): an unpriced model in the close window writes `actual.cost_usd: null` and no `ratio` — never a partial total — prints a stderr warning naming the model(s), and the calibration record's `actual.cost_usd` is null too. A partial cost is rejected as a ruling: once written to frontmatter or `calibration.jsonl` it is a number indistinguishable from a full one, the stderr warning does not travel with it, and it would enter the estimate median. The repair is cheap — add the model's rate to `prices.json` and re-close `--at` the same sha.

**`GET /api/flow` is a throughput view, not a cumulative one (PT-85, replacing PT-61).** PT-61's original payload plotted a stacked area of live status counts per day — a `done` count that only ever grows reads as "how much work happened" when it isn't; the top of the stack could say "79 done" on a day four issues actually closed. PT-85 retires that shape entirely (no toggle — architect's ruling: a toggle preserves the exact artifact that produced the misreading, for the reader most likely to misread it again) and replaces it with **opened**, **closed**, **cancelled**, and **wip** per period, overall and per milestone.

**Day buckets are UTC, unchanged, not touched by this ticket.** `_parse_flow_events`'s `day` was already `commit_dt.astimezone(datetime.timezone.utc).date().isoformat()` before PT-85 — an explicit UTC conversion, confirmed by execution (a 23:30 PDT commit buckets to the *next* UTC day) after an earlier draft of this ruling incorrectly asserted it was local-offset (inferred from `%cI` carrying a local offset in the git format string, without reading the line that actually computes `day`). Half-open `[start, next)` boundaries; week buckets group those UTC days from **ISO Monday**, computed client-side (see below) — the server only ever emits day granularity.

**Derived from the SAME git walk, never a second git pass over issues.** `_compute_flow_payload` already maintained `live: {stem -> status}` while reconstructing PT-61's snapshots; throughput reuses that exact walk. `opened` is a stem's first-ever appearance (a `seen_stems` set, never cleared on delete); `closed`/`cancelled` key on a status **transition** (previous status ≠ target, target = `done`/`cancelled`), never a raw status read — re-adding an already-`done` stem must not re-count it. **The archive-move trap:** the walk keys on `Path(path).stem`, so `issues/PT-86.md` and `archive/issues/PT-86.md` are the same stem — an archive move surfaces as a delete-plus-add of that stem, and a naive "opened = appears after being absent" rule would count a real bulk-archive commit (PT-84 measured one touching seven files at once) as seven new opens on a day nothing opened. `seen_stems` is the fix: a deletion removes the stem from the live/WIP snapshot but never from `seen_stems`.

**WIP (`in-progress` + `in-review`) is point-in-time at period end, never an activity count.** Not `todo`/`backlog` — those are queue depth, not work in flight. A week view **sums** the period's `opened`/`closed`/`cancelled` deltas but takes the **last** day's `wip` in that week, never a sum or a mean — summing a point-in-time count is exactly the category error PT-85 exists to remove, restated in a new shape if the client got it wrong.

**`by_milestone` is dense from a milestone's first appearance onward — every day, with or without events.** The payload mixes two different gap semantics: `opened`/`closed`/`cancelled` are deltas (a missing day means zero) while `wip` is point-in-time (a missing day means *unchanged*). A sparse dict would force every client to know which rule applies to which key — the same inconsistent-measure defect this ticket exists to remove, reproduced in the schema. Every milestone already seen gets an entry on every subsequent point: zeros for the deltas, the carried value for `wip`.

**Milestone identity is canonical; assignment stays historical.** A record's milestone comes from the milestone recorded in **that event's own blob** (a historical reconstruction — using an issue's current milestone would retroactively move past work between milestones), but the *id* that assignment is filed under is canonicalised: a bare, pre-PT-28 id (`0.6.1`) and its current prefixed form (`PT-0.6.1`) are the same milestone, not two — PT-28's id-prefixing migration split several real issues' historical `milestone:` values this way, and filing them separately would leave every affected milestone's history incomplete under both its old and new id, which is worse than the "erase history" outcome canonicalisation is meant to avoid. Canonicalisation: apply the tracker's configured prefix if the raw value doesn't already match a known milestone record, and accept the result only if *that* matches a known record (current or archived) — checked against real data, never invented (the same discipline that let `agentSetting` win outright in PT-87). An id that still doesn't resolve survives as its own entry with `name: null` — a genuinely unknown id, not a mis-read known one.

**`milestones` lists every id the walk saw, `name`/`status` from CURRENT records.** Archived and historical milestones stay selectable — dropping an id with no current file would erase real, selectable history from the scope control, so it appears with `name: null, status: null` instead. `default_milestone` is whichever milestone's latest **transition** day (a day with a non-zero `opened`/`closed`/`cancelled` — never standing `wip` alone, or an abandoned milestone with stale in-progress issues would stay the default forever) is most recent; ties break toward the milestone whose file was created **later** in real history (via `milestone_windows`, never a numeric or lexicographic id compare — the real shape this matters for is a lower-numbered hotfix milestone opened after a higher-numbered one is already live).

### `config.yml`

```yaml
prefix: PT              # issue ID prefix; derived from the repo name at setup,
                        # confirmed or overridden by the user once (see /setup-tracker)
port: 8766              # board server port
board:
  columns: [backlog, todo, in-progress, in-review, done]
                        # Kanban columns: which, and in what order.
  swimlane: milestone   # milestone | none -- the Swimlanes checkbox's
                        # STARTING value, not a lock
roots:                  # optional -- sibling repos to aggregate into a
                        # read-only cross-project board. Flat list of paths
                        # relative to the repo root; mapping entries are
                        # rejected (a root's id/label are derived, never
                        # configured). Absent or [] -> single-root. See
                        # Multi-root below.
  - ../cairn-ui
```

**`board.columns` selects and orders columns; it does not invent statuses (PT-38).** Each entry must be one of the five column statuses — `backlog`, `todo`, `in-progress`, `in-review`, `done` — with no duplicates and at least one entry. `cancelled` is **rejected**: it is owned by the board's Show-cancelled toggle, and two mechanisms producing one column is exactly the drift this spec keeps closing elsewhere. Omitting a status is legitimate and means what it says — a board configured `[todo, in-progress, done]` does not render backlog issues, and (by the [visible-equals-counted rule](#board)) does not count them either.

**`board.swimlane` sets the Swimlanes checkbox's initial state, then gets out of the way.** `none` starts the board flat; the checkbox still works, and a user's toggle owns the setting for the rest of the session. It is a default, not a lock.

**Invalid config is loud in the lint and soft at runtime — deliberately, not inconsistently.** `cairn check` **errors** on a present-but-invalid `board.columns` / `board.swimlane` (an *absent* key is fine — that is what defaults are for), while the server **falls back** to the default and prints one warning line to stderr naming the offending value. A typo in a config file should stop a lint, not stop you seeing your board. Both postures read the same validator, so they cannot disagree about what "invalid" means.

**Scope, so it isn't re-proposed:** the **primary root's** config governs in [multi-root](#multi-root-pt-3-2026-08-21) — secondary roots are read-only lenses and their `board.*` never reaches the payload. And `cairn snapshot` ignores `board.columns` entirely, always rendering the full status order: a snapshot silently missing a project's hidden statuses would be data loss in the one artifact that exists for reading offline. Board view and canonical rendering are different jobs.

Status vocabulary itself is deliberately **not** configurable in v1 — the skills hard-code the transitions, and a per-project vocabulary would fork them. (This is also why `board.columns` is a *selection* from the fixed vocabulary rather than a place to define new statuses: the issue drawer's status picker is built from that same vocabulary, so a project-defined status would be renderable but not settable.)

### Issue file — complete example

`process/cairn/issues/PT-14.md`:

```markdown
---
id: PT-14
title: Google OAuth login
status: in-progress
milestone: PT-1.0
parent: null
blocked_by: []
assignee: backend-lead
labels: [auth, api]
priority: P1
pr: null
created: 2026-08-14
updated: 2026-08-19
---

A returning user should be able to sign in with their Google account instead of
a password, so first-run friction drops and we stop storing credentials.

## Acceptance criteria

- [ ] `GET /auth/google` redirects to Google's consent screen with the correct scopes
- [ ] An existing email-password user signing in via Google is linked, not duplicated

## Comments

### @qa-engineer — 2026-08-18

Failing acceptance test committed: `tests/auth/test_google.py::test_consent_redirect`.

### @architect — 2026-08-19

Reuse `lib/session/store.py` rather than introducing a second session abstraction.
```

**Authoring convention (POLY-56, ruled 2026-09-26):** the title is a short label; the description paragraph plus the `## Acceptance criteria` `- [ ]` rows above carry the substance. Comments are the log, not the spec. `cairn new --body <text|->` seeds the body in the same atomic write — `-` reads stdin, an omitted flag seeds a skeleton with one empty item. `cairn check` warns, never fails, on a title over 70 chars or an empty description, scoped to open (non-`done`/`cancelled`) issues with no `stage:` — a sub-issue's `stage:` field marks it as carrying its own, narrower convention instead. qa's verdict ticks a row with `cairn check-item <ID> <ordinal>`, not by hand-editing the checkbox.

### Frontmatter schema

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | string | ✅ | Must equal the filename stem. **The filename is authoritative**; `cairn check` errors on a mismatch. Kept in-file so a pasted or moved file is self-describing. |
| `title` | string | ✅ | One line. No trailing period. **≤ 70 chars** — a short label; the substance goes in the body (POLY-56, ruled 2026-09-26). `cairn check` warns, never errors, on a longer title. |
| `status` | enum | ✅ | See [Status vocabulary](#status-vocabulary). |
| `milestone` | string \| null | ✅ | Milestone id (`PT-1.0`, `PT-M2`, `PT-A`). `null` = unassigned. |
| `parent` | id \| null | ✅ | Sub-issue linkage. One level; `cairn new --parent` refuses a sub-issue as parent. The parser tolerates deeper nesting via a hand-edited `parent:`, but the board renders two. |
| `blocked_by` | list[id] | — | Issues that must resolve before this one can start. **Same-root ids only.** An absent key ≡ `[]`. `cairn check` lints dangling refs, self-reference, and cycles. See [Dependencies](#dependencies). |
| `assignee` | string \| null | ✅ | Bare agent role (`backend-lead`) matching a file in `.claude/agents/`, or `@handle` for a human. Replaces Linear's `agent:<role>` labels — attribution becomes a field, not a label. |
| `paths` | list[string] | — | Repo-relative glob patterns the assignee's commits must stay inside (POLY-2). An **absent** key means undeclared — opt-in, not a hard gate — distinct from an explicit `[]` ("may touch nothing"). `cairn check` validates shape only, never existence. See [Path ownership](#path-ownership-poly-2). |
| `stage` | `plan` \| `execute` \| `review` \| absent | — | **Sub-issues only** (POLY-3). Requires a non-null `parent`; `cairn check` errors otherwise. |
| `estimate.cost_usd` | decimal string > 0 \| absent | — | Sub-issue effort estimate, dollars (POLY-34, kickoff § 2.12; supersedes the token-axis estimate as the field `ratio`/bloat drive on). Quoted decimal string — the YAML subset has no float type. `cairn set` coerces a bare number (`3` → `"3.00"`). |
| `estimate.tokens` | int > 0 \| absent | — | Sub-issue effort estimate, tokens — **optional secondary** (POLY-34): still validated and carried into the calibration record, drives nothing. Flat dotted key, not a nested map — see [Effort estimation](#effort-estimation-poly-3). |
| `estimate.gate_cycles` | int ≥ 0 \| absent | — | Sub-issue effort estimate, gate cycles (one red→green pass or one review round). |
| `actual.cost_usd` | decimal string ≥ 0 \| absent | — | Written by `cairn close`, 4dp, never by hand. `null` when an unpriced model appears in the window (never partial, never `0`). Same non-`done` restriction as `actual.tokens`. |
| `actual.tokens` | int ≥ 0 \| absent | — | Written by `cairn close`, never by hand — secondary. `cairn check` errors if set while `status` isn't `done`. |
| `actual.gate_cycles` | int ≥ 0 \| absent | — | Written by `cairn close`. Same non-`done` restriction as `actual.tokens`. |
| `actual.wall_clock` | int ≥ 0 \| absent | — | Minutes, window start → assignee's last commit in the window. Written by `cairn close`; absent (not `0`) with zero commits by the assignee in the window; recorded, never compared against a bound. |
| `ratio` | decimal string \| absent | — | **Cost ratio** (POLY-34): `actual.cost_usd / estimate.cost_usd`, 2dp, quoted (the YAML subset has no float type). Present iff both `actual.cost_usd` and `estimate.cost_usd` are set; `cairn check` errors on a `ratio` without both cost operands — a token-only pair is no longer sufficient. |
| `labels` | list[string] | ✅ | Free-form, lowercase-kebab. May be `[]`. |
| `priority` | `P0`–`P3` \| null | — | Backlog ordering only. Not a due date. |
| `pr` | url \| null | — | Written by `/finish-feature`. Lets the board link out. |
| `created` | date | ✅ | `YYYY-MM-DD`. |
| `updated` | date | ✅ | `YYYY-MM-DD`. |

**Dates are date-only, everywhere.** Precise timestamps are git's job (`git log --follow <file>`). `updated` earns its place only because `git checkout` resets file mtimes, so mtime can't order issues across clones.

**Deliberately absent, so they don't get re-proposed:** `branch` (derivable — `feature/pt-14-<slug>`), and `major` on issues (derivable via `milestone` → milestone file → `major`; two sources would drift). **`estimate` is no longer on this list** — POLY-3 (kickoff § 2.12) rescinds the prior "the workflow never reads one" clause: the workflow now reads `estimate.*` at `cairn close` (ratio, bloat) and at `cairn estimate` (reference classes). See [Effort estimation](#effort-estimation-poly-3).

### Effort estimation (POLY-3)

Full design: `scripts/cairn/docs/estimation.md` (architect's design note, approved
`de28e82`; the cost axis is POLY-34's §0, gate-1 ruling `e4c73bf`). Sub-issues
carry an `estimate.*`/`actual.*`/`ratio` block (schema above); `cairn close
<ID>` pulls actuals for the sub-issue's assignee from the OTel receiver
(`token_actuals`, priced from `scripts/cairn/prices.json`) and the per-agent
commit log (`gate_cycle_actuals`), writes `actual.*`/`ratio`/`status: done`,
adds the `bloat` label when gate cycles overrun the estimate (or, once
`config.yml` → `estimation.bloat_ratio` is set, when the **cost** ratio
does), and appends a calibration record to
`process/cairn/metrics/calibration.jsonl`. `cairn estimate <ID>` queries
those calibration records for the closest reference classes (same stage +
assignee, then same stage + shared labels) to seed a new estimate, on the
cost axis (dollars), with raw tokens kept as a printed secondary.
`estimation.bloat_ratio` ships unset; the cost-ratio bloat rule stays skipped
until POLY-A's baseline sets it.

### Milestone file

`process/cairn/milestones/PT-1.0.md`:

```markdown
---
id: PT-1.0
name: MVP
kind: product          # product | process
major: PT-V1
status: planned        # planned | in-progress | paused | done | cancelled
target_tag: v1.0.0
ga: true               # exactly one development milestone per major carries ga: true
after: [PT-0.9]        # optional: the milestones this one comes after
---

**Definition of done:** a new user can sign up, log in, and complete the core loop
end to end on staging, with the acceptance suite green.

## Comments

### @mosko — 2026-08-24

A milestone/major file MAY carry a `## Comments` section (PT-51) — identical
format, parser, and author vocabulary as an issue's (see [Comment
format](#comment-format) below). No second convention.
```

Definition milestones (`A — Bootstrap & Research`, `B — Plan`) use `kind: process`, `target_tag: null`, `ga: false`.

### Milestone order

Every place that lists milestones uses one order: the board's lanes (with or without issues), its milestone selects and the list view's Milestone column, and the token chart's milestone bars. Three keys, in this order:

1. **State.** In-progress first, then planned (and `paused`), then `done` and `cancelled`, then archived milestones, whatever their status.
2. **`after:`** Inside a state group, a milestone sorts after every milestone its `after:` field names. The field is optional: a list of milestone ids, the milestones this one runs after. An `after:` id in another state group does not move it; the state comes first. `cairn check` refuses a value that is not a list, an id that names no milestone (live or archived), a milestone naming itself, and a cycle.
3. **Id.** Ties fall back to a natural order of the id: digit runs compare as numbers, so `PT-M2` < `PT-M2a` < `PT-M3` < `PT-M10` and `PT-1.2` < `PT-1.10`.

A lane or bar naming a milestone that has no file sorts after every known milestone, in natural order. Issues with no milestone, the `(none)` lane, come last. The order is computed twice, in `board/board-logic.js` (`milestoneOrder`) and `cairnlib/milestone_order.py` (`milestone_order`); both are tested on the same case list.

### Milestone ids — definition vs. development

Milestones come in two flavours, distinguished by `kind:`. **The id shape and the kind must agree** — `cairn check` errors when they don't.

| Flavour | `kind:` | Id shape | Examples | Tags a release? |
|---|---|---|---|---|
| **Definition** — the phases that produce the artifacts (Bootstrap & Research → PRD; Plan → ARCH + SECURITY) | `process` | the repo prefix, then one capital letter, optionally one lowercase subdivision suffix | `PT-A`, `PT-B`, `PT-C`, `PT-Aa`, `PT-Ab` | never (`target_tag: null`, `ga: false`) |
| **Development** — the scope chunks that build the product | `product` | the repo prefix, then a version string or `M<n>` (optionally subdivided) | `PT-1.0`, `PT-0.6`, `PT-0.5.1`, `PT-M0`, `PT-M0a` | version-named ones do (`target_tag: v1.0.0`) |

A fresh project bootstraps with `PT-A — Bootstrap & Research` and `PT-B — Plan`; its first development milestone is `PT-M0`, or better, a version-named one.

**`M` and `V` are reserved.** `M<n>` means development, always, and `V<n>` is a major line — so both letters are skipped in the definition sequence (`… K`, `L`, `N` … `U`, `W` …), making "M means development" and "V means major" absolute at the cost of two letters out of 26. `V` joined `M` in 0.6.1 (PT-28), when prefixing put majors and milestones in one namespace: without it, `PT-V` (a definition milestone) sits one character from `PT-V1` (a major). The four shapes never formally collide even without the reservation, but formally-unambiguous and readable-at-a-glance are different properties, and the second one is what prefixing is for.

**Prefer version-named ids for anything that tags.** `M<n>` is an ordinal carrying no version information, so a milestone that will cut a release is named for the release (`PT-1.0` → `v1.0.0`) — that is what keeps **milestone ↔ `target_tag` 1:1** ([WORKFLOW.md → Versioning scheme](WORKFLOW.md#versioning-scheme)). `M<n>` is for development milestones that don't tag one.

**Any release granularity is legitimate** (ruled 2026-08-23). A development milestone's id sits at whatever granularity the release it cuts does — `PT-0.6` → `v0.6.0` (a feature milestone, moving MINOR) and `PT-0.6.1` → `v0.6.1` (a patch milestone, moving PATCH) are both correct, and the id-shape regex accepts both. What is 1:1 is milestone ↔ tag, never milestone ↔ `MAJOR.MINOR`: the earlier wording said the latter, which the `0.5.1` / `0.6.1` / `0.6.2` milestones had already outgrown. A patch milestone is a separate release with its own tag, not a split of one release across two milestones — the thing [Model A](WORKFLOW.md#versioning-scheme) actually forbids.

**Subdivision** works the same in both flavours: append one lowercase letter — `PT-Aa` / `PT-Ab`, `PT-M0a` / `PT-M0b`. Each subdivision is its own file.

**The enum keeps its old values.** `kind:` stays `process` | `product` — renaming to `definition` | `development` would be a data migration across every repo, the board, and the skills for a vocabulary gain. Prose says *definition* / *development*; the file says `process` / `product`.

**`cairn check` enforces the pairing.** The regexes are built from `config.yml`'s `prefix:`, with `<P>` standing for that value:

```
definition  (kind: process)   ^<P>-(?!M|V)[A-Z][a-z]?$
development (kind: product)   ^<P>-(?:M\d+[a-z]?|\d+\.\d+(?:\.\d+)?)$
major                         ^<P>-V\d+$
issue                         ^<P>-\d+[a-z]?$
```

**The regexes are built from `config.yml`'s `prefix:`, never a literal.** That makes a missing, malformed, or non-`^[A-Z]{2,5}$` prefix a hard lint error — `check_repo` otherwise tolerates an absent `config.yml`, and a lint that quietly stops linting is worse than no lint. It also means the four shapes are separable by the first character class after the prefix: a digit is an issue (an issue may end in one lowercase letter — a sub-issue, see [Sub-issues](#sub-issues)) or a development milestone (dot), `V`+digit is a major, `M`+digit is a development milestone, and any other capital is a definition milestone.

Four errors: (1) `kind: process` on a development-shaped id; (2) `kind: product` on a definition-shaped id; (3) an id matching neither shape (`mvp`, `PT-V`, `PT-1.0-rc`); (4) `kind:` missing or not one of `product` | `process` — the id rule is meaningless without it and there is no safe default. Nothing here constrains `target_tag` or `ga` against the id shape: an `M<n>` milestone that never tags is legitimate.

**No grandfather clause** (ruled 2026-08-21 for letter milestones, reaffirmed 2026-08-22 for prefixed ids). A repo seeded before 0.6 carries `M0`/`M1` with `kind: process`; a repo seeded before 0.6.1 carries bare ids on majors and milestones. Both fail the lint, intentionally — a permanent exception would mean `M0` might be a definition milestone forever, and a bare `0.5` might belong to any repo, which are the exact ambiguities these conventions delete. **Migration is a command, not a recipe:** `cairn migrate prefix-ids --dry-run` to review, then without the flag to apply. It is idempotent and safe to re-run after an interruption. The break is lint-only — an unmigrated repo's board and CLI keep working, only `cairn check` fails.

### Major file

`process/cairn/majors/PT-V1.md`:

```markdown
---
id: PT-V1
status: in-progress    # planned | in-progress | paused | done | cancelled
owner: mosko
target_ship: null
health: on-track       # on-track | at-risk | off-track
---

Founding major line. Starts at MAJOR 0; `1.0` is the GA-designated milestone.
```

A major file, too, may carry a `## Comments` section (PT-51) — same schema as the milestone example above, one convention for both record types.

**`<PREFIX>-V<N>` names the line by the major version it culminates in (ruled 2026-08-23, PT-41).** A line is `V1` from its very first `0.x` commit — the name states where it is *going*, not where it is. `PT-V1` shipping `v0.6.2` is therefore correct and expected, not a mislabel: `V1` is precisely "the line whose GA milestone tags `v1.0.0`", and `0.x` releases are its pre-GA scope chunks (semver's reserved no-compatibility-promise zone — [WORKFLOW.md → Versioning scheme](WORKFLOW.md#versioning-scheme)).

Two alternatives were considered and rejected. **`PT-V0` now, renamed to `PT-V1` at GA** makes the id honest at a glance, but pays a full id migration *twice* — including one at the most delicate moment in a line's life — destroys the stability that makes ids safe to reference from every milestone file, and leaves a line named `V0` cutting `1.0.0`, contradicting the GA convention. **`PT-V1.x`** reads as a range but needs a literal `x` inside an id shape, sits one character from a development-milestone id (`PT-1.0`), and is arguably *less* accurate — the `V1` line contains every `0.x` release too, not only the `1.x` ones. Keeping the id stable and defining it in one sentence beats renaming the thing every other file points at.

**Exactly one milestone per major may carry `ga: true`, and its `target_tag` must be `v<N>.0.0`** for that major's `N`. `cairn check` enforces both. **Zero is legal** — a young major that hasn't designated GA yet is a normal state, not an error; the designation is a planning act (WORKFLOW.md → GA is designated at planning time), and a lint that demanded it would fire on every repo the day it was created.

### Milestone / major status vocabulary

**One enum for both, sharing the issue cycle's `done` (ruled 2026-08-23, PT-39):**

```
planned | in-progress | paused | done | cancelled
```

Milestones and majors are the same kind of thing at different scales — a scope container with a
lifecycle — so they take one vocabulary, not two that overlap by four values out of five. It
shares `done` and `cancelled` with the [issue vocabulary](#status-vocabulary) deliberately: two
records meaning "finished" must not spell it two ways. It does **not** share `backlog`,
`todo`, or `in-review`, none of which a container has.

Before 0.7.0 the two schemas disagreed with each other *and* with reality: milestones documented
`completed` while majors documented `active`, and nothing linted either — which is how a live
milestone came to carry `status: active`, a value its own documented enum never contained.
`cairn check` now validates both against this enum, and `cairn set <milestone-or-major-id>
status=done` is the one way to mark one finished.

**No grandfather clause**, the same call as [prefixed ids](#milestone-ids--definition-vs-development):
`completed` and `active` fail the lint. The break is lint-only: an unmigrated repo's
board and CLI keep working (the board renders an unknown status via its label fallback, never
`undefined`), only `cairn check` fails.

### Status vocabulary

| Slug | Meaning | Kanban column |
|---|---|---|
| `backlog` | Scoped, not queued | 1 |
| `todo` | Queued for this milestone | 2 |
| `in-progress` | A feature branch is open (`/start-feature` sets it) | 3 |
| `in-review` | PR open with Validate or a review still to finish (`/finish-feature` step 4) | 4 |
| `done` | Merged (`/merge-pr` sets it) | 5 |
| `cancelled` | Dropped | hidden behind a filter |

`cancelled` gets no column: a dead card sitting in a live column is noise, and the count it inflates is the one people read.

### Comment format

Comments append to the end of the file, under a single `## Comments` heading, oldest first — see the issue-file example above.

**Not issue-only.** Milestone and major files use the identical `## Comments` schema, parser (`split_comments`), and author vocabulary (PT-51) — there is no second comment convention for records. `cairn comment <id>` resolves any id (issue, milestone, major, live or archived) via the same six-subdir lookup `cairn set` already uses. One difference: `append_comment` bumps an issue's `updated` field on every comment, but never a record's — records have no `updated` field in their schema at all (see [Frontmatter schema](#frontmatter-schema)), so the bump is gated on "is this an issue-shaped file", not applied unconditionally.

**Parser rule:** everything after the first line matching `^## Comments\s*$` is the comment log. A new comment starts at a line matching **exactly** `^### @([a-z0-9][a-z0-9-]*) — (\d{4}-\d{2}-\d{2})\s*$`; its body runs to the next such line or EOF. Any other `###` line is body content, including `###` headings inside a comment body. The em dash is required — it is what makes the delimiter unambiguous against ordinary headings.

**Author vocabulary:** an agent role (`@backend-lead`, `@qa-engineer`, …), a human handle (`@mosko`), or `@board` for a comment authored from the board UI by a human who didn't set a handle.

This shape lets an agent append a comment with a **plain `Edit`** — the anchor is the last line of the file — while a regex still splits the log reliably.

**Union merge on rebase (POLY-4).** `process/cairn/issues/*.md merge=union` in the repo-root `.gitattributes` lets two teammates' concurrent, uncommitted comment appends merge cleanly on rebase instead of conflicting — safe because comments are strictly append-only. Union merge never conflicts at the git level, though — it keeps both sides' lines unconditionally — so two concurrent frontmatter edits above `## Comments` (including `updated:`, which `cairn comment` bumps on every comment) merge into a duplicate key instead of a clean 3-way resolution. That surfaces loudly, not silently: cairn's YAML parser (and `cairn check`) rejects the merged file, and the fix is by hand — drop the stale `updated:` line (or whichever key duplicated).

### Sub-issues

A sub-issue is an ordinary issue file with `parent: PT-14`. It has its own status and can be assigned independently. The board renders a `2/3` badge on the parent and nests children in the detail drawer. There is no separate file type and no ordering field — children sort by ID — numeric, then letter (`PT-14` < `PT-14a` < `PT-14b` < `PT-15`). `cairn check` errors when a suffixed id's `parent:` is not its own stem minus the letter.

### Dependencies

An issue may declare others as blocking it: `blocked_by: [PT-9, PT-12]`. The relation is stored one-directionally and derived in both directions at read time — nothing writes a reverse `blocks` field, because two stored sides of one relation is two things to keep in agreement.

**Same-root only (ruled 2026-08-22).** An entry resolves within its own root; an id from another root is dangling. Ids are unique only within a repo and `cairn check` runs per-root, so a cross-root edge could never be validated by the lint whose job is exactly that guarantee. `parent` is same-root-only by identical construction.

**A blocker that is `done` or `cancelled` is resolved, not an error.** The entry stays; "resolved" is computed at render time. Erasing a blocker on completion would make the field self-erasing and destroy the dependency record.

**Blocking is informational — nothing refuses or warns (ruled 2026-08-22).** Moving a blocked issue to `in-progress` is allowed on the board, through `cairn set`, and through `/start-feature`. Enforcement would need the same predicate at three write paths and is unenforceable against a plain `Edit`, which is fully supported here — a rule the files can bypass teaches confidence the system cannot honour. The board shows open blockers on the card and in the drawer; that is where the decision is made.

`cairn check` errors on a dangling reference, a self-reference, and any dependency cycle (reported once per cycle, with the full path). Self-references and dangling refs are excluded from the cycle walk, so one typo yields one error.

### Path ownership (POLY-2)

Worktree isolation guarantees one writer per checkout, but several agents push to the same feature branch over the course of a loop. An issue's `paths:` (which always include the issue's own file), unioned with the `paths:` of every other issue sharing its `parent` and `assignee`, declares the repo-relative globs its assignee's commits may touch; `cairn guard-push <ID>` checks that declaration at push time, not at commit time — every agent's own worktree protocol (`process/WORKFLOW.md` → Worktree protocol) runs it immediately before `git push` and skips the push on a non-zero exit.

**Opt-in, not a hard gate (kickoff decision, `docs/project_kickoff.md` § 2.1).** An issue with no `paths:` key passes `guard-push` with a warning on stderr, exit 0 — most sub-issues never need this, and a repo that predates POLY-2 keeps working unchanged. Declaring `paths: []` is a different, explicit state: "this assignee may touch nothing," never conflated with "undeclared."

**`cairn guard-push <ID>` (ruled by the architect, gate-1, POLY-2):**

- **Range.** `<head>` is the `--head <sha>` argument, or `HEAD` without it; a `--head` that names no commit is exit 2. `base = git merge-base <main-ref> <head>`, where `<main-ref>` is `origin/main` if it resolves, else local `main`; neither resolving is exit 2. The range is `base..<head>`.
- **Per commit, not net.** Every non-merge commit in the range is judged by the files it touches (`--no-merges --no-renames`), so a path added and then removed still counts. Merges are never squashed, so that path stays readable in `main`'s history.
- **Merge commits.** A merge commit is judged by its combined diff (`git log --merges --cc --name-only`), which lists only paths that differ from **every** parent. A clean merge of `main`, or a conflict resolved by taking one side verbatim, lists nothing. A path the merge result has and no parent has counts as added.
- **Attribution.** Files touched by commits whose author name (`%an`) equals the issue's **assignee**, exactly — keyed on the issue, never on the invoking identity, so the lead can audit a teammate's commits from the main checkout. A teammate's git `user.name` is its plain role name (`process/WORKFLOW.md` → per-agent git identity); a suffixed name matches no assignee. `--no-renames` lists both sides of a rename; deletions count as touches.
- **Always allowed.** The issue's own file (`process/cairn/issues/<ID>.md`) and the own file of each same-parent, same-assignee sibling. The parent's issue file and `archive/issues/<ID>.md` are not. A sub-issue's scope never includes its parent's `paths:`; when work moves, the lead adds the path to the sub-issue with `cairn set <sub> paths=…` before the push.
- **Leaked hand-offs.** A file the assignee **added** under `process/` that is neither a tracker record (`process/cairn/{issues,milestones,majors,archive,reviews}/`) nor a named process doc fails whatever `paths:` says, including a file added inside a merge commit.
- **Glob semantics.** Patterns are repo-relative, `/`-separated. `**` as a WHOLE segment matches zero or more segments (`src/auth/**` matches `src/auth/a.py` and `src/auth/x/y.py`, not `src/authz/a.py`). `*` matches within one segment, never crossing `/`; `?` matches one non-`/` char. No `[...]` classes, no special-casing of dotfiles. A pattern with no wildcards matches exactly one path. A hand-typed `paths:` entry that **starts with `*`** (`*.py`, `**/**`) must be **quoted** (`"*.py"`, `"**/**"`) — unquoted, cairn's YAML-subset parser reads a leading `*` as an alias, not a glob, and rejects it before `guard-push`'s own glob validation ever runs (POLY-9). `cairn new --paths` / `cairn set paths=` already quote such entries when writing, so this only bites a hand edit.
- **Exit codes.** `0` pass (including every opt-out below); `1` stray files, listed sorted, one per line, in two labelled groups: **in the net diff**, and **touched, then reverted — still in history**. A stray in history can be removed only by rewriting commits that are not yet pushed; once it is pushed, the lead takes it to the Principal, and the assignee has no waiver. `2` usage/config error (unknown id, unresolvable base or `--head`, or `paths:` set with a null assignee — nothing to attribute to).
- **Opt-outs, all exit 0:** no `paths:` declared (warn only); assignee is an `@handle` (a human is not under the protocol); assignee has zero commits in the range.
- **What it does not check.** It is a guard against careless pushes, not a security boundary. Author names are set freely with `git config`. It reads `paths:`, `assignee:` and the sibling set from the issue files in the tree it audits, which the assignee can edit. It runs only when invoked. Branch protection, the strict `cairn` check, gitleaks over every commit, and review are the controls that hold against a deliberate actor.

**The `pre-push` hook (`.githooks/pre-push`, body `cairn hook-pre-push`).** It runs `guard-push` on every push, so a refusal stops the push whatever command line led to it. Only `git push --no-verify` gets past it, and using that needs the Principal's word, asked through the lead, each time. It is a guard against careless pushes, with the same limits as `guard-push` (forgeable author names, local remote-tracking refs).

- **Which refs.** Git hands the hook one line per ref. A remote ref `refs/heads/worktree-*` is refused, because that branch is local scaffolding. Every other ref outside `refs/heads/feature/` passes untouched: tags, deletions, `phase/*`, `metrics`.
- **Which code runs.** `core.hooksPath` is the relative `.githooks`, written to the shared `.git/config` by the SessionStart hook. Git resolves it against the worktree the hook runs in, so each worktree runs the hooks of its own checkout. A worktree whose checkout predates `.githooks/pre-push` has no pre-push hook and pushes unchecked until it pulls the branch; the worktree protocol's `git pull --rebase` before each step brings it in. The shim runs that same worktree's `cairn.py`, so the hook and the code it calls always come from one checkout. If the value were ever absolute, pointing at the main checkout, the shim would still run the pushing worktree's `cairn.py`. In a linked worktree, a missing `cairn.py` or a `cairn` without `hook-pre-push` (a branch older than the hook) refuses a `feature/*` push with "merge main". In the main checkout both pass.
- **Fast-forward only.** A `feature/*` push whose remote sha is not an ancestor of the pushed sha is refused.
- **Identity.** A `user.name` set in the shared repo config (`git config --local`) is refused, because every checkout would commit under it. In a linked worktree, `git config --worktree user.name` must be set and must equal a role stem in `.claude/agents/`.
- **Whose commits.** The family is the branch's issue id (`feature/poly-79-…` → `POLY-79`, lettered ids included) and every issue whose `parent` is that id. For each distinct commit author in `merge-base(<main-ref>, <pushed sha>)..<pushed sha>`, an author who is the `assignee` of family issues gets one `guard-push --head <pushed sha>`. That run is against the union of the `paths:` (and own files) of every family **sub-issue** the author holds. The parent issue's whole-loop `paths:` count only when the parent is all the author holds. An author with an `@agents.polycarpic.local` email who holds no family issue is refused. Other authors, such as the Principal's identity, select nothing. So the lead's push of a teammate's commits is judged, and the lead's own commits pass.
- **Which scope.** `paths:`, `assignee:` and siblings are read from `refs/remotes/origin/<branch>`, the copy of the branch as of the last fetch, not from the working tree. An issue present in the working tree but absent from that copy is refused with "fetch and push again", except for a **filing**. A filing is a push from the main checkout in which the commit adding that issue file is in the pushed range (`origin/<branch>..<pushed sha>`), its author is not an agent, and no commit in that range is an agent's. That is how the lead pushes a newly filed sub-issue. With no such ref, a linked worktree is refused, and the main checkout falls back to its working tree with a warning.

`cairn check` validates a declared `paths:` list for **shape only, never existence** — a feature creates its own files, so a glob naming a not-yet-created path is normal. Each entry must be a non-empty string, must not start with `/`, must not contain `\`, must not contain a `..` segment, and must not fuse `**` with other characters in the same segment (`a**b`).

### Archive

`process/cairn/archive/` holds the same files, moved. The board reads the live directories only, unless you ask for more — **Show archived** (default off) refetches with `?archived=1` and folds archived records back in. Layout:

```
archive/issues/PT-14.md        issues       (PT-50)
archive/milestones/PT-0.4.md   milestones   (PT-39)
archive/majors/PT-V0.md        majors       (PT-39)
```

**Reversed 2026-08-24, PT-50: issues now move to `archive/issues/`, matching milestones and majors.** The earlier reasoning ("stay flat — `_dir_glob` is non-recursive, so the two subdirectories are invisible to every existing glob and cost no migration") held only while no migration existed to pay for; once one did, the flat layout was the odd one out among three record types, not the cheap default. `cairn migrate archive-issues [--dry-run]` moves every legacy `archive/*.md` file into `archive/issues/` — filesystem-only, no bytes rewritten inside any file, idempotent, safe to re-run after an interruption.

**The engine reads `archive/issues/` only (PT-52, same day, pulled into 0.7.1 before it shipped).** PT-50's transition posture — every read site accepting both layouts while the break stayed lint-only — was deliberately temporary; PT-52 deleted the legacy leg before 0.7.1 ever released, so no repo instantiated from this template ran with the dual-read live. A file left at the legacy flat `archive/*.md` path is not merely unlinted, it is **invisible**: absent from the board (`?archived=1` included), uncounted by id allocation, and unresolvable by `parent`/`blocked_by`/`milestone:` reference resolution — a reference to it dangles. `cairn check` still errors on it, first in the list, naming the count and the exact fix command; a dangling-reference error caused by the same file is reported too, as a separate, cascading symptom. `cairn new` (CLI) and `POST /api/issue` (HTTP) additionally **refuse to allocate a new id at all** while any legacy file remains — id allocation counts `archive/issues/` only, so proceeding could re-issue an id an invisible archived issue already holds, which the migration afterward could not repair. The guard is self-clearing: run `scripts/cairn/cairn migrate archive-issues --dry-run` (then without the flag) and both the lint error and the allocation refusal disappear. Archiving is invoked explicitly — **exactly one selector, always**, and `--dry-run` previews any of them:

```
scripts/cairn/cairn archive --done-before 2026-06-01   # issues, by date
scripts/cairn/cairn archive --milestone PT-0.4         # a milestone + its issues
scripts/cairn/cairn archive --major PT-V0              # a major + its milestones
```

It exists so a three-year-old project doesn't parse 1,400 files per request — **not** because anything expires. (Measured 2026-08-23: 1,400 archived issues cost ~83 ms to parse, against ~3 ms for a live-only board payload. That 28× gap is why the default board payload never opens `archive/`.) Archived records remain in git, remain greppable, and can be moved back with `git mv`. Their IDs are never reused, and `cairn check` resolves `parent` / `blocked_by` / `milestone:` / `major:` references against the archive directories as well as the live ones — archiving a record never dangles a reference to it.

**Archiving never sweeps issues out from under a live milestone (ruled 2026-08-23, PT-39).** Every selector enforces it: `--done-before` *skips* an issue whose milestone isn't `done`/`cancelled` (printing why), and `--milestone` / `--major` *refuse* outright unless the record itself and everything under it is `done`/`cancelled` — validated before any file moves, so a partially-archived major is not a reachable state. `cairn check` errors on an archived issue whose milestone is not `done`/`cancelled`, which closes the hand-`git mv` bypass.

That invariant is not hygiene — it is what lets the board's arithmetic stay honest without paying the 83 ms above. Because a non-done milestone's live issues *are* all of its issues, `n/m done` computed from the live tree alone is the whole count, so the board never has to open `archive/` to be correct. A **done** milestone is the other half: it has no meaningful ratio left to show, so it reports completion and release state instead of a count — which is why a fully-archived milestone can never report `0/0 done`. That rendering is the board's side of the same ruling and lands with it.

---

## ID scheme and collision-free allocation

**Format:** `<PREFIX>-<n>` — `PT-14`. Prefix from `config.yml`; `n` a plain incrementing integer. **Ruled 2026-08-19:** `/setup-tracker` derives the prefix from the repo name (`project_template` → `PT`) and asks the user to confirm or override it — once, at setup, never again. Two projects sharing a prefix is harmless (IDs never leave their repo) but confusing when pasting between sessions, and one prompt is cheaper than the confusion. Readable in branch names (`feature/pt-14-google-oauth`), commit subjects (`feat(PT-14): …`), and conversation. No ULIDs, no hashes — an ID a human has to read aloud is worth the allocation work.

**Sub-issues** (POLY-51): `cairn new --parent PT-14` allocates `PT-14a`, `PT-14b`, … in creation order over `issues/` and `archive/issues/`; letters are never reused, `z` is the last (the 27th child is an error), and a sub-issue cannot itself be a parent. Top-level issues keep the numeric counter; suffixed ids never advance it. Sub-issues created before POLY-51 keep their numbered ids; both forms are valid.

**The race:** `max(existing) + 1` by directory scan is not atomic — two agents scanning concurrently both see `14`, both write `PT-15.md`, one silently clobbers the other. The fix has four layers:

1. **Within a worktree — atomic claim.** `cairn new` computes `max + 1` over `issues/` **and** `archive/` (archived IDs are never reused), then creates the file with `O_CREAT|O_EXCL`, incrementing and retrying up to 50 times. `O_EXCL` is atomic on every filesystem the template targets, so the loser of a race gets `PT-16` rather than a lost write. This is the one operation that cannot be done safely with a plain `Write`, and the main reason the CLI exists.

2. **One allocator — the main checkout.** `cairn new`, sub-issue letters and the board's `POST /api/issue` refuse to allocate when the **data dir** sits in a linked worktree (`git rev-parse --git-dir` differs from `--git-common-dir`, run in the data dir, never judged by the process cwd). A teammate hands the draft (title, parent, paths, body) to the lead, who files it from the main checkout. Outside git, allocation is allowed. A hand-written issue file bypasses this; the layers below catch the collision it can cause.

3. **Across branches — a warning, never an error.** `cairn check`, and `cairn new` after each allocation, read every `refs/remotes/origin/*` tip with `git ls-tree` over `issues/` and `archive/issues/`. `cairn check` warns on a stem held by two or more refs, absent from `origin/main`, whose `title:` differs. `cairn new` warns when a ref already holds the id it just allocated. The check reads local remote-tracking refs, so it is only as fresh as the last fetch. It stays a warning because, as an error, it would fail one branch's required check on a push to another branch.

4. **At merge — git is the detector.** Two branches that each add `PT-15.md` produce an **add/add conflict**; resolution is `git mv` on one file plus a one-line `id:` edit, because the file is self-describing and nothing else references the ID except the branch name and commit trailers.

Within one tree, `cairn check` **errors** on a stem present in both `issues/` and `archive/issues/`: one id, one file. Archiving moves the file, so a tree holding both is a half-done move or a copy.

**Rejected: a counter file** (`process/cairn/.counter`) — a second source of truth that conflicts on *every* concurrent branch rather than only on genuine collisions, and can drift from the directory it describes. Deriving `max` from the directory means the directory is always right.

---

## Hierarchy mapping

One file type per durable layer of the [version-driven hierarchy](WORKFLOW.md#versioning-scheme), nothing for the heuristic one.

A major owns milestones; a milestone owns issues; an issue owns sub-issues. **One issue = one PR = one Implement→Validate loop.**

| Concept | Cairn artifact | Version digit |
|---|---|---|
| Major version line (`PT-V1`, `PT-V2`, concurrent) | `majors/<prefix>-V<n>.md` | **MAJOR** |
| Milestone (development, named by target version) | `milestones/<prefix>-<version>.md`, `kind: product` | **MINOR**, or **PATCH** for a patch milestone — the digit its `target_tag` moves |
| Milestone (development, unversioned ordinal) | `milestones/<prefix>-M<n>.md`, `kind: product` | — (untagged unless `target_tag` is set) |
| Milestone (definition: Bootstrap & Research, Plan) | `milestones/<prefix>-<letter>.md`, `kind: process` | — (untagged) |
| Feature | `issues/<ID>.md` | — (identity = ID + PR + release notes) |
| Sub-issue | `issues/<ID>.md` with `parent:` | — |
| Hotfix | `issues/<ID>.md` on the milestone it patches, or a patch milestone grouping a batch of them | **PATCH** |
| Session Cycle | **none, by design** | — |

Concurrent majors fall out for free: `majors/PT-V1.md` and `majors/PT-V2.md` both `status: in-progress`, each with its own milestones, in one repo, on one board with a major selector.

---

## Relationship to `STATE.md`

The one place cairn overlapped an existing artifact. **Ruled 2026-08-19: the overlap dissolves** — `STATE.md`'s hand-maintained *Major line*, *Roadmap*, and *Features* tables were removed, and the Completed-table rolloff ritual retired with them (its only purpose was bounding a duplicate).

**Division of labour.** Durable work state — majors, milestones, issues — lives in `process/cairn/`. `STATE.md` keeps only what cairn deliberately does *not* model: **Current Phase**, **Active Feature**, and **Releases**, plus a board pointer and, optionally, a snapshot appended at milestone close (the Session Cycles history table was retired 2026-08-22 — session history lives in issue comments, the git log, and PRs):

```
scripts/cairn/cairn snapshot >> process/STATE.md
```

The snapshot exists for offline reading (a plane, a cold session before the board is up); it is a rendering, never an input.

---

## Engine

### Stack

**Python 3 standard library, no dependencies, no build step.** Same choice as `scripts/serve-docs.py`: macOS ships `python3`, and a second toolchain would be one more thing to install before the board renders.

- **YAML:** a ~60-line strict-subset parser inside `cairn.py`, handling what the schema uses — scalars, quoted strings, `null`, flow lists (`[a, b]`), block lists — and **erroring loudly** on anything else. PyYAML is never imported, not even optionally: an "import it if present" path means two parse behaviours and a bug that reproduces on one machine only.
- **Frontend:** one `board.html` + vanilla `board.js` + `board.css`, plus vendored `marked`/`DOMPurify`. No framework, no bundler, no CDN — the board works offline, matching the `vendor-mermaid.sh` precedent.

*Alternatives rejected:* Node and Deno/Bun (not guaranteed present on macOS), Go (needs a toolchain and a build step, and makes the in-template copy a binary artifact). Python's only cost is startup latency on a local board nobody is benchmarking.

### Lifecycle

```
/cairn                    # skill: backgrounds the server under the Claude session,
                          # cleaned up on /exit; probes for a running instance first
scripts/cairn/cairn serve # direct invocation, foreground, request logs
CAIRN_PORT=8899 … serve   # port override
```

**Session-bound by default** (mirrors `/serve-docs`), **persistent-capable** via the direct invocation in your own terminal or under `launchd`. The server holds no state, so the two modes are indistinguishable to the data.

**Separate server and port from `serve-docs`** — docs on `8765`, cairn on `8766`. Merging them would couple the docs review loop to the tracker and drag `docs/` into any future cairn spin-off. Both are one-line skills, and the board header links to `:8765` when it responds.

**Engine staleness (PT-49).** The data half of "the board is a stateless lens" was always true — `/api/board` re-parses `process/cairn/` on every request. The **process** half wasn't: a server started before a `cairn.py` upgrade keeps running the old code until it's restarted, silently. At server construction, `make_server` fingerprints `cairn.py` itself (content sha256, not a git hash — an uncommitted edit has no commit to name) and holds that as the boot stamp. Every `/api/board` build re-stats the file and, only on a stat mismatch, re-hashes it; `/api/board` always carries a top-level `engine: {source_sha, started_at, stale}`, folded into the response's `ETag` so a stale flip is never masked by a `304`. The `/cairn` skill auto-restarts a server it detects as stale (safe: the server holds no state); a server started outside the skill instead shows a persistent banner on the board naming the fix (`/cairn stop`, then `/cairn`) — the board keeps serving real data throughout, since only the process's *behaviour*, not the data it reads, can be stale.

### API surface

Six endpoints. All bind `127.0.0.1`, no auth — same posture as `serve-docs.py`.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/board` | Full parsed state: majors, milestones, issues (without comment bodies), plus the resolved `columns` / `swimlane`. **`?archived=1`** (the only accepted spelling — anything else is off) additionally reads all three archive directories; without it, `archive/` is never opened at all. Every record always carries `archived: true\|false`. A top-level `engine: {source_sha, started_at, stale}` (PT-49 — see Lifecycle above) is always present too. Every milestone/major record ALSO carries `seen` and `comments` (PT-51) — `body` is the pre-`## Comments` half of the file, via the same `split_comments` an issue's own read path uses. Issues still carry no `comments` key here (unchanged). Supports `ETag`/`If-None-Match` — the archived flag AND the engine identity are both folded into the hash, so neither representation nor a stale flip can hide behind a `304`. |
| `GET` | `/api/issue/<id>` | One issue: frontmatter, description, acceptance criteria, full comment list, `seen` token. |
| `GET` | `/api/events` | SSE stream (`text/event-stream`). A background thread `os.scandir`s the data dir every 500 ms and diffs `(path, mtime_ns)` — not a kernel fs-watch, since `kqueue`/`inotify` have no portable stdlib wrapper. Emits `{"type":"changed"\|"created"\|"removed","ids":[…]}`; the client refetches only the named issues. |
| `POST` | `/api/issue` | Create. Body `{title, …}`. Allocates an ID via the same `O_EXCL` path as `cairn new`. **Primary root only** — there is no way to create an issue in a secondary root through the board. |
| `POST` | `/api/issue/<id>` | Mutate. Body `{seen, patch?, comment?}`. Handles the drag-to-column case (`patch: {status: …}`), inline field edits, and comment append through one code path. **Primary root only** — an id that resolves to a secondary root is refused with `403 {"error": "read_only_root", "message": "…"}`, file left untouched. An **archived** id is refused the same way with `403 {"error": "archived", …}`, checked before the `seen` comparison so it holds regardless of the request body. |
| `POST` | `/api/record/<id>` | The milestone/major sibling of `POST /api/issue/<id>` (PT-51) — **a separate endpoint, not a widening** of the issue one, so the two field policies (below) can never drift onto each other. Same body shape `{seen, patch?, comment?}`, same `read_only_root`/`archived`/`stale` semantics, checked in that order (archived before the seen comparison). An issue id is refused `400 {"error": "wrong_endpoint", …}` naming `/api/issue/<id>` — this is not a second write path to issues. `patch` is validated against a **narrower, board-editable** field set per schema — milestone: `name`/`status`/`major`/`target_tag`/`ga`; major: `status`/`health`/`owner`/`target_ship` — `id` and milestone `kind` are legal `cairn set` fields but CLI-only (id is filename-authoritative; kind is pinned to the id shape by lint), so both 400 here. Cross-record invariants (GA cap, `target_tag` shape, `major:` resolving) are **not** re-checked at the write path — `cairn check` is the backstop, same posture `cairn set` already takes. |

Plus static routes: `/` (Kanban), `/list` (list view), `/board/*` (assets).

There is deliberately **no** dedicated status endpoint — a drag is just a patch, and a second write path is a second place for the frontmatter rewriter to be subtly different.

#### Multi-root (PT-3, 2026-08-21)

`cairn serve` optionally aggregates read-only data from sibling repos — `roots:` in `config.yml`, or `--repos a,b` (replaces the config list for that invocation; the primary root is always included). A missing/unreachable root warns and is skipped, never crashes; `cairn check` validates the `roots:` *shape* only, never reachability, since a clone lacking a sibling must still lint clean.

`/api/board` gains two top-level keys — `roots` (`[{id, label, primary}]`) and `warnings` (`[{root, reason, detail}]`) — plus a `repo` field on **every** major, milestone, and issue record. `GET /api/issue/<id>` additionally stamps `repo` and `read_only` (true when that root isn't primary).

**There is no conditional payload shape.** Single-root means `roots` has exactly one entry, `warnings` is `[]`, and every record still carries `repo`; the client branches on `roots.length > 1` for presentation only. `roots[]` deliberately never carries filesystem paths, so a localhost HTTP surface can't leak directory layout. Write endpoints are unaffected — see the table above.

#### Mutation behaviour

**Drag / field edit.** `POST /api/issue/<id>` with `{seen, patch}` returns `200` and the issue's new field values plus a fresh `seen`.

**Stale card.** If `seen` doesn't match the file's current mtime, the server returns `409` with `{"error": "stale", "message": …, "current": {…}}`; the board snaps the card back, applies `current`, and flashes *"PT-14 changed on disk — refreshed."* The `current` object is **illustrative, not a schema** — any response carrying at least the issue's current field values and a fresh `seen` is conformant, and returning the full issue payload is a preferred superset since it lets the drawer re-render from the same response.

**Comment append.** `POST /api/issue/<id>` with `{seen, comment: {author, body}}` appends a correctly-delimited `### @author — YYYY-MM-DD` block to the file's tail.

### Write-back and conflict handling

Writes are bytes in, bytes out. `set`, board edits and `close` rewrite only the frontmatter block, re-emitted in canonical key order with the file's own line ending (the opening fence's: CRLF or LF). Every byte after the closing `---` is kept exactly as read, CRLF and trailing whitespace included. A comment append also changes `updated` and adds bytes after the old end of file, in the file's line ending. `check-item` changes exactly one byte. `archive` moves the file without changing a byte. Writes go to a temp file in the same directory followed by `os.replace` — atomic, so a crashed write can't truncate an issue.

**`seen` is `st_mtime_ns` as a string.** The browser receives it with every read and returns it with every write; the server compares against the file's current mtime and returns `409` on mismatch.

**The mtime check is not optional**, though the original decision allowed last-write-wins. The collision it prevents is the one this architecture creates: an agent edits `PT-14` while a twenty-minute-old board tab still shows the old card, and one drag silently reverts the agent's work. Last-write-wins is fine between two humans who can see each other, not between a human and a background agent.

**No auto-commit.** Board edits dirty the working tree exactly as an agent's do, and are committed by the same feature-close discipline. A tracker that committed on its own would interleave commits into whatever branch happens to be checked out.

### CLI

`scripts/cairn/cairn` — the only non-file interface, and it exists for two jobs a plain `Edit` cannot do safely:

| Command | Why it isn't just an Edit |
|---|---|
| `cairn new "<title>" [--milestone 1.0 --assignee backend-lead --status backlog --parent PT-14 --body <text\|->]` | Atomic `O_EXCL` ID allocation, body included (POLY-56) — `--body -` reads stdin; omitted seeds the default Acceptance-criteria skeleton. Warns (never refuses) on a title over 70 chars. Refuses a `--priority` outside `P0`–`P3`, and refuses to allocate when the data dir is in a linked worktree. |
| `cairn ls [--status todo --milestone 1.0 --assignee qa-engineer]` | One line per issue instead of reading N files into context. Context economy is the whole point. |
| `cairn set PT-14 status=in-review pr=<url>` · `cairn set PT-0.7.0 status=done` · `cairn set PT-V1 status=done` | Frontmatter-only rewrite that can't corrupt the body. Resolves **any** record id — issue, milestone or major, live or archived (PT-39) — and validates the field name and `status=` value against *that* schema's vocabulary ([issue](#status-vocabulary) vs [record](#milestone--major-status-vocabulary)). This is the one way to mark a milestone or major done; a bad value is refused before anything is written. |
| `cairn comment PT-14 --author qa-engineer --body -` | Correct delimiter + date, from stdin. |
| `cairn check-item PT-14 2 [--uncheck] [--text "<exact>"]` | The only body-rewriting CLI path (POLY-56, ruled 2026-09-26): flips exactly one byte — the state character inside the ordinal-th `- [ ]`/`- [x]` row under `## Acceptance criteria` — mtime-guarded against a same-checkout race, idempotent if the item is already in the requested state, and refuses (no write) on a stale file, an out-of-range ordinal, an archived issue, or a `--text` mismatch. `updated` is untouched; this never goes through `apply_patch`. |
| `cairn show PT-14` | Rendered single issue, plus its children when it has any. |
| `cairn archive (--done-before <date> \| --milestone <id> \| --major <id>) [--dry-run]` | Bulk `git mv`, with the preconditions in [Archive](#archive) — exactly one selector, and `--dry-run` previews without moving anything. |
| `cairn check` | Lint: id/filename mismatch, dangling `parent`, unknown `milestone`, bad `status` (issues **and** milestones/majors, each against its own vocabulary — see [Milestone / major status vocabulary](#milestone--major-status-vocabulary)), an archived issue whose milestone isn't `done`/`cancelled` (see [Archive](#archive)), milestone id-shape ↔ `kind` agreement (see [Milestone ids](#milestone-ids--definition-vs-development)), suffixed-id ↔ `parent` agreement (see [Sub-issues](#sub-issues)), `blocked_by` dependency integrity (dangling ref, self-reference, cycles — see [Dependencies](#dependencies)), unsupported YAML, `config.yml`'s `roots:` shape (list of non-empty relative-path strings — reachability is a runtime concern, not lint, see [Multi-root](#multi-root-pt-3-2026-08-21)), milestone/major/issue id **prefix shape** (see [Milestone ids](#milestone-ids--definition-vs-development)), `config.yml`'s `prefix:` (present and matching `^[A-Z]{2,5}$` — every id regex is derived from it), any archived issue still at the legacy flat `archive/*.md` layout (PT-50 — see [Archive](#archive)). |
| `cairn serve [--repos a,b]` | The board. `--repos` (PT-3) replaces `config.yml`'s `roots:` for that invocation — read-only cross-project aggregation, see [Multi-root](#multi-root-pt-3-2026-08-21). |
| `cairn guard-push PT-14` | Push-time check (POLY-2): fails naming every file the issue's assignee touched outside its declared `paths:`. Every agent's worktree protocol runs this immediately before `git push` and skips the push on a non-zero exit — see [Path ownership](#path-ownership-poly-2). |

**The CLI is legitimate under "agents never need a server" (ruled 2026-08-19)** — that constraint reads as *no MCP, no HTTP, no JSON payloads in context*, which a local script printing one line satisfies.

**Hand-editing stays fully supported** — the files are the interface; the CLI is a convenience. But prefer `cairn ls` over grepping a directory (saves context) and `cairn new` over composing a file (the only race-safe allocation).

### Board

**Kanban view (`/`)**
- Columns per [`board.columns`](#configyml) — the five defaults (`backlog` → `done`) unless the project narrows or reorders them; `cancelled` behind a filter toggle.
- **Card:** ID · title · assignee chip · label chips · milestone chip · `2/3` sub-issue badge (or a `↳ parent` badge on a child) · a distinct `☑ k/n` checklist chip when the body carries `- [ ]` rows (POLY-56 — never combined with the sub-issue badge, since a checklist row has no status/owner of its own) · a blocked chip when the issue has **open** blockers.
- **Swimlanes by milestone**, collapsible, toggleable to flat. One swimlane dimension only — assignee/label swimlanes are a filter away and don't earn a second layout mode.
- **Header:** major tabs (concurrent majors are first-class), each with a status dot and a `▸` button opening that major's card. **There is no progress strip** — it was retired in 0.7.0 because a milestone's identity belongs on the milestone, not in a header row that repeats it.
- **Milestone lane header** is where that content now lives: `id · name`, a status chip, progress, a release chip, and `GA` when designated. Clicking the label opens the milestone's card. A lane is rendered for **every** milestone, not only those with issues — otherwise a finished, fully-archived milestone would vanish from the board entirely once the strip was gone.
- **Progress is decided by the milestone's status, not by counting `archive/`:** a `done`/`cancelled` milestone shows completion, never a ratio; anything else shows `n/m`. That is what makes the old `0/0 done` reading of a shipped milestone unrepresentable rather than merely fixed — and it is why the board never needs to open `archive/` to be correct (see [Archive](#archive)).
- **Release state** comes from the local git tag set, read once per payload build: a milestone whose `target_tag` is tagged reads as released, otherwise unreleased; a milestone with no `target_tag` (every definition milestone) makes no claim and gets no chip. Two states, not three — a local tag cannot distinguish a draft release from a published one, and that nuance stays in `STATE.md`'s Releases table where a human writes it.
- **Filters** (client-side over the one `/api/board` payload): milestone, assignee, label, major, free-text. Keeping filtering in the browser is what keeps the API at one read endpoint.
- **Show archived** (default off) is the one toggle that is *not* a client-side filter — archived records aren't in the payload at all until it's on, so flipping it refetches rather than re-renders. Archived cards appear in their **original milestone lane and status column**, muted and badged, never in a separate Archive lane: the point is to see the work where it happened. They are read-only — not draggable, inline editors suppressed via the same `read_only` flag a foreign-root issue uses, and the server refuses a mutation with `403 archived`. The CLI can still write them; un-archiving is `git mv`, deliberately.
- **Drag** a card between columns → `POST /api/issue/<id>`.

**List view (`/list`)** — same data and filters, sortable table (ID, title, status, milestone, assignee, priority, updated). **Read-only**; click a row to open the drawer and edit there.

**Detail drawer** (both views) — description, acceptance-criteria checklist (rows and counts both server-parsed, POLY-56 — one parser, `cairn.checklist_items`, feeds the card badge above and this list alike), comment log, add-comment box, inline editors for title / status / assignee / milestone / labels / priority, links to the PR and file path, plus the relational lists: **Children** (each row a disabled checkbox, checked iff `status: done`, POLY-56), **Parent**, **Blocked by** (open vs resolved distinguished) and **Blocks**. Every checkbox here is read-only; ticking one is `cairn check-item`, not the board. Markdown **is** rendered, via vendored `marked` + `DOMPurify` (`board/vendor/`); DOMPurify sanitizes marked's *output*, never the raw source, under `USE_PROFILES: {html: true}`.

**Liveness:** `EventSource` on `/api/events`, falling back automatically to a 4s `setInterval` poll of `/api/board` if the stream 404s or drops — so an older server and a newer board stay compatible both ways. Plus an immediate refetch on `visibilitychange` and `focus`. `ETag` = a hash over `(path, mtime_ns)` for every file, so an unchanged board costs a `304` and no parse.

**Explicitly out of scope:** issue creation from the board beyond title + milestone, drag-to-reorder, keyboard shortcuts, saved filter presets, charts of any kind.

---

### Loop guardrails (PT-94)

The tracker carries the four-gate loop's mechanical enforcement (rules and rationale: `process/WORKFLOW.md` → Four gates and the loop caps; measurements: `process/cairn/reviews/PT-94/`).

- **`cairn gate --head <verified-sha>`** prints `git diff --stat <sha>..HEAD` and `PASS`/`FAIL`: PASS when every changed path is under `process/`, `docs/`, `temp/`, or ends in `.md`. Exit code follows the verdict. This is the head-match check at the finish gate; it replaces a re-verify round.
- **`cairn loop-stats <ID> [--base main] [--since ISO] [--until ISO] [--transcripts-dir DIR] [--steps DIR] [--json]`** prints the per-loop scorecard for the current feature branch: commits and chore commits (`base..HEAD`), comments and ruling sections in the issue file, KB added to it, tests added, full-suite runs and messages to the lead read from the harness transcripts inside the window (first branch commit → now, by default), idle notifications and how many duplicate the report they followed, and `cost_usd` from the tokens payload. Soft caps: 40 messages, 3 ruling sections, 15 commits, 4 full-suite runs; `suite_seconds_added` prints `(unmeasured — PT-93)` until the tiered runner records runs. `--steps DIR` writes one `steps-<role>.md` per transcript with every tool call classified in order (the PT-94 audit's format) plus `lead-inbound.md`. Transcripts decay with the harness's retention window; the written tables are the durable record.
- **`cairn comment`** refuses to append while the file carries another author's uncommitted comment (`--allow-foreign` overrides, for a deliberate sweep).
- **`cairn guard-commit`** is the body of `.githooks/pre-commit`. Through the relative `core.hooksPath` (see the pre-push hook above), each worktree runs its own `.githooks/pre-commit`, and the shim runs that worktree's `cairn.py` (the copy beside the shim only when that worktree has none). It refuses a commit in two cases:
  - **Foreign comments.** A staged tracker file whose added comment headers come from more than one author fails, naming them. In a linked worktree the rule is stricter: any added header whose author is not the committer's `git config user.name` fails, even alone. So a teammate's `cairn comment --author` must be its role name. During a merge, the baseline is the per-line maximum of comment headers over `HEAD` and each `MERGE_HEAD` parent (read through `git rev-parse --git-path MERGE_HEAD`, every line of it) that is **reachable from a remote-tracking ref** (`git for-each-ref --contains <sha> refs/remotes/origin`). Comments those parents already hold are not counted; a parent reachable from no remote-tracking ref is ignored. Remote-tracking refs are local and can be created without a push, so this is not proof of publication.
  - **Done-flip in a linked worktree.** In a linked worktree (`git rev-parse --git-dir` differs from `--git-common-dir`), a staged issue file whose `status:` becomes `done` fails, unless an accepted merge parent already has it `done`. The lead commits done-flips from the main checkout; `git -C <worktree> commit` runs in that worktree.
  - **Limits.** Only `MERGE_HEAD` gets the merge baseline; cherry-pick, revert and `merge --squash` are judged against `HEAD` alone. It counts comment headers only, so an edit to the body of another author's comment is not seen. `git commit --no-verify` skips it, and using that needs the Principal's word, asked through the lead, each time.
- **Done-flips through cairn.** Every cairn write of `status: done` goes through one write path (`apply_patch`): `cairn set`, `cairn close`, and the board's issue and record endpoints, which answer 403. That path refuses when the file sits in a linked worktree, and `cairn close` refuses before writing anything. `guard-commit` covers a hand edit that bypasses cairn.
- **`cairn check`** additionally **warns** (exit code unchanged) on an issue comment over 40 lines, an issue file over 24 KB, a `TRACKER.md`/`WORKFLOW.md` paragraph over 8 sentences, and (POLY-56, ruled 2026-09-26) a title over 70 chars or an empty pre-Acceptance-criteria description on a live, open (non-`done`/`cancelled`) issue that carries no `stage:`; it **errors** on an instruction-shaped phrase in those two docs outside quotes, code spans, and fences (`say why`, `state both`, `not just`, `worth noting`, `worth stating`, `flag it/this/that`, `be sure to`, `make sure to`, `don't forget`).
- **`process/cairn/reviews/<ID>/`** is the home for review logs, constructions, and audit tables an issue file must not carry (B6, D14) — tracked, referenced from the issue by path. A ruling itself is an issue comment within budget, or a `process/cairn/reviews/<ID>/ruling.md` file when it exceeds that budget.
- **A hand-off is never committed.** Constructions, harness output, and scratch work belong in `temp/`, not in a tracked file — a worktree-bound teammate writes there inside its own worktree and reports the absolute path.

## Deferred work

| Candidate | Status | Note |
|---|---|---|
| **Acceptance-criteria checkbox write-back** — board renders live checkboxes that rewrite `- [ ]` → `- [x]` | **CLI tick built, board deferred (ruled 2026-09-26)** | CLI tick built (POLY-56, ruled 2026-09-26): `cairn check-item` changes exactly one byte, mtime-guarded. Board write-back stays deferred: a stale board tab plus a mid-file rewrite is two risks for no current consumer. Revisit when a human needs to tick from the board. |

---

## Rulings

**Nothing in this spec is pending a decision.** Every ruling still in force is stamped
`ruled YYYY-MM-DD` inline in the section it governs, alongside the reasoning — that stamp is
self-sufficient and is the authoritative record for a project instantiated from this template.
A few early rulings were later reversed by shipped work (markdown rendering, the cross-project
board); those sections describe current behaviour and carry no stamp.

The full resolutions log — every question, its ruling, and the reasoning — lives in
the template repo's [`TEMPLATE_DECISIONS.md`](https://github.com/richmosko/project_template/blob/v0.12.2/process/TEMPLATE_DECISIONS.md) (2026-08-22 entry). **That file documents the
template itself and is deleted at bootstrap**, so a downstream project keeps only the inline
stamps. That is why they must never be trimmed to a bare assertion.
