"""POLY-265 criterion 2: a teammate's tokens are credited to its own loop.

Seams from `process/cairn/reviews/POLY-265/cause.md` § "Confirmed key and
seams" (c74b60f76): `cairnlib/loopkey.py` (`loop_issue_from_agent_name`,
`open_loop_ids`, `attribute_session`), the otel row fields `loop_key` and
`loops`, `token_actuals(...)["rules"]`, `lead_shared_actuals`, and the
scorecard's rules line and lead-shared line.

The fault (cause.md (a)): the receiver credits every datapoint of a flush to
the branch the lead's main checkout is on. The receiver test below runs two
open loops at once with the checkout on the second loop's branch; today every
row lands on POLY-902.

Fixtures only: every test builds its own tmp repo, data dir and transcripts.
No real tracker or metrics file is read, so this file stays out of
LEDGER_TESTS.
"""
from __future__ import annotations

import datetime
import importlib
import json
import subprocess
import sys
import time
import unittest
from pathlib import Path
from typing import Dict, List, Optional

import helpers

import cairn
import loop_stats

SCRIPT_PATH = Path(__file__).resolve().parent.parent / "otel_receiver.py"
ROSTER = {"qa-engineer", "frontend-lead", "backend-lead", "implementation-lead"}


def loopkey():
    """Imported per test so a missing module reds each test on its own."""
    return importlib.import_module("cairnlib.loopkey")


# -- fixture builders ------------------------------------------------------

def write_issue(data_dir: Path, issue_id: str, status: str, parent: Optional[str] = None) -> None:
    p = data_dir / "issues" / f"{issue_id}.md"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(
        "---\n"
        f"id: {issue_id}\ntitle: Loop {issue_id}\nstatus: {status}\nmilestone: null\n"
        f"parent: {'null' if parent is None else parent}\nblocked_by: []\nassignee: null\n"
        "labels: []\npriority: null\npr: null\ncreated: 2026-12-20\nupdated: 2026-12-20\n"
        "---\n\nBody.\n",
        encoding="utf-8",
    )


def make_data_dir(root: Path) -> Path:
    """Two open loops (POLY-901 in-progress, POLY-902 in-review), a closed
    POLY-903, a todo POLY-904, and an in-progress sub-issue of 902 that is
    not a loop of its own."""
    data_dir = root / "process" / "cairn"
    data_dir.mkdir(parents=True, exist_ok=True)
    (data_dir / "config.yml").write_text(
        "prefix: POLY\nport: 8766\ndata_dir: process/cairn\nboard:\n"
        "  columns: [backlog, todo, in-progress, in-review, done]\n  swimlane: milestone\n",
        encoding="utf-8",
    )
    write_issue(data_dir, "POLY-901", "in-progress")
    write_issue(data_dir, "POLY-902", "in-review")
    write_issue(data_dir, "POLY-903", "done")
    write_issue(data_dir, "POLY-904", "todo")
    write_issue(data_dir, "POLY-902a", "in-progress", parent="POLY-902")
    return data_dir


def row(issue: str, role: str, input: int, loop_key: Optional[str] = None, loops: Optional[int] = None,
        generated: str = "2026-12-20T11:00:00Z", model: str = "test-model") -> dict:
    r = {
        "source": "otel", "generated": generated,
        "window_start": generated, "window_end": generated,
        "issue": issue, "role": role, "model": model,
        "input": input, "cache_write": 0, "cache_read": 0, "output": 0, "records": 1,
    }
    if loop_key is not None:
        r["loop_key"] = loop_key
    if loops is not None:
        r["loops"] = loops
    return r


