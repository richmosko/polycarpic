"""POLY-79 ruling Q5 (79h): the test-run guard's `unittest discover` allow-list.

A `discover` is allowed only when EVERY runner invocation on the line gives
exactly one start dir (`-s X`, `-sX`, `--start-directory X`,
`--start-directory=X`, or the first positional after `discover`), that dir
(leading `./` and trailing `/` stripped) is an entry of the closed list CI runs,
and it has no `..` segment and is not absolute.

Refusals assert exit 2 and the refusal text; every allowed form is a positive.
Tests marked "guard" pass on today's code (which refuses every discover) and
exist to fail if the allow-list is built loosely (first invocation only, `..`,
absolute path, two dirs).
"""
from __future__ import annotations

import importlib.util
import json
import re
import unittest

import helpers  # noqa: F401

from test_test_run_hooks import HOOKS_DIR, REPO_ROOT, _pre_payload, _run_hook

CI_YML = REPO_ROOT / ".github" / "workflows" / "ci.yml"
OPS = "tests/infra/ops"
OPERATOR = "tests/infra/operator"


def guard(command):
    return _run_hook("test_run_guard.py", json.dumps(_pre_payload(command)))


class AllowedStartDirFormsTests(unittest.TestCase):
    def assert_allowed(self, command):
        r = guard(command)
        self.assertEqual(r.returncode, 0, f"{command!r}: {r.stdout}{r.stderr}")

    def test_dash_s_with_a_space(self):
        self.assert_allowed(f"python3 -m unittest discover -s {OPS}")

    def test_dash_s_attached(self):
        self.assert_allowed(f"python3 -m unittest discover -s{OPS}")

    def test_long_option_with_a_space(self):
        self.assert_allowed(f"python3 -m unittest discover --start-directory {OPERATOR}")

    def test_long_option_with_equals(self):
        self.assert_allowed(f"python3 -m unittest discover --start-directory={OPERATOR}")

    def test_first_positional_after_discover(self):
        self.assert_allowed(f"python3 -m unittest discover {OPS}")

    def test_ci_s_and_t_form(self):
        self.assert_allowed(f"python3 -m unittest discover -s {OPS} -t {OPS}")

    def test_leading_dot_slash_and_trailing_slash_are_stripped(self):
        self.assert_allowed(f"python3 -m unittest discover -s ./{OPERATOR}/")

    def test_cwd_prefix_does_not_matter(self):
        self.assert_allowed(f"cd /somewhere && python3 -m unittest discover -s {OPS}")


class RefusedStartDirsTests(unittest.TestCase):
    def assert_refused(self, command, needle=None):
        r = guard(command)
        self.assertEqual(r.returncode, 2, f"{command!r}: {r.stdout}{r.stderr}")
        if needle:
            self.assertIn(needle, r.stderr)

    def test_a_dir_outside_the_closed_list(self):
        self.assert_refused("python3 -m unittest discover -s tests", "--gate")

    def test_a_prefix_of_an_allowed_dir_is_not_the_dir(self):
        self.assert_refused("python3 -m unittest discover -s tests/infra")

    def test_a_sibling_sharing_the_prefix(self):
        self.assert_refused(f"python3 -m unittest discover -s {OPS}-extra")

    def test_a_dotdot_segment(self):
        self.assert_refused(f"python3 -m unittest discover -s {OPS}/../..")
        self.assert_refused(f"python3 -m unittest discover -s ../{OPS}")

    def test_an_absolute_path(self):
        self.assert_refused(f"python3 -m unittest discover -s /abs/{OPS}")
        self.assert_refused(f"python3 -m unittest discover -s {REPO_ROOT}/{OPS}")

    def test_run_tests_py_is_still_refused(self):
        self.assert_refused("python3 run_tests.py", "--gate")

    def test_two_dash_s(self):
        self.assert_refused(f"python3 -m unittest discover -s {OPS} -s tests")
        self.assert_refused(f"python3 -m unittest discover -s tests -s {OPS}")

    def test_a_positional_dir_plus_dash_s(self):
        self.assert_refused(f"python3 -m unittest discover {OPS} -s {OPERATOR}")

    def test_two_allowed_dirs_are_still_two(self):
        self.assert_refused(f"python3 -m unittest discover -s {OPS} --start-directory {OPERATOR}")

    def test_an_allowed_run_chained_with_a_full_suite_run(self):
        self.assert_refused(
            f"python3 -m unittest discover -s {OPS} && cd scripts/cairn && python3 -m unittest discover -s tests",
            "--gate",
        )

    def test_a_full_suite_run_chained_before_an_allowed_one(self):
        self.assert_refused(f"cd scripts/cairn && python3 -m unittest discover -s tests; python3 -m unittest discover -s {OPS}")

    def test_an_allowed_run_chained_with_run_tests_py(self):
        self.assert_refused(f"python3 -m unittest discover -s {OPS} && python3 run_tests.py")

    def test_two_allowed_runs_chained_both_pass(self):
        r = guard(f"python3 -m unittest discover -s {OPS} && python3 -m unittest discover -s {OPERATOR}")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)


