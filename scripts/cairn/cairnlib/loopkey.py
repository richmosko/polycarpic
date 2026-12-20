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
from pathlib import Path
from typing import Iterable, List, Optional, Set, Tuple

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
_SUFFIX_RE = re.compile(r"^(.+)-(\d+)$")


def loop_issue_from_agent_name(agent_name: Optional[str], roster: Set[str], prefix: str) -> Optional[str]:
    """`qa-engineer-231` -> `POLY-231`. None when the name has no `-<digits>`
    suffix or what precedes it is not a roster stem -- never a guess."""
    if not agent_name:
        return None
    m = _SUFFIX_RE.match(agent_name)
    if not m or m.group(1) not in roster:
        return None
    return f"{prefix}-{int(m.group(2))}"


def open_loop_ids(data_dir: Path) -> List[str]:
    """Parent issue ids (no `parent:` set) whose status is in-progress or
    in-review, read from the live issues directory. Archived issues are
    closed by definition and not read."""
    issues_dir = Path(data_dir) / "issues"
    if not issues_dir.is_dir():
        return []
    found: List[str] = []
    for path in sorted(issues_dir.glob("*.md")):
        try:
            fm = _read_frontmatter_dict(path)
        except Exception:
            continue
        if fm.get("status") in _OPEN_STATUSES and not fm.get("parent"):
            found.append(str(fm.get("id") or path.stem))
    return found


def attribute_session(
    agent_name: Optional[str], roster: Set[str], prefix: str,
    open_ids: Iterable[str], flush_issue: str,
) -> Tuple[str, str]:
    """`(issue, loop_key)` for one session's rows at one flush.

    - Teammate whose name's suffix is an open loop: that loop, `agent-suffix`.
    - Teammate otherwise (no suffix, not a roster stem, loop not open):
      `flush_issue`, `fallback`.
    - Lead (no agent name): exactly one open loop -> it, `lead-single`; two
      or more -> `lead-shared`, in no loop's total; none -> `flush_issue`,
      `fallback`.
    """
    open_set = list(open_ids)
    if not agent_name:
        if len(open_set) == 1:
            return open_set[0], "lead-single"
        if len(open_set) >= 2:
            return LEAD_SHARED_ISSUE, "lead-shared"
        return flush_issue, "fallback"
    issue = loop_issue_from_agent_name(agent_name, roster, prefix)
    if issue is not None and issue in open_set:
        return issue, "agent-suffix"
    return flush_issue, "fallback"