# Two loops whose windows overlap (POLY-901 09:00-12:00Z, POLY-902 10:00-13:00Z),
# as the fixed receiver writes them. Each figure is a distinct power of ten so
# a wrong sum names the row it took.
OVERLAP_ROWS: List[dict] = [
    # POLY-901: before 902 opened, the lead alone on one open loop.
    row("POLY-901", "team-lead", 1, "lead-single", generated="2026-12-20T09:30:00Z"),
    row("POLY-901", "qa-engineer", 10, "agent-suffix", generated="2026-12-20T09:45:00Z"),
    # Overlap 10:00-12:00Z: both loops' teammates, one qa-engineer in each.
    row("POLY-901", "qa-engineer", 100, "agent-suffix", generated="2026-12-20T10:30:00Z"),
    row("POLY-901", "backend-lead", 1_000, "agent-suffix", generated="2026-12-20T11:00:00Z"),
    row("POLY-902", "qa-engineer", 10_000, "agent-suffix", generated="2026-12-20T10:30:00Z"),
    row("POLY-902", "frontend-lead", 100_000, "agent-suffix", generated="2026-12-20T11:00:00Z"),
    # A bare-named teammate: no suffix, so today's flush-time rule, tagged.
    row("POLY-902", "implementation-lead", 1_000_000, "fallback", generated="2026-12-20T11:15:00Z"),
    # The lead during the overlap: shared, in no loop's total.
    row("lead-shared", "team-lead", 10_000_000, "lead-shared", loops=2, generated="2026-12-20T10:45:00Z"),
    row("lead-shared", "team-lead", 100_000_000, "lead-shared", loops=3, generated="2026-12-20T11:30:00Z"),
    # An old row written before the key existed: no loop_key at all.
    row("POLY-901", "qa-engineer", 1_000_000_000, generated="2026-12-19T23:00:00Z"),
]


def write_usage(data_dir: Path, rows: List[dict]) -> None:
    p = data_dir / "metrics" / "token-usage.jsonl"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text("".join(json.dumps(r) + "\n" for r in rows), encoding="utf-8")


def git(cwd: Path, *args: str) -> str:
    r = subprocess.run(["git", *args], cwd=str(cwd), capture_output=True, text=True)
    assert r.returncode == 0, f"git {' '.join(args)}: {r.stderr}"
    return r.stdout


# --------------------------------------------------------------------------
# loop_issue_from_agent_name
# --------------------------------------------------------------------------

class IdAndSuffixShapeTests(unittest.TestCase):
    """seceng-265 security-read F1/F2 @ ca62c3e42: an id from a tracker file and a digit run from a
    teammate name are checked before they reach a row or `int()`."""

    def _tree_dir(self) -> Path:
        root = helpers.make_empty_tmp_dir(self)  # no git: open_loop_ids reads the working tree
        data_dir = root / "process" / "cairn"
        write_issue(data_dir, "POLY-901", "in-progress")
        return data_dir

    def test_a_free_text_id_in_an_open_issue_is_dropped(self):
        data_dir = self._tree_dir()
        (data_dir / "issues" / "evil.md").write_text(
            "---\nid: POLY-9; rm -rf\ntitle: x\nstatus: in-progress\nparent: null\n---\n", encoding="utf-8")
        self.assertEqual(loopkey().open_loop_ids(data_dir, "POLY"), ["POLY-901"])

    def test_an_open_issue_with_no_id_is_dropped_not_named_by_its_file_stem(self):
        data_dir = self._tree_dir()
        (data_dir / "issues" / "POLY-777.md").write_text(
            "---\ntitle: x\nstatus: in-progress\nparent: null\n---\n", encoding="utf-8")
        self.assertEqual(loopkey().open_loop_ids(data_dir, "POLY"), ["POLY-901"])

    def test_a_five_thousand_digit_suffix_names_no_loop_and_does_not_raise(self):
        self.assertIsNone(loopkey().loop_issue_from_agent_name("qa-engineer-" + "9" * 5000, ROSTER, "POLY"))

    def test_non_ascii_digits_in_a_suffix_name_no_loop(self):
        self.assertIsNone(loopkey().loop_issue_from_agent_name("qa-engineer-\u0662\u0663\u0661", ROSTER, "POLY"))

    def test_ten_digits_is_past_the_suffix_bound_and_nine_is_inside_it(self):
        f = loopkey().loop_issue_from_agent_name
        self.assertIsNone(f("qa-engineer-1234567890", ROSTER, "POLY"))
        self.assertEqual(f("qa-engineer-123456789", ROSTER, "POLY"), "POLY-123456789")

    def test_a_branch_with_a_huge_or_non_ascii_number_is_not_a_loop_and_does_not_raise(self):
        """Each branch has its own commit (a real loop's /start-feature commit) whose
        issue file, named by the number a loose `\\d+` would parse, is in-progress:
        so the branch bound alone keeps them out."""
        root = helpers.make_empty_tmp_dir(self)
        git(root, "init", "-q", "-b", "main")
        git(root, "config", "user.email", "t@example.com")
        git(root, "config", "user.name", "t")
        data_dir = make_data_dir(root)
        write_issue(data_dir, "POLY-901", "backlog")
        git(root, "add", "-A")
        git(root, "commit", "-q", "-m", "seed")
        huge = "9" * 100
        for branch, issue_id in ((f"feature/poly-{huge}-x", f"POLY-{huge}"),
                                 ("feature/poly-\u0669\u0660\u0663-x", "POLY-903"),
                                 ("feature/poly-901-real", "POLY-901")):
            git(root, "checkout", "-q", "main")
            git(root, "checkout", "-q", "-b", branch)
            write_issue(data_dir, issue_id, "in-progress")
            git(root, "add", "-A")
            git(root, "commit", "-q", "-m", f"{issue_id} started")
        self.assertEqual(loopkey().open_loop_ids(data_dir, "POLY"), ["POLY-901"])


