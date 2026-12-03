"""cairnlib.hooks_push -- `cairn hook-pre-push` (POLY-79 ruling Q2b), the body
of `.githooks/pre-push`.

A carelessness guard: `--no-verify` skips it and an author name can be forged.
For each `feature/*` ref git hands the shim it refuses a non-fast-forward
push, a shared-config or non-role git identity, an agent author holding no
issue on the branch, and any author's commits outside their issue's `paths:`
-- judged by `guard-push --head <pushed sha>` against the scope origin holds
for the branch (`refs/remotes/origin/<branch>`), never the working tree
alone.
"""

import argparse
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from cairnlib.config import resolve_data_dir
from cairnlib.errors import CairnError
from cairnlib.guards import _git_toplevel, _resolve_push_base_ref, cmd_guard_push
from cairnlib.records import parse_frontmatter
from cairnlib.branch import FEATURE_BRANCH_RE, family_id as _family_id
from cairnlib.worktree import is_linked_worktree

__all__ = ["cmd_hook_pre_push"]

ZERO_SHA = "0" * 40
AGENT_EMAIL_SUFFIX = "@agents.polycarpic.local"
FEATURE_PREFIX = "refs/heads/feature/"


def _git(root: Path, *args: str) -> subprocess.CompletedProcess:
    return subprocess.run(["git", *args], cwd=root, capture_output=True, text=True)


def _err(msg: str) -> None:
    print(f"pre-push: {msg}", file=sys.stderr)


def _role_stems(root: Path) -> List[str]:
    return sorted(p.stem for p in (root / ".claude" / "agents").glob("*.md"))


def _check_identity(root: Path, linked: bool) -> bool:
    """Item 6: no local-scope user.name at all; in a linked worktree the
    worktree-scope user.name must be a role stem exactly."""
    ok = True
    local = _git(root, "config", "--local", "--get", "user.name")
    if local.returncode == 0 and local.stdout.strip():
        _err(
            f"user.name is set in the shared repo config ({local.stdout.strip()!r}) -- every worktree and "
            "the lead's checkout would commit under it; run `git config --unset user.name` and use "
            "`git config --worktree user.name <role>` in your worktree"
        )
        ok = False
    if linked:
        wt = _git(root, "config", "--worktree", "--get", "user.name")
        name = wt.stdout.strip() if wt.returncode == 0 else ""
        if not name:
            _err("this linked worktree has no identity: `git config --worktree user.name <role>` is unset")
            ok = False
        elif name not in _role_stems(root):
            _err(
                f"worktree user.name {name!r} is not a role name in .claude/agents/ -- set it to the role "
                "exactly (a suffix belongs only in the mailbox name)"
            )
            ok = False
    return ok


def _tree_issues(root: Path, ref: str, rel: str) -> Dict[str, Dict]:
    """id -> frontmatter for every live issue under `rel`/issues on `ref`."""
    out: Dict[str, Dict] = {}
    names = _git(root, "ls-tree", "--name-only", ref, f"{rel}/issues/")
    for line in names.stdout.split("\n"):
        if not line.endswith(".md"):
            continue
        shown = _git(root, "show", f"{ref}:{line}")
        if shown.returncode != 0:
            continue
        try:
            fm, _ = parse_frontmatter(shown.stdout)
        except CairnError:
            continue
        out[Path(line).stem] = fm
    return out


def _dir_issues(data_dir: Path) -> Dict[str, Dict]:
    out: Dict[str, Dict] = {}
    for p in sorted((data_dir / "issues").glob("*.md")):
        try:
            fm, _ = parse_frontmatter(p.read_text(encoding="utf-8"))
        except CairnError:
            continue
        out[p.stem] = fm
    return out


def _family(issues: Dict[str, Dict], family_id: str) -> Dict[str, Dict]:
    return {i: fm for i, fm in issues.items() if i == family_id or fm.get("parent") == family_id}


def _authors(root: Path, sha: str) -> List[Tuple[str, str]]:
    base_ref = _resolve_push_base_ref(root)
    rng = sha
    if base_ref is not None:
        mb = _git(root, "merge-base", base_ref, sha)
        if mb.returncode == 0 and mb.stdout.strip():
            rng = f"{mb.stdout.strip()}..{sha}"
    log = _git(root, "log", "--format=%an%x02%ae", rng)
    seen: List[Tuple[str, str]] = []
    for line in log.stdout.split("\n"):
        if not line:
            continue
        name, _, email = line.partition("\x02")
        if (name, email) not in seen:
            seen.append((name, email))
    return seen


def _is_a_filing(root: Path, tracking: str, sha: str, rel: str, issue_id: str) -> bool:
    """An issue file absent from origin's copy is a FILING, not staleness,
    when the commit adding it is in the pushed range, that commit's author is
    not an agent, and no commit in the range is an agent's (a mixed push needs
    the fetched scope). Only the main checkout asks (the caller)."""
    path = f"{rel}/issues/{issue_id}.md"
    added = _git(root, "log", "--diff-filter=A", "--format=%ae", f"{tracking}..{sha}", "--", path)
    emails = [e for e in added.stdout.split() if e]
    if not emails or any(e.endswith(AGENT_EMAIL_SUFFIX) for e in emails):
        return False
    everyone = _git(root, "log", "--format=%ae", f"{tracking}..{sha}")
    return not any(e.endswith(AGENT_EMAIL_SUFFIX) for e in everyone.stdout.split())


