"""POLY-231: the milestone order -- the Python twin of board-logic.js's
`milestoneOrder` / `naturalIdCompare` (a drift pair: no shared-code seam
exists across Python and JS in this stack, so both sides are tested on
the same case list). `process/TRACKER.md` states the order.

Three keys, in this order:
  1. state group: in-progress, then planned (and paused, or any other open
     status), then done and cancelled, then archived (an archived record,
     whatever its status);
  2. inside a group, a milestone sorts after every id in its `after:` list
     (a topological order; an `after` id that is unknown or in another
     group is ignored, and a cycle -- which `cairn check` refuses -- never
     hangs: what is left goes in natural order);
  3. ties by `natural_id_key`.
"""

from __future__ import annotations

import re
from typing import Any, Dict, Iterable, List, Tuple

__all__ = ["natural_id_key", "milestone_order"]

_RUN_RE = re.compile(r"\d+|\D+")

_STATE_GROUP = {"in-progress": 0, "planned": 1, "done": 2, "cancelled": 2}
_ARCHIVED_GROUP = 3


def natural_id_key(milestone_id: Any) -> Tuple[Tuple[Tuple[int, int, str], ...], str]:
    """Digit runs compare as numbers, other runs as strings, and a prefix
    sorts first: POLY-M2 < POLY-M2a < POLY-M3 < POLY-M10, POLY-1.2 <
    POLY-1.10. The run tuple's first slot puts a digit run before a text
    run in the same position, as the JS twin does. The full string is the
    last tiebreak."""
    s = "" if milestone_id is None else str(milestone_id)
    runs = []
    for run in _RUN_RE.findall(s):
        if run.isdigit():
            runs.append((0, int(run), ""))
        else:
            runs.append((1, 0, run))
    return (tuple(runs), s)


def _state_group(record: Dict[str, Any]) -> int:
    if record.get("archived"):
        return _ARCHIVED_GROUP
    return _STATE_GROUP.get(record.get("status"), 1)


def _order_one_repo(records: List[Dict[str, Any]]) -> List[str]:
    by_id: Dict[str, Dict[str, Any]] = {}
    for record in records:
        by_id.setdefault(str(record["id"]), record)
    groups: List[List[str]] = [[], [], [], []]
    for mid, record in by_id.items():
        groups[_state_group(record)].append(mid)
    out: List[str] = []
    for group_ids in groups:
        in_group = set(group_ids)
        waits_on = {mid: 0 for mid in group_ids}
        followers: Dict[str, List[str]] = {mid: [] for mid in group_ids}
        for mid in group_ids:
            after = by_id[mid].get("after")
            if not isinstance(after, list):
                continue
            for dep in dict.fromkeys(d for d in after if isinstance(d, str)):
                if dep == mid or dep not in in_group:
                    continue
                waits_on[mid] += 1
                followers[dep].append(mid)
        remaining = list(group_ids)
        while remaining:
            ready = [mid for mid in remaining if waits_on[mid] == 0]
            # A cycle: nothing is ready, so the rest goes in natural order.
            nxt = min(ready or remaining, key=natural_id_key)
            out.append(nxt)
            remaining.remove(nxt)
            for f in followers[nxt]:
                waits_on[f] -= 1
    return out


def milestone_order(milestones: Iterable[Dict[str, Any]]) -> List[str]:
    """The ids of `milestones` (frontmatter dicts: `id`, `status`, and
    optionally `archived`, `after`, `repo`) in board order. Records
    carrying a `repo` are ordered per repo, repos in order of first
    appearance; a repo-less list is one repo."""
    repos: List[str] = []
    by_repo: Dict[str, List[Dict[str, Any]]] = {}
    for record in milestones or []:
        if not record or record.get("id") is None:
            continue
        repo = "" if record.get("repo") is None else str(record.get("repo"))
        if repo not in by_repo:
            by_repo[repo] = []
            repos.append(repo)
        by_repo[repo].append(record)
    out: List[str] = []
    for repo in repos:
        out.extend(_order_one_repo(by_repo[repo]))
    return out
