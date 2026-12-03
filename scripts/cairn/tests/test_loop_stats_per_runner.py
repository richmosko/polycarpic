"""POLY-79 ruling addendum 1 (79h, amended): `loop_stats.full_run_stats` buckets by runner.

Records are bucketed by the LITERAL `runner` name (`run_tests`, `unittest`,
`ci:unit`, ...); "local" only when a record has no runner (or an empty one).
Inside a bucket the existing rule applies (largest `jobs` group, last minus
first, None under two records). New keys `suite_seconds_added_by_runner` and
`full_suite_runs_by_runner`; the scalar `suite_seconds_added` is the
`run_tests` bucket's delta (the cairn-suite number the soft cap reads); the text
output prints one sorted line per runner: `suite_seconds_added[ci:unit]: 12.0`.

Why literal: the test-run guard now lets a teammate run a product-directory
`unittest discover` whole, recorded as `full: true, runner: "unittest"`; folding
it with the cairn suite would subtract one suite's time from another's.
"""
from __future__ import annotations

import datetime
import unittest

import helpers  # noqa: F401

import loop_stats
from test_loop_stats import T0, ts, write_jsonl

WINDOW_END = T0 + datetime.timedelta(hours=1)


def rec(minutes, seconds, runner="run_tests", jobs=8, **extra):
    r = {
        "ts": ts(minutes), "who": "architect", "gate": "red", "full": True, "runner": runner,
        "sha": "abc123", "branch": "feature/x", "seconds": seconds, "jobs": jobs,
        "files": 10, "tests": 100, "skipped": 0, "ok": True, "session": "s1",
    }
    r.update(extra)
    if runner is None:
        del r["runner"]
    return r


