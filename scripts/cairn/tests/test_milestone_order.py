"""POLY-231: the milestone order on the Python side, and the `after:` lint.

Three parts:
1. `milestone_order` (cairnlib.milestone_order) over the SAME case list the
   board's JS reads (tests/fixtures/milestone_order_cases.json), so the drift
   pair cannot diverge.
2. `cairn check` refuses an `after:` that names an unknown id, that is not a
   list, or that closes a cycle (a self-reference included), and admits a
   good one, including one that names an archived milestone.
3. The repo's own milestone files carry `after:` taken from the "Runs after"
   prose in their bodies.

Seam: tests/js/INTERFACE.md § POLY-231. Red before POLY-231b: the module does
not exist, check_repo knows no `after:` field, no milestone file carries it.
"""
from __future__ import annotations

import json
import unittest
from pathlib import Path

import helpers  # noqa: F401

import cairn
from cairnlib.records import parse_frontmatter

TESTS_DIR = Path(__file__).resolve().parent
CASES = json.loads((TESTS_DIR / "fixtures" / "milestone_order_cases.json").read_text(encoding="utf-8"))["cases"]
REPO_ROOT = TESTS_DIR.parents[2]
REAL_MILESTONES = REPO_ROOT / "process" / "cairn" / "milestones"

MAJOR_TMPL = "---\nid: {id}\nstatus: {status}\nowner: mosko\ntarget_ship: null\nhealth: on-track\n---\n\nBody.\n"
MILESTONE_TMPL = (
    "---\nid: {id}\nname: Thing\nkind: product\nmajor: POLY-V1\nstatus: {status}\n"
    "target_tag: null\nga: false\n{after_line}---\n\nDoD.\n"
)


def _milestone_order():
    from cairnlib.milestone_order import milestone_order  # noqa: WPS433 -- red until POLY-231b

    return milestone_order


class SharedCaseListTests(unittest.TestCase):
    def test_every_shared_case(self):
        milestone_order = _milestone_order()
        for case in CASES:
            with self.subTest(case=case["name"]):
                records = [dict(m) for m in case["milestones"]]
                snapshot = json.dumps(records)
                out = milestone_order(records)
                self.assertEqual(out, case["expected"])
                self.assertEqual(json.dumps(records), snapshot, "milestone_order must not touch its input")

    def test_a_cycle_does_not_raise_and_drops_nothing(self):
        milestone_order = _milestone_order()
        records = [
            {"id": "POLY-M3", "status": "planned", "archived": False, "after": ["POLY-M4"]},
            {"id": "POLY-M4", "status": "planned", "archived": False, "after": ["POLY-M3"]},
            {"id": "POLY-M2", "status": "planned", "archived": False},
        ]
        out = milestone_order(records)
        self.assertEqual(sorted(out), ["POLY-M2", "POLY-M3", "POLY-M4"])
        self.assertEqual(out[0], "POLY-M2")


def make_repo(testcase) -> Path:
    tmp = helpers.make_empty_tmp_dir(testcase)
    data_dir = tmp / "cairn"
    for sub in ("issues", "archive", "milestones", "majors"):
        (data_dir / sub).mkdir(parents=True)
    (data_dir / "archive" / "milestones").mkdir(parents=True)
    (data_dir / "config.yml").write_text("prefix: POLY\nport: 8766\ndata_dir: process/cairn\n", encoding="utf-8")
    (data_dir / "majors" / "POLY-V1.md").write_text(MAJOR_TMPL.format(id="POLY-V1", status="in-progress"), encoding="utf-8")
    return data_dir


def write_milestone(data_dir: Path, mid: str, after: str | None = None, status: str = "planned", archived: bool = False):
    after_line = f"after: {after}\n" if after is not None else ""
    folder = data_dir / "archive" / "milestones" if archived else data_dir / "milestones"
    (folder / f"{mid}.md").write_text(MILESTONE_TMPL.format(id=mid, status=status, after_line=after_line), encoding="utf-8")


def after_errors(errors):
    return [e for e in errors if "after" in e.lower()]


