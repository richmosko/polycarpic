"""Shared test scaffolding: sys.path shim, fixture-copying.

Every test module imports from here first so that `import cairn` works
regardless of the caller's cwd, and so that no test ever mutates the
checked-in fixtures in tests/fixtures/ in place.
"""
from __future__ import annotations

import json
import os
import shutil
import sys
import tempfile
import threading
from collections import Counter
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional

TESTS_DIR = Path(__file__).resolve().parent
CAIRN_DIR = TESTS_DIR.parent  # scripts/cairn/
FIXTURES_DIR = TESTS_DIR / "fixtures"
FIXTURE_DATA_DIR = FIXTURES_DIR / "process" / "cairn"
CAIRN_BIN = CAIRN_DIR / "cairn"  # bash shim, invoked by CLI subprocess tests
CAIRN_PY = CAIRN_DIR / "cairn.py"

if str(CAIRN_DIR) not in sys.path:
    sys.path.insert(0, str(CAIRN_DIR))


def copy_engine(dst_dir: Path, names: Iterable[str]) -> None:
    """Copy each of `names` (files under CAIRN_DIR, e.g. "cairn.py",
    "otel_receiver.py") into `dst_dir`, plus the `cairnlib/` package
    (POLY-58) if it exists -- `__pycache__` excluded.

    POLY-58 ruling §5 (M7): `cairn.py` is a re-export facade over
    `cairnlib/` from step 1 onward, so a fake-engine copy that carries
    `cairn.py` without its `cairnlib/` package fails at import time. Every
    "copy the engine into a throwaway root and run it" test must go
    through this helper instead of copying `ENGINE_FILES` by hand.
    """
    dst_dir = Path(dst_dir)
    for name in names:
        shutil.copy2(CAIRN_DIR / name, dst_dir / name)
    cairnlib_src = CAIRN_DIR / "cairnlib"
    if cairnlib_src.is_dir():
        shutil.copytree(
            cairnlib_src,
            dst_dir / "cairnlib",
            ignore=shutil.ignore_patterns("__pycache__"),
            dirs_exist_ok=True,
        )


def real_metrics_dir() -> Path:
    """`process/cairn/metrics/` of the MAIN checkout -- PT-82 (architect's
    ruling, PT-82.md @ 6316a9b, item (c2)): every real-file-guard caller
    used to derive this from `TESTS_DIR` (this file's own on-disk
    location), which resolves to a teammate's WORKTREE when `helpers.py`
    is imported from one -- a full clone with its own copy of this same
    file at a different path. The live otel receiver only ever writes the
    MAIN checkout's tree (started by the SessionStart hook from
    `$CLAUDE_PROJECT_DIR`), so a worktree-resolved guard would watch a
    file nothing touches and pass vacuously while the real one goes
    unwatched. `$CLAUDE_PROJECT_DIR` is set by Claude Code to the main
    checkout for every hook and, by inheritance, every teammate's tool
    calls -- never a worktree -- so it is preferred here when set;
    otherwise this falls back to the pre-existing TESTS_DIR-relative
    derivation (correct for the main checkout itself, where the two
    coincide)."""
    project_dir = os.environ.get("CLAUDE_PROJECT_DIR")
    if project_dir:
        return Path(project_dir) / "process" / "cairn" / "metrics"
    # POLY-320: a plain shell in a linked worktree has no CLAUDE_PROJECT_DIR; git still knows the main checkout.
    root = CAIRN_DIR.parent.parent
    try:
        from worktree_root import _resolve_worktree_main_checkout
        root = _resolve_worktree_main_checkout(root) or root
    except ImportError:
        pass
    return root / "process" / "cairn" / "metrics"


def copy_fixture_data_dir(dest_root: Path) -> Path:
    """Copy the checked-in fixtures/process/cairn tree into dest_root.

    Returns the path to the copy (a `process/cairn`-shaped data_dir). Tests
    must never write into FIXTURE_DATA_DIR directly -- always operate on
    this copy so the suite is order-independent and repeatable.
    """
    dest = Path(dest_root) / "cairn"
    shutil.copytree(FIXTURE_DATA_DIR, dest)
    return dest


def make_tmp_data_dir(testcase) -> Path:
    """Create a fresh temp copy of the fixture data dir, auto-cleaned up.

    `testcase` is the unittest.TestCase instance -- cleanup is registered
    via addCleanup so it runs even on failure.
    """
    tmp = tempfile.mkdtemp(prefix="cairn-test-")
    testcase.addCleanup(shutil.rmtree, tmp, ignore_errors=True)
    return copy_fixture_data_dir(Path(tmp))


def make_empty_tmp_dir(testcase) -> Path:
    """A bare temp dir with no cairn tree at all, for CLI-bootstrap-style tests."""
    tmp = tempfile.mkdtemp(prefix="cairn-test-empty-")
    testcase.addCleanup(shutil.rmtree, tmp, ignore_errors=True)
    return Path(tmp)


