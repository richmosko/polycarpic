# POLY-224: settings lines for the Principal

**Not run.** Nobody has executed this command; it was written, not tested. It edits `.claude/settings.json`, which no teammate and not the lead may edit.

Run it from the main checkout, on `main`, with a clean tree, after the POLY-224 PR has merged and `main` is pulled (and after PR #274 has merged, so POLY-187's line applies; the script skips that part if the two old entries are not both present). It never commits on `main`: it cuts `phase/implement-sandbox-settings`, edits, commits by pathspec, pushes with `git push origin HEAD` and opens the PR with `gh pr create --head`. The lead merges the PR after CI. Restart Claude Code after the merge (the sandbox starts at launch).

What it changes in `.claude/settings.json`:
1. `hooks.PostToolUse`: matcher `EnterWorktree` running `.claude/hooks/worktree_identity.py "$PPID"`.
2. The `sandbox` object from `process/cairn/reviews/POLY-224/sandbox-block.json`, unchanged.
3. POLY-187: the two adjacent SessionStart entries (`ensure_metrics_worktree.py`, then `otel_receiver.py --ensure-running`) become one entry that runs them in turn (`process/cairn/reviews/POLY-187/settings-line.md`).

Idempotent: with nothing to change it commits nothing and stops.

```
! test "$(git rev-parse --abbrev-ref HEAD)" = main && test -z "$(git status --porcelain)" && git switch -c phase/implement-sandbox-settings && python3 - <<'PY'
import json, subprocess
p = ".claude/settings.json"
d = json.load(open(p))
blk = json.load(open("process/cairn/reviews/POLY-224/sandbox-block.json"))
cmd = 'python3 "$CLAUDE_PROJECT_DIR/.claude/hooks/worktree_identity.py" "$PPID"'
post = d.setdefault("hooks", {}).setdefault("PostToolUse", [])
if not any(e.get("matcher") == "EnterWorktree" for e in post):
    post.append({"matcher": "EnterWorktree", "hooks": [{"type": "command", "command": cmd}]})
d["sandbox"] = blk
old_a = "[ -f scripts/cairn/ensure_metrics_worktree.py ] || exit 0; python3 scripts/cairn/ensure_metrics_worktree.py >/dev/null 2>&1; exit 0"
old_b = "[ -f scripts/cairn/otel_receiver.py ] || exit 0; python3 scripts/cairn/otel_receiver.py --ensure-running --session-pid \"$PPID\" >/dev/null; exit 0"
new = "if [ -f scripts/cairn/ensure_metrics_worktree.py ]; then mkdir -p \"$HOME/.cache\"; python3 scripts/cairn/ensure_metrics_worktree.py >/dev/null 2>>\"$HOME/.cache/polycarpic-ensure-metrics.log\"; fi; [ -f scripts/cairn/otel_receiver.py ] || exit 0; python3 scripts/cairn/otel_receiver.py --ensure-running --session-pid \"$PPID\" >/dev/null; exit 0"
for e in d["hooks"]["SessionStart"]:
    cmds = [h.get("command") for h in e["hooks"]]
    if old_a in cmds and old_b in cmds and cmds.index(old_b) == cmds.index(old_a) + 1:
        i = cmds.index(old_a)
        e["hooks"][i:i + 2] = [{"type": "command", "command": new}]
json.dump(d, open(p, "w"), indent=2)
open(p, "a").write("\n")
if subprocess.run(["git", "diff", "--quiet", "--", p]).returncode:
    subprocess.run(["git", "commit", "-m", "chore(POLY-224): register worktree_identity hook; switch the shell sandbox on", "--", p], check=True)
    subprocess.run(["git", "push", "origin", "HEAD"], check=True)
    subprocess.run(["gh", "pr", "create", "--head", "phase/implement-sandbox-settings", "--title", "chore(POLY-224): sandbox block and identity hook in settings.json", "--body", "Settings lines from process/cairn/reviews/POLY-224/settings-lines.md (the sandbox block, the worktree_identity hook, and POLY-187's SessionStart entry). Principal's commit."], check=True)
else:
    print("no change")
PY
```

Check afterwards: the PR touches only `.claude/settings.json`, and its diff shows the hook entry, the `sandbox` block and the merged SessionStart entry, nothing else. The dump reproduces the file's current formatting (2 spaces, ASCII escapes; checked on the unchanged file). If it printed `no change`, the branch is empty: `git switch main` and `git branch -d phase/implement-sandbox-settings`.
