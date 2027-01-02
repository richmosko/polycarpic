"""POLY-281: cost and the scorecard for a loop with one writer.

A single-session loop has no teammates: the session itself (which may carry a
title), and built-in reviewers it starts under names like `reviewer-293`. Four
things went wrong for it, each held here: the title was read as a teammate's
name; a reviewer's name was read as an unknown teammate; the loop stopped
counting as open at its closing commit, before the merge; the flush after the
checkout of `main` gave the loop's tail to the milestone; and `loop-stats` on a
merged issue read an empty `main..HEAD`.
"""
from __future__ import annotations

import argparse
import datetime
import importlib
import json
import subprocess
import unittest
from pathlib import Path
from typing import Optional
from unittest import mock

import helpers

import backfill_tokens
import loop_stats
import otel_receiver
from test_loopkey import ROSTER, git, make_data_dir, write_issue


# the main checkout's folder, also when this file runs from a linked worktree: that is where a stray receiver writes
REAL_METRICS_DIR = helpers.real_metrics_dir()
_REAL_STATE_SNAPSHOT = None


def setUpModule():
    # POLY-317: LiveReceiver starts the real script. Its pid file and sessions folder follow the main checkout unless
    # --pidfile says otherwise, so this file carries the same whole-module guard as the other receiver test files.
    global _REAL_STATE_SNAPSHOT
    _REAL_STATE_SNAPSHOT = helpers.snapshot_real_state(
        REAL_METRICS_DIR / "token-usage.jsonl", REAL_METRICS_DIR / ".receiver.pid", REAL_METRICS_DIR / ".sessions", REAL_METRICS_DIR.parent,
    )


def tearDownModule():
    helpers.assert_real_state_untouched(_REAL_STATE_SNAPSHOT)


def loopkey():
    return importlib.import_module("cairnlib.loopkey")


def transcript(path: Path, records: list) -> Path:
    path.write_text("".join(json.dumps(r) + "\n" for r in records), encoding="utf-8")
    return path


class SessionTitleIsNotATeammateName(unittest.TestCase):
    def setUp(self):
        self.root = helpers.make_empty_tmp_dir(self)

    def header(self, records):
        return backfill_tokens._scan_header_fields(transcript(self.root / "s.jsonl", records))

    def test_a_title_the_session_was_given_is_no_agent_name(self):
        got = self.header([
            {"type": "custom-title", "customTitle": "Mini-M2", "sessionId": "s"},
            {"type": "agent-name", "agentName": "Mini-M2", "sessionId": "s"},
            {"type": "assistant", "sessionId": "s", "agentName": "Mini-M2"},
        ])
        self.assertEqual(got, (None, None))
        self.assertEqual(backfill_tokens.resolve_role_from_header(*got, ROSTER), "team-lead")

    def test_a_name_with_an_agent_type_is_kept_whatever_the_title(self):
        got = self.header([
            {"type": "custom-title", "customTitle": "reviewer-293", "sessionId": "s"},
            {"type": "agent-setting", "agentSetting": "Plan", "sessionId": "s"},
            {"type": "agent-name", "agentName": "reviewer-293", "sessionId": "s"},
        ])
        self.assertEqual(got, ("Plan", "reviewer-293"))

    def test_a_name_that_is_not_the_title_is_kept(self):
        got = self.header([
            {"type": "custom-title", "customTitle": "Something else", "sessionId": "s"},
            {"type": "agent-name", "agentName": "impl2", "sessionId": "s"},
        ])
        self.assertEqual(got, (None, "impl2"))

    def test_a_name_with_no_title_record_is_kept(self):
        self.assertEqual(self.header([{"type": "assistant", "sessionId": "s", "agentName": "impl2"}]), (None, "impl2"))


