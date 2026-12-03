"""cairnlib.branch -- the one `feature/<id>-<slug>` branch-name parser
(POLY-79 ruling, lead's form: cairnlib imports nothing top-level, so the
parser lives here; `check_feature_branch_invariant.py` imports it).

An id is `<PREFIX>-<n>` with an optional trailing lowercase letter for a
lettered sub-issue branch (`feature/PT-1a-<slug>`).
"""

import re
from typing import Optional

__all__ = ["FEATURE_BRANCH_RE", "feature_branch_id", "family_id"]

FEATURE_BRANCH_RE = re.compile(r"^feature/([A-Za-z]+-\d+[a-z]?)-")


def feature_branch_id(branch: str) -> Optional[str]:
    """The id a `feature/...` branch name carries, as written, or None."""
    m = FEATURE_BRANCH_RE.match(branch)
    return m.group(1) if m else None


def family_id(issue_id: str) -> str:
    """The parent id: upper-cased, a trailing sub-issue letter dropped."""
    return issue_id.upper().rstrip("ABCDEFGHIJKLMNOPQRSTUVWXYZ")
