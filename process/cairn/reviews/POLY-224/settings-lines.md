# POLY-224: settings lines for the Principal

**Not run.** Nobody has executed this command; it was written, not tested. It edits `.claude/settings.json`, which no teammate and not the lead may edit. Run it from the main checkout, after the POLY-224 PR has merged and `main` is pulled (the hook file and `sandbox-block.json` exist there). `main` takes no direct push, so the command commits on a new `phase/poly-224-settings` branch; the lead then runs `/finish-doc-update` to open the PR. Restart Claude Code afterwards (the sandbox starts at launch). Undo: delete the branch before merging, or revert the merge.

What it adds:
1. `hooks.PostToolUse`: matcher `EnterWorktree` running `.claude/hooks/worktree_identity.py "$PPID"`.
2. The `sandbox` object from `process/cairn/reviews/POLY-224/sandbox-block.json`, unchanged.

Idempotent: a second run changes nothing and commits nothing.

```
! python3 - <<'PY'
import json, subprocess
subprocess.run(["git", "switch", "-c", "phase/poly-224-settings"], check=True)
p = ".claude/settings.json"
d = json.load(open(p))
blk = json.load(open("process/cairn/reviews/POLY-224/sandbox-block.json"))
cmd = 'python3 "$CLAUDE_PROJECT_DIR/.claude/hooks/worktree_identity.py" "$PPID"'
post = d.setdefault("hooks", {}).setdefault("PostToolUse", [])
if not any(e.get("matcher") == "EnterWorktree" for e in post):
    post.append({"matcher": "EnterWorktree", "hooks": [{"type": "command", "command": cmd}]})
d["sandbox"] = blk
json.dump(d, open(p, "w"), indent=2)
open(p, "a").write("\n")
subprocess.run(["git", "add", p], check=True)
r = subprocess.run(["git", "diff", "--cached", "--quiet", "--", p])
if r.returncode:
    subprocess.run(["git", "commit", "-m", "chore(POLY-224): register worktree_identity hook; switch the shell sandbox on", "--", p], check=True)
else:
    print("no change")
PY
```

Check afterwards: `git show --stat HEAD` lists only `.claude/settings.json`; `git diff HEAD~1 -- .claude/settings.json` shows the hook entry and the `sandbox` block, and nothing else except JSON whitespace. The dump reproduces the file's current formatting (2 spaces, ASCII escapes; checked on the unchanged file).