class ANameOutsideTheRoster(unittest.TestCase):
    def attr(self, name, open_ids, flush_issue="POLY-950"):
        return loopkey().attribute_session(name, ROSTER, "POLY", open_ids, flush_issue)

    def test_a_reviewer_named_for_an_open_loop_is_credited_to_it(self):
        self.assertEqual(self.attr("reviewer-901", ["POLY-901", "POLY-902"]), ("POLY-901", "agent-suffix"))
        self.assertEqual(self.attr("security-trial-902", ["POLY-901", "POLY-902"]), ("POLY-902", "agent-suffix"))

    def test_any_other_name_outside_the_roster_follows_the_leads_rules(self):
        self.assertEqual(self.attr("reviewer-scope", ["POLY-901"]), ("POLY-901", "lead-single"))
        self.assertEqual(self.attr("reviewer-777", ["POLY-901"]), ("POLY-901", "lead-single"))
        self.assertEqual(self.attr("reviewer-scope", ["POLY-901", "POLY-902"]), ("lead-shared", "lead-shared"))
        self.assertEqual(self.attr("reviewer-scope", []), ("POLY-950", "fallback"))

    def test_a_roster_name_is_judged_as_before(self):
        self.assertEqual(self.attr("qa-engineer", ["POLY-901"]), ("POLY-950", "fallback"))
        self.assertEqual(self.attr("qa-engineer-903", ["POLY-901"]), ("POLY-950", "fallback"))
        self.assertEqual(self.attr("qa-engineer-901", ["POLY-901"]), ("POLY-901", "agent-suffix"))
        self.assertEqual(self.attr("qa-engineer-" + "7" * 12, ["POLY-901"]), ("POLY-950", "fallback"))
        self.assertEqual(self.attr("qa-engineer-two", ["POLY-901"]), ("POLY-950", "fallback"))


class ADoneIssueOnAnUnmergedBranchIsStillALoop(unittest.TestCase):
    def setUp(self):
        self.root = helpers.make_empty_tmp_dir(self)
        git(self.root, "init", "-q", "-b", "main")
        git(self.root, "config", "user.email", "t@example.com")
        git(self.root, "config", "user.name", "t")
        self.data_dir = make_data_dir(self.root)
        for iid in ("POLY-901", "POLY-902"):
            write_issue(self.data_dir, iid, "backlog")
        git(self.root, "add", "-A")
        git(self.root, "commit", "-q", "-m", "seed")
        git(self.root, "checkout", "-q", "-b", "feature/poly-901-closing")
        write_issue(self.data_dir, "POLY-901", "done")
        git(self.root, "commit", "-q", "-am", "POLY-901 closing commit")

    def test_the_closing_commit_does_not_end_the_loop(self):
        self.assertEqual(loopkey().open_loop_ids(self.data_dir, "POLY"), ["POLY-901"])

    def test_the_merge_ends_it(self):
        git(self.root, "checkout", "-q", "main")
        git(self.root, "merge", "-q", "--no-ff", "-m", "Merge pull request #1 from o/feature/poly-901-closing", "feature/poly-901-closing")
        self.assertEqual(loopkey().open_loop_ids(self.data_dir, "POLY"), [])

    def test_a_done_issue_with_no_branch_of_its_own_is_no_loop(self):
        git(self.root, "checkout", "-q", "main")
        git(self.root, "checkout", "-q", "-b", "feature/poly-902-other")
        write_issue(self.data_dir, "POLY-903", "done")
        write_issue(self.data_dir, "POLY-902", "todo")
        git(self.root, "commit", "-q", "-am", "902 not started")
        self.assertEqual(loopkey().open_loop_ids(self.data_dir, "POLY"), ["POLY-901"])


class TheFlushAfterABranchChange(unittest.TestCase):
    def test_what_accrued_is_credited_to_the_branch_that_was_left(self):
        self.assertEqual(otel_receiver.flush_bucket("milestone:POLY-S", "POLY-901"), "POLY-901")
        self.assertEqual(otel_receiver.flush_bucket("POLY-902", "milestone:POLY-S"), "milestone:POLY-S")

    def test_with_no_change_or_no_earlier_flush_it_is_the_branch_now(self):
        self.assertEqual(otel_receiver.flush_bucket("POLY-901", "POLY-901"), "POLY-901")
        self.assertEqual(otel_receiver.flush_bucket("POLY-901", None), "POLY-901")


