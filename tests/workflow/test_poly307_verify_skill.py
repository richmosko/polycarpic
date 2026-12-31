"""POLY-307: the `verify` skill, the third slice of POLY-282, and its staging read.

The read's answer decides what the lead says about staging, so each verdict is tested on a canned answer of the box, and the
remote command is held to a fixed read-only string.
"""
from __future__ import annotations

import importlib.util
import os
import re
import unittest

from workflow_helpers import REPO_ROOT

DIR = REPO_ROOT / ".claude" / "skills" / "verify"
SKILL = DIR / "SKILL.md"
spec = importlib.util.spec_from_file_location("staging_read", DIR / "scripts" / "staging_read.py")
sr = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sr)

A, B = "sha256:" + "a" * 64, "sha256:" + "b" * 64
OLD, NEW = "930e5d3eda65a1d5c8f40f8133a005aafaade765", "1b729343d7dcab88d5b69a2a6c0a2e09b2890e1b"
HEALTHY_A = [f"2026-12-29T03:20:37Z candidate {A} {OLD}", f"2026-12-29T03:21:10Z verified {A}", f"2026-12-29T03:21:18Z up {A}", f"2026-12-29T03:22:21Z healthy {A}"]
PS = ["polycarpic-staging-web-1 Up 15 minutes (healthy)", "polycarpic-staging-postgres-1 Up 15 minutes (healthy)", "polycarpic-edge-caddy-1 Up 21 hours (healthy)"]


def answer(log, status="STATUS GREEN; 7 WAITING: app prod", ps=PS):
    return "\n".join(["polycarpic-ops status  polycarpic  2026-12-29 03:36Z  ops git-a81f4fb2e9b1", "OK   app       staging  sha256:8835ab76179c", status, "---LOG", *log, "---PS", *ps, ""])


