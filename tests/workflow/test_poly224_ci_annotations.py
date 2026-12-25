"""POLY-224 (the Principal's word, 2026-12-22): a failing Python test is readable in CI without the log. When GITHUB_ACTIONS is set,
every Python entry CI runs prints one GitHub workflow command per failing or erroring test:

    ::error file=<path from the repo root>,line=<line in that file>,title=<test id>::<last line of the traceback>

Data is escaped as GitHub requires (`%` -> %25, CR -> %0D, LF -> %0A); the title, a property, also escapes `:` -> %3A and `,` -> %2C.
Cap: at most 10 `::error` lines per entry run, GitHub's own limit of error annotations per step. When more than 10 tests fail, the
first 9 are per-test lines and the 10th says how many more were not shown. Outside CI (GITHUB_ACTIONS unset) the output is
unchanged. GITHUB_ACTIONS changes output only: the exit code and the counts are the same with it set or not.

The entries, as ci.yml has them (devops builds to this list):
  1. `python3 scripts/cairn/run_tests.py` (the cairn job, full run; `--gate` runs go through the same main())
  2. `python3 scripts/cairn/run_tests.py -p ...` (the cairn job's ledger-only leg)
  3. the "Operator tool tests" step: `python3 -m unittest discover -s tests/infra/operator -t tests/infra/operator` today
  4. the "Operator CLI tests" step: `python3 -m unittest discover -s tests/infra/ops -t tests/infra/ops` today
tests/workflow and scripts/cairn/tests reach CI only through run_tests.py (1 and 2).

run_tests.py is driven in-process through main() with its discovery pointed at planted files under this checkout's temp/ (each
child is a real unittest process). Steps 3 and 4 run their `run:` line from ci.yml as written, with only the suite folder swapped
for a planted one, so whatever the build puts on that line is what is tested.
"""
from __future__ import annotations

import contextlib
import importlib.util
import io
import os
import re
import shutil
import subprocess
import sys
import tempfile
import textwrap
import unittest
from pathlib import Path
from unittest import mock

import workflow_helpers

ROOT = workflow_helpers.REPO_ROOT
RUNNER = ROOT / "scripts" / "cairn" / "run_tests.py"
CI_YML = ROOT / ".github" / "workflows" / "ci.yml"
CAP = 10
ERROR_LINE = re.compile(r"^::error file=([^,]+),line=(\d+),title=([^:]+)::(.*)$")

PLANTED = textwrap.dedent('''\
    import unittest


    class Planted(unittest.TestCase):
        def test_passes(self):
            self.assertTrue(True)

        def test_fails(self):
            self.assertEqual(1, 2, "50% done")

        def test_errors(self):
            raise ValueError("first line\\nlast, line: 100%")

        def test_subtest_with_a_newline(self):
            with self.subTest(msg="a\\nb"):
                self.fail("in a subtest")
    ''')
# line numbers in PLANTED of the failing statements
LINE_FAILS, LINE_ERRORS, LINE_SUB = 9, 12, 16
IMPORT_BROKEN = "import nonexistent_module_poly224\n"


def _many(n: int, cls: str) -> str:
    body = "".join(f"    def test_{i:02d}(self):\n        self.fail('planted {i}')\n\n" for i in range(n))
    return f"import unittest\n\n\nclass {cls}(unittest.TestCase):\n{body}"


def _normalise(text: str) -> str:
    text = re.sub(r"\d+\.\d+s", "Ns", text)
    return re.sub(r"\(\d+(\.\d+)? ?s\)", "(Ns)", text)


def _load_runner():
    if str(RUNNER.parent) not in sys.path:
        sys.path.insert(0, str(RUNNER.parent))  # run_tests.py imports its siblings (worktree_root)
    spec = importlib.util.spec_from_file_location("poly224_run_tests_under_test", RUNNER)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _ci_step_command(name_prefix: str) -> str:
    lines = CI_YML.read_text(encoding="utf-8").splitlines()
    for i, line in enumerate(lines):
        if line.strip().startswith(f"- name: {name_prefix}"):
            for nxt in lines[i + 1:i + 6]:
                if nxt.strip().startswith("run: "):
                    return nxt.strip()[len("run: "):]
    raise AssertionError(f"ci.yml has no step named {name_prefix!r} with a one-line run:")


