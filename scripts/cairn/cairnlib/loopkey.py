"""cairnlib.loopkey — POLY-265 loop cost attribution.

A teammate's name ends in its loop's issue number (`qa-engineer-231` works
on POLY-231; the naming rule is in process/WORKFLOW.md). The receiver reads
that name from the session's transcript header, where it already reads the
role, and credits the row to the loop by this key instead of by whatever
branch the lead's checkout is on at flush time.

Pure functions; no git, no network. Old rows carry no `loop_key` and keep
the flush-branch reading.
"""

import re
import subprocess
from pathlib import Path
from typing import Iterable, List, Optional, Set, Tuple

from cairnlib.records import parse_frontmatter
from cairnlib.store import _read_frontmatter_dict

__all__ = [
    "LEAD_SHARED_ISSUE",
    "LOOP_KEYS",
    "attribute_session",
    "loop_issue_from_agent_name",
    "open_loop_ids",
]

LEAD_SHARED_ISSUE = "lead-shared"
LOOP_KEYS = ("agent-suffix", "fallback", "lead-single", "lead-shared")
_OPEN_STATUSES = ("in-progress", "in-review")
_SUFFIX_RE = re.compile(r"^(.+)-([0-9]{1,9})$")


def loop_issue_from_agent_name(agent_name: Optional[str], roster: Set[str], prefix: str) -> Optional[str]:
    """`qa-engineer-231` -> `POLY-231`. None when the name has no `-<digits>`
    suffix or what precedes it is not a roster stem -- never a guess."""
    if not agent_name:
        return None
    m = _SUFFIX_RE.match(agent_name)
    if not m or m.group(1) not in roster:
        return None
    return f"{prefix}-{int(m.group(2))}"


def _git_out(repo_root: Path, *args: str) -> Optional[str]:
    try:
        r = subprocess.run(["git", "-C", str(repo_root), *args], capture_output=True, text=True, timeout=10)
    except (FileNotFoundError, OSError, subprocess.TimeoutExpired):
        return None
    return r.stdout if r.returncode == 0 else None


def _git_ok(repo_root: Path, *args: str) -> bool:
    try:
        return subprocess.run(["git", "-C", str(repo_root), *args], capture_output=True, timeout=10).returncode == 0
    except (FileNotFoundError, OSError, subprocess.TimeoutExpired):
        return False


def _merged_into_main(repo_root: Path, ref: str) -> bool:
    """A branch whose tip is already in `main` or `origin/main` is finished work (a merged branch kept as a
    stale ref), not an open loop (POLY-265 arch R1). Reads local refs only: no fetch, no prune."""
    return any(_git_ok(repo_root, "merge-base", "--is-ancestor", ref, base) for base in ("main", "origin/main"))


def _scan_working_tree(data_dir: Path) -> List[str]:
    found: List[str] = []
    issues_dir = Path(data_dir) / "issues"
    if not issues_dir.is_dir():
        return found
    for path in sorted(issues_dir.glob("*.md")):
        try:
            fm = _read_frontmatter_dict(path)
        except Exception:
            continue
        ident = str(fm.get("id") or "")
        if fm.get("status") in _OPEN_STATUSES and not fm.get("parent") and re.fullmatch(r"[A-Za-z]+-[0-9]{1,9}", ident):
            found.append(ident)
    return found


def open_loop_ids(data_dir: Path, prefix: Optional[str] = None) -> List[str]:
    """Parent issue ids of the open loops (POLY-265 review F1).

    An issue is an open loop when a branch `feature/<id-lower>-*` exists (local or
    `origin/`) and the issue file at THAT branch's tip is in-progress or in-review:
    the status comes from the branch that owns it, never from the lead's checkout
    (where another loop's `/start-feature` commit is not present), and an in-review
    issue with no live branch is not a loop. Outside a git repository the working
    tree's issue files are read instead.
    """
    data_dir = Path(data_dir)
    repo_root = data_dir.parent.parent
    refs = _git_out(repo_root, "for-each-ref", "--format=%(refname)", "refs/heads/feature", "refs/remotes/origin/feature")
    if refs is None:
        return _scan_working_tree(data_dir)
    if prefix is None:
        from cairnlib.config import load_config
        prefix = load_config(data_dir)["prefix"]
    branch_re = re.compile(rf"^refs/(?:heads|remotes/origin)/feature/{re.escape(prefix.lower())}-([0-9]{{1,9}})(?![0-9.])")
    rel = data_dir.resolve().relative_to(repo_root.resolve()).as_posix()
    found: List[str] = []
    seen: Set[str] = set()
    for ref in refs.splitlines():
        m = branch_re.match(ref.strip().lower()) if ref.strip() else None
        if not m:
            continue
        issue_id = f"{prefix}-{int(m.group(1))}"
        if issue_id in seen:
            continue
        if _merged_into_main(repo_root, ref.strip()):
            continue
        text = _git_out(repo_root, "show", f"{ref.strip()}:{rel}/issues/{issue_id}.md")
        if text is None:
            continue
        try:
            fm, _ = parse_frontmatter(text)
        except Exception:
            continue
        # POLY-281: the closing commit sets `done` before the merge; the loop is open until its branch is merged.
        if fm.get("status") in _OPEN_STATUSES + ("done",) and not fm.get("parent"):
            seen.add(issue_id)
            found.append(issue_id)
    return sorted(found)


def attribute_session(
    agent_name: Optional[str], roster: Set[str], prefix: str,
    open_ids: Iterable[str], flush_issue: str,
) -> Tuple[str, str]:
    """`(issue, loop_key)` for one session's rows at one flush.

    - Teammate whose name's suffix is an open loop: that loop, `agent-suffix`.
    - Teammate otherwise (no suffix, not a roster stem, loop not open):
      `flush_issue`, `fallback`.
    - A name outside the roster (POLY-281): a `-<n>` suffix naming an open loop
      -> that loop, `agent-suffix`; otherwise the lead's rules below.
    - Lead (no agent name): exactly one open loop -> it, `lead-single`; two
      or more -> `lead-shared`, in no loop's total; none -> `flush_issue`,
      `fallback`.
    """
    open_set = list(open_ids)
    m = _SUFFIX_RE.match(agent_name) if agent_name else None
    # a roster stem followed by anything (a suffix too long to be a loop, say) is still a teammate's name
    outside_roster = bool(agent_name) and not any(agent_name == stem or agent_name.startswith(stem + "-") for stem in roster)
    if outside_roster and m and m.group(2).isascii() and f"{prefix}-{int(m.group(2))}" in open_set:
        # POLY-281: a built-in reviewer the session named for its loop (`reviewer-293`)
        return f"{prefix}-{int(m.group(2))}", "agent-suffix"
    if not agent_name or outside_roster:
        if len(open_set) == 1:
            return open_set[0], "lead-single"
        if len(open_set) >= 2:
            return LEAD_SHARED_ISSUE, "lead-shared"
        return flush_issue, "fallback"
    issue = loop_issue_from_agent_name(agent_name, roster, prefix)
    if issue is not None and issue in open_set:
        return issue, "agent-suffix"
    return flush_issue, "fallback"