class LoopIssueFromAgentNameTests(unittest.TestCase):
    def test_a_roster_stem_with_a_numeric_suffix_names_the_loop(self):
        f = loopkey().loop_issue_from_agent_name
        self.assertEqual(f("qa-engineer-231", ROSTER, "POLY"), "POLY-231")
        self.assertEqual(f("frontend-lead-12", ROSTER, "POLY"), "POLY-12")

    def test_no_numeric_suffix_names_no_loop(self):
        f = loopkey().loop_issue_from_agent_name
        for name in ("qa-engineer", "qa-engineer-231a", "qa-engineer-", "implementation-lead-x2", ""):
            self.assertIsNone(f(name, ROSTER, "POLY"), name)

    def test_a_stem_outside_the_roster_names_no_loop(self):
        f = loopkey().loop_issue_from_agent_name
        self.assertIsNone(f("helper-231", ROSTER, "POLY"))
        self.assertIsNone(f("qa-231", ROSTER, "POLY"), "a short name is not a roster stem")


    def test_name_shapes_from_real_spawns(self):
        # Architect review F2 (arch-review.md @ 5e550f5d3).
        f = loopkey().loop_issue_from_agent_name
        self.assertIsNone(f("implementation-lead-265b", ROSTER, "POLY"), "a sub-issue letter is no loop suffix")
        self.assertIsNone(f("qa-engineer-231-2", ROSTER, "POLY"), "stem qa-engineer-231 is not a roster stem")
        self.assertEqual(f("qa-engineer-0231", ROSTER, "POLY"), "POLY-231")


# open_loop_ids: read from git refs since architect review F1; pinned through
# the receiver tests below (ReceiverLoopsOnSeparateBranchesTests and its
# remote-only variant), not through a working-tree data dir.


# --------------------------------------------------------------------------
# attribute_session
# --------------------------------------------------------------------------

class AttributeSessionTests(unittest.TestCase):
    OPEN2 = ["POLY-901", "POLY-902"]

    def attr(self, agent_name, open_ids, flush_issue="POLY-902"):
        return loopkey().attribute_session(agent_name, ROSTER, "POLY", open_ids, flush_issue)

    def test_a_teammate_of_an_open_loop_is_credited_to_its_own_loop_not_the_flush_branch(self):
        self.assertEqual(self.attr("qa-engineer-901", self.OPEN2), ("POLY-901", "agent-suffix"))
        self.assertEqual(self.attr("frontend-lead-902", self.OPEN2), ("POLY-902", "agent-suffix"))

    def test_a_suffix_naming_a_loop_that_is_not_open_falls_back_to_the_flush_issue(self):
        self.assertEqual(self.attr("qa-engineer-903", self.OPEN2), ("POLY-902", "fallback"))
        self.assertEqual(self.attr("qa-engineer-999", self.OPEN2), ("POLY-902", "fallback"))

    def test_a_teammate_without_a_suffix_falls_back_never_guesses(self):
        self.assertEqual(self.attr("implementation-lead", self.OPEN2), ("POLY-902", "fallback"))

    def test_the_lead_with_one_open_loop_is_credited_to_that_loop(self):
        # The flush branch says POLY-902; the only open loop is POLY-901.
        self.assertEqual(self.attr(None, ["POLY-901"]), ("POLY-901", "lead-single"))
        self.assertEqual(self.attr("", ["POLY-901"]), ("POLY-901", "lead-single"))

    def test_the_lead_with_two_open_loops_is_shared(self):
        self.assertEqual(self.attr(None, self.OPEN2), ("lead-shared", "lead-shared"))


