"""POLY-320: ci_wait.py waits for the pull-request run on the pull request's head, not for whatever is listed first.

Every case runs the script with a fake `gh` first on PATH; nothing here reaches the network. The fake answers from a scenario
file, one answer per call of each kind, repeating the last, so a case can say "no run yet, twice, then the run".
"""
import json
import os
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from workflow_helpers import REPO_ROOT

SCRIPT = REPO_ROOT / ".claude" / "skills" / "work-issue" / "scripts" / "ci_wait.py"
HEAD = "a" * 40
OTHER = "b" * 40

FAKE_GH = f"""#!{sys.executable}
import json, os, sys
d = os.environ["FAKE_GH_DIR"]
kind = " ".join(sys.argv[1:3])
scenario = json.load(open(os.path.join(d, "scenario.json")))
answers = scenario.get(kind)
if answers is None:
    sys.stderr.write("fake gh: no answer for " + kind); sys.exit(4)
count_file = os.path.join(d, kind.replace(" ", "_") + ".count")
n = int(open(count_file).read()) if os.path.exists(count_file) else 0
open(count_file, "w").write(str(n + 1))
answer = answers[min(n, len(answers) - 1)]
if answer == "FAIL":
    sys.stderr.write("fake gh: failure"); sys.exit(1)
sys.stdout.write(answer if isinstance(answer, str) else json.dumps(answer))
"""

PR = {"headRefOid": HEAD, "headRefName": "feature/x", "state": "OPEN"}
RUN = [{"databaseId": 7, "headSha": HEAD}]
DONE = {"status": "completed", "conclusion": "success", "jobs": [{"name": "cairn", "conclusion": "success"}, {"name": "app", "conclusion": "success"}]}