class _Fixture(unittest.TestCase):
    def setUp(self):
        scratch = ROOT / "temp"
        scratch.mkdir(exist_ok=True)
        self.base = Path(tempfile.mkdtemp(prefix="poly224-annot-", dir=str(scratch))).resolve()
        self.addCleanup(shutil.rmtree, str(self.base), True)
        self.suite = self.base / "suite"
        self.suite.mkdir()

    def plant(self, name: str, text: str) -> Path:
        p = self.suite / name
        p.write_text(text)
        return p

    def rel(self, p: Path) -> str:
        return p.resolve().relative_to(ROOT.resolve()).as_posix()

    def env(self, ci: bool) -> dict:
        # The environment GitHub gives a step: none of this run's own CI or annotation hook state (in CI this test is itself a
        # run_tests.py child holding POLY_ANNOT_COLLECT and the hooks' PYTHONPATH; that leak is review N5, pinned on its own below).
        e = {k: v for k, v in os.environ.items() if k not in ("GITHUB_ACTIONS", "CI", "PYTHONPATH") and not k.startswith("POLY_ANNOT")}
        if ci:
            e.update(GITHUB_ACTIONS="true", CI="true")
        return e

    def errors_in(self, out: str) -> list:
        lines = [l for l in out.splitlines() if l.startswith("::error")]
        bad = [l for l in lines if not ERROR_LINE.match(l)]
        self.assertEqual(bad, [], "every ::error line is file=,line=,title=::message")
        return [ERROR_LINE.match(l).groups() for l in lines]

    def assert_planted_annotations(self, out: str, planted: Path):
        got = self.errors_in(out)
        f = self.rel(planted)
        by_test = {}
        for file, line, title, msg in got:
            for t in ("test_fails", "test_errors", "test_subtest_with_a_newline"):
                if t in title:
                    by_test[t] = (file, int(line), title, msg)
        self.assertEqual(sorted(by_test), ["test_errors", "test_fails", "test_subtest_with_a_newline"], got)
        self.assertEqual(len(got), 3, "one line per failing or erroring test, none for the passing one")
        self.assertEqual(by_test["test_fails"][:2], (f, LINE_FAILS))
        self.assertIn("Planted", by_test["test_fails"][2])
        self.assertEqual(by_test["test_fails"][3], "AssertionError: 1 != 2 : 50%25 done")
        self.assertEqual(by_test["test_errors"][:2], (f, LINE_ERRORS))
        self.assertEqual(by_test["test_errors"][3], "last, line: 100%25", "the traceback's last line, data-escaped")
        self.assertEqual(by_test["test_subtest_with_a_newline"][:2], (f, LINE_SUB))
        title = by_test["test_subtest_with_a_newline"][2]
        self.assertIn("%0A", title, "a newline in the title is escaped, never a broken line")
        self.assertNotIn(",", title)
        self.assertEqual(by_test["test_subtest_with_a_newline"][3], "AssertionError: in a subtest")