# --------------------------------------------------------------------------
# The readers: token_actuals (close + loop-stats) and lead_shared_actuals
# --------------------------------------------------------------------------

class TwoOverlappingLoopsReaderTests(unittest.TestCase):
    def setUp(self):
        self.data_dir = make_data_dir(helpers.make_empty_tmp_dir(self))
        write_usage(self.data_dir, OVERLAP_ROWS)

    def test_each_loop_is_credited_its_own_teammates_and_the_old_row_reads_as_today(self):
        a = cairn.token_actuals(self.data_dir, "POLY-901")
        b = cairn.token_actuals(self.data_dir, "POLY-902")
        self.assertEqual(a["tokens"], 1_000_001_111)
        self.assertEqual(b["tokens"], 1_110_000)

    def test_two_teammates_of_one_role_in_two_loops_stay_apart(self):
        # What `cairn close` reads: role = the sub-issue's assignee.
        a = cairn.token_actuals(self.data_dir, "POLY-901", role="qa-engineer", since="2026-12-20T00:00:00Z")
        b = cairn.token_actuals(self.data_dir, "POLY-902", role="qa-engineer", since="2026-12-20T00:00:00Z")
        self.assertEqual(a["tokens"], 110)
        self.assertEqual(b["tokens"], 10_000)

    def test_rules_count_which_rule_produced_each_row(self):
        self.assertEqual(cairn.token_actuals(self.data_dir, "POLY-901")["rules"],
                         {"agent-suffix": 3, "fallback": 0, "lead-single": 1, "legacy": 1})
        self.assertEqual(cairn.token_actuals(self.data_dir, "POLY-902")["rules"],
                         {"agent-suffix": 2, "fallback": 1, "lead-single": 0, "legacy": 0})

    def test_rule_tokens_say_how_much_of_the_figure_each_rule_produced(self):
        # Architect review F4: row counts alone do not weigh the figure.
        rt = cairn.token_actuals(self.data_dir, "POLY-901")["rule_tokens"]
        self.assertEqual({k: v for k, v in rt.items() if v}, {"agent-suffix": 1_110, "lead-single": 1, "legacy": 1_000_000_000})
        rt2 = cairn.token_actuals(self.data_dir, "POLY-902")["rule_tokens"]
        self.assertEqual({k: v for k, v in rt2.items() if v}, {"agent-suffix": 110_000, "fallback": 1_000_000})

    def test_lead_shared_rows_are_in_no_loop_total(self):
        r = cairn.token_actuals(self.data_dir, "lead-shared")
        self.assertIsNone(r["tokens"], "a lead-shared row must never be read as a loop's spend")
        self.assertEqual(r["lines"], 0)

    def test_lead_shared_actuals_reports_the_shared_lead_spend_and_the_most_loops(self):
        r = cairn.lead_shared_actuals(self.data_dir, None, None)
        self.assertEqual(r["tokens"], 110_000_000)
        self.assertEqual(r["lines"], 2)
        self.assertEqual(r["loops_max"], 3)
        self.assertIn("cost_usd", r)

    def test_lead_shared_actuals_honours_its_window(self):
        r = cairn.lead_shared_actuals(self.data_dir, "2026-12-20T11:00:00Z", "2026-12-20T12:00:00Z")
        self.assertEqual((r["tokens"], r["lines"], r["loops_max"]), (100_000_000, 1, 3))


# --------------------------------------------------------------------------
# loop-stats scorecard
# --------------------------------------------------------------------------