class CiWait(unittest.TestCase):
    def run_with(self, scenario: dict, *argv: str, find: str = "5", run: str = "5") -> subprocess.CompletedProcess:
        fake = Path(tempfile.mkdtemp(prefix="ci-wait-"))
        self.addCleanup(lambda: subprocess.run(["rm", "-rf", str(fake)]))
        gh = fake / "gh"
        gh.write_text(FAKE_GH)
        gh.chmod(gh.stat().st_mode | stat.S_IEXEC)
        (fake / "scenario.json").write_text(json.dumps(scenario))
        env = dict(os.environ, PATH=f"{fake}{os.pathsep}{os.environ['PATH']}", FAKE_GH_DIR=str(fake),
                   CI_WAIT_POLL_SECONDS="0", CI_WAIT_FIND_SECONDS=find, CI_WAIT_RUN_SECONDS=run)
        self.fake = fake
        return subprocess.run([sys.executable, "-I", str(SCRIPT), *(argv or ("12",))], capture_output=True, text=True, env=env, timeout=60)

    def calls(self, kind: str) -> int:
        f = self.fake / (kind.replace(" ", "_") + ".count")
        return int(f.read_text()) if f.exists() else 0

    def test_a_run_listed_late_is_waited_for_and_a_green_run_answers_green(self) -> None:
        # the fault this script exists for: nothing is listed right after a push
        r = self.run_with({"pr view": [PR], "run list": [[], [], RUN], "run view": [{"status": "in_progress", "jobs": []}, DONE]})
        self.assertEqual((r.returncode, r.stdout.splitlines()[0]), (0, "green"), f"late run: {r.stdout!r} {r.stderr!r}")
        self.assertEqual(self.calls("run list"), 3, "polls until the run is listed")
        self.assertEqual(self.calls("run view"), 2, "polls until the run has ended")
        self.assertIn(f"run 7 on head {HEAD[:12]}: success", r.stdout, "names the run and the head")
        self.assertIn("success\tcairn", r.stdout, "lists each job")

    def test_a_run_on_another_head_is_not_this_pull_requests_run(self) -> None:
        r = self.run_with({"pr view": [PR], "run list": [[{"databaseId": 6, "headSha": OTHER}]], "run view": [DONE]}, find="0")
        self.assertEqual((r.returncode, r.stdout.splitlines()[0]), (2, "refused"), f"other head: {r.stdout!r}")
        self.assertIn(f"no pull_request run on head {HEAD[:12]}", r.stdout, "says which head has no run")
        self.assertEqual(self.calls("run view"), 0, "the other head's run is never watched")

    def test_the_newest_run_on_the_head_is_the_one_watched(self) -> None:
        r = self.run_with({"pr view": [PR], "run list": [[{"databaseId": 7, "headSha": HEAD}, {"databaseId": 9, "headSha": HEAD}, {"databaseId": 11, "headSha": OTHER}]], "run view": [DONE]})
        self.assertIn(f"run 9 on head {HEAD[:12]}", r.stdout, "a rerun on the same head is the newest")

    def test_a_failed_run_answers_red_and_names_the_failed_job(self) -> None:
        failed = {"status": "completed", "conclusion": "failure", "jobs": [{"name": "cairn", "conclusion": "success"}, {"name": "e2e", "conclusion": "failure"}]}
        r = self.run_with({"pr view": [PR], "run list": [RUN], "run view": [failed]})
        self.assertEqual((r.returncode, r.stdout.splitlines()[0]), (1, "red"), f"failed run: {r.stdout!r}")
        self.assertIn("failure\te2e", r.stdout, "names the failed job")

    def test_a_cancelled_run_is_not_green(self) -> None:
        r = self.run_with({"pr view": [PR], "run list": [RUN], "run view": [{"status": "completed", "conclusion": "cancelled", "jobs": []}]})
        self.assertEqual((r.returncode, r.stdout.splitlines()[0]), (1, "red"), f"cancelled run: {r.stdout!r}")

    def test_a_head_that_moved_while_waiting_is_refused(self) -> None:
        moved = dict(PR, headRefOid=OTHER)
        r = self.run_with({"pr view": [PR, moved], "run list": [RUN], "run view": [DONE]})
        self.assertEqual((r.returncode, r.stdout.splitlines()[0]), (2, "refused"), f"moved head: {r.stdout!r}")
        self.assertIn("the head moved", r.stdout, "says the head moved")

    def test_a_run_that_never_ends_is_refused_not_waited_on_for_ever(self) -> None:
        r = self.run_with({"pr view": [PR], "run list": [RUN], "run view": [{"status": "in_progress", "jobs": []}]}, run="0")
        self.assertEqual((r.returncode, r.stdout.splitlines()[0]), (2, "refused"), f"endless run: {r.stdout!r}")
        self.assertIn("did not end", r.stdout, "says the run did not end")

    def test_a_closed_pull_request_a_failing_gh_and_a_bad_argument_are_refused(self) -> None:
        for label, scenario, argv, want in (
            ("closed", {"pr view": [dict(PR, state="MERGED")], "run list": [RUN], "run view": [DONE]}, ("12",), "is MERGED, not OPEN"),
            ("gh fails", {"pr view": ["FAIL"]}, ("12",), "gh pr view exited 1"),
            ("no JSON", {"pr view": ["not json"]}, ("12",), "answered no JSON"),
            ("no head", {"pr view": [{"state": "OPEN"}]}, ("12",), "unexpected shape"),
            ("no run id", {"pr view": [PR], "run list": [[{"headSha": PR["headRefOid"]}]]}, ("12",), "unexpected shape"),
            ("not a number", {"pr view": [PR]}, ("twelve",), "usage:"),
        ):
            with self.subTest(label):
                r = self.run_with(scenario, *argv)
                self.assertEqual((r.returncode, r.stdout.splitlines()[:1]), (2, ["refused"]), f"{label}: {r.stdout!r} {r.stderr[-200:]!r}")
                self.assertIn(want, r.stdout, f"{label}: the reason")

    def test_with_no_gh_on_the_path_the_answer_is_refused(self) -> None:
        empty = Path(tempfile.mkdtemp(prefix="ci-wait-nogh-"))
        self.addCleanup(lambda: subprocess.run(["rm", "-rf", str(empty)]))
        r = subprocess.run([sys.executable, "-I", str(SCRIPT), "12"], capture_output=True, text=True, env=dict(os.environ, PATH=str(empty)), timeout=60)
        self.assertEqual((r.returncode, r.stdout.splitlines()[:1]), (2, ["refused"]), f"gh absent: {r.stdout!r} {r.stderr[-300:]!r}")
        self.assertIn("did not run", r.stdout, "gh absent: the reason")


if __name__ == "__main__":
    unittest.main()
