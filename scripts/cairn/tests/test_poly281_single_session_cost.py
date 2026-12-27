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


if __name__ == "__main__":
    unittest.main()


class TheLiveReceiverAcrossAMerge(unittest.TestCase):
    """The wiring, not the rule: a running receiver, tokens spent on the loop's branch, the branch merged and
    `main` checked out, then the next export. The loop is no longer open, so the rows go to the flush issue."""

    def test_the_loops_tail_is_credited_to_the_loop_not_to_main(self):
        import http.client
        import os
        import socket
        import sys
        import time
        from test_loopkey import SCRIPT_PATH, _payload, _transcript

        root = helpers.make_empty_tmp_dir(self)
        git(root, "init", "-q", "-b", "main")
        git(root, "config", "user.email", "t@example.com")
        git(root, "config", "user.name", "t")
        data_dir = make_data_dir(root)
        for iid in ("POLY-901", "POLY-902"):
            write_issue(data_dir, iid, "backlog")
        git(root, "add", "-A")
        git(root, "commit", "-q", "-m", "seed")
        git(root, "checkout", "-q", "-b", "feature/poly-901-loop")
        write_issue(data_dir, "POLY-901", "done")
        git(root, "commit", "-q", "-am", "closing commit")
        transcripts = root / "transcripts"
        transcripts.mkdir()
        _transcript(transcripts / "s-lead.jsonl", "s-lead", None)
        out = root / "out" / "token-usage.jsonl"
        out.parent.mkdir()
        port = 47000 + (os.getpid() % 1000)
        proc = subprocess.Popen(
            [sys.executable, str(SCRIPT_PATH), "--port", str(port), "--out-file", str(out), "--repo-root", str(root),
             "--transcripts-dir", str(transcripts), "--flush-interval", "3600"],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)

        def post(points):
            conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
            conn.request("POST", "/v1/metrics", body=json.dumps(_payload(points)), headers={"Content-Type": "application/json"})
            self.assertLess(conn.getresponse().status, 300)

        def wait_for(total):
            deadline = time.time() + 5
            while time.time() < deadline:
                if out.is_file() and sum(json.loads(l)["input"] for l in out.read_text(encoding="utf-8").splitlines() if l.strip()) >= total:
                    return
                time.sleep(0.02)

        try:
            deadline = time.time() + 5
            while True:
                try:
                    socket.create_connection(("127.0.0.1", port), timeout=0.2).close()
                    break
                except OSError:
                    if time.time() > deadline:
                        self.fail(f"the receiver never listened: {proc.stderr.read() if proc.poll() is not None else ''}")
                    time.sleep(0.05)
            post({"s-lead": 1000})          # first export: on the loop's branch
            # the receiver answers before it has handled the export, so wait for the first flush to land:
            # the branch must not change under an export that is still being read
            wait_for(1000)
            git(root, "checkout", "-q", "main")
            git(root, "merge", "-q", "--no-ff", "-m", "Merge pull request #1 from o/feature/poly-901-loop", "feature/poly-901-loop")
            post({"s-lead": 1500})          # next export: the branch changed, so this one flushes
            wait_for(2500)
        finally:
            proc.kill()  # the rows under test are on disk already; a graceful stop would flush again
            proc.wait(timeout=5)
            proc.stdout.close()
            proc.stderr.close()
        self.assertTrue(out.is_file(), "the branch change caused no flush")
        rows = [json.loads(l) for l in out.read_text(encoding="utf-8").splitlines() if l.strip()]
        self.assertEqual({(r["issue"], r["role"]) for r in rows}, {("POLY-901", "team-lead")}, rows)
        self.assertEqual(sum(r["input"] for r in rows), 2500, rows)
