"""POLY-79h: run_tests.py reports WHY a test skipped.

The child runs with `-v`; `parse_skips` reads `... skipped 'reason'` lines and
`main` prints `SKIP <file>: <test>: <reason>` before the summary, so a skip that
hides a check (the CI Mermaid line-break test) is visible in the log.
"""
from __future__ import annotations

import io
import subprocess
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

import helpers  # noqa: F401

import run_tests

VERBOSE_STDERR = (
    "test_a (test_x.T.test_a) ... skipped 'no Chrome found'\n"
    "test_b (test_x.T.test_b) ... ok\n"
    "test_c (test_x.T.test_c)\n"
    "A docstring line. ... skipped 'CDN unreachable'\n"
    "\nRan 3 tests in 0.01s\n\nOK (skipped=2)\n"
)


class ParseSkipsTests(unittest.TestCase):
    def test_every_skipped_test_gives_its_reason(self):
        self.assertEqual(
            run_tests.parse_skips(VERBOSE_STDERR),
            [("test_a (test_x.T.test_a)", "no Chrome found"), ("A docstring line.", "CDN unreachable")],
        )

    def test_a_reason_with_an_apostrophe_is_printed_in_double_quotes_and_still_parsed(self):
        """unittest uses repr(): a reason containing `'` comes out as "...", not '...'."""
        err = (
            "test_a (test_x.T.test_a) ... skipped \"POLY-8's scenario isn't exercised here\"\n"
            "test_b (test_x.T.test_b) ... skipped 'plain reason'\n"
        )
        self.assertEqual(
            run_tests.parse_skips(err),
            [("test_a (test_x.T.test_a)", "POLY-8's scenario isn't exercised here"),
             ("test_b (test_x.T.test_b)", "plain reason")],
        )

    def test_no_skips_gives_nothing(self):
        self.assertEqual(run_tests.parse_skips("test_b (test_x.T.test_b) ... ok\n\nRan 1 test\n\nOK\n"), [])


class ChildRunsVerboseTests(unittest.TestCase):
    def test_the_child_argv_ends_with_dash_v_and_build_argv_is_unchanged(self):
        seen = []

        def runner(argv, **kw):
            seen.append(argv)
            return subprocess.CompletedProcess(argv, 0, "", "Ran 1 test in 0.01s\n\nOK\n")

        run_tests.run_all([Path("test_fake.py")], jobs=1, cwd=Path("."), runner=runner)
        self.assertEqual(seen[0][-1], "-v")
        self.assertEqual(seen[0][:-1], run_tests.build_argv(run_tests.sys.executable, "test_fake.py"))


class SkipReportEndToEndTests(unittest.TestCase):
    """A real child on a real file that skips: the reason reaches agg and the printed report."""

    def setUp(self):
        self.tmp = helpers.make_empty_tmp_dir(self)
        tests = self.tmp / "tests"
        tests.mkdir()
        (tests / "test_skippy.py").write_text(
            "import unittest\n\nclass T(unittest.TestCase):\n"
            "    @unittest.skip('because of the probe')\n    def test_skipped(self):\n        pass\n"
            "    def test_runs(self):\n        pass\n\nif __name__ == '__main__':\n    unittest.main()\n",
            encoding="utf-8",
        )
        self.file = tests / "test_skippy.py"

    def test_run_all_carries_the_reason(self):
        agg = run_tests.run_all([self.file], jobs=1, cwd=self.tmp)
        self.assertEqual(agg["skipped"], 1)
        self.assertEqual(agg["skips"], {"test_skippy.py": [("test_skipped (test_skippy.T.test_skipped)", "because of the probe")]})

    def test_main_prints_one_skip_line_and_keeps_the_total(self):
        agg = run_tests.run_all([self.file], jobs=1, cwd=self.tmp)
        out = io.StringIO()
        with patch.object(run_tests, "_discover_all", return_value=([self.file], {})), \
             patch.object(run_tests, "run_all", return_value=agg), redirect_stdout(out):
            rc = run_tests.main(["--jobs", "1", "-p", "test_skippy.py"])
        text = out.getvalue()
        self.assertEqual(rc, 0, text)
        self.assertIn("SKIP test_skippy.py: test_skipped (test_skippy.T.test_skipped): because of the probe", text)
        self.assertIn("OK (skipped=1)", text)


if __name__ == "__main__":
    unittest.main()