# PT-96 gate-1 ruling (process/cairn/issues/PT-96.md @ fed43a4): the
# measured suite cost was never fixture construction (3.8-7.2 ms) -- it is
# socketserver.BaseServer.serve_forever()'s default poll_interval=0.5,
# which shutdown() blocks on (measured 501 ms at the default, 11.1 ms at
# 0.01). Every test that serves a cairn server in a background thread
# routes through this helper instead of hand-rolling
# threading.Thread(target=server.serve_forever, daemon=True) with no
# interval. Starts only -- existing _shutdown/addCleanup/self.thread
# teardown at each call site is untouched; converting teardown too would
# double-shutdown.
SERVE_POLL_INTERVAL = 0.01


def serve_in_thread(server, poll_interval: float = SERVE_POLL_INTERVAL) -> threading.Thread:
    thread = threading.Thread(target=server.serve_forever, args=(poll_interval,), daemon=True)
    thread.start()
    return thread


# --------------------------------------------------------------------------
# PT-100 (architect's ruling, process/cairn/issues/PT-100.md @ 0487f33,
# superseding @d0de5e3; addendum @c2d868f): the shared real-file guard used
# by every module that must never touch the real, committed
# process/cairn/metrics/ tree. PT-91's original per-module guards compared
# whole-file byte equality, which cannot distinguish a genuine seam defect
# (a test wrote the real file) from the live otel receiver daemon flushing
# concurrently -- both look like "the bytes changed".
#
# The retraction that shapes this: an EARLIER version of this ruling keyed
# rows by `(issue, role, model, source)` into a dict to reason about
# per-key counters. That key is NOT unique on the real file (558 lines,
# 401 distinct keys, one key 32 times) -- last-occurrence-wins over
# duplicates silently invented an "in-place update" and several "decreased
# counters" that were never real. NEVER key token-usage.jsonl lines by
# identity here -- that is the exact defect this ruling corrects, and
# doing it again would hide the very rewrites this guard exists to catch.
#
# The corrected tolerance is RAW-LINE MULTISET CONTAINMENT: every
# pre-existing line must still be present VERBATIM somewhere in the
# current file (only its position may move -- otel_receiver.py's
# `_append_lines` re-sorts the whole file on every flush), plus every
# newly-added line's `issue` must resolve to a real cairn issue id (or
# `main` / a `milestone:` bucket) -- containment alone would tolerate a
# test appending fabricated rows.
# --------------------------------------------------------------------------