class TheScorecardOfAMergedIssue(unittest.TestCase):
    def setUp(self):
        self.root = helpers.make_empty_tmp_dir(self)
        git(self.root, "init", "-q", "-b", "main")
        git(self.root, "config", "user.email", "t@example.com")
        git(self.root, "config", "user.name", "t")
        self.data_dir = make_data_dir(self.root)
        git(self.root, "add", "-A")
        self.commit("seed", "2026-12-20T08:00:00+00:00")
        git(self.root, "checkout", "-q", "-b", "feature/poly-901-first")
        for n, hour in enumerate(("10", "11", "12")):
            (self.root / f"f{n}.txt").write_text("x", encoding="utf-8")
            git(self.root, "add", "-A")
            self.commit(f"feat(POLY-901): step {n}", f"2026-12-20T{hour}:00:00+00:00")
        git(self.root, "checkout", "-q", "main")
        self.merge("feature/poly-901-first", "Merge pull request #7 from o/feature/poly-901-first", "2026-12-20T13:00:00+00:00")
        # a later loop whose number starts with the same digits, and later work on main
        git(self.root, "checkout", "-q", "-b", "feature/poly-9011-other")
        (self.root / "g.txt").write_text("x", encoding="utf-8")
        git(self.root, "add", "-A")
        self.commit("feat(POLY-9011): other", "2026-12-21T10:00:00+00:00")
        git(self.root, "checkout", "-q", "main")
        self.merge("feature/poly-9011-other", "Merge pull request #8 from o/feature/poly-9011-other", "2026-12-21T11:00:00+00:00")

    def env(self, when):
        import os
        return dict(os.environ, GIT_AUTHOR_DATE=when, GIT_COMMITTER_DATE=when)

    def commit(self, msg, when):
        subprocess.run(["git", "-C", str(self.root), "commit", "-q", "-m", msg], check=True, env=self.env(when))

    def merge(self, branch, msg, when):
        subprocess.run(["git", "-C", str(self.root), "merge", "-q", "--no-ff", "-m", msg, branch], check=True, env=self.env(when))

    def card(self, issue):
        return loop_stats.scorecard(self.root, self.data_dir, issue, transcripts_dir=self.root / "none")

    def test_its_commits_and_window_come_from_its_merge(self):
        card = self.card("POLY-901")
        self.assertEqual(card["commits"], 3)
        self.assertEqual(card["since"][:16], "2026-12-20T10:00")
        self.assertEqual(card["until"][:16], "2026-12-20T13:00")
        self.assertIn("commits `its merge into main`", loop_stats.format_scorecard(card))

    def test_the_card_says_where_the_window_ends_and_what_that_leaves_out(self):
        text = loop_stats.format_scorecard(self.card("POLY-901"))
        self.assertIn("The window ends at the merge: cost includes the steps after it, step and tool counts do not.", text)
        self.assertNotIn("The window ends at the merge", loop_stats.format_scorecard(self.card("POLY-902")))

    def test_an_until_that_was_asked_for_is_kept(self):
        asked = datetime.datetime(2026, 12, 20, 12, 30, tzinfo=datetime.timezone.utc)
        card = loop_stats.scorecard(self.root, self.data_dir, "POLY-901", until=asked, transcripts_dir=self.root / "none")
        self.assertEqual(card["until"][:16], "2026-12-20T12:30")

    def test_the_newest_merge_of_the_issue_wins(self):
        git(self.root, "checkout", "-q", "-b", "feature/poly-901-again")
        (self.root / "again.txt").write_text("x", encoding="utf-8")
        git(self.root, "add", "-A")
        self.commit("fix(POLY-901): again", "2026-12-23T10:00:00+00:00")
        git(self.root, "checkout", "-q", "main")
        self.merge("feature/poly-901-again", "Merge pull request #9 from o/feature/poly-901-again", "2026-12-23T11:00:00+00:00")
        card = self.card("POLY-901")
        self.assertEqual(card["commits"], 1)
        self.assertEqual(card["until"][:16], "2026-12-23T11:00")

    def test_a_merge_of_main_into_the_branch_is_not_taken_for_the_issues_merge(self):
        # the branch was brought up to date with `main` (its subject names the branch), then merged under a
        # subject that does not: no merge on main's own line names it, so the card reads as before
        seed = git(self.root, "rev-list", "--max-parents=0", "main").strip()
        git(self.root, "checkout", "-q", "-b", "feature/poly-903-behind", seed)
        (self.root / "b.txt").write_text("x", encoding="utf-8")
        git(self.root, "add", "-A")
        self.commit("feat(POLY-903): work", "2026-12-24T10:00:00+00:00")
        self.merge("main", "Merge branch 'main' into feature/poly-903-behind", "2026-12-24T11:00:00+00:00")
        git(self.root, "checkout", "-q", "main")
        self.merge("feature/poly-903-behind", "Land the work", "2026-12-24T12:00:00+00:00")
        self.assertIsNone(loop_stats.merged_range(self.root, "POLY-903"))
        self.assertEqual(self.card("POLY-903")["commits"], 0)

    def test_an_open_loops_card_still_names_its_range(self):
        self.assertIn("commits `main..HEAD`", loop_stats.format_scorecard(self.card("POLY-902")))

    def test_an_issue_with_no_merge_and_another_branch_checked_out_reads_as_before(self):
        card = self.card("POLY-902")
        self.assertEqual(card["commits"], 0)

    def test_a_merged_issue_reopened_on_a_new_branch_is_read_from_that_branch(self):
        git(self.root, "checkout", "-q", "-b", "feature/poly-901-again")
        (self.root / "again.txt").write_text("x", encoding="utf-8")
        git(self.root, "add", "-A")
        self.commit("fix(POLY-901): again", "2026-12-23T10:00:00+00:00")
        card = self.card("POLY-901")
        self.assertEqual(card["commits"], 1)
        self.assertEqual(card["since"][:16], "2026-12-23T10:00")

    def test_on_its_own_unmerged_branch_the_range_is_the_branch(self):
        git(self.root, "checkout", "-q", "-b", "feature/poly-902-live")
        (self.root / "h.txt").write_text("x", encoding="utf-8")
        git(self.root, "add", "-A")
        self.commit("feat(POLY-902): live", "2026-12-22T10:00:00+00:00")
        card = self.card("POLY-902")
        self.assertEqual(card["commits"], 1)
        self.assertEqual(card["since"][:16], "2026-12-22T10:00")