class TwoOverlappingLoopsScorecardTests(unittest.TestCase):
    def setUp(self):
        self.root = helpers.make_empty_tmp_dir(self)
        git(self.root, "init", "-q", "-b", "main")
        git(self.root, "config", "user.email", "t@example.com")
        git(self.root, "config", "user.name", "t")
        self.data_dir = make_data_dir(self.root)
        write_usage(self.data_dir, OVERLAP_ROWS)
        (self.root / "seed.txt").write_text("x\n", encoding="utf-8")
        git(self.root, "add", "-A")
        git(self.root, "commit", "-q", "-m", "seed")
        git(self.root, "checkout", "-q", "-b", "feature/poly-901-thing")
        (self.root / "app.py").write_text("x = 1\n", encoding="utf-8")
        git(self.root, "add", "-A")
        git(self.root, "commit", "-q", "-m", "feat")
        self.card = loop_stats.scorecard(
            self.root, self.data_dir, "POLY-901", base="main",
            since=datetime.datetime(2026, 12, 20, 9, 0, tzinfo=datetime.timezone.utc),
            until=datetime.datetime(2026, 12, 20, 12, 0, tzinfo=datetime.timezone.utc),
        )

    def test_the_card_carries_the_rule_counts_and_the_lead_shared_figure(self):
        self.assertEqual(self.card["rules"], {"agent-suffix": 3, "fallback": 0, "lead-single": 1, "legacy": 1})
        self.assertEqual(self.card["lead_shared"]["loops_max"], 3)
        self.assertEqual(self.card["lead_shared"]["tokens"], 110_000_000)

    def test_the_text_names_the_rule_behind_each_figure_and_the_shared_lead_line(self):
        text = loop_stats.format_scorecard(self.card)
        rules_lines = [l for l in text.splitlines() if l.startswith("rules:")]
        self.assertEqual(len(rules_lines), 1, text)
        for part in ("agent-suffix=3 (1110 tokens", "lead-single=1 (1 tokens", "legacy=1 (1000000000 tokens"):
            self.assertIn(part, rules_lines[0])
        self.assertNotIn("fallback", rules_lines[0], "a rule that produced no row is not listed")
        self.assertIn("lead, shared across 3 loops:", text)


class WorkflowNamesSuffixRuleTests(unittest.TestCase):
    """The key only works if teammates are spawned `<role>-<n>`: the spawn
    rule is written in WORKFLOW (lead's condition 3)."""

    def test_workflow_names_suffix_rule(self):
        workflow = Path(__file__).resolve().parents[3] / "process" / "WORKFLOW.md"
        bullets = [l for l in workflow.read_text(encoding="utf-8").splitlines()
                   if l.lstrip().startswith(("- ", "* ")) and "Teammate names end in the loop's issue number" in l]
        self.assertEqual(len(bullets), 1, "WORKFLOW.md carries the spawn-naming rule as one bullet")


# --------------------------------------------------------------------------
# The receiver: the fault reproduced end to end
# --------------------------------------------------------------------------

def _dp(session_id: str, value: int, now_ns: int) -> dict:
    return {
        "attributes": [
            {"key": "type", "value": {"stringValue": "input"}},
            {"key": "model", "value": {"stringValue": "test-model"}},
            {"key": "session.id", "value": {"stringValue": session_id}},
        ],
        "startTimeUnixNano": str(now_ns - 60_000_000_000), "timeUnixNano": str(now_ns), "asInt": str(value),
    }


def _payload(points: Dict[str, int]) -> dict:
    now_ns = time.time_ns()
    return {"resourceMetrics": [{
        "resource": {"attributes": [{"key": "service.name", "value": {"stringValue": "claude-code"}}]},
        "scopeMetrics": [{
            "scope": {"name": "com.anthropic.claude_code", "version": "1.0.0"},
            "metrics": [{"name": "claude_code.token.usage", "sum": {
                "aggregationTemporality": 1, "isMonotonic": True,
                "dataPoints": [_dp(s, v, now_ns) for s, v in points.items()],
            }}],
        }],
    }]}


