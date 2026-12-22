#!/usr/bin/env python3
"""Run pnpm with XDG_RUNTIME_DIR set for this one command (POLY-224, ruling S5 extended).

pnpm 12 keeps its store locks in /tmp, which the shell sandbox refuses. This helper points them at
$TMPDIR/pnpm-xdg-<uid>, and refuses that folder unless lstat shows a real directory, owned by this uid, mode 0700.
Usage: scripts/sandbox/pnpm_run.py install --frozen-lockfile
"""
import os
import stat
import sys
import tempfile
from pathlib import Path


def lock_dir() -> Path:
    base = Path(os.environ.get("TMPDIR") or tempfile.gettempdir())
    d = base / f"pnpm-xdg-{os.getuid()}"
    try:
        os.mkdir(d, 0o700)
    except FileExistsError:
        pass
    st = os.lstat(d)
    if not stat.S_ISDIR(st.st_mode) or st.st_uid != os.getuid() or stat.S_IMODE(st.st_mode) != 0o700:
        raise SystemExit(f"pnpm_run: {d} is not a real folder of this user with mode 0700; remove it and retry")
    return d


def main(argv) -> None:
    env = dict(os.environ, XDG_RUNTIME_DIR=str(lock_dir()))
    os.execvpe("pnpm", ["pnpm", *argv], env)


if __name__ == "__main__":
    main(sys.argv[1:])