class NewlineIsAChainBreakTests(unittest.TestCase):
    """seceng's follow-up 1: `shlex` turns an unquoted newline into whitespace, so a
    multi-line command (an agent's normal tool call) is one segment and a
    narrowed or dotted-target run on line 1 exempts a full-suite run below it."""

    def assert_refused(self, command):
        r = guard(command)
        self.assertEqual(r.returncode, 2, f"{command!r}: {r.stdout}{r.stderr}")
        self.assertIn("--gate", r.stderr)

    def test_a_dotted_target_on_line_one_does_not_exempt_a_full_run_below(self):
        self.assert_refused("python3 -m unittest test_foo\ncd scripts/cairn\npython3 -m unittest discover -s tests")

    def test_a_narrowing_flag_on_line_one_does_not_exempt_a_full_run_below(self):
        self.assert_refused('python3 run_tests.py -p "test_x*.py"\ncd scripts/cairn; python3 -m unittest discover -s tests')

    def test_an_allowed_run_on_line_one_does_not_exempt_a_full_run_below(self):
        self.assert_refused(f"python3 -m unittest discover -s {OPS}\npython3 -m unittest discover -s tests")

    def test_two_allowed_runs_on_two_lines_pass(self):
        r = guard(f"python3 -m unittest discover -s {OPS}\npython3 -m unittest discover -s {OPERATOR}")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_a_narrowed_run_followed_by_a_plain_command_passes(self):
        r = guard('python3 run_tests.py -p "test_x*.py"\ngit status')
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_a_newline_inside_quotes_is_not_a_break(self):
        r = guard(f'python3 -m unittest discover -s {OPS} -k "a\nb"')
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_a_heredoc_body_is_not_a_command(self):
        r = guard(f"python3 -m unittest discover -s {OPS}\ncat <<'EOF'\npython3 -m unittest discover -s tests\nEOF")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)


class CommentsAndContinuationsTests(unittest.TestCase):
    """seceng's review of e39dab6c: a `#` comment is not shell syntax to shlex, so
    an apostrophe in it opens a quote that swallows later newlines; and a
    backslash-newline is a line continuation, not a break."""

    def test_an_apostrophe_in_a_comment_on_line_one_does_not_hide_a_full_run_below(self):
        r = guard("python3 -m unittest test_foo  # don't care\ncd scripts/cairn\npython3 -m unittest discover -s tests")
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("--gate", r.stderr)

    def test_a_double_quote_in_a_comment_does_not_hide_a_full_run_below(self):
        r = guard('python3 run_tests.py -p "test_x*.py"  # the "odd one\npython3 -m unittest discover -s tests')
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)

    def test_a_hash_inside_a_word_is_not_a_comment(self):
        r = guard(f"python3 -m unittest discover -s {OPS} -k a#b\npython3 -m unittest discover -s tests")
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)

    def test_a_backslash_newline_inside_a_sanctioned_discover_passes(self):
        r = guard(f"python3 -m unittest discover \\\n  -s {OPS} \\\n  -t {OPS}")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_a_backslash_newline_does_not_hide_a_second_start_dir(self):
        r = guard(f"python3 -m unittest discover -s {OPS} \\\n  -s tests")
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)

    def test_a_comment_after_a_sanctioned_run_passes(self):
        r = guard(f"python3 -m unittest discover -s {OPS}  # the ops suite\ngit status")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)


class ShortOptionClusterTests(unittest.TestCase):
    """seceng's follow-up 2: argparse reads `-vstests` as `-v -s tests`."""

    def test_a_cluster_naming_a_start_dir_is_a_second_dir_and_is_refused(self):
        r = guard(f"python3 -m unittest discover -s {OPS} -vstests")
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)


class AllowListMatchesCITests(unittest.TestCase):
    """The closed list and ci.yml's `discover -s` lines must be the same set."""

    def ci_dirs(self):
        text = CI_YML.read_text(encoding="utf-8")
        return set(re.findall(r"unittest discover -s (\S+)", text))

    def guard_list(self):
        spec = importlib.util.spec_from_file_location("_test_run_shared_under_test", HOOKS_DIR / "_test_run_shared.py")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        found = [
            v for k, v in vars(mod).items()
            if isinstance(v, (tuple, list, frozenset, set)) and v and OPS in v and all(isinstance(x, str) for x in v)
        ]
        self.assertEqual(len(found), 1, "exactly one closed list of start dirs must hold the allowed entries")
        return set(found[0])

    def test_every_ci_discover_dir_passes_the_guard(self):
        dirs = self.ci_dirs()
        self.assertTrue(dirs, "ci.yml has no `unittest discover -s` line left; update the allow-list ruling")
        for d in sorted(dirs):
            r = guard(f"python3 -m unittest discover -s {d}")
            self.assertEqual(r.returncode, 0, f"CI runs {d} but the guard refuses it: {r.stderr}")

    def test_the_closed_list_equals_the_ci_dirs(self):
        self.assertEqual(self.guard_list(), self.ci_dirs())


if __name__ == "__main__":
    unittest.main()