class RunTestsEntryTests(_Fixture):
    """Entries 1 and 2: scripts/cairn/run_tests.py main(), real child processes, planted files."""

    def run_main(self, files, ci: bool, argv=None) -> tuple:
        rt = _load_runner()
        out, err = io.StringIO(), io.StringIO()
        with mock.patch.dict(os.environ, self.env(ci), clear=True), \
                mock.patch.object(rt, "_discover_all", return_value=(sorted(files), {})), \
                contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            rc = rt.main(argv or ["-j", "2"])
        return rc, out.getvalue() + err.getvalue()  # GitHub reads workflow commands from the step's output

    def test_each_failure_and_error_is_one_annotation(self):
        p = self.plant("test_planted_a.py", PLANTED)
        rc, out = self.run_main([p], ci=True)
        self.assertEqual(rc, 1)
        self.assert_planted_annotations(out, p)

    def test_the_ledger_leg_form_annotates_too(self):
        p = self.plant("test_planted_b.py", PLANTED)
        rc, out = self.run_main([p], ci=True, argv=["-p", "test_planted_b.py", "-j", "1"])
        self.assertEqual(rc, 1)
        self.assert_planted_annotations(out, p)

    def test_a_module_that_cannot_import_is_annotated_on_its_file(self):
        p = self.plant("test_planted_import.py", IMPORT_BROKEN)
        rc, out = self.run_main([p], ci=True)
        got = self.errors_in(out)
        self.assertEqual(len(got), 1, got)
        file, line, title, msg = got[0]
        self.assertEqual((file, line), (self.rel(p), "1"))
        self.assertEqual(msg, "ModuleNotFoundError: No module named 'nonexistent_module_poly224'")

    def test_the_cap_counts_across_files(self):
        a = self.plant("test_planted_many_a.py", _many(7, "ManyA"))
        b = self.plant("test_planted_many_b.py", _many(7, "ManyB"))
        rc, out = self.run_main([a, b], ci=True)
        lines = [l for l in out.splitlines() if l.startswith("::error")]
        self.assertEqual(len(lines), CAP, f"capped at {CAP}")
        self.assertEqual(len([l for l in lines if "planted " in l]), CAP - 1)
        self.assertRegex(lines[-1], r"^::error title=[^:]*::5 more failing tests not shown")
        self.assertEqual(rc, 1)

    def test_outside_ci_the_output_is_unchanged_and_ci_changes_only_output(self):
        p = self.plant("test_planted_c.py", PLANTED)
        rc_off, off = self.run_main([p], ci=False)
        rc_on, on = self.run_main([p], ci=True)
        self.assertNotIn("::", off)
        self.assertEqual(rc_off, rc_on, "GITHUB_ACTIONS is no switch on the result")
        stripped = "\n".join(l for l in on.splitlines() if not l.startswith("::error"))
        self.assertEqual(_normalise(stripped).strip(), _normalise(off).strip())

    def test_a_green_run_prints_no_annotation(self):
        p = self.plant("test_planted_green.py", "import unittest\n\n\nclass G(unittest.TestCase):\n    def test_ok(self):\n        pass\n")
        rc, out = self.run_main([p], ci=True)
        self.assertEqual((rc, [l for l in out.splitlines() if l.startswith("::")]), (0, []))


class DiscoverEntryTests(_Fixture):
    """Entries 3 and 4: the ci.yml `run:` line of each step, as written, with only the suite folder swapped."""

    STEPS = {"Operator tool tests": "tests/infra/operator", "Operator CLI tests": "tests/infra/ops"}

    def run_step(self, step: str, ci: bool) -> tuple:
        cmd = _ci_step_command(step)
        folder = self.STEPS[step]
        self.assertIn(folder, cmd, f"the {step} step names its suite folder")
        cmd = cmd.replace(folder, self.rel(self.suite))
        p = subprocess.run(["bash", "-c", cmd], cwd=str(ROOT), env=self.env(ci), capture_output=True, text=True, timeout=120)
        return p.returncode, p.stdout + p.stderr

    def test_each_step_annotates_each_failure(self):
        p = self.plant("test_planted_d.py", PLANTED)
        for step in self.STEPS:
            with self.subTest(step=step):
                rc, out = self.run_step(step, ci=True)
                self.assertEqual(rc, 1, repr(out[-400:]))
                self.assert_planted_annotations(out, p)

    def test_each_step_caps_at_ten(self):
        self.plant("test_planted_many.py", _many(25, "Many"))
        for step in self.STEPS:
            with self.subTest(step=step):
                rc, out = self.run_step(step, ci=True)
                lines = [l for l in out.splitlines() if l.startswith("::error")]
                self.assertEqual(len(lines), CAP, repr(out[-400:]))
                self.assertRegex(lines[-1], r"^::error title=[^:]*::16 more failing tests not shown")

    def test_outside_ci_each_step_prints_what_plain_unittest_prints(self):
        self.plant("test_planted_e.py", PLANTED)
        rel = self.rel(self.suite)
        plain = subprocess.run([sys.executable, "-m", "unittest", "discover", "-s", rel, "-t", rel], cwd=str(ROOT),
                               env=self.env(False), capture_output=True, text=True, timeout=120)
        for step in self.STEPS:
            with self.subTest(step=step):
                rc, out = self.run_step(step, ci=False)
                self.assertEqual(rc, plain.returncode)
                self.assertNotIn("::error", out)
                self.assertEqual(_normalise(out), _normalise(plain.stdout + plain.stderr))

    def test_ci_changes_only_output(self):
        self.plant("test_planted_f.py", PLANTED)
        for step in self.STEPS:
            with self.subTest(step=step):
                rc_off, _ = self.run_step(step, ci=False)
                rc_on, _ = self.run_step(step, ci=True)
                self.assertEqual(rc_off, rc_on)