class LoopStatsAsksForAFlushFirst(unittest.TestCase):
    def run_cmd(self, no_flush: bool):
        from cairnlib import estimate
        root = helpers.make_empty_tmp_dir(self)
        data_dir = make_data_dir(root)
        args = argparse.Namespace(id="POLY-901", base="main", since=None, until=None, transcripts_dir=str(root / "none"),
                                  steps=None, json=True, no_flush=no_flush, data_dir=str(data_dir))
        order = []
        with mock.patch.object(estimate, "_flush_receiver_and_wait", side_effect=lambda *a, **k: order.append("flush")), \
             mock.patch.object(estimate, "resolve_data_dir", return_value=data_dir), \
             mock.patch.object(loop_stats, "scorecard", side_effect=lambda *a, **k: order.append("card") or {"per_agent": {}}), \
             mock.patch("builtins.print"):
            estimate.cmd_loop_stats(args)
        return order

    def test_the_receiver_is_flushed_before_the_card_is_read(self):
        self.assertEqual(self.run_cmd(no_flush=False), ["flush", "card"])

    def test_no_flush_skips_it(self):
        self.assertEqual(self.run_cmd(no_flush=True), ["card"])



class LiveReceiver(unittest.TestCase):
    """A running receiver in a fixture repository. `post` sends one export and `wait_for` waits until the token
    file holds that many input tokens: the receiver answers before it has handled an export, so a test waits
    for the effect before it changes the branch."""

    def start(self, with_milestone: bool = False):
        import os
        import socket
        import sys
        import time
        from test_loopkey import SCRIPT_PATH, _transcript

        self.root = root = helpers.make_empty_tmp_dir(self)
        git(root, "init", "-q", "-b", "main")
        git(root, "config", "user.email", "t@example.com")
        git(root, "config", "user.name", "t")
        self.data_dir = data_dir = make_data_dir(root)
        for iid in ("POLY-901", "POLY-902"):
            write_issue(data_dir, iid, "backlog")
        if with_milestone:
            (data_dir / "milestones").mkdir(exist_ok=True)
            (data_dir / "milestones" / "POLY-M9.md").write_text(
                "---\nid: POLY-M9\ntitle: A milestone\nstatus: in-progress\nmajor: null\n---\n\nBody.\n", encoding="utf-8")
        git(root, "add", "-A")
        git(root, "commit", "-q", "-m", "seed")
        transcripts = root / "transcripts"
        transcripts.mkdir()
        _transcript(transcripts / "s-lead.jsonl", "s-lead", None)
        self.out = root / "out" / "token-usage.jsonl"
        self.out.parent.mkdir()
        with socket.socket() as s:  # a port nobody holds, so parallel test files cannot collide
            s.bind(("127.0.0.1", 0))
            self.port = s.getsockname()[1]
        self.proc = subprocess.Popen(
            [sys.executable, str(SCRIPT_PATH), "--port", str(self.port), "--out-file", str(self.out), "--repo-root", str(root),
             "--transcripts-dir", str(transcripts), "--flush-interval", "3600",
             # its own state folder: without --pidfile the pid file and the sessions folder are the main checkout's
             "--pidfile", str(root / "out" / ".receiver.pid")],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        self.addCleanup(self.stop)
        deadline = time.time() + 5
        while True:
            try:
                socket.create_connection(("127.0.0.1", self.port), timeout=0.2).close()
                return
            except OSError:
                if time.time() > deadline:
                    self.fail("the receiver never listened")
                time.sleep(0.05)

    def stop(self):
        self.proc.kill()  # the rows under test are on disk already; a graceful stop would flush again
        self.proc.wait(timeout=5)
        self.proc.stdout.close()
        self.proc.stderr.close()

    def post(self, points):
        import http.client
        from test_loopkey import _payload
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        conn.request("POST", "/v1/metrics", body=json.dumps(_payload(points)), headers={"Content-Type": "application/json"})
        self.assertLess(conn.getresponse().status, 300)

    def rows(self):
        if not self.out.is_file():
            return []
        return [json.loads(l) for l in self.out.read_text(encoding="utf-8").splitlines() if l.strip()]

    def wait_for(self, total, timeout=5.0):
        import time
        deadline = time.time() + timeout
        while time.time() < deadline:
            if sum(r["input"] for r in self.rows()) >= total:
                return True
            time.sleep(0.02)
        return False


class TheLiveReceiverKeepsItsOwnState(LiveReceiver):
    def test_its_pid_file_and_sessions_folder_are_under_its_own_root(self):
        # POLY-317: the module guard tolerates what a live receiver writes itself and, where no receiver runs,
        # new marker files; this reads the test receiver's own folder, so it holds in CI too
        import time
        self.start()
        own = self.root / "out"

        def text(path):
            return path.read_text(encoding="utf-8").strip() if path.is_file() else ""

        # the pid file is written after the port is bound, so a connect does not mean it is there yet
        deadline = time.time() + 5
        while text(own / ".receiver.pid") != str(self.proc.pid) and time.time() < deadline:
            time.sleep(0.05)
        self.assertEqual(text(own / ".receiver.pid"), str(self.proc.pid), "its own pid file")
        self.assertEqual(text(own / ".sessions" / ".transcripts-dir"), str(self.root / "transcripts"), "its own sessions folder")


class TheLiveReceiverAcrossAMerge(LiveReceiver):
    def test_the_loops_tail_is_credited_to_the_loop_not_to_main(self):
        # tokens spent on the loop's branch, the branch merged and `main` checked out, then the next export:
        # the loop is no longer open, so the rows go to the flush issue
        self.start()
        git(self.root, "checkout", "-q", "-b", "feature/poly-901-loop")
        write_issue(self.data_dir, "POLY-901", "done")
        git(self.root, "commit", "-q", "-am", "closing commit")
        self.post({"s-lead": 1000})
        self.assertTrue(self.wait_for(1000))
        git(self.root, "checkout", "-q", "main")
        git(self.root, "merge", "-q", "--no-ff", "-m", "Merge pull request #1 from o/feature/poly-901-loop", "feature/poly-901-loop")
        self.post({"s-lead": 1500})
        self.assertTrue(self.wait_for(2500), "the branch change caused no flush")
        rows = self.rows()
        self.assertEqual({(r["issue"], r["role"]) for r in rows}, {("POLY-901", "team-lead")}, rows)
        self.assertEqual(sum(r["input"] for r in rows), 2500, rows)


class TheLiveReceiverOnMainInsideAMilestone(LiveReceiver):
    def test_what_was_spent_on_main_before_a_branch_goes_to_the_milestone(self):
        import time
        self.start(with_milestone=True)
        self.post({"s-lead": 1000})                     # the first export flushes at once, on main
        self.assertTrue(self.wait_for(1000))
        self.post({"s-lead": 500})                      # still on main: no flush
        time.sleep(0.3)
        git(self.root, "checkout", "-q", "-b", "feature/poly-902-next")   # POLY-902 is backlog: no loop is open
        self.post({"s-lead": 200})                      # the branch changed: what accrued goes to the branch left
        self.assertTrue(self.wait_for(1700), self.rows())
        self.assertEqual({r["issue"] for r in self.rows()}, {"milestone:POLY-M9"}, self.rows())

    def test_staying_on_main_does_not_flush_at_every_export(self):
        self.start(with_milestone=True)
        self.post({"s-lead": 1000})
        self.assertTrue(self.wait_for(1000))
        self.post({"s-lead": 1500})
        self.post({"s-lead": 1700})
        self.assertFalse(self.wait_for(1001, timeout=0.6), self.rows())
        self.assertEqual(len(self.rows()), 1)


if __name__ == "__main__":
    unittest.main()