class StagingRead(unittest.TestCase):
    def test_healthy_needs_the_healthy_line_of_the_commits_own_digest(self) -> None:
        self.assertEqual(sr.parse(answer(HEALTHY_A), OLD[:9])[0], "healthy")

    def test_a_candidate_that_is_only_up_is_waiting(self) -> None:
        self.assertEqual(sr.parse(answer(HEALTHY_A[:3]), OLD[:9])[0], "waiting")

    def test_another_commits_healthy_line_does_not_count(self) -> None:
        log = HEALTHY_A + [f"2026-12-29T03:36:05Z candidate {B} {NEW}"]
        self.assertEqual(sr.parse(answer(log), NEW[:9])[0], "waiting")
        self.assertEqual(sr.parse(answer(log), OLD[:9])[0], "healthy")

    def test_a_later_commits_healthy_line_does_not_make_an_earlier_one_healthy(self) -> None:
        log = HEALTHY_A[:3] + [f"2026-12-29T03:36:05Z candidate {B} {NEW}", f"2026-12-29T03:37:51Z healthy {B}"]
        self.assertEqual(sr.parse(answer(log), OLD[:9])[0], "waiting")
        self.assertEqual(sr.parse(answer(log), NEW[:9])[0], "healthy")

    def test_an_earlier_commit_stays_healthy_and_the_answer_names_the_later_candidate(self) -> None:
        log = HEALTHY_A + [f"2026-12-29T03:36:05Z candidate {B} {NEW}", f"2026-12-29T03:37:51Z healthy {B}"]
        verdict, lines = sr.parse(answer(log), OLD[:9])
        self.assertEqual((verdict, lines[-1]), ("healthy", "a later candidate follows: " + NEW[:9]))
        self.assertNotIn("a later candidate", " ".join(sr.parse(answer(log), NEW[:9])[1]))

    def test_an_empty_log_part_is_refused_not_read_as_not_seen(self) -> None:
        with self.assertRaises(ValueError):
            sr.parse(answer([]), OLD[:9])
        with self.assertRaises(ValueError):
            sr.parse(answer(["tail: cannot open the file"]), OLD[:9])

    def test_a_commit_with_no_candidate_line_is_not_seen(self) -> None:
        verdict, lines = sr.parse(answer(HEALTHY_A), "c2d04bc68")
        self.assertEqual(verdict, "not-seen")
        self.assertIn("no candidate line for c2d04bc68", lines[-1])

    def test_a_refusal_after_the_candidate_is_stopped(self) -> None:
        log = HEALTHY_A[:2] + [f"2026-12-29T03:21:30Z refused label {A}"]
        self.assertEqual(sr.parse(answer(log), OLD[:9])[0], "stopped")

    def test_a_red_status_or_a_sick_container_is_stopped_even_when_the_commit_is_healthy(self) -> None:
        self.assertEqual(sr.parse(answer(HEALTHY_A, status="STATUS RED: deploy staging stopped: not-newer"), OLD[:9])[0], "stopped")
        sick = PS[:1] + ["polycarpic-staging-postgres-1 Up 3 seconds (health: starting)"]
        verdict, lines = sr.parse(answer(HEALTHY_A, ps=sick), OLD[:9])
        self.assertEqual(verdict, "stopped")
        self.assertIn("not healthy: polycarpic-staging-postgres-1", lines[2])

    def test_with_no_commit_the_status_and_containers_alone_answer(self) -> None:
        self.assertEqual(sr.parse(answer(HEALTHY_A), None)[0], "status")
        self.assertEqual(sr.parse(answer(HEALTHY_A, status="STATUS RED: disk"), None)[0], "stopped")

    def test_an_answer_missing_a_part_is_refused_not_read(self) -> None:
        for text in ("", "polycarpic-ops status\nSTATUS GREEN\n", answer(HEALTHY_A, ps=["polycarpic-edge-caddy-1 Up (healthy)"]), answer(HEALTHY_A).replace("STATUS GREEN", "STATE GREEN")):
            with self.subTest(text[:30]):
                with self.assertRaises(ValueError):
                    sr.parse(text, OLD[:9])

    def test_the_remote_command_is_fixed_and_only_reads(self) -> None:
        self.assertNotIn("%", sr.REMOTE)
        self.assertNotIn("{sha", sr.REMOTE)
        steps = [s.strip() for s in sr.REMOTE.split(";")]
        self.assertEqual(len(steps), 5)
        for step in steps:
            with self.subTest(step):
                self.assertRegex(step, r"^(echo '---[A-Z]+'|sudo -n (polycarpic-ops status|tail -n \d+ /var/lib/polycarpic/state/deploy/staging/deploy\.log|docker ps --format '[^']+'))$")

    def test_a_commit_argument_is_hex_only(self) -> None:
        for bad in ("abc", "930e5d3; rm -rf /", "930e5d3 ", "HEAD"):
            self.assertIsNone(sr.SHA.fullmatch(bad), bad)
        self.assertIsNotNone(sr.SHA.fullmatch(OLD))


class Done:
    def __init__(self, returncode=0, stdout="", stderr=""):
        self.returncode, self.stdout, self.stderr = returncode, stdout, stderr


def world(key=0, ssh=None):
    """-> (run, calls). `ssh` is the Done the ssh call returns, or an exception it raises."""
    calls = []

    def run(argv, **kw):
        calls.append((argv, kw))
        if argv[0] == "ssh-add":
            return Done(key)
        if isinstance(ssh, Exception):
            raise ssh
        return ssh

    return run, calls