class AfterLintTests(unittest.TestCase):
    def test_a_good_after_list_is_admitted(self):
        data_dir = make_repo(self)
        write_milestone(data_dir, "POLY-M2")
        write_milestone(data_dir, "POLY-M2a", after="[POLY-M2]")
        write_milestone(data_dir, "POLY-M10", after="[POLY-M2, POLY-M2a]")
        errors = cairn.check_repo(data_dir)
        self.assertEqual(after_errors(errors), [], errors)

    def test_naming_an_archived_milestone_is_admitted(self):
        data_dir = make_repo(self)
        write_milestone(data_dir, "POLY-A", status="done", archived=True)
        write_milestone(data_dir, "POLY-M1", after="[POLY-A]")
        errors = cairn.check_repo(data_dir)
        self.assertEqual(after_errors(errors), [], errors)

    def test_an_unknown_id_is_refused(self):
        data_dir = make_repo(self)
        write_milestone(data_dir, "POLY-M2")
        write_milestone(data_dir, "POLY-M3", after="[POLY-M2, POLY-M99]")
        errs = after_errors(cairn.check_repo(data_dir))
        self.assertEqual(len(errs), 1, errs)
        self.assertIn("POLY-M3", errs[0])
        self.assertIn("POLY-M99", errs[0])

    def test_an_issue_id_is_not_a_milestone_id(self):
        data_dir = make_repo(self)
        write_milestone(data_dir, "POLY-M2", after="[POLY-65]")
        errs = after_errors(cairn.check_repo(data_dir))
        self.assertEqual(len(errs), 1, errs)
        self.assertIn("POLY-65", errs[0])

    def test_a_scalar_is_refused(self):
        data_dir = make_repo(self)
        write_milestone(data_dir, "POLY-M2")
        write_milestone(data_dir, "POLY-M3", after="POLY-M2")
        errs = after_errors(cairn.check_repo(data_dir))
        self.assertEqual(len(errs), 1, errs)
        self.assertIn("POLY-M3", errs[0])
        self.assertIn("list", errs[0].lower())

    def test_a_two_milestone_cycle_is_refused(self):
        data_dir = make_repo(self)
        write_milestone(data_dir, "POLY-M3", after="[POLY-M4]")
        write_milestone(data_dir, "POLY-M4", after="[POLY-M3]")
        errs = [e for e in cairn.check_repo(data_dir) if "cycle" in e.lower()]
        self.assertGreaterEqual(len(errs), 1)
        joined = " ".join(errs)
        self.assertIn("after", joined.lower())
        self.assertIn("POLY-M3", joined)
        self.assertIn("POLY-M4", joined)

    def test_a_three_milestone_cycle_is_refused(self):
        data_dir = make_repo(self)
        write_milestone(data_dir, "POLY-M5", after="[POLY-M7]")
        write_milestone(data_dir, "POLY-M6", after="[POLY-M5]")
        write_milestone(data_dir, "POLY-M7", after="[POLY-M6]")
        write_milestone(data_dir, "POLY-M8", after="[POLY-M7]")
        errs = [e for e in cairn.check_repo(data_dir) if "cycle" in e.lower()]
        self.assertGreaterEqual(len(errs), 1)
        joined = " ".join(errs)
        for mid in ("POLY-M5", "POLY-M6", "POLY-M7"):
            self.assertIn(mid, joined)
        self.assertNotIn("POLY-M8", joined, "a milestone that only hangs off the cycle is not in it")

    def test_a_self_reference_is_a_cycle(self):
        data_dir = make_repo(self)
        write_milestone(data_dir, "POLY-M3", after="[POLY-M3]")
        errs = [e for e in cairn.check_repo(data_dir) if "cycle" in e.lower()]
        self.assertGreaterEqual(len(errs), 1)
        self.assertIn("POLY-M3", " ".join(errs))


# Taken from the prose of each milestone body on 2026-12-20: "Runs after",
# POLY-M2b from POLY-M2d's "before POLY-M2b", and the architect review's R3
# (POLY-1.0 waits on M7..M12, the 1.x chain, M5 on M4a). Compared as sets; a
# file not listed here is not pinned.
EXPECTED_AFTER = {
    "POLY-1.0": {"POLY-M7", "POLY-M8", "POLY-M9", "POLY-M10", "POLY-M11", "POLY-M12"},
    "POLY-1.1": {"POLY-1.0"},
    "POLY-1.2": {"POLY-1.1"},
    "POLY-1.3": {"POLY-1.2"},
    "POLY-M5": {"POLY-M4a"},
    "POLY-M2a": {"POLY-M2"},
    "POLY-M2b": {"POLY-M2d"},
    "POLY-M2d": {"POLY-M2a"},
    "POLY-M3a": {"POLY-M3"},
    "POLY-M4a": {"POLY-M4"},
    "POLY-M6": {"POLY-M1"},
    "POLY-M8": {"POLY-M7", "POLY-M5"},
    "POLY-M9": {"POLY-M7"},
    "POLY-M10": {"POLY-M2b", "POLY-M2c"},
    "POLY-M12": {"POLY-M7"},
}


class RealMilestoneFilesTests(unittest.TestCase):
    def test_real_files_carry_after_from_their_prose(self):
        for mid, expected in EXPECTED_AFTER.items():
            with self.subTest(milestone=mid):
                fm, _body = parse_frontmatter((REAL_MILESTONES / f"{mid}.md").read_text(encoding="utf-8"))
                self.assertEqual(set(fm.get("after") or []), expected)


class TokenChartTakesTheSameOrderTests(unittest.TestCase):
    """Plan item 4, by behaviour: /api/tokens orders milestone buckets by the
    board's order over live AND archived files; a bucket naming a milestone
    with no file sorts after every known one. The archived file carries an
    open status, so a payload builder that drops `archived` would put it
    first; input order is scrambled so the old creation-time rank (all 0
    without git history, so input order) cannot pass."""

    def test_milestone_buckets_follow_the_board_order(self):
        from test_tokens_endpoint import SONNET_PRICE, token_line, write_token_usage_jsonl

        data_dir = make_repo(self)
        write_milestone(data_dir, "POLY-M10", status="planned")
        write_milestone(data_dir, "POLY-M2", status="done")
        write_milestone(data_dir, "POLY-A", status="in-progress", archived=True)
        write_token_usage_jsonl(data_dir / "metrics" / "token-usage.jsonl", [
            token_line("milestone:POLY-A", "team-lead", "claude-sonnet-5", input=5),
            token_line("POLY-7", "team-lead", "claude-sonnet-5", input=5),
            token_line("milestone:POLY-ZZ", "team-lead", "claude-sonnet-5", input=5),
            token_line("main", "team-lead", "claude-sonnet-5", input=5),
            token_line("milestone:POLY-M2", "team-lead", "claude-sonnet-5", input=5),
            token_line("milestone:POLY-M10", "team-lead", "claude-sonnet-5", input=5),
        ])
        payload = cairn.build_tokens_payload(data_dir, prices=SONNET_PRICE)
        order = [e["issue"] for e in payload["issues"]]
        self.assertEqual(order, [
            "POLY-7",
            "milestone:POLY-M10", "milestone:POLY-M2", "milestone:POLY-A", "milestone:POLY-ZZ",
            "main",
        ])


if __name__ == "__main__":
    unittest.main()
