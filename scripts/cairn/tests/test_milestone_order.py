"""POLY-231: the milestone order on the Python side, and the `after:` lint.

Three parts:
1. `milestone_order` (cairnlib.milestone_order) over the SAME case list the
   board's JS reads (tests/fixtures/milestone_order_cases.json), so the drift
   pair cannot diverge.
2. `cairn check` refuses an `after:` that names an unknown id, that is not a
   list, or that closes a cycle (a self-reference included), and admits a
   good one, including one that names an archived milestone.
3. The repo's own milestone files, by property: every `after:` resolves, no
   cycle, and the computed order honours the state groups and every `after:`.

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


REAL_DATA_DIR = REPO_ROOT / "process" / "cairn"

# Key 1 as the plan states it (in-progress, planned, done, archived), with
# seams.md's placing of paused (planned) and cancelled (done). Written here so
# the property check below does not grade milestone_order against itself.
_GROUP = {"in-progress": 0, "planned": 1, "paused": 1, "done": 2, "cancelled": 2}


def _state_group(rec) -> int:
    if rec.get("archived"):
        return 3
    return _GROUP.get(rec.get("status"), 1)


def _real_milestone_records():
    from cairnlib.store import is_archived_path, milestone_paths

    records = []
    for path in milestone_paths(REAL_DATA_DIR, include_archived=True):
        fm, _body = parse_frontmatter(path.read_text(encoding="utf-8"))
        rec = dict(fm)
        rec.setdefault("id", path.stem)
        rec["archived"] = is_archived_path(REAL_DATA_DIR, path)
        records.append(rec)
    return records


class RealMilestoneFilesTests(unittest.TestCase):
    """The tracker's own milestone files, checked by property, not by a copy
    of their values (lead's decision, POLY-231.md @ 8bb410bb6: the roadmap is
    regrouped often). The values the migration wrote are checked once at
    Validate. Listed in infra/ci/anchor.mjs LEDGER_TESTS, so a milestone-only
    change runs it."""

    @classmethod
    def setUpClass(cls):
        cls.records = _real_milestone_records()
        cls.by_id = {r["id"]: r for r in cls.records}

    def test_the_files_load(self):
        self.assertGreater(len(self.records), 0)

    def test_every_after_is_a_list_of_known_milestone_ids(self):
        for rec in self.records:
            after = rec.get("after")
            if after is None:
                continue
            with self.subTest(milestone=rec["id"]):
                self.assertIsInstance(after, list)
                for named in after:
                    self.assertIn(named, self.by_id, f"{rec['id']}: after names unknown {named!r}")
                    self.assertNotEqual(named, rec["id"])

    def test_after_has_no_cycle(self):
        WHITE, GREY, BLACK = 0, 1, 2
        colour = {mid: WHITE for mid in self.by_id}

        def visit(mid, trail):
            colour[mid] = GREY
            for nxt in self.by_id[mid].get("after") or []:
                if nxt not in colour:
                    continue
                if colour[nxt] == GREY:
                    self.fail("after cycle: " + " -> ".join(trail + [mid, nxt]))
                if colour[nxt] == WHITE:
                    visit(nxt, trail + [mid])
            colour[mid] = BLACK

        for mid in sorted(self.by_id):
            if colour[mid] == WHITE:
                visit(mid, [])

    def test_the_computed_order_honours_the_state_groups_and_every_after(self):
        order = _milestone_order()([dict(r) for r in self.records])
        self.assertEqual(sorted(order), sorted(self.by_id), "every milestone exactly once")
        pos = {mid: i for i, mid in enumerate(order)}
        groups = [_state_group(self.by_id[mid]) for mid in order]
        self.assertEqual(groups, sorted(groups), f"state groups out of order: {list(zip(order, groups))}")
        for rec in self.records:
            for named in rec.get("after") or []:
                if named in self.by_id and _state_group(self.by_id[named]) == _state_group(rec):
                    with self.subTest(milestone=rec["id"], after=named):
                        self.assertLess(pos[named], pos[rec["id"]])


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
