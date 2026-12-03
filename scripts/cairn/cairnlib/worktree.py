"""cairnlib.worktree -- the one linked-worktree test (POLY-79 ruling, lead's
form: cairnlib stays self-contained, so the helper lives here and
`worktree_root.py` re-exports it).

`is_linked_worktree(path)`: True iff `git rev-parse --git-dir` differs from
`--git-common-dir`, run with the cwd at `path` -- the path's own repo, never
the process cwd. False outside git and when git is unavailable.
"""

import subprocess
from pathlib import Path

__all__ = ["is_linked_worktree"]


def is_linked_worktree(path: Path) -> bool:
    path = Path(path).resolve()
    try:
        out = []
        for flag in ("--git-dir", "--git-common-dir"):
            r = subprocess.run(["git", "-C", str(path), "rev-parse", flag], capture_output=True, text=True, timeout=5)
            if r.returncode != 0:
                return False
            out.append((path / r.stdout.strip()).resolve())
    except (FileNotFoundError, OSError, subprocess.SubprocessError):
        return False
    return out[0] != out[1]
