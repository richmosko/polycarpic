# POLY-187 row 16: the SessionStart line for the Principal's own commit

`.claude/settings.json` is not edited by the loop. This is the change, for the Principal to commit.

## Why

Two SessionStart hooks run side by side: `ensure_metrics_worktree.py` (which renames `process/cairn/metrics/` aside while it adds the worktree) and `otel_receiver.py --ensure-running` (which recreates that folder at once). `git worktree add` then refuses a non-empty path, and the first hook sends its output to `/dev/null`, so nothing shows. This is the likely cause, not proven. The change below runs the two in turn and keeps the first one's errors in a log.

## The change

In `.claude/settings.json`, under `SessionStart`, replace these two adjacent entries:

```json
          {
            "type": "command",
            "command": "[ -f scripts/cairn/ensure_metrics_worktree.py ] || exit 0; python3 scripts/cairn/ensure_metrics_worktree.py >/dev/null 2>&1; exit 0"
          },
          {
            "type": "command",
            "command": "[ -f scripts/cairn/otel_receiver.py ] || exit 0; python3 scripts/cairn/otel_receiver.py --ensure-running --session-pid \"$PPID\" >/dev/null; exit 0"
          },
```

with this one entry (the receiver starts only after the worktree step has finished, and the worktree script's errors go to `~/.cache/polycarpic-ensure-metrics.log`):

```json
          {
            "type": "command",
            "command": "if [ -f scripts/cairn/ensure_metrics_worktree.py ]; then mkdir -p \"$HOME/.cache\"; python3 scripts/cairn/ensure_metrics_worktree.py >/dev/null 2>>\"$HOME/.cache/polycarpic-ensure-metrics.log\"; fi; [ -f scripts/cairn/otel_receiver.py ] || exit 0; python3 scripts/cairn/otel_receiver.py --ensure-running --session-pid \"$PPID\" >/dev/null; exit 0"
          },
```

## Not run

The line was not run as a hook. A shell syntax check of the command string is the only check (`sh -n`). If the log shows an error on the next fresh session, it names the cause.
