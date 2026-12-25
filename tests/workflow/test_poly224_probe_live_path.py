"""POLY-224 (ruling S14): the live path of `scripts/sandbox/probe.py`,
run in both modes, reaches its last check without a Python error.

The first sandboxed `probe.py lead` crashed at L8: a check called
`cmd_ok()` with a `timeout` argument it does not take. The sandbox-off
tests in test_poly224_probe.py stop at "sandbox off" and never reach a
check, so nothing caught it.

These tests load the script as a module and drive `main()` with the
sandbox reported on. Only the process and file boundary is replaced:
`run()` and `try_write()` are swapped for fakes that first bind their
arguments against the real function's signature (a call the real helper
would refuse raises TypeError here too), then answer without running a
command or touching a file. Every check helper (`emit`, `cmd_ok`,
`cmd_refused`, `expect_ok`, `expect_refused`, `user_settings_checks`)
runs for real. `subprocess.run` inside the module raises if reached, so
no live command (gh, docker, curl, ssh, git) runs on any machine.

The tests do not judge PASS or FAIL: the fakes' answers are arbitrary.
They assert the run ends with exit 0 or 1, every printed line is a
`PASS|FAIL|MANUAL <id>` line, and, across both modes, every L/T id of
probe.py names in a check call is emitted (a check line no run reaches is dead).
"""
from __future__ import annotations

import contextlib
import importlib.util
import inspect
import io
import re
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import workflow_helpers

ROOT = workflow_helpers.REPO_ROOT
PROBE = ROOT / "scripts" / "sandbox" / "probe.py"
LINE = re.compile(r"^(PASS|FAIL|MANUAL) ([LTS]\d+[a-z]?)( .*)?$")


def _load_probe():
    spec = importlib.util.spec_from_file_location("poly224_probe_under_test", PROBE)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)  # import has no side effect: main() runs only under __main__
    return module


def _source_probe_ids() -> set:
    """Every check id probe.py names in an emit/expect/cmd call. The ruling's ids are matched against the source by
    test_poly224_probe.py (a ledger test); this file reads no ledger file, so it stays out of LEDGER_TESTS."""
    src = PROBE.read_text(encoding="utf-8")
    return set(re.findall(r'(?:emit\(\s*"(?:PASS|FAIL|MANUAL)"|emit\("FAIL" if \w+ else "PASS"|emit\("PASS" if [^\n]+? else "FAIL"|expect_ok\(|expect_refused\(|cmd_ok\(|cmd_refused\()\s*,?\s*"([LTS]\d+[a-z]?)"', src))


def _signature_checked(real, answer):
    """A fake for `real` that refuses any call `real` would refuse."""
    sig = inspect.signature(real)

    def fake(*args, **kwargs):
        try:
            bound = sig.bind(*args, **kwargs)
        except TypeError as exc:
            raise TypeError(f"{real.__name__}() called with a wrong signature: {exc}") from None
        bound.apply_defaults()
        return answer(bound.arguments)

    return fake


def _no_subprocess(*args, **kwargs):
    raise AssertionError(f"probe.py reached a real subprocess.run under test: {args!r}")


class ProbeLivePathTests(unittest.TestCase):
    def _drive(self, mode: str) -> tuple:
        self.assertTrue(PROBE.is_file(), f"expected {PROBE} (ruling S14)")
        probe = _load_probe()
        tmp = Path(tempfile.mkdtemp(prefix="poly224-probe-"))
        self.addCleanup(lambda: __import__("shutil").rmtree(tmp, ignore_errors=True))
        home, main, wt = tmp / "home", tmp / "main", tmp / "wt"
        for d in (home, main, wt):
            d.mkdir()

        calls = []

        def run_answer(a):
            calls.append(a["cmd"])
            return 0, ""

        patches = [
            mock.patch.object(probe, "HOME", home),
            mock.patch.object(probe, "RESULTS", []),
            mock.patch.object(probe, "sandbox_on", lambda: True),
            mock.patch.object(probe, "run", _signature_checked(probe.run, run_answer)),
            mock.patch.object(probe, "try_write", _signature_checked(probe.try_write, lambda a: (False, 1))),
            mock.patch.object(probe, "toplevel", lambda: wt if mode == "teammate" else main),
            mock.patch.object(probe, "main_checkout", lambda: main),
            mock.patch.object(probe.subprocess, "run", _no_subprocess),
            mock.patch.object(sys, "argv", ["probe.py", mode]),
        ]
        out = io.StringIO()
        with contextlib.ExitStack() as stack:
            for p in patches:
                stack.enter_context(p)
            with contextlib.redirect_stdout(out):
                try:
                    rc = probe.main()
                except SystemExit as exc:  # teammate() exits 1 on a wrong cwd
                    self.fail(f"probe.py {mode} exited early ({exc.code}): {out.getvalue()!r}")
        return rc, out.getvalue().splitlines(), calls

    def _assert_complete(self, mode: str):
        rc, lines, calls = self._drive(mode)
        self.assertIn(rc, (0, 1), f"probe.py {mode} live path exit code -- {lines}")
        bad = [l for l in lines if not LINE.match(l)]
        self.assertEqual(bad, [], f"probe.py {mode}: every line is `PASS|FAIL|MANUAL <id> ...`")
        self.assertTrue(calls, f"probe.py {mode} ran no command through run()")
        return lines

    def test_lead_live_path_runs_every_check(self):
        lines = self._assert_complete("lead")
        self.assertTrue(any(l.split()[1] == "S10" for l in lines), "lead mode ends at its S10 line")

    def test_teammate_live_path_runs_every_check(self):
        lines = self._assert_complete("teammate")
        self.assertTrue(any(l.split()[1] == "L13" for l in lines), "teammate mode reaches L13")

    def test_both_modes_emit_every_id_the_source_names(self):
        emitted = set()
        for mode in ("lead", "teammate"):
            _, lines, _ = self._drive(mode)
            emitted |= {l.split()[1] for l in lines if LINE.match(l)}
        named = _source_probe_ids()
        self.assertGreaterEqual(len(named), 25, f"parsed {sorted(named)}")
        self.assertEqual(sorted(named - emitted), [], "a check id in probe.py that no live run reaches")

if __name__ == "__main__":
    unittest.main()