def _transcript(path: Path, session_id: str, agent_name: Optional[str]) -> None:
    rec = {"type": "assistant", "sessionId": session_id, "timestamp": "2026-12-20T10:00:00Z",
           "gitBranch": "HEAD", "message": {"model": "test-model"}}
    if agent_name:
        rec["agentName"] = agent_name
    path.write_text(json.dumps(rec) + "\n", encoding="utf-8")


class ReceiverTwoOverlappingLoopsTests(unittest.TestCase):
    """The lead's checkout is on POLY-902's branch while teammates of both
    open loops export in one flush. Today every row is POLY-902's."""

    def setUp(self):
        self.root = helpers.make_empty_tmp_dir(self)
        git(self.root, "init", "-q", "-b", "main")
        git(self.root, "config", "user.email", "t@example.com")
        git(self.root, "config", "user.name", "t")
        agents = self.root / ".claude" / "agents"
        agents.mkdir(parents=True)
        for stem in ROSTER:
            (agents / f"{stem}.md").write_text(f"---\nname: {stem}\n---\n", encoding="utf-8")
        make_data_dir(self.root)
        git(self.root, "add", "-A")
        git(self.root, "commit", "-q", "-m", "seed")
        # F1: an open loop has a live branch; R1: with a commit of its own (its
        # /start-feature commit), so its tip is not already in main.
        for branch in ("feature/poly-901-first-loop", "feature/poly-902-other-loop"):
            git(self.root, "checkout", "-q", "main")
            git(self.root, "checkout", "-q", "-b", branch)
            (self.root / f"{branch.split('/')[1]}.started").write_text("x\n", encoding="utf-8")
            git(self.root, "add", "-A")
            git(self.root, "commit", "-q", "-m", f"{branch} started")
        self.transcripts = self.root / "transcripts"
        self.transcripts.mkdir()
        sessions = {"s-qa-901": "qa-engineer-901", "s-fe-902": "frontend-lead-902",
                    "s-qa-903": "qa-engineer-903", "s-impl-bare": "implementation-lead", "s-lead": None,
                    # Security F2: a 5,000-digit suffix must not stop the flush.
                    "s-fe-huge": "frontend-lead-" + "7" * 5000}
        for sid, name in sessions.items():
            _transcript(self.transcripts / f"{sid}.jsonl", sid, name)
        payload = self.root / "payload.json"
        payload.write_text(json.dumps(_payload({
            "s-qa-901": 1, "s-fe-902": 10, "s-qa-903": 100, "s-impl-bare": 1_000, "s-lead": 10_000,
            "s-fe-huge": 100_000,
        })), encoding="utf-8")
        self.out = self.root / "out" / "token-usage.jsonl"
        self.out.parent.mkdir()
        r = subprocess.run(
            [sys.executable, str(SCRIPT_PATH), "--ingest", str(payload), "--out-file", str(self.out),
             "--repo-root", str(self.root), "--transcripts-dir", str(self.transcripts)],
            capture_output=True, text=True,
        )
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.rows = [json.loads(l) for l in self.out.read_text(encoding="utf-8").splitlines() if l.strip()]

    def seen(self) -> set:
        """(input, issue, role, loop_key, loops) per row. Before the key the six
        sessions merged into fewer rows, so an expected tuple is simply absent."""
        return {(r["input"], r["issue"], r["role"], r.get("loop_key"), r.get("loops")) for r in self.rows}

    def test_each_teammate_row_is_credited_to_its_own_loop(self):
        for want in ((1, "POLY-901", "qa-engineer", "agent-suffix", None),
                     (10, "POLY-902", "frontend-lead", "agent-suffix", None)):
            self.assertIn(want, self.seen(), self.rows)

    def test_a_closed_loop_suffix_and_a_bare_name_fall_back_to_the_flush_branch(self):
        for want in ((100, "POLY-902", "qa-engineer", "fallback", None),
                     (1_000, "POLY-902", "implementation-lead", "fallback", None),
                     (100_000, "POLY-902", "frontend-lead", "fallback", None)):
            self.assertIn(want, self.seen(), self.rows)

    def test_the_lead_during_two_open_loops_is_shared_not_given_to_the_flush_branch(self):
        self.assertIn((10_000, "lead-shared", "team-lead", "lead-shared", 2), self.seen(), self.rows)

    def test_nothing_is_lost_or_double_counted(self):
        self.assertEqual(sum(r["input"] for r in self.rows), 111_111)
        self.assertEqual(len(self.rows), 6, self.rows)

    def test_loops_appears_only_on_lead_shared_rows(self):
        for r in self.rows:
            if r.get("loop_key") != "lead-shared":
                self.assertNotIn("loops", r, r)


