"""POLY-278: `.claude/skills/testing/scripts/plant_fault.py`.

One session now writes the tests and the code, so "the test goes red on the
fault" has to be shown by a script. The script plants a named fault in one
file, runs the named tests, puts the file back, and says CAUGHT or SURVIVED.

Each test builds a throwaway git repository holding a guard and a test of it,
so nothing here touches this repository's files.
"""
from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import textwrap
import unittest
from pathlib import Path

from workflow_helpers import REPO_ROOT

SCRIPT = REPO_ROOT / ".claude" / "skills" / "testing" / "scripts" / "plant_fault.py"

GUARD = textwrap.dedent(
    """\
    def allowed(user, owner):
        if user != owner:
            return False
        return True
    """
)
# A test that sees the guard, and one that does not look at it.
CHECK_GUARD = "import guard, sys\nsys.exit(0 if guard.allowed('a', 'b') is False else 'refusal test: a stranger was let in')\n"
CHECK_NOTHING = "import guard, sys\nsys.exit(0 if guard.allowed('a', 'a') else 1)\n"
CHECK_BROKEN = "import sys\nsys.exit('setup failed before the guard was reached')\n"


def git(repo: Path, *args: str) -> None:
    subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True)


class PlantFaultCase(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.repo = Path(self._tmp.name)
        (self.repo / "guard.py").write_text(GUARD)
        (self.repo / "check_guard.py").write_text(CHECK_GUARD)
        (self.repo / "check_nothing.py").write_text(CHECK_NOTHING)
        (self.repo / "check_broken.py").write_text(CHECK_BROKEN)
        git(self.repo, "init", "-q")
        git(self.repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "add", "-A")
        git(self.repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", "seed")

    def run_script(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, "-I", str(SCRIPT), *args], cwd=self.repo, capture_output=True, text=True
        )

    def plant(self, test_file: str, *extra: str, find: str = "return False", replace: str = "return True"):
        how = () if "--must-match" in extra or "--neither" in extra else ("--any-failure",)
        extra = tuple(e for e in extra if e != "--neither")
        return self.run_script(
            "--file", "guard.py", "--find", find, "--replace", replace, *how, *extra, "--", sys.executable, test_file
        )

    def assert_restored(self) -> None:
        self.assertEqual((self.repo / "guard.py").read_text(), GUARD, "the planted file was not put back")
        status = subprocess.run(
            ["git", "-C", str(self.repo), "status", "--porcelain"], capture_output=True, text=True
        ).stdout
        self.assertEqual(status, "", "the run left the tree changed")

    def test_a_fault_the_test_sees_is_caught(self) -> None:
        r = self.plant("check_guard.py")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("CAUGHT", r.stdout)
        self.assert_restored()

    def test_a_fault_no_test_sees_survives(self) -> None:
        r = self.plant("check_nothing.py")
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("SURVIVED", r.stdout)
        self.assert_restored()

    def test_the_tests_must_pass_before_the_plant(self) -> None:
        r = self.plant("check_broken.py")
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("before the plant", r.stderr)
        self.assert_restored()

    def test_a_red_run_that_misses_the_named_message_is_not_a_catch(self) -> None:
        r = self.plant("check_guard.py", "--must-match", "no such message")
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("SURVIVED", r.stdout)
        self.assert_restored()

    def test_a_red_run_with_the_named_message_is_a_catch(self) -> None:
        r = self.plant("check_guard.py", "--must-match", "a stranger was let in")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assert_restored()

    def test_a_plant_that_matches_nothing_is_refused(self) -> None:
        r = self.plant("check_guard.py", find="return Falsey")
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("found 0 times", r.stderr)
        self.assert_restored()

    def test_a_plant_that_matches_twice_is_refused(self) -> None:
        r = self.plant("check_guard.py", find="return")
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("found 2 times", r.stderr)
        self.assert_restored()

    def test_a_plant_that_changes_nothing_is_refused(self) -> None:
        r = self.plant("check_guard.py", replace="return False")
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("changes nothing", r.stderr)
        self.assert_restored()

    def test_a_file_with_uncommitted_changes_is_refused(self) -> None:
        (self.repo / "guard.py").write_text(GUARD + "# edited\n")
        r = self.plant("check_guard.py")
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("uncommitted", r.stderr)
        self.assertEqual((self.repo / "guard.py").read_text(), GUARD + "# edited\n", "the edit was lost")

    def test_a_file_outside_the_repository_is_refused(self) -> None:
        with tempfile.NamedTemporaryFile("w", suffix=".py", delete=False) as fh:
            fh.write(GUARD)
        self.addCleanup(Path(fh.name).unlink)
        r = self.run_script(
            "--file", fh.name, "--find", "return False", "--replace", "return True", "--any-failure",
            "--", sys.executable, "check_guard.py",
        )
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("outside the repository", r.stderr)
        self.assertEqual(Path(fh.name).read_text(), GUARD)

    def test_the_file_is_put_back_when_the_test_command_cannot_start(self) -> None:
        r = self.run_script(
            "--file", "guard.py", "--find", "return False", "--replace", "return True", "--no-baseline", "--any-failure",
            "--", "no-such-command-poly278",
        )
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("cannot start", r.stderr)
        self.assert_restored()

    def test_how_a_catch_is_recognised_must_be_said_once(self) -> None:
        r = self.plant("check_guard.py", "--neither")
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("--must-match, or --any-failure", r.stderr)
        r = self.plant("check_guard.py", "--must-match", "a stranger", "--any-failure")
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assert_restored()

    def test_a_plants_row_that_does_not_say_how_a_catch_is_recognised_is_refused(self) -> None:
        plants = [{"name": "n", "file": "guard.py", "find": "return False", "replace": "return True",
                   "test": [sys.executable, "check_guard.py"]}]
        (self.repo / "plants.json").write_text(json.dumps(plants))
        git(self.repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "add", "plants.json")
        git(self.repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", "plants")
        r = self.run_script("--plants", "plants.json")
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertNotIn("CAUGHT", r.stdout)
        self.assert_restored()

    def test_a_test_run_that_breaks_before_the_guard_is_not_a_catch(self) -> None:
        """The plant makes the module fail to import. The run is red, and the guard was never asked."""
        r = self.plant("check_guard.py", "--must-match", "a stranger was let in", find="def allowed", replace="def allowed(")
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("SURVIVED", r.stdout)
        self.assert_restored()

    def test_an_untracked_file_is_refused(self) -> None:
        (self.repo / "new.py").write_text(GUARD)
        r = self.run_script("--file", "new.py", "--find", "return False", "--replace", "return True", "--any-failure",
                            "--", sys.executable, "check_guard.py")
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("not tracked", r.stderr)
        self.assertEqual((self.repo / "new.py").read_text(), GUARD)

    def test_a_symbolic_link_is_refused(self) -> None:
        (self.repo / "link.py").symlink_to("guard.py")
        r = self.run_script("--file", "link.py", "--find", "return False", "--replace", "return True", "--any-failure",
                            "--", sys.executable, "check_guard.py")
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("symbolic link", r.stderr)
        self.assertEqual((self.repo / "guard.py").read_text(), GUARD)

    def test_no_test_command_an_empty_find_and_a_bad_pattern_are_refused(self) -> None:
        r = self.run_script("--file", "guard.py", "--find", "return False", "--replace", "return True", "--any-failure")
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("no test command", r.stderr)
        r = self.plant("check_guard.py", find="")
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("found 0 times", r.stderr)
        r = self.plant("check_guard.py", "--must-match", "(")
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("not a regular expression", r.stderr)
        self.assert_restored()

    def test_a_file_that_is_not_text_is_refused_with_exit_2(self) -> None:
        (self.repo / "blob.py").write_bytes(b"\xff\xfe return False")
        git(self.repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "add", "blob.py")
        git(self.repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", "blob")
        r = self.run_script("--file", "blob.py", "--find", "return False", "--replace", "return True", "--any-failure",
                            "--", sys.executable, "check_guard.py")
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("cannot be read as UTF-8", r.stderr)

    def test_a_test_run_past_the_timeout_proves_nothing_and_the_file_is_put_back(self) -> None:
        (self.repo / "check_slow.py").write_text(
            "import guard, sys, time\nif guard.allowed('a', 'b'):\n    time.sleep(30)\nsys.exit(0)\n"
        )
        git(self.repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "add", "check_slow.py")
        git(self.repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", "slow")
        r = self.plant("check_slow.py", "--timeout", "2")
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("ran past 2 seconds", r.stderr)
        self.assert_restored()

    def test_the_restored_file_keeps_its_time_and_no_bytecode_of_the_fault_outlives_it(self) -> None:
        """Same-size plant, a test command that writes bytecode (`-I` ignores PYTHONDONTWRITEBYTECODE), all in one second."""
        (self.repo / ".gitignore").write_text("__pycache__/\n")
        git(self.repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "add", ".gitignore")
        git(self.repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", "ignore")
        import os
        import time
        time.sleep(1.05 - time.time() % 1)  # start of a second, so the plant below is written inside the same one
        now = int(time.time())
        os.utime(self.repo / "guard.py", (now, now))
        before = (self.repo / "guard.py").stat().st_mtime_ns
        test = [sys.executable, "-I", "-c", "import sys; sys.path.insert(0, '.'); import guard; sys.exit(0 if guard.allowed('a', 'b') is False else 1)"]
        self.assertEqual(subprocess.run(test, cwd=self.repo).returncode, 0)
        # Bytecode of the original now exists, stamped with this second and this size. A plant of the same size written
        # in the same second would be skipped in favour of it, and the fault never run, unless the plant is dated later.
        r = self.run_script("--file", "guard.py", "--find", "return False", "--replace", "return True ", "--any-failure",
                            "--no-baseline", "--", *test)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual((self.repo / "guard.py").stat().st_mtime_ns, before)
        self.assertEqual(subprocess.run(test, cwd=self.repo).returncode, 0, "the fault's bytecode outlived the restore")
        self.assert_restored()

    def test_a_pattern_that_matches_any_output_is_refused(self) -> None:
        for pattern in ("", ".", "x*", "a|", "abc"):
            with self.subTest(pattern):
                r = self.plant("check_guard.py", "--must-match", pattern)
                self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
                self.assertIn("would match any output", r.stderr)
        self.assert_restored()

    def test_the_timeout_stops_a_worker_the_test_command_left_behind(self) -> None:
        """The command exits at once on the fault but leaves a worker holding its output open, as pnpm and vitest can."""
        import time
        (self.repo / "check_worker.py").write_text(
            "import guard, subprocess, sys, time\n"
            "if guard.allowed('a', 'b'):\n"
            "    subprocess.Popen([sys.executable, '-c', 'import time, pathlib; pathlib.Path(\"worker.pid\").write_text(str(__import__(\"os\").getpid())); time.sleep(60)'])\n"
            "    time.sleep(60)\n"
            "sys.exit(0)\n"
        )
        (self.repo / ".gitignore").write_text("worker.pid\n")
        git(self.repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "add", "-A")
        git(self.repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", "worker")
        started = time.time()
        r = self.plant("check_worker.py", "--timeout", "3")
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertLess(time.time() - started, 30)
        self.assert_restored()
        pid = int((self.repo / "worker.pid").read_text())
        time.sleep(0.5)
        alive = subprocess.run(["ps", "-p", str(pid), "-o", "stat="], capture_output=True, text=True).stdout.strip()
        self.assertFalse(alive and not alive.startswith("Z"), f"worker {pid} outlived the timeout")

    def test_bytecode_of_one_fault_is_not_run_for_the_next(self) -> None:
        """Two plants of one size, no baseline run between them, a test command that writes bytecode."""
        (self.repo / ".gitignore").write_text("__pycache__/\n")
        (self.repo / "gate2.py").write_text("def allowed(a, b):\n    return False  # aa\n")
        test = [sys.executable, "-I", "-c", "import sys; sys.path.insert(0, '.'); import gate2; sys.exit(0 if gate2.allowed('a', 'b') is False else 1)"]
        plants = [
            {"name": "one", "file": "gate2.py", "find": "False  # aa", "replace": "True   # aa", "test": test, "any_failure": True},
            {"name": "two", "file": "gate2.py", "find": "# aa", "replace": "# bb", "test": test, "any_failure": True},
        ]
        (self.repo / "plants.json").write_text(json.dumps(plants))
        git(self.repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "add", "-A")
        git(self.repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", "gate2")
        r = self.run_script("--plants", "plants.json", "--no-baseline")
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("CAUGHT    one", r.stdout)
        self.assertIn("SURVIVED  two", r.stdout, "the harmless plant ran the first fault's bytecode")

    def test_a_signal_during_the_test_run_puts_the_file_back(self) -> None:
        import os
        import signal as sig
        import time
        (self.repo / "check_wait.py").write_text(
            "import guard, sys, time, pathlib\nif guard.allowed('a', 'b'):\n    pathlib.Path('planted.flag').write_text('x')\n    time.sleep(30)\nsys.exit(0)\n"
        )
        (self.repo / ".gitignore").write_text("planted.flag\n")
        git(self.repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "add", "-A")
        git(self.repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", "wait")
        for signum in (sig.SIGTERM, sig.SIGHUP, sig.SIGINT):
            with self.subTest(signal=signum.name):
                flag = self.repo / "planted.flag"
                flag.unlink(missing_ok=True)
                proc = subprocess.Popen(
                    [sys.executable, "-I", str(SCRIPT), "--file", "guard.py", "--find", "return False", "--replace", "return True",
                     "--any-failure", "--", sys.executable, "check_wait.py"],
                    cwd=self.repo, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                )
                deadline = time.time() + 20
                while not flag.exists() and time.time() < deadline:
                    time.sleep(0.05)
                self.assertTrue(flag.exists(), "the fault was never planted")
                os.kill(proc.pid, signum)
                proc.communicate(timeout=20)
                self.assertEqual(proc.returncode, 2)
                self.assertEqual((self.repo / "guard.py").read_text(), GUARD, "the fault was left in the file")

    def test_a_plants_file_runs_each_plant_and_reports_survivors(self) -> None:
        plants = [
            {"name": "refusal dropped", "file": "guard.py", "find": "return False", "replace": "return True",
             "test": [sys.executable, "check_guard.py"], "must_match": "a stranger was let in"},
            {"name": "refusal dropped, weak test", "file": "guard.py", "find": "return False", "replace": "return True",
             "test": [sys.executable, "check_nothing.py"], "any_failure": True},
        ]
        (self.repo / "plants.json").write_text(json.dumps(plants))
        git(self.repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "add", "plants.json")
        git(self.repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", "plants")
        r = self.run_script("--plants", "plants.json")
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("CAUGHT    refusal dropped", r.stdout)
        self.assertIn("SURVIVED  refusal dropped, weak test", r.stdout)
        self.assertIn("1 of 2 caught", r.stdout)
        self.assert_restored()

    def test_a_plants_file_with_every_fault_caught_exits_zero(self) -> None:
        plants = [{"name": "refusal dropped", "file": "guard.py", "find": "return False", "replace": "return True",
                   "test": [sys.executable, "check_guard.py"], "any_failure": True}]
        (self.repo / "plants.json").write_text(json.dumps(plants))
        git(self.repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "add", "plants.json")
        git(self.repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", "plants")
        r = self.run_script("--plants", "plants.json")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("1 of 1 caught", r.stdout)
        self.assert_restored()


if __name__ == "__main__":
    unittest.main()