def _judge_ref(root: Path, data_dir: Path, rel: str, linked: bool, local_sha: str, remote_ref: str, remote_sha: str) -> bool:
    branch = remote_ref[len("refs/heads/"):]
    ok = True
    if remote_sha and remote_sha != ZERO_SHA:
        anc = _git(root, "merge-base", "--is-ancestor", remote_sha, local_sha)
        if anc.returncode != 0:
            _err(f"{remote_ref}: not a fast-forward of what origin holds ({remote_sha[:9]}) -- never force-push a feature branch")
            ok = False

    m = FEATURE_BRANCH_RE.match(branch)
    if not m:
        return ok
    family_id = _family_id(m.group(1))
    work_family = _family(_dir_issues(data_dir), family_id)

    tracking = f"refs/remotes/origin/{branch}"
    if _git(root, "rev-parse", "--verify", "--quiet", tracking).returncode == 0:
        scope_issues = _tree_issues(root, tracking, rel)
        scope_family = _family(scope_issues, family_id)
        for iid, fm in sorted(work_family.items()):
            if iid not in scope_family and fm.get("assignee") and not str(fm["assignee"]).startswith("@"):
                if not linked and _is_a_filing(root, tracking, local_sha, rel, iid):
                    continue
                _err(
                    f"{iid} is in your working tree but not in origin's copy of {branch} -- run "
                    f"`git fetch origin {branch}` and push again"
                )
                ok = False
        scope_source: Optional[str] = tracking
    elif linked:
        _err(f"no remote-tracking ref origin/{branch} in this linked worktree -- run `git fetch origin {branch}`; scope is never read from your working tree here")
        return False
    else:
        _err(f"warning: no remote-tracking ref origin/{branch}; judging scope from the working tree")
        scope_family = work_family
        scope_source = None

    held: Dict[str, List[str]] = {}
    for iid, fm in sorted(scope_family.items()):
        if fm.get("assignee"):
            held.setdefault(str(fm["assignee"]), []).append(iid)
    with tempfile.TemporaryDirectory() as tmp:
        scope_dir = Path(tmp) / "cairn"
        (scope_dir / "issues").mkdir(parents=True)
        if scope_source is not None:
            cfg = _git(root, "show", f"{scope_source}:{rel}/config.yml")
            (scope_dir / "config.yml").write_text(cfg.stdout if cfg.returncode == 0 else "", encoding="utf-8")
            for iid in _tree_issues(root, scope_source, rel):
                shown = _git(root, "show", f"{scope_source}:{rel}/issues/{iid}.md")
                (scope_dir / "issues" / f"{iid}.md").write_text(shown.stdout, encoding="utf-8")
            use_dir = scope_dir
        else:
            use_dir = data_dir
        judged = set()
        for name, email in _authors(root, local_sha):
            ids = held.get(name)
            if not ids:
                if email.endswith(AGENT_EMAIL_SUFFIX):
                    _err(f"{name!r} authored commits on {branch} but you hold no issue on {branch} -- file one with the lead, or use your role name")
                    ok = False
                continue
            if name in judged:
                continue
            judged.add(name)
            # one judgment per author, against the union of its own sub-issues;
            # the parent counts only when it is all the author holds
            subs = [i for i in ids if scope_family[i].get("parent") is not None]
            ids = subs or ids
            primary = next((i for i in ids if scope_family[i].get("paths") is not None), ids[0])
            others = [i for i in ids if i != primary]
            ns = argparse.Namespace(id=primary, head=local_sha, data_dir=str(use_dir), scope_rel_dir=rel, also_held=others)
            if cmd_guard_push(ns) != 0:
                _err(f"guard-push {primary} refused the commits by {name!r} on {branch}")
                ok = False
    return ok


def cmd_hook_pre_push(args: argparse.Namespace) -> int:
    root = _git_toplevel(Path.cwd())
    if root is None:
        return 0
    os.chdir(root)
    data_dir = resolve_data_dir(args)
    rel = Path(data_dir).resolve().relative_to(root.resolve()).as_posix()
    linked = is_linked_worktree(root)

    lines = [l.split() for l in sys.stdin.read().split("\n") if l.strip()]
    feature = [l for l in lines if len(l) == 4 and l[2].startswith(FEATURE_PREFIX) and l[1] != ZERO_SHA]
    if not feature:
        return 0
    ok = _check_identity(root, linked)
    for _local_ref, local_sha, remote_ref, remote_sha in feature:
        if not _judge_ref(root, Path(data_dir), rel, linked, local_sha, remote_ref, remote_sha):
            ok = False
    return 0 if ok else 1