class PerRunnerTests(unittest.TestCase):
    def stats(self, records):
        path = helpers.make_empty_tmp_dir(self) / "test-runs.jsonl"
        write_jsonl(path, records)
        return loop_stats.full_run_stats(path, T0, WINDOW_END)

    def test_two_run_tests_and_two_ci_runs_give_each_buckets_delta_and_a_run_tests_scalar(self):
        s = self.stats([
            rec(1, 30.0), rec(2, 24.0),
            rec(3, 100.0, runner="ci:unit"), rec(4, 112.0, runner="ci:unit"),
        ])
        self.assertEqual(s["suite_seconds_added_by_runner"], {"run_tests": -6.0, "ci:unit": 12.0})
        self.assertEqual(s["full_suite_runs_by_runner"], {"run_tests": 2, "ci:unit": 2})
        self.assertEqual(s["suite_seconds_added"], -6.0, "the scalar is the run_tests delta, not a mix")

    def test_one_run_tests_and_one_ci_run_give_none_everywhere(self):
        s = self.stats([rec(1, 30.0), rec(2, 100.0, runner="ci:unit")])
        self.assertIsNone(s["suite_seconds_added"])
        self.assertEqual(s["suite_seconds_added_by_runner"], {"run_tests": None, "ci:unit": None})
        self.assertEqual(s["full_suite_runs_by_runner"], {"run_tests": 1, "ci:unit": 1})

    def test_ci_runners_are_never_diffed_against_each_other(self):
        s = self.stats([rec(1, 50.0, runner="ci:unit"), rec(2, 20.0, runner="ci:db")])
        self.assertEqual(s["suite_seconds_added_by_runner"], {"ci:unit": None, "ci:db": None})

    def test_a_record_without_a_runner_goes_in_local_and_not_in_the_scalar(self):
        s = self.stats([rec(1, 30.0, runner=None), rec(2, 25.0, runner=None)])
        self.assertEqual(s["full_suite_runs_by_runner"], {"local": 2})
        self.assertEqual(s["suite_seconds_added_by_runner"], {"local": -5.0})
        self.assertIsNone(s["suite_seconds_added"], "the scalar reads the run_tests bucket only")

    def test_an_empty_runner_string_goes_in_local_too(self):
        s = self.stats([rec(1, 30.0, runner=""), rec(2, 25.0, runner="")])
        self.assertEqual(s["full_suite_runs_by_runner"], {"local": 2})

    def test_a_unittest_runner_lands_in_its_own_bucket_and_never_moves_the_run_tests_delta(self):
        s = self.stats([
            rec(1, 30.0), rec(2, 200.0, runner="unittest"),
            rec(3, 24.0), rec(4, 260.0, runner="unittest"),
        ])
        self.assertEqual(s["suite_seconds_added_by_runner"], {"run_tests": -6.0, "unittest": 60.0})
        self.assertEqual(s["full_suite_runs_by_runner"], {"run_tests": 2, "unittest": 2})
        self.assertEqual(s["suite_seconds_added"], -6.0)

    def test_a_lone_unittest_run_between_run_tests_runs_changes_nothing(self):
        with_unittest = self.stats([rec(1, 30.0), rec(2, 999.0, runner="unittest"), rec(3, 24.0)])
        without = self.stats([rec(1, 30.0), rec(3, 24.0)])
        self.assertEqual(with_unittest["suite_seconds_added"], without["suite_seconds_added"])
        self.assertEqual(with_unittest["suite_seconds_added"], -6.0)

    def test_unittest_records_alone_leave_the_scalar_none(self):
        s = self.stats([rec(1, 10.0, runner="unittest"), rec(2, 40.0, runner="unittest")])
        self.assertIsNone(s["suite_seconds_added"])
        self.assertEqual(s["suite_seconds_added_by_runner"], {"unittest": 30.0})

    def test_the_largest_jobs_group_rule_still_applies_inside_a_bucket(self):
        s = self.stats([rec(1, 100.0, jobs=1), rec(2, 20.0), rec(3, 18.0), rec(4, 120.0, jobs=1, runner="ci:unit")])
        self.assertEqual(s["suite_seconds_added_by_runner"]["run_tests"], -2.0)

    def test_only_ci_records_leave_the_scalar_none(self):
        s = self.stats([rec(1, 10.0, runner="ci:unit"), rec(2, 14.0, runner="ci:unit")])
        self.assertIsNone(s["suite_seconds_added"])
        self.assertEqual(s["suite_seconds_added_by_runner"], {"ci:unit": 4.0})

    def test_the_existing_total_count_is_unchanged(self):
        s = self.stats([rec(1, 30.0), rec(2, 24.0), rec(3, 100.0, runner="ci:unit"), rec(4, 5.0, runner="unittest")])
        self.assertEqual(s["full_suite_runs"], 4)

    def test_no_file_gives_empty_buckets_not_a_crash(self):
        s = loop_stats.full_run_stats(helpers.make_empty_tmp_dir(self) / "none.jsonl", T0, WINDOW_END)
        self.assertEqual(s["full_suite_runs_by_runner"], {})
        self.assertEqual(s["suite_seconds_added_by_runner"], {})
        self.assertIsNone(s["suite_seconds_added"])


class TextOutputTests(unittest.TestCase):
    def card(self):
        return {
            "issue": "PT-1", "base": "main", "since": "2026-09-05T19:20:00+00:00", "until": "2026-09-05T20:20:00+00:00",
            "commits": 1, "chore_commits": 0, "comments": 0, "ruling_sections": 0, "issue_kb_added": 0, "tests_added": 0,
            "suite_seconds_added": -6.0, "full_suite_runs": 4, "full_run_blocked": 0, "msgs_to_lead": 0,
            "idle_notifications": 0, "idle_dup_of_direct": 0, "cost_usd": None, "per_agent": {}, "caps": {},
            "suite_seconds_added_by_runner": {"run_tests": -6.0, "ci:unit": 12.0, "ci:db": None},
            "full_suite_runs_by_runner": {"run_tests": 2, "ci:unit": 2, "ci:db": 1},
        }

    def test_one_line_per_runner_sorted(self):
        text = loop_stats.format_scorecard(self.card())
        lines = [l for l in text.splitlines() if l.startswith("suite_seconds_added[")]
        self.assertEqual(lines, [
            "suite_seconds_added[ci:db]: None",
            "suite_seconds_added[ci:unit]: 12.0",
            "suite_seconds_added[run_tests]: -6.0",
        ])

    def test_the_scorecard_carries_both_new_keys(self):
        """scorecard() puts both dicts on the card (same source as the text)."""
        import inspect
        src = inspect.getsource(loop_stats.scorecard)
        self.assertIn("suite_seconds_added_by_runner", src)
        self.assertIn("full_suite_runs_by_runner", src)


if __name__ == "__main__":
    unittest.main()