class ReceiverLoopsOnSeparateBranchesTests(unittest.TestCase):
    """Architect review F1 (arch-review.md @ 5e550f5d3): the real shape. Each
    loop's in-progress status is a commit on its own feature branch; main
    still reads backlog for both. The lead's checkout is on POLY-902's
    branch, so its working tree says POLY-901 is backlog. POLY-905 is
    in-review on main, its only ref merged and never pruned (POLY-224 today),
    as is POLY-906; neither is an open loop. `remote_only` puts POLY-901's branch only
    under refs/remotes/origin/ (a loop started from another checkout)."""

    remote_only = False

    def setUp(self):
        self.root = helpers.make_empty_tmp_dir(self)
        git(self.root, "init", "-q", "-b", "main")
        git(self.root, "config", "user.email", "t@example.com")
        git(self.root, "config", "user.name", "t")
        agents = self.root / ".claude" / "agents"
        agents.mkdir(parents=True)
        for stem in ROSTER:
            (agents / f"{stem}.md").write_text(f"---\nname: {stem}\n---\n", encoding="utf-8")
        data_dir = make_data_dir(self.root)
        write_issue(data_dir, "POLY-901", "backlog")
        write_issue(data_dir, "POLY-902", "backlog")
        write_issue(data_dir, "POLY-905", "in-review")
        write_issue(data_dir, "POLY-906", "in-review")  # two parked loops: a count of them is never 2 by chance
        git(self.root, "add", "-A")
        git(self.root, "commit", "-q", "-m", "seed")
        # Architect re-check R1: a merged branch never pruned is no live loop. POLY-905's
        # remote ref and POLY-906's local branch both point at main's tip (in-review there).
        seed = git(self.root, "rev-parse", "HEAD").strip()
        git(self.root, "update-ref", "refs/remotes/origin/main", seed)
        git(self.root, "update-ref", "refs/remotes/origin/feature/poly-905-parked", seed)
        git(self.root, "branch", "feature/poly-906-merged-not-deleted")
        git(self.root, "checkout", "-q", "-b", "feature/poly-901-first-loop")
        write_issue(data_dir, "POLY-901", "in-progress")
        git(self.root, "commit", "-q", "-am", "POLY-901 started")
        if self.remote_only:
            tip = git(self.root, "rev-parse", "HEAD").strip()
            git(self.root, "update-ref", "refs/remotes/origin/feature/poly-901-first-loop", tip)
        git(self.root, "checkout", "-q", "main")
        if self.remote_only:
            git(self.root, "branch", "-q", "-D", "feature/poly-901-first-loop")
        git(self.root, "checkout", "-q", "-b", "feature/poly-902-second-loop")
        write_issue(data_dir, "POLY-902", "in-progress")
        git(self.root, "commit", "-q", "-am", "POLY-902 started")
        assert "status: backlog" in (data_dir / "issues" / "POLY-901.md").read_text(encoding="utf-8")

        transcripts = self.root / "transcripts"
        transcripts.mkdir()
        sessions = {"s-qa-901": "qa-engineer-901", "s-fe-902": "frontend-lead-902",
                    "s-qa-905": "qa-engineer-905", "s-lead": None}
        for sid, name in sessions.items():
            _transcript(transcripts / f"{sid}.jsonl", sid, name)
        payload = self.root / "payload.json"
        payload.write_text(json.dumps(_payload({"s-qa-901": 1, "s-fe-902": 10, "s-qa-905": 100, "s-lead": 1_000})),
                           encoding="utf-8")
        out = self.root / "out" / "token-usage.jsonl"
        out.parent.mkdir()
        r = subprocess.run(
            [sys.executable, str(SCRIPT_PATH), "--ingest", str(payload), "--out-file", str(out),
             "--repo-root", str(self.root), "--transcripts-dir", str(transcripts)],
            capture_output=True, text=True,
        )
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.rows = [json.loads(l) for l in out.read_text(encoding="utf-8").splitlines() if l.strip()]
        self.seen = {(r["input"], r["issue"], r["role"], r.get("loop_key"), r.get("loops")) for r in self.rows}

    def test_the_loop_the_checkout_is_not_on_is_still_credited_its_own_teammates(self):
        self.assertIn((1, "POLY-901", "qa-engineer", "agent-suffix", None), self.seen, self.rows)

    def test_the_loop_the_checkout_is_on_is_credited_its_own_teammates(self):
        self.assertIn((10, "POLY-902", "frontend-lead", "agent-suffix", None), self.seen, self.rows)

    def test_an_in_review_issue_whose_branch_is_merged_is_not_an_open_loop(self):
        self.assertIn((100, "POLY-902", "qa-engineer", "fallback", None), self.seen, self.rows)

    def test_the_lead_is_shared_across_the_two_live_loops_only(self):
        self.assertIn((1_000, "lead-shared", "team-lead", "lead-shared", 2), self.seen, self.rows)