STRICT_ERROR = re.compile(r"^::error (file=[^,:\r\n%]*(%[0-9A-F]{2}[^,:\r\n%]*)*,line=[0-9]+,)?title=[^,:\r\n]*::[^\r\n]*$")

# Review N4 (review-2639b00d6.md @ 4075a95f2): a collected `@@annot@@` line is accepted only as a JSON list of exactly [str, int, str, str]
# and otherwise left as plain text. Each forged line below gives no workflow command and no crash.
FORGED = {
    "line holds a newline and a command": '["f.py", "1\\n::warning::FORGED", "t", "m"]',
    "line holds ::": '["f.py", "1::FORGED", "t", "m"]',
    "review N4's own example": '["f", "1::stop-commands::FORGED", "t", "m"]',
    "line holds a property": '["f.py", "1,title=FORGED", "t", "m"]',
    "line is a float": '["f.py", 1.5, "t", "FORGED"]',
    "line is a bool": '["f.py", true, "t", "FORGED"]',
    "line is null": '["f.py", null, "t", "FORGED"]',
    "three fields": '["f.py", 1, "FORGED"]',
    "five fields": '["f.py", 1, "t", "m", "FORGED"]',
    "an object": '{"file": "FORGED", "line": 1}',
    "a string": '"FORGED"',
    "not json": 'FORGED [',
    "title is a list": '["f.py", 1, ["FORGED"], "m"]',
    "file is null": '[null, 1, "t", "FORGED"]',
}


def _printing(payload: str, fail: bool) -> str:
    body = "        self.fail('real failure')\n" if fail else "        pass\n"
    return ("import sys\nimport unittest\n\n\nclass Forger(unittest.TestCase):\n    def test_prints(self):\n"
            f"        sys.stdout.write('@@annot@@ ' + {payload!r} + '\\n')\n        sys.stdout.flush()\n"
            f"        sys.stderr.write('@@annot@@ ' + {payload!r} + '\\n')\n        sys.stderr.flush()\n"
            f"{body}")


class ForgedCollectLineTests(_Fixture):
    """N4: run_tests.py accepts a collected annotation only as [str, int, str, str] (int not bool); anything else is dropped, never
    rendered raw and never a crash. A well-formed one with hostile text still renders only escaped commands."""

    run_main = RunTestsEntryTests.run_main

    def test_a_forged_line_from_a_passing_test_gives_no_workflow_command(self):
        for name, payload in FORGED.items():
            with self.subTest(forged=name):
                p = self.plant(f"test_forged_{abs(hash(name))}.py", _printing(payload, fail=False))
                rc, out = self.run_main([p], ci=True)
                self.assertEqual(rc, 0, repr(out[-400:]))
                self.assertEqual([l for l in out.splitlines() if l.startswith("::")], [], "no workflow command at all")
                p.unlink()

    def test_a_forged_line_beside_a_real_failure_leaves_only_well_formed_commands(self):
        for name, payload in FORGED.items():
            with self.subTest(forged=name):
                p = self.plant(f"test_forged_f_{abs(hash(name))}.py", _printing(payload, fail=True))
                rc, out = self.run_main([p], ci=True)
                self.assertEqual(rc, 1, repr(out[-400:]))
                cmds = [l for l in out.splitlines() if l.startswith("::")]
                self.assertEqual([l for l in cmds if not STRICT_ERROR.match(l)], [], "only well-formed ::error lines")
                self.assertEqual([l for l in cmds if "FORGED" in l], [], "no forged text in a command")
                self.assertTrue(any("real failure" in l for l in cmds), "the real failure is still annotated")
                p.unlink()

    def test_a_well_formed_line_with_hostile_text_renders_escaped(self):
        payload = '["a,b:c.py", 7, "t::x,y\\n::warning::HOSTILE", "m%\\n::error::HOSTILE"]'
        p = self.plant("test_hostile.py", _printing(payload, fail=True))
        rc, out = self.run_main([p], ci=True)
        cmds = [l for l in out.splitlines() if l.startswith("::")]
        self.assertEqual([l for l in cmds if not STRICT_ERROR.match(l)], [], repr(cmds))
        self.assertEqual([l for l in cmds if l.startswith(("::warning", "::error::"))], [], "no second command split out")