class Main(unittest.TestCase):
    def go(self, argv, **kw):
        run, calls = world(**kw)
        said = []
        code = sr.main(argv, run=run, out=said.append)
        return code, said, calls

    def test_each_verdict_has_its_exit_code_and_is_the_first_line(self) -> None:
        up = HEALTHY_A[:3]
        for log, sha, status, want, code in [(HEALTHY_A, OLD[:9], "STATUS GREEN", "healthy", 0), (up, OLD[:9], "STATUS GREEN", "waiting", 3),
                                             (HEALTHY_A, "c2d04bc68", "STATUS GREEN", "not-seen", 3), (HEALTHY_A, OLD[:9], "STATUS RED: disk", "stopped", 1),
                                             (HEALTHY_A, None, "STATUS GREEN", "status", 0), (HEALTHY_A, None, "STATUS RED: disk", "stopped", 1)]:
            with self.subTest(want=want, sha=sha):
                got, said, _ = self.go(["--sha", sha] if sha else [], ssh=Done(0, answer(log, status=status)))
                self.assertEqual((got, said[0]), (code, want))

    def test_a_bad_commit_argument_is_refused_before_any_call(self) -> None:
        code, said, calls = self.go(["--sha", "930e5d3; id"], ssh=Done(0, answer(HEALTHY_A)))
        self.assertEqual((code, said[0].splitlines()[0], calls), (2, "refused", []))

    def test_no_key_is_refused_before_ssh(self) -> None:
        code, said, calls = self.go(["--sha", OLD[:9]], key=1, ssh=Done(0, answer(HEALTHY_A)))
        self.assertEqual((code, said[0].splitlines()[0]), (2, "refused"))
        self.assertEqual([c[0][0] for c in calls], ["ssh-add"])

    def test_a_failed_or_timed_out_ssh_or_an_unreadable_answer_is_refused_never_healthy(self) -> None:
        import subprocess
        for ssh in (Done(255, answer(HEALTHY_A), "Permission denied"), subprocess.TimeoutExpired("ssh", 90), Done(0, "garbage")):
            with self.subTest(type(ssh).__name__):
                code, said, _ = self.go(["--sha", OLD[:9]], ssh=ssh)
                self.assertEqual((code, said[0].splitlines()[0]), (2, "refused"))

    def test_the_ssh_call_is_this_host_this_command_and_nothing_from_the_caller(self) -> None:
        _, _, calls = self.go(["--sha", OLD[:9]], ssh=Done(0, answer(HEALTHY_A)))
        self.assertEqual(calls[1][0], ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "polyops@staging.polycarpic.com", sr.REMOTE])
        self.assertNotIn(OLD[:9], " ".join(calls[1][0]))
        self.assertEqual(calls[1][1].get("timeout"), 90)


class VerifySkill(unittest.TestCase):
    def setUp(self) -> None:
        self.text = SKILL.read_text(encoding="utf-8")

    def test_it_is_named_for_its_folder_and_says_when_to_use_it(self) -> None:
        m = re.match(r"---\n(.*?)\n---\n", self.text, re.S)
        self.assertIsNotNone(m)
        front = dict(line.split(": ", 1) for line in m.group(1).splitlines() if ": " in line)
        self.assertEqual(front.get("name"), "verify")
        self.assertTrue(front.get("description", "").startswith("Use "), front.get("description"))

    def test_it_is_within_the_size_budget_and_has_gotchas(self) -> None:
        self.assertLessEqual(len(self.text.splitlines()), 500)
        self.assertIn("\n## Gotchas\n", self.text)

    def test_every_rule_cites_an_issue_that_is_in_the_tracker(self) -> None:
        rules = [l for l in self.text.splitlines() if l.startswith("- ")]
        self.assertGreaterEqual(len(rules), 12)
        for rule in rules:
            with self.subTest(rule[:40]):
                self.assertRegex(rule, r"POLY-\d+")
        for issue in sorted(set(re.findall(r"POLY-\d+", self.text))):
            with self.subTest(issue):
                self.assertTrue(list((REPO_ROOT / "process" / "cairn").rglob(f"{issue}.md")), issue)

    def test_every_file_and_script_it_names_exists(self) -> None:
        named = set(re.findall(r"((?:\.claude|infra|process|apps|tests)/[A-Za-z0-9_./-]+\.(?:py|sh|md))", self.text))
        self.assertGreaterEqual(len(named), 4, named)
        for rel in sorted(named):
            with self.subTest(rel):
                self.assertTrue((REPO_ROOT / rel).is_file(), rel)

    def test_the_staging_read_and_the_browser_run_are_scripts_it_runs(self) -> None:
        # POLY-282: both are commands in the skill, and both files can be run.
        for run in ("python3 -I .claude/skills/verify/scripts/staging_read.py", "sh .claude/skills/verify/scripts/e2e_run.sh"):
            with self.subTest(run):
                self.assertIn(run, self.text, "the skill gives this script as a command")
                self.assertTrue(os.access(REPO_ROOT / run.split()[-1], os.X_OK), "the script is executable")


if __name__ == "__main__":
    unittest.main()
