"""POLY-143: a session file that vanishes between the directory listing and the read must never be fatal.

CI run 47196043311 (399dcb42) failed ClosingOpenEnoentIsNotFatalTests.test_closing_open_enoent_is_not_fatal with
`watchdog: fatal FileNotFoundError .../.sessions/s1`, raised at `entry.read_text` in `otel_receiver.live_session_ids` (after
`iterdir`), called from the watchdog tick. A session ends (its file is removed) at any moment, so between `iterdir` listing an
entry and `read_text` opening it the entry can be gone. The same function serves `reap_dead_sessions` (which the tick calls first), the
tick's own emptiness checks and `--status`.

Deterministic, no timing: the vanishing is made by patching `Path.read_text` (or `Path.iterdir`) to raise FileNotFoundError for one
named entry, which is exactly what the filesystem does when the file is removed in that window. Red on the receiver as it stands.
The watchdog tick is not callable alone (it is a closure inside `serve`), and its three sites reach the race only through
`live_session_ids` and `reap_dead_sessions`, so those two are what is pinned; the closing-open test above stays the whole-daemon pin.
"""
from __future__ import annotations

import unittest
from pathlib import Path
from unittest import mock

import helpers  # noqa: F401  (puts scripts/cairn on sys.path)
import otel_receiver


def _sessions(test: unittest.TestCase, entries: dict) -> Path:
    d = helpers.make_empty_tmp_dir(test)
    for name, body in entries.items():
        (d / name).write_text(body, encoding="utf-8")
    return d


_REAL_READ_TEXT = Path.read_text


def _vanishing(name: str):
    """A Path.read_text that raises FileNotFoundError for the entry `name` only, as if it were removed after being listed."""
    def read_text(self, *a, **k):
        if self.name == name:
            raise FileNotFoundError(2, "No such file or directory", str(self))
        return _REAL_READ_TEXT(self, *a, **k)
    return read_text


class LiveSessionIdsVanishTests(unittest.TestCase):
    def test_control_without_a_vanish_every_session_is_returned(self):
        d = _sessions(self, {"a": "11\n", "b": "22\n", "c": "33\n"})
        self.assertEqual(otel_receiver.live_session_ids(d), {"a": 11, "b": 22, "c": 33})

    def test_an_entry_that_vanishes_between_the_listing_and_the_read_is_skipped_and_the_rest_returned(self):
        d = _sessions(self, {"a": "11\n", "b": "22\n", "c": "33\n"})
        with mock.patch.object(Path, "read_text", _vanishing("b")):
            ids = otel_receiver.live_session_ids(d)
        self.assertEqual(ids, {"a": 11, "c": 33}, "the vanished session is simply not there; the others are")

    def test_every_entry_vanishing_gives_an_empty_snapshot_not_an_error(self):
        d = _sessions(self, {"a": "11\n", "b": "22\n"})
        def gone(self, *a, **k):
            raise FileNotFoundError(2, "No such file or directory", str(self))
        with mock.patch.object(Path, "read_text", gone):
            self.assertEqual(otel_receiver.live_session_ids(d), {})

    def test_the_directory_vanishing_between_the_check_and_the_listing_gives_an_empty_snapshot(self):
        d = _sessions(self, {"a": "11\n"})
        def gone(self):
            raise FileNotFoundError(2, "No such file or directory", str(self))
        with mock.patch.object(Path, "iterdir", gone):
            self.assertEqual(otel_receiver.live_session_ids(d), {})

    def test_only_a_missing_file_is_swallowed_a_permission_error_still_raises(self):
        # The fix must not become a blanket except: an unreadable registry is a real fault and must stay loud.
        d = _sessions(self, {"a": "11\n", "b": "22\n"})
        def denied(self, *a, **k):
            if self.name == "b":
                raise PermissionError(13, "Permission denied", str(self))
            return _REAL_READ_TEXT(self, *a, **k)
        with mock.patch.object(Path, "read_text", denied):
            with self.assertRaises(PermissionError):
                otel_receiver.live_session_ids(d)


class ReapDeadSessionsVanishTests(unittest.TestCase):
    def test_a_session_vanishing_during_the_snapshot_does_not_stop_the_reap_of_the_others(self):
        d = _sessions(self, {"a": "11\n", "b": "22\n", "c": "33\n"})
        with mock.patch.object(Path, "read_text", _vanishing("b")):
            removed = otel_receiver.reap_dead_sessions(d, is_alive=lambda pid, sid: sid == "c")
        self.assertEqual(sorted(removed), ["a"], "a is dead and reaped; b vanished; c is alive")
        self.assertFalse((d / "a").exists())
        self.assertTrue((d / "c").exists(), "a live session is untouched")

    def test_a_session_that_ends_between_its_liveness_probe_and_its_removal_is_not_an_error(self):
        d = _sessions(self, {"a": "11\n"})
        def ends_during_probe(pid, sid):
            (d / sid).unlink()  # the session's own end hook removes its file while the probe runs
            return False
        self.assertEqual(otel_receiver.reap_dead_sessions(d, is_alive=ends_during_probe), ["a"])


if __name__ == "__main__":
    unittest.main()
