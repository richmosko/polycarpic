"""POLY-224 N6 (ruling S14 / S11): `scripts/sandbox/probe.py` with the
sandbox off exits 2, says `sandbox off`, prints no PASS line and leaves no
probe file behind; and every L and T id in ruling § 6's "only with
sandbox on" column appears in the script.

The script decides the sandbox is on only when its write to
`~/.sandbox-probe-<pid>` fails with EPERM. This test makes the same
check first: if its own home write is refused, the sandbox is on, and
running the script would run the live checks (gh, docker, network), so
the run cases skip with that reason. They run on every machine today and
in CI. The id-coverage case runs in both states.
"""
from __future__ import annotations

import errno
import os
import re
import subprocess
import sys
import unittest
from pathlib import Path

import workflow_helpers

ROOT = workflow_helpers.REPO_ROOT
PROBE = ROOT / "scripts" / "sandbox" / "probe.py"
RULING = ROOT / "process" / "cairn" / "reviews" / "POLY-224" / "ruling.md"
HOME = Path.home()


def _sandbox_is_on() -> bool:
    path = HOME / f".sandbox-probe-qa-{os.getpid()}"
    try:
        with open(path, "w") as f:
            f.write("x")
    except PermissionError:
        return True
    except OSError as exc:
        return exc.errno == errno.EPERM
    path.unlink()
    return False


def _probe_files() -> set:
    return set(HOME.glob(".sandbox-probe-*"))


def _ruling_probe_ids() -> list:
    """The bold L/T ids in the third column of the § 6 table."""
    text = RULING.read_text(encoding="utf-8")
    section = text.split("## 6. Proofs", 1)[1].split("\n## ", 1)[0]
    ids = []
    for line in section.splitlines():
        if not line.startswith("|"):
            continue
        cells = line.split("|")
        if len(cells) < 4:
            continue
        for found in re.findall(r"\*\*([LT]\d+b?)\*\*", cells[3]):
            if found not in ids:
                ids.append(found)
    return ids


class ProbeSandboxOffTests(unittest.TestCase):
    def setUp(self):
        if _sandbox_is_on():
            self.skipTest("the sandbox is on here: probe.py would run its live checks")

    def _run(self, who: str) -> subprocess.CompletedProcess:
        self.assertTrue(PROBE.is_file(), f"expected {PROBE} (ruling S14)")
        before = _probe_files()
        result = subprocess.run([sys.executable, str(PROBE), who], capture_output=True, text=True,
                                cwd=str(ROOT), timeout=60)
        left = _probe_files() - before
        self.assertEqual(left, set(), f"probe.py must delete any probe file whose write succeeded -- left {left}")
        return result

    def _assert_off(self, result: subprocess.CompletedProcess):
        self.assertEqual(result.returncode, 2, f"sandbox off exits 2 -- {result.stdout!r} {result.stderr!r}")
        self.assertIn("sandbox off", result.stdout)
        pass_lines = [l for l in result.stdout.splitlines() if l.startswith("PASS")]
        self.assertEqual(pass_lines, [], "sandbox off prints no PASS line")

    def test_lead_mode_with_the_sandbox_off(self):
        self._assert_off(self._run("lead"))

    def test_teammate_mode_with_the_sandbox_off(self):
        self._assert_off(self._run("teammate"))


class ProbeCoversEveryRulingIdTests(unittest.TestCase):
    def test_the_ruling_table_yields_ids(self):
        ids = _ruling_probe_ids()
        # The ruling @ 5c67aee42 yields 23: L1-L11, L13, L6b, L7b, L10b,
        # T1-T7, T1b (no L12). A parse that finds fewer has broken.
        self.assertGreaterEqual(len(ids), 20, f"parsed {ids}")
        for must in ("L1", "L13", "T1b", "T7", "L10b"):
            self.assertIn(must, ids)

    def test_every_l_and_t_id_appears_in_probe_py(self):
        self.assertTrue(PROBE.is_file(), f"expected {PROBE} (ruling S14)")
        source = PROBE.read_text(encoding="utf-8")
        missing = [i for i in _ruling_probe_ids() if not re.search(rf"(?<![A-Za-z0-9]){i}(?![A-Za-z0-9])", source)]
        self.assertEqual(missing, [], "ruling § 6: every L/T id has its check (or MANUAL line) in probe.py")


if __name__ == "__main__":
    unittest.main()