def _read_jsonl_lines(path: Path) -> List[str]:
    """Every non-blank raw line of `path`, verbatim (no parsing, no
    re-serialization) -- the exact text multiset containment compares.
    `[]` for a missing file, never a raise: a guard that can't find the
    file yet (before the first write) has nothing to compare against."""
    path = Path(path)
    if not path.exists():
        return []
    return [line for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


# POLY-6 (team-lead finding, main checkout @ 010f414): the live otel
# receiver rewrites these two health dotfiles directly inside
# `.sessions/` -- `.watchdog-heartbeat` every second (otel_receiver.py's
# WATCHDOG_HEARTBEAT_MARKER_NAME) and `.last-flush` on each flush
# (LAST_FLUSH_MARKER_NAME) -- so any checkout running the live receiver
# (the main one; a teammate's worktree has no metrics mount, which is
# why this never tripped there) trips the guard deterministically on
# their CONTENT alone. Hardcoded, not imported from otel_receiver.py:
# helpers.py is pulled in by every test module in this suite, and these
# two names are a stable, narrow surface not worth a module-level
# import's cost/risk for. Named here so their disappearance still counts
# as a `removed` finding below -- only a CONTENT change on these two is
# tolerated, never their absence.
_SESSIONS_HEALTH_DOTFILES = frozenset({".watchdog-heartbeat", ".last-flush"})


def _snapshot_dir_contents(dir_path: Path) -> Dict[str, bytes]:
    """{filename: bytes} for every FILE directly inside `dir_path` (not
    recursive -- `.sessions/` is flat). `{}` for a missing directory."""
    dir_path = Path(dir_path)
    if not dir_path.is_dir():
        return {}
    return {p.name: p.read_bytes() for p in dir_path.iterdir() if p.is_file()}


def _valid_issue_ids(data_dir: Path) -> "set[str]":
    """Every issue id with a real file backing it -- live (`issues/`) or
    archived (`archive/issues/`) -- read from `data_dir` (a
    `process/cairn`-shaped root, `make_tmp_data_dir`'s own shape)."""
    ids: "set[str]" = set()
    for rel in (Path("issues"), Path("archive") / "issues"):
        d = Path(data_dir) / rel
        if d.is_dir():
            ids.update(p.stem for p in d.glob("*.md"))
    return ids


def _issue_is_backed(issue: Optional[str], valid_issue_ids: "set[str]") -> bool:
    if not issue:
        return False
    if issue == "main":
        return True
    if issue.startswith("milestone:"):
        # Ruling: a milestone bucket is accepted without checking a
        # milestone file -- it is a different id namespace than issues/.
        return True
    return issue in valid_issue_ids


def _first_differing_line_index(old_lines: List[str], new_lines: List[str]) -> Optional[int]:
    """Position-wise first index where the two line lists disagree (a
    re-sort moves lines, so this is diagnostic context, not itself the
    pass/fail signal -- containment is). `None` when one is a prefix of
    the other with no positional disagreement inside the overlap."""
    for i in range(max(len(old_lines), len(new_lines))):
        old_v = old_lines[i] if i < len(old_lines) else None
        new_v = new_lines[i] if i < len(new_lines) else None
        if old_v != new_v:
            return i
    return None


def snapshot_real_state(
    token_usage_path: Path, pidfile_path: Path, sessions_dir: Path, data_dir: Path,
) -> Dict[str, Any]:
    """An opaque "before" snapshot of the three pieces of real, live state
    a test module must never disturb: the committed token-usage.jsonl
    (as a raw-line multiset, never parsed into an identity-keyed dict),
    the receiver's `.receiver.pid`, and the `.sessions/` registry.
    `data_dir` resolves which issue ids a NEW line is allowed to name."""
    return {
        "token_usage_path": Path(token_usage_path),
        "pidfile_path": Path(pidfile_path),
        "sessions_dir": Path(sessions_dir),
        "token_lines": _read_jsonl_lines(token_usage_path),
        "pidfile_bytes": Path(pidfile_path).read_bytes() if Path(pidfile_path).is_file() else None,
        "sessions": _snapshot_dir_contents(sessions_dir),
        "valid_issue_ids": _valid_issue_ids(data_dir),
    }


def diagnose_real_state(snapshot: Dict[str, Any]) -> List[str]:
    """Re-reads current state from the paths recorded in `snapshot` and
    returns human-readable findings -- `[]` when nothing changed or every
    change classifies as a tolerated live-daemon flush. Every non-empty
    finding for token-usage.jsonl names four facts: the line-count delta,
    whether containment holds, how many pre-existing lines are missing
    (plus the first one verbatim, classified as a suspected backfill
    re-run when every missing line carries `source: transcript-backfill`,
    else a suspected test write), and the first differing line index."""
    findings: List[str] = []

    old_lines = snapshot["token_lines"]
    new_lines = _read_jsonl_lines(snapshot["token_usage_path"])
    old_counter: "Counter[str]" = Counter(old_lines)
    new_counter: "Counter[str]" = Counter(new_lines)
    missing_lines = list((old_counter - new_counter).elements())
    added_lines = list((new_counter - old_counter).elements())
    delta = len(new_lines) - len(old_lines)
    first_diff_idx = _first_differing_line_index(old_lines, new_lines)

    if missing_lines:
        parsed_missing = []
        for line in missing_lines:
            try:
                parsed_missing.append(json.loads(line))
            except (json.JSONDecodeError, ValueError):
                parsed_missing.append({})
        all_backfill = bool(parsed_missing) and all(
            p.get("source") == "transcript-backfill" for p in parsed_missing
        )
        classification = (
            "looks like a backfill re-run, not a test write" if all_backfill else "suspected test write"
        )
        findings.append(
            f"token-usage.jsonl: line count {len(old_lines)} -> {len(new_lines)} (delta {delta:+d}); "
            f"containment FAILED -- {len(missing_lines)} pre-existing line(s) missing verbatim, "
            f"first missing: {missing_lines[0]!r} ({classification}); "
            f"first differing line index: {first_diff_idx}"
        )
    elif added_lines:
        unbacked = []
        for line in added_lines:
            try:
                row = json.loads(line)
            except (json.JSONDecodeError, ValueError):
                unbacked.append(line)
                continue
            if not _issue_is_backed(row.get("issue"), snapshot["valid_issue_ids"]):
                unbacked.append(line)
        if unbacked:
            findings.append(
                f"token-usage.jsonl: line count {len(old_lines)} -> {len(new_lines)} (delta {delta:+d}); "
                f"containment holds, but {len(unbacked)} new line(s) name an issue id no file backs -- "
                f"first unbacked: {unbacked[0]!r}; first differing line index: {first_diff_idx}"
            )

    old_pid = snapshot["pidfile_bytes"]
    new_pid = Path(snapshot["pidfile_path"]).read_bytes() if Path(snapshot["pidfile_path"]).is_file() else None
    if new_pid != old_pid:
        tolerated = False
        if new_pid is not None:
            try:
                pid = int(new_pid.decode("utf-8", errors="replace").strip())
                os.kill(pid, 0)
                tolerated = True
            except ProcessLookupError:
                tolerated = False
            except PermissionError:
                tolerated = True  # exists, just not ours to signal
            except (ValueError, OSError):
                tolerated = False
        if not tolerated:
            findings.append(
                f".receiver.pid changed ({old_pid!r} -> {new_pid!r}) and the new content is not a "
                f"live process's pid -- a deletion or a stale/garbage rewrite must never be tolerated"
            )

    old_sessions = snapshot["sessions"]
    new_sessions = _snapshot_dir_contents(snapshot["sessions_dir"])
    removed = sorted(set(old_sessions) - set(new_sessions))
    changed = sorted(
        name for name in old_sessions
        if name in new_sessions
        and new_sessions[name] != old_sessions[name]
        and name not in _SESSIONS_HEALTH_DOTFILES
    )
    if removed or changed:
        findings.append(
            f".sessions/ registry: removed={removed}, content-changed={changed} -- additions are "
            f"tolerated, but a removal or a content change is exactly the registry-draining damage "
            f"this guard exists to catch"
        )

    return findings


def assert_real_state_untouched(snapshot: Dict[str, Any]) -> None:
    """Raises `AssertionError` joining every finding when non-empty.
    Explicit raise, never a bare `assert` -- PT-91 Amendment 1 measured
    that `python -O` strips a bare `assert` silently, which would make
    this guard's firing depend on an interpreter flag."""
    findings = diagnose_real_state(snapshot)
    if findings:
        raise AssertionError("real state guard tripped:\n" + "\n".join(findings))


# --------------------------------------------------------------------------
# PT-82 (architect's ruling, re-issued whole, PT-82.md @ 69e9664, item
# (c2), "unchanged from addendum 1"): a teammate's worktree carries TWO
# `process/cairn/metrics/token-usage.jsonl` copies -- its own git-tracked
# one and the main checkout's, which the live daemon actually writes.
# Resolving the guard to only ONE of them (via `real_metrics_dir()`
# alone) would reintroduce a false positive: watch only the main
# checkout and a stray write to the WORKTREE's own copy goes unwatched;
# watch only the worktree copy (the pre-PT-82 default) and it is
# watching a file the daemon never touches at all. The guard therefore
# snapshots BOTH, at two different tolerances: the worktree's own copy
# BYTE-EXACT (nothing legitimately writes it once a gated run's records
# redirect to the main checkout -- PT-82's records-path discriminator --
# so any diff there, however "backed" the added line's issue id, is a
# stray write), and the main checkout's copy under PT-100's EXISTING
# containment tolerance (a daemon flush re-sorts and adds; that stays
# silent). `pidfile_path`/`sessions_dir` are main-checkout-only state --
# a worktree carries no counterpart to watch.
# --------------------------------------------------------------------------


def snapshot_real_state_both_trees(
    worktree_token_usage_path: Path,
    main_token_usage_path: Path,
    pidfile_path: Path,
    sessions_dir: Path,
    data_dir: Path,
) -> Dict[str, Any]:
    return {
        "worktree_token_usage_path": Path(worktree_token_usage_path),
        "worktree_lines": _read_jsonl_lines(worktree_token_usage_path),
        "main": snapshot_real_state(main_token_usage_path, pidfile_path, sessions_dir, data_dir),
    }


def diagnose_real_state_both_trees(snapshot: Dict[str, Any]) -> List[str]:
    """`[]` iff BOTH trees are untouched, or the main tree's change
    classifies as a tolerated daemon flush (PT-100's containment,
    unchanged, covering token-usage.jsonl, `.receiver.pid`, and
    `.sessions/`). The worktree's own tracked copy gets NO containment
    tolerance -- any change at all, even a single backed-issue addition
    PT-100's own rule would silently pass, is a finding."""
    findings: List[str] = list(diagnose_real_state(snapshot["main"]))
    current_worktree_lines = _read_jsonl_lines(snapshot["worktree_token_usage_path"])
    if current_worktree_lines != snapshot["worktree_lines"]:
        findings.append(
            f"worktree's own tracked token-usage.jsonl changed -- byte-exact, no tolerance: "
            f"before {len(snapshot['worktree_lines'])} line(s), now {len(current_worktree_lines)} -- "
            f"nothing legitimately writes this file once a gated run redirects to the main "
            f"checkout (PT-82); any change here is a stray write."
        )
    return findings


def assert_real_state_untouched_both_trees(snapshot: Dict[str, Any]) -> None:
    findings = diagnose_real_state_both_trees(snapshot)
    if findings:
        raise AssertionError("real state guard (both trees) tripped:\n" + "\n".join(findings))
