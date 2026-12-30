#!/usr/bin/env bash
# Push this machine's timings and token records to the `metrics` branch (POLY-281).
#   bash .claude/skills/work-issue/scripts/metrics_sync.sh [<feature branch>]
# `process/cairn/metrics/` is a worktree of the orphan `metrics` branch, which is never merged. With a branch
# name, that branch's CI timings are ingested first. First line: `synced <sha>` (exit 0) or `refused: <why>`
# (exit 1). Nothing is forced; the files merge by union. skill-use.jsonl is the skill-use log (POLY-310).
set -u
top="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "refused: not in a git repository"; exit 1; }
m="$top/process/cairn/metrics"
if [ ! -f "$m/.git" ]; then
  echo "refused: process/cairn/metrics is not a worktree of the metrics branch, so the records exist on this machine only. Run python3 scripts/cairn/ensure_metrics_worktree.py from the main checkout, then this again."
  exit 1
fi
if [ -f "$top/scripts/cairn/otel_receiver.py" ]; then
  python3 "$top/scripts/cairn/otel_receiver.py" --flush-now >/dev/null 2>&1 && sleep 2
fi
if [ -n "${1:-}" ] && [ -f "$top/scripts/cairn/ingest_ci_runs.py" ]; then
  python3 "$top/scripts/cairn/ingest_ci_runs.py" --branch "$1" >/dev/null 2>&1 || echo "warning: CI timings of $1 not ingested" >&2
fi
# Only the logs that exist: git add refuses a path that matches nothing, and the skill-use log is absent until a skill is used.
logs=()
for f in test-runs.jsonl token-usage.jsonl skill-use.jsonl; do [ -e "$m/$f" ] && logs+=("$f"); done
if [ "${#logs[@]}" -gt 0 ] && [ -n "$(git -C "$m" status --porcelain -- "${logs[@]}" 2>/dev/null)" ]; then
  git -C "$m" add -- "${logs[@]}" >/dev/null 2>&1 \
    && git -C "$m" commit -q -m "metrics: work-issue sync" -- "${logs[@]}" >/dev/null 2>&1 \
    || { echo "refused: could not commit the new records; read git -C process/cairn/metrics status"; exit 1; }
fi
git -C "$m" pull -q --no-rebase origin metrics >/dev/null 2>&1 || { echo "refused: could not pull the metrics branch; read git -C process/cairn/metrics status"; exit 1; }
git -C "$m" push -q origin HEAD:metrics >/dev/null 2>&1 || { echo "refused: could not push the metrics branch"; exit 1; }
echo "synced $(git -C "$m" rev-parse --short HEAD)"