class ReceiverLoopOnRemoteBranchOnlyTests(ReceiverLoopsOnSeparateBranchesTests):
    remote_only = True


class MergedIntoWhichMainTests(unittest.TestCase):
    """Architect re-check of 8ed8b9c95: a branch merged into only one of `main` and
    `origin/main` is finished work. Each case is caught by one check alone: merged
    into `origin/main` with local `main` behind (the lead never pulled), and merged
    into local `main` with `origin/main` behind (merged here, not yet fetched).
    POLY-901 is a live loop in both, the positive control."""

    def build(self, merged_into: str) -> Path:
        root = helpers.make_empty_tmp_dir(self)
        git(root, "init", "-q", "-b", "main")
        git(root, "config", "user.email", "t@example.com")
        git(root, "config", "user.name", "t")
        data_dir = make_data_dir(root)
        write_issue(data_dir, "POLY-901", "backlog")
        write_issue(data_dir, "POLY-907", "backlog")
        git(root, "add", "-A")
        git(root, "commit", "-q", "-m", "seed")
        git(root, "update-ref", "refs/remotes/origin/main", "HEAD")
        for issue_id, branch, status in (("POLY-901", "feature/poly-901-live", "in-progress"),
                                         ("POLY-907", "feature/poly-907-done", "in-review")):
            git(root, "checkout", "-q", "main")
            git(root, "checkout", "-q", "-b", branch)
            write_issue(data_dir, issue_id, status)
            git(root, "commit", "-q", "-am", f"{issue_id} started")
        tip = git(root, "rev-parse", "feature/poly-907-done").strip()
        git(root, "checkout", "-q", "main")
        if merged_into == "origin/main":
            git(root, "update-ref", "refs/remotes/origin/main", tip)
        else:
            git(root, "merge", "-q", "--ff-only", "feature/poly-907-done")
        git(root, "checkout", "-q", "feature/poly-901-live")
        return data_dir

    def test_merged_only_into_origin_main_is_not_an_open_loop(self):
        self.assertEqual(loopkey().open_loop_ids(self.build("origin/main"), "POLY"), ["POLY-901"])

    def test_merged_only_into_local_main_is_not_an_open_loop(self):
        self.assertEqual(loopkey().open_loop_ids(self.build("main"), "POLY"), ["POLY-901"])


class LeadSharedBucketKindTests(unittest.TestCase):
    """Architect review F5: the dashboard must not rank `lead-shared` as an issue."""

    def test_lead_shared_is_not_an_issue_bar(self):
        data_dir = make_data_dir(helpers.make_empty_tmp_dir(self))
        write_usage(data_dir, OVERLAP_ROWS)
        kinds = {e["issue"]: e["kind"] for e in cairn.build_tokens_payload(data_dir)["issues"]}
        self.assertEqual(kinds.get("POLY-901"), "issue", kinds)
        self.assertIn("lead-shared", kinds, "the shared lead spend is still shown")
        self.assertNotEqual(kinds["lead-shared"], "issue", kinds)


if __name__ == "__main__":
    unittest.main()