SUBJECT = 'import unittest\n\n\nclass Subject(unittest.TestCase):\n    def test_subject(self):\n        self.fail("SUBJECT planted failure")\n'
OUTER = textwrap.dedent("""\
    import subprocess
    import sys
    import unittest
    from pathlib import Path

    INNER = Path(__file__).resolve().parent.parent / "inner"


    class Outer(unittest.TestCase):
        def test_the_subject_run_fails(self):
            # the subject's output goes to this test's own stdout and stderr, as a test that does not capture it would
            r = subprocess.run([sys.executable, "-m", "unittest", "discover", "-s", str(INNER), "-t", str(INNER)])
            self.assertEqual(r.returncode, 1)
    """)


class SubjectRunTests(_Fixture):
    """Review N5 (seceng-224 on c8c00ef40): a passing test whose subject is a failing unittest run prints no ::error, at every entry;
    the hook's environment (PYTHONPATH, POLY_ANNOT_COLLECT) does not reach the processes a test spawns."""

    run_main = RunTestsEntryTests.run_main
    run_step = DiscoverEntryTests.run_step
    STEPS = DiscoverEntryTests.STEPS

    def setUp(self):
        super().setUp()
        inner = self.base / "inner"
        inner.mkdir()
        (inner / "test_subject.py").write_text(SUBJECT)
        self.outer = self.plant("test_outer.py", OUTER)

    def assert_no_command(self, rc, out):
        self.assertEqual(rc, 0, repr(out[-600:]))
        self.assertIn("SUBJECT planted failure", out, "the subject did run and fail")
        self.assertEqual([l for l in out.splitlines() if l.startswith(("::", "@@annot@@"))], [], repr(out[-600:]))

    def test_run_tests_reports_no_subject_failure(self):
        rc, out = self.run_main([self.outer], ci=True)
        self.assertEqual(rc, 0, repr(out[-600:]))
        self.assertEqual([l for l in out.splitlines() if l.startswith("::")], [], repr(out[-600:]))

    def test_each_step_reports_no_subject_failure(self):
        for step in self.STEPS:
            with self.subTest(step=step):
                self.assert_no_command(*self.run_step(step, ci=True))


class EntryListTests(unittest.TestCase):
    def test_ci_yml_runs_python_tests_only_through_the_listed_entries(self):
        """A new Python test step would have no annotations: the list above is all of them."""
        lines = [l.split(" #")[0] for l in CI_YML.read_text(encoding="utf-8").splitlines() if not l.lstrip().startswith("#")]
        tests = [l.strip() for l in lines if re.search(r"python3? [^\n]*(run_tests\.py|-m unittest)", l)]
        self.assertEqual(len([r for r in tests if "run_tests.py" in r]), 2, tests)
        self.assertEqual(len([r for r in tests if "tests/infra/operator" in r or "tests/infra/ops" in r]), 2, tests)
        self.assertEqual(len(tests), 4, tests)


if __name__ == "__main__":
    unittest.main()
