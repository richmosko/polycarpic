"""A drop-in for `python3 -m unittest ...` that, when GITHUB_ACTIONS is set, also prints one GitHub workflow command per failing or
erroring test (POLY-224, the Principal's word 2026-12-22), so a red Python test is readable in the run's annotations without opening the log:

    ::error file=<path from the repo root>,line=<line in that file>,title=<test id>::<last line of the traceback>

Escaping is GitHub's: data `%` -> %25, CR -> %0D, LF -> %0A; a property (the title) also `:` -> %3A and `,` -> %2C. At most 10 `::error`
lines per run (GitHub's own limit per step): the first 9 per test, the 10th says how many more were not shown. GITHUB_ACTIONS changes the
output only: the test run, its counts and its exit code are the same with it set or not.

Loaded by `sitecustomize.py` in this folder: a step puts the folder on PYTHONPATH (`PYTHONPATH=scripts/cairn/ci_hooks python3 -m unittest discover ...`),
so the command stays plain `python3 -m unittest`. scripts/cairn/run_tests.py does the same for its children and sets POLY_ANNOT_COLLECT=1, which
makes the child print its annotations as `@@annot@@ <json>` lines for the runner to count against one cap across all files, not as `::error` lines.
"""
from __future__ import annotations

import json
import os
import re
import sys
import unittest
from pathlib import Path
from typing import List, Optional, Tuple

CAP = 10
COLLECT_PREFIX = "@@annot@@ "
_FRAME = re.compile(r'File "([^"]+)", line (\d+)')

Annot = Tuple[str, int, str, str]  # file, line, title, message


def _data(s: str) -> str:
    return s.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")


def _prop(s: str) -> str:
    return _data(s).replace(":", "%3A").replace(",", "%2C")


def repo_root() -> Path:
    return Path(os.environ.get("POLY_ANNOT_ROOT") or os.environ.get("GITHUB_WORKSPACE") or os.getcwd()).resolve()


def annotation(test, text: str, root: Optional[Path] = None) -> Annot:
    """(file, line, title, message) of one failed test from its formatted traceback: the last frame inside the repo, the traceback's last line."""
    root = root or repo_root()
    file, line = "", 1
    for path, no in _FRAME.findall(text):
        p = Path(path)
        if "site-packages" in p.parts or p.parts[-2:-1] == ("unittest",):
            continue
        try:
            file, line = p.resolve().relative_to(root).as_posix(), int(no)
        except (ValueError, OSError):
            continue
    last = [l for l in text.splitlines() if l.strip()]
    return (file, line, str(test), last[-1].strip() if last else "")


def render(annots: List[Annot]) -> List[str]:
    """The ::error lines for these annotations, capped at CAP."""
    shown = annots if len(annots) <= CAP else annots[:CAP - 1]
    out = []
    for file, line, title, msg in shown:
        props = f"file={_prop(file)},line={line}," if file else ""
        out.append(f"::error {props}title={_prop(title)}::{_data(msg)}")
    if len(annots) > CAP:
        out.append(f"::error title={_prop('Python tests')}::{len(annots) - (CAP - 1)} more failing tests not shown")
    return out


class _Result(unittest.TextTestResult):
    def __init__(self, *a, **k):
        super().__init__(*a, **k)
        self.annots: List[Annot] = []

    def _note(self, test, err, was_failure: bool):
        text = (self.failures if was_failure else self.errors)[-1][1]
        self.annots.append(annotation(test, text))

    def addFailure(self, test, err):
        super().addFailure(test, err)
        self._note(test, err, True)

    def addError(self, test, err):
        super().addError(test, err)
        self._note(test, err, False)

    def addSubTest(self, test, subtest, err):
        super().addSubTest(test, subtest, err)
        if err is not None:
            self._note(subtest, err, issubclass(err[0], test.failureException))


def install() -> None:
    """Make `unittest.TextTestRunner` (what `python3 -m unittest` and unittest.main use) record and print annotations. Only when GITHUB_ACTIONS is set."""
    if not os.environ.get("GITHUB_ACTIONS"):
        return
    from unittest import runner
    plain_run = runner.TextTestRunner.run

    def run(self, test):
        result = plain_run(self, test)
        annots = getattr(result, "annots", None)
        if annots:
            lines = [COLLECT_PREFIX + json.dumps(a) for a in annots] if os.environ.get("POLY_ANNOT_COLLECT") else render(annots)
            print("\n".join(lines), file=sys.stderr, flush=True)
        return result

    runner.TextTestRunner.resultclass = _Result
    runner.TextTestRunner.run = run
