#!/usr/bin/env python3
"""How much of a second look does this change need? Answers from the changed paths, never from a reading of the diff.

    risk.py [--base origin/main] [--expect-head SHA]   every path any commit since the base touched, plus uncommitted
                                                       and untracked changes
    risk.py --paths a b c                              the paths given (for a plan; never for a merge)

The first line printed is the answer:

    low       every path is on the short list of paths that need no second look (docs, tracker files, styles, images)
    reviewed  some path is on neither list: a fresh-context reviewer reads the change, then it may merge on green
    high      some path is on the high-risk list: a fresh-context reviewer, then the Principal's word

Then one `<level>\\t<surface>\\t<path>` line per path that is not low. The surface names the checklist in
`.claude/skills/risk-review/references/<surface>.md`.

Exit 0 with an answer. Exit 2 when the change could not be read: the answer printed is then `high`. Any other exit,
or no first line, is also high.

A path on no list is never low. The lists change only by a pull request to this file, which is itself high.
"""
from __future__ import annotations

import argparse
import os
import subprocess
import sys

# A rule ending in "/" matches the folder and everything under it; one ending in "*" matches every path that starts
# with the text before it; any other matches that one path. Compared in lower case. HIGH is read before LOW.
HIGH: list[tuple[str, str]] = [
    ("gate", ".claude/"),
    ("gate", "claude.md"),
    ("gate", "process/workflow.md"),
    ("gate", "process/tracker.md"),
    ("gate", "tests/workflow/"),
    ("gate", "process/decisions.md"),
    ("gate", "docs/security/"),
    ("auth", "packages/auth/"),
    ("auth", "apps/auth/"),
    ("auth", "packages/mail/"),
    ("auth", "apps/web/src/hooks.server*"),
    ("auth", "apps/web/src/lib/auth/"),
    ("auth", "apps/web/src/lib/public-routes*"),
    ("auth", "apps/web/src/lib/safe-next*"),
    ("auth", "apps/web/src/lib/csp*"),
    ("auth", "apps/web/src/lib/second-step*"),
    ("auth", "apps/web/src/routes/sign-in/"),
    ("auth", "apps/web/src/routes/sign-up/"),
    ("auth", "apps/web/src/routes/settings/"),
    ("auth", "apps/web/src/routes/invitation/"),
    ("auth", "apps/web/src/routes/passkey-offer/"),
    ("auth", "apps/worker/src/cli/"),
    ("tenancy", "packages/tenancy/"),
    ("tenancy", "apps/web/src/routes/api/"),
    ("tenancy", "apps/web/src/lib/api/"),
    ("tenancy", "apps/web/src/lib/server/"),
    ("ledger", "packages/ledger/"),
    ("ledger", "packages/posting/"),
    ("secrets", "packages/secrets/"),
    ("secrets", "packages/config/"),
    ("secrets", ".gitleaksignore"),
    ("imports", "apps/parser/"),
    ("imports", "packages/parse/"),
    ("imports", "packages/import/"),
    ("imports", "apps/worker/"),
    ("migrations", "packages/db/"),
    ("migrations", "apps/migrate/"),
    ("box", "infra/"),
    ("box", "scripts/"),
    ("box", "tools/"),
    ("box", "bin/"),
    ("box", ".github/"),
    ("box", ".githooks/"),
    ("box", "apps/web/src/index*"),
    ("box", "apps/web/src/main.ts"),
    ("box", "apps/web/src/startup*"),
    ("box", "apps/web/src/ops/"),
    ("box", "docker-compose.yml"),
    ("box", "pnpm-lock.yaml"),
    ("box", "pnpm-workspace.yaml"),
    ("box", "renovate.json"),
    ("box", "turbo.json"),
    ("box", "layers.json"),
    ("box", "eslint.config.js"),
    ("box", ".gitmodules"),
    ("box", ".gitattributes"),
    ("box", ".mcp.json"),
]
# High wherever the file sits.
HIGH_NAMES = ("package.json", "package-lock.json", ".npmrc", ".pnpmfile.cjs")
# High wherever a file whose name starts this way sits.
HIGH_NAME_STARTS = ("dockerfile", "docker-compose", "compose.", ".env")
# Tests outside the high folders: a reviewer reads them against the guard each one proves.
TEST_FOLDERS = ("tests/", "apps/web/tests/")
TEST_NAME_PARTS = (".test.", ".spec.")
# High wherever the folder or file sits: session instructions are read from any depth.
GATE_ANYWHERE = (".claude", "claude.md")
# Compared as written, not in lower case: only these exact spellings are low.
LOW: list[str] = [
    "docs/",
    "process/cairn/",
    "process/STATE.md",
    "README.md",
]
# Styles and images under the web app, where no HIGH rule claims the folder. Markup is not here: a page carries script.
LOW_WEB_SUFFIXES = (".css", ".jpeg", ".jpg", ".png", ".webp", ".ico")
ORDER = {"low": 0, "reviewed": 1, "high": 2}


