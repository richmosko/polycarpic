#!/usr/bin/env python3
"""Plant one fault, run the tests that should see it, put the file back.

    plant_fault.py --file F --find TEXT --replace TEXT --must-match REGEX [--no-baseline] -- <test command>
    plant_fault.py --plants plants.json

Exit 0: every fault was CAUGHT (the tests failed on it, with output that matches --must-match). Exit 1: a fault
SURVIVED (the tests still passed, or failed some other way). Exit 2: nothing was proven (bad arguments, a plant that
does not apply, tests red before the plant, a command that cannot start or runs past --timeout).

--must-match names the failure the guard's removal should cause: a test's name, or the assertion's message. A run that
goes red for another reason (an import error, a crash, a flaky test) is then not a catch. --any-failure takes its place
for a test command whose output cannot tell failures apart; say why in the plants file's name for that row.

A plants file is a JSON list of {"name", "file", "find", "replace", "test": [argv...], "must_match" or "any_failure": true}.

The file is changed in place and restored from the bytes read before the plant, whatever the tests do. It must be
tracked and match HEAD first, so a restore can never lose work.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import signal
import subprocess
import zlib
import sys
from pathlib import Path


class Unproven(Exception):
    """Nothing was planted, or the result says nothing about the tests."""


def repo_root() -> Path:
    r = subprocess.run(["git", "rev-parse", "--show-toplevel"], capture_output=True, text=True)
    if r.returncode != 0:
        raise Unproven("not inside a git repository")
    return Path(r.stdout.strip()).resolve()


def checked_target(root: Path, name: str) -> Path:
    if Path(name).is_symlink():
        raise Unproven(f"{name} is a symbolic link")
    target = Path(name).resolve()
    try:
        rel = target.relative_to(root)
    except ValueError:
        raise Unproven(f"{name} is outside the repository") from None
    if not target.is_file():
        raise Unproven(f"{name} is not a regular file")
    tracked = subprocess.run(["git", "-C", str(root), "ls-files", "--error-unmatch", "--", str(rel)], capture_output=True)
    if tracked.returncode != 0:
        raise Unproven(f"{name} is not tracked by git")
    dirty = subprocess.run(["git", "-C", str(root), "status", "--porcelain", "--", str(rel)], capture_output=True, text=True)
    if dirty.stdout.strip():
        raise Unproven(f"{name} has uncommitted changes; commit or discard them first")
    return target


def run_tests(argv: list[str], timeout: float) -> tuple[int, str]:
    try:
        # No bytecode is written: a .pyc made while the fault is planted could outlive the restore when the plant keeps
        # the file's size and lands in the same second.
        r = subprocess.run(
            argv, capture_output=True, text=True, errors="replace", timeout=timeout,
            env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"},
        )
    except OSError as exc:
        raise Unproven(f"the test command cannot start: {exc}") from None
    except subprocess.TimeoutExpired:
        raise Unproven(f"the test command ran past {timeout:.0f} seconds") from None
    return r.returncode, r.stdout + r.stderr


def plant_one(
    root: Path, file: str, find: str, replace: str, test: list[str], must_match: str | None, any_failure: bool,
    baseline: bool, timeout: float,
) -> bool:
    """True when the tests caught the fault."""
    if not test:
        raise Unproven("no test command given")
    if (must_match is None) == (not any_failure):
        raise Unproven("give the failure to look for with --must-match, or --any-failure, and not both")
    if must_match is not None:
        try:
            wanted = re.compile(must_match)
        except re.error as exc:
            raise Unproven(f"--must-match is not a regular expression: {exc}") from None
    target = checked_target(root, file)
    try:
        original = target.read_bytes()
        stat = target.stat()
        text = original.decode("utf-8")
    except (OSError, UnicodeDecodeError) as exc:
        raise Unproven(f"{file} cannot be read as UTF-8 text: {exc}") from None
    count = text.count(find) if find else 0
    if count != 1:
        raise Unproven(f"the text to replace was found {count} times in {file}; it must be found once")
    planted = text.replace(find, replace)
    if planted == text:
        raise Unproven("the plant changes nothing")
    if baseline:
        code, _ = run_tests(test, timeout)
        if code != 0:
            raise Unproven(f"the tests are red before the plant (exit {code}); a plant proves nothing on a red parent")

    def restore(*_: object) -> None:
        target.write_bytes(original)
        os.utime(target, ns=(stat.st_atime_ns, stat.st_mtime_ns))

    old = {s: signal.signal(s, lambda *_: (restore(), sys.exit(2))) for s in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP)}
    try:
        target.write_bytes(planted.encode("utf-8"))
        # The planted file is dated after the original, by an offset taken from the planted text. Bytecode records its
        # source's time and size, so nothing compiled from one fault can pass for the restored file or for another fault.
        offset = 2 + zlib.crc32(planted.encode("utf-8")) % 1_000_000
        os.utime(target, ns=(stat.st_atime_ns, stat.st_mtime_ns + offset * 1_000_000_000))
        code, output = run_tests(test, timeout)
    finally:
        try:
            restore()
        except OSError as exc:
            raise Unproven(f"{file} could not be put back ({exc}); restore it with: git checkout -- {file}") from None
        finally:
            for s, handler in old.items():
                signal.signal(s, handler)
    if target.read_bytes() != original:
        raise Unproven(f"{file} could not be put back; restore it with: git checkout -- {file}")
    if code == 0:
        return False
    return must_match is None or wanted.search(output) is not None


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--file")
    ap.add_argument("--find")
    ap.add_argument("--replace")
    ap.add_argument("--must-match", help="the failing output must match this regular expression to count as a catch")
    ap.add_argument("--any-failure", action="store_true", help="count any failing run as a catch (in place of --must-match)")
    ap.add_argument("--timeout", type=float, default=1800.0, help="seconds one test run may take (default 1800)")
    ap.add_argument("--no-baseline", action="store_true", help="skip the run that shows the tests green before the plant")
    ap.add_argument("--plants", help="a JSON file listing several plants")
    ap.add_argument("test", nargs=argparse.REMAINDER, help="-- then the test command")
    args = ap.parse_args()
    test = args.test[1:] if args.test[:1] == ["--"] else args.test
    try:
        root = repo_root()
        if args.plants:
            try:
                plants = json.loads(Path(args.plants).read_text())
            except (OSError, ValueError) as exc:
                raise Unproven(f"{args.plants} cannot be read as JSON: {exc}") from None
            if not isinstance(plants, list) or not plants:
                raise Unproven(f"{args.plants} must hold a non-empty list")
            caught = 0
            for p in plants:
                try:
                    ok = plant_one(
                        root, p["file"], p["find"], p["replace"], list(p["test"]), p.get("must_match"),
                        p.get("any_failure") is True, not args.no_baseline, args.timeout,
                    )
                except (KeyError, TypeError) as exc:
                    raise Unproven(f"a plant is missing a field or is not an object: {exc}") from None
                caught += ok
                print(f"{'CAUGHT  ' if ok else 'SURVIVED'}  {p.get('name', p['file'])}")
            print(f"{caught} of {len(plants)} caught")
            return 0 if caught == len(plants) else 1
        if args.file is None or args.find is None or args.replace is None:
            raise Unproven("give --file, --find and --replace, or --plants")
        ok = plant_one(
            root, args.file, args.find, args.replace, test, args.must_match, args.any_failure, not args.no_baseline, args.timeout
        )
        print(f"{'CAUGHT' if ok else 'SURVIVED'}  {args.file}: {args.find!r} -> {args.replace!r}")
        return 0 if ok else 1
    except Unproven as exc:
        print(f"plant_fault: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
