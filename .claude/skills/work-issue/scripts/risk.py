#!/usr/bin/env python3
"""Is this change high-risk? Answers from the changed paths, never from a reading of the diff.

    risk.py [--base origin/main]      every path any commit since the base touched, plus uncommitted changes
    risk.py --paths a b c             the paths given

Prints `low`, or `high` followed by one `<surface>\\t<path>` line per high-risk path. The surface names the checklist
in `.claude/skills/risk-review/references/<surface>.md`.

Exit 0 with an answer. Exit 2 when git could not be read: the answer printed is then `high`.

DECISIONS 2026-12-25 (POLY-276): high means a fresh-context reviewer and the Principal's word before the merge; low
means self-review and a merge on green.
"""
from __future__ import annotations

import argparse
import subprocess
import sys

# First match wins. A rule ending in "/" matches everything under that folder; any other rule matches one path.
RULES: list[tuple[str, str]] = [
    ("gate", ".claude/skills/work-issue/"),
    ("gate", ".claude/skills/risk-review/"),
    ("gate", ".claude/skills/testing/"),
    ("gate", "tests/workflow/test_poly277_risk.py"),
    ("gate", "tests/workflow/test_poly278_plant_fault.py"),
    ("auth", "packages/auth/"),
    ("auth", "apps/auth/"),
    ("auth", "packages/mail/"),
    ("auth", "apps/web/src/hooks.server.ts"),
    ("auth", "apps/web/src/lib/public-routes.ts"),
    ("auth", "apps/web/src/lib/safe-next.ts"),
    ("auth", "apps/web/src/lib/csp.ts"),
    ("auth", "apps/web/src/lib/second-step/"),
    ("auth", "apps/web/src/routes/sign-in/"),
    ("auth", "apps/web/src/routes/sign-up/"),
    ("auth", "apps/web/src/routes/second-step/"),
    ("auth", "apps/web/src/routes/invitation/"),
    ("auth", "apps/web/src/routes/passkey-offer/"),
    ("tenancy", "packages/tenancy/"),
    ("tenancy", "apps/web/src/routes/api/"),
    ("tenancy", "apps/web/src/lib/server/"),
    ("tenancy", "tests/db/pgtap/"),
    ("ledger", "packages/ledger/"),
    ("ledger", "packages/posting/"),
    ("secrets", "packages/secrets/"),
    ("secrets", "packages/config/"),
    ("secrets", ".gitleaksignore"),
    ("imports", "apps/parser/"),
    ("imports", "packages/parse/"),
    ("imports", "packages/import/"),
    ("imports", "apps/worker/src/jobs/"),
    ("migrations", "packages/db/migrations/"),
    ("migrations", "packages/db/sql/"),
    ("migrations", "packages/db/src/"),
    ("migrations", "packages/db/scripts/"),
    ("migrations", "apps/migrate/"),
    ("box", "infra/"),
    ("box", ".github/"),
    ("box", ".githooks/"),
    ("box", ".claude/hooks/"),
    ("box", ".claude/settings.json"),
    ("box", ".claude/settings.local.json"),
    ("box", "Dockerfile"),
    ("box", "bin/"),
    ("box", "pnpm-lock.yaml"),
    ("box", "pnpm-workspace.yaml"),
    ("box", "renovate.json"),
]


def surface(path: str) -> str | None:
    parts = path.split("/")
    if path.startswith("/") or ".." in parts or "" in parts[:-1] or "\\" in path:
        return "unreadable"
    for name, rule in RULES:
        if (rule.endswith("/") and path.startswith(rule)) or path == rule:
            return name
    if parts[-1] == "package.json":
        return "box"
    return None


def git_lines(*args: str) -> list[str]:
    r = subprocess.run(["git", "-c", "core.quotePath=false", *args], capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(r.stderr.strip() or f"git {args[0]} failed")
    return [line for line in r.stdout.split("\0") if line]


def changed_paths(base: str) -> list[str]:
    fork = git_lines("merge-base", base, "HEAD")[0].strip()
    paths: set[str] = set()
    # Every commit on the branch, so a path changed and changed back still counts; no rename detection, so both names of a moved file count.
    paths.update(git_lines("log", "--no-renames", "--name-only", "--format=", "-z", f"{fork}..HEAD"))
    paths.update(git_lines("diff", "--no-renames", "--name-only", "-z", fork))
    paths.update(git_lines("ls-files", "--others", "--exclude-standard", "-z"))
    return sorted(paths)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base", default="origin/main")
    ap.add_argument("--paths", nargs="*", default=None)
    args = ap.parse_args()
    try:
        paths = args.paths if args.paths is not None else changed_paths(args.base)
    except (RuntimeError, OSError, IndexError) as exc:
        print("high")
        print(f"unreadable\t(git could not be read: {exc})")
        return 2
    hits = [(s, p) for p in paths if (s := surface(p))]
    if not hits:
        print("low")
        return 0
    print("high")
    for s, p in hits:
        print(f"{s}\t{p}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