def matches(rule: str, path: str) -> bool:
    if rule.endswith("/"):
        return path.startswith(rule) or path == rule[:-1]
    if rule.endswith("*"):
        return path.startswith(rule[:-1])
    return path == rule


def classify(raw: str) -> tuple[str, str]:
    """(level, surface) for one path."""
    path = raw
    parts = path.split("/")
    if not path or path.startswith("/") or ".." in parts or "." in parts or "" in parts or "\\" in path:
        return "high", "unreadable"
    written, path = path, path.lower()
    for surface, rule in HIGH:
        if matches(rule, path):
            return "high", surface
    if any(part in GATE_ANYWHERE for part in path.split("/")):
        return "high", "gate"
    name = path.split("/")[-1]
    if name in HIGH_NAMES or name.startswith(HIGH_NAME_STARTS):
        return "high", "box"
    if path.startswith(TEST_FOLDERS) or any(part in name for part in TEST_NAME_PARTS):
        return "reviewed", "tests"
    if any(matches(rule, written) for rule in LOW):
        return "low", ""
    if written.startswith(("apps/web/src/", "apps/web/static/")) and written.endswith(LOW_WEB_SUFFIXES):
        return "low", ""
    if path.startswith("apps/web/src/routes/"):
        return "reviewed", "tenancy"
    return "reviewed", "unlisted"


def git_lines(top: str | None, *args: str) -> list[str]:
    r = subprocess.run(["git", "-c", "core.quotePath=false", *args], capture_output=True, cwd=top)
    if r.returncode != 0:
        raise RuntimeError(r.stderr.decode("utf-8", "replace").strip() or f"git {args[0]} failed")
    return [line for line in r.stdout.decode("utf-8", "surrogateescape").split("\0") if line]


def changed_paths(base: str, expect_head: str | None) -> list[str]:
    top = git_lines(None, "rev-parse", "--show-toplevel")[0].strip()
    head = git_lines(top, "rev-parse", "HEAD")[0].strip()
    if expect_head is not None and (len(expect_head) < 7 or not head.startswith(expect_head.lower())):
        raise RuntimeError(f"this checkout is at {head[:9]}, not at {expect_head}")
    fork = git_lines(top, "merge-base", base, "HEAD")[0].strip()
    paths: set[str] = set()
    # Every commit on the branch, so a path changed and changed back still counts.
    paths.update(git_lines(top, "log", "--name-only", "--format=", "-z", f"{fork}..HEAD"))
    # The end state against the fork, with no rename detection, so a moved file counts under its old name too.
    paths.update(git_lines(top, "diff", "--no-renames", "--name-only", "-z", fork))
    paths.update(git_lines(top, "ls-files", "--others", "--exclude-standard", "-z"))
    if not paths:
        raise RuntimeError(f"no change was read between {base} and this checkout; is this the pull request's branch?")
    return sorted(paths)


def answer(paths: list[str]) -> None:
    rows = [(*classify(p), p) for p in paths]
    level = max((r[0] for r in rows), key=ORDER.__getitem__, default="low")
    out = [level] + [f"{lv}\t{s}\t{p}" for lv, s, p in rows if lv != "low"]
    sys.stdout.buffer.write(("\n".join(out) + "\n").encode("utf-8", "backslashreplace"))


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base", default="origin/main")
    ap.add_argument("--expect-head", help="the pull request's head sha; the answer is high when this checkout is elsewhere")
    ap.add_argument("--paths", nargs="*", default=None)
    args = ap.parse_args()
    try:
        answer(args.paths if args.paths is not None else changed_paths(args.base, args.expect_head))
    except Exception as exc:  # whatever went wrong, the answer is high
        print("high")
        print(f"high\tunreadable\t(the change could not be read: {exc})")
        return 2
    return 0


if __name__ == "__main__":
    os.environ.pop("GIT_DIR", None)
    os.environ.pop("GIT_WORK_TREE", None)
    sys.exit(main())
