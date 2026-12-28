"""POLY-6 gate-red (qa-engineer), pinned to the architect's gate-1 ruling
(process/cairn/reviews/POLY-6/ruling.md @ 615b94e). This file lives
under `tests/workflow/` itself, so it is subject to its own guard
(NoWorkflowTestTouchesCairnTests below) -- it must never import `cairn`,
`helpers`, or put `scripts/cairn` on `sys.path`.

Repo invariants only (section (f), items 1, 2, 3, 6, 7). Runner behaviour
(item 4) lives in `scripts/cairn/tests/test_run_tests.py`; the migrate
retirement (item 5) lives in `scripts/cairn/tests/test_migrate_retired.py`
-- both are cairn's own subject matter, not a repo convention.

No `helpers`/`cairn` import, no `sys.path` insert (the whole point this
module and its siblings under `tests/workflow/` exist to make possible --
see (a): "so /spin-off-component can extract scripts/cairn/ with its
suite intact").
"""
from __future__ import annotations

import re
import unittest
from pathlib import Path

# POLY-80 (team-lead's gate-1 correction): the pinned-ruling-file list
# below must be DERIVED from test_ruling_archive_records.py's own
# RULING_BLOBS, not hand-typed a second time -- a sibling tests/workflow/
# import, not scripts/cairn/ or helpers, so NoWorkflowTestTouchesCairnTests
# below (which forbids exactly those two) does not apply to it.
import test_ruling_archive_records

REPO_ROOT = Path(__file__).resolve().parents[2]
CAIRN_TESTS_DIR = REPO_ROOT / "scripts" / "cairn" / "tests"
WORKFLOW_TESTS_DIR = REPO_ROOT / "tests" / "workflow"
CI_WORKFLOW = REPO_ROOT / ".github" / "workflows" / "ci.yml"
WORKFLOW_MD = REPO_ROOT / "process" / "WORKFLOW.md"
# POLY-143 D1: the cairn job's detector (PATTERN, EXCLUDE, PINNED_RULINGS, the git diff, the anchor call, the run= writes) moved out of
# ci.yml's `changes` step into this one script, which the step runs (tests/ci/cairn-token-step.test.ts pins that the step runs exactly it).
CHANGES_SCRIPT = REPO_ROOT / "infra" / "ci" / "cairn-changes.sh"


def changes_detector_text(step_block: str) -> str:
    """The changes step's own text plus the script it runs. Every pin below reads this: a literal is found in the script, and a
    forbidden pattern (a pipe into grep, `|| true`, `gh api`) is refused in the step AND in the script, so no assertion is looser."""
    if not CHANGES_SCRIPT.is_file():
        raise AssertionError(f"{CHANGES_SCRIPT} does not exist: the changes step runs it")
    return step_block + "\n" + CHANGES_SCRIPT.read_text(encoding="utf-8")


class MovedBasenamesTests(unittest.TestCase):
    """(f)1: the five moved basenames exist under tests/workflow/ and not
    under scripts/cairn/tests/ (ruling section (a), the move table)."""

    MOVED_BASENAMES = [
        "test_agent_git_identity.py",
        "test_agent_worktree_protocol_block.py",
        "test_state_releases_bound.py",
        "test_ratified_text_scanners.py",
        "test_message_cap_hook.py",
    ]

    def test_each_moved_file_lives_under_workflow_and_not_under_cairn_tests(self):
        for name in self.MOVED_BASENAMES:
            with self.subTest(name=name):
                self.assertTrue(
                    (WORKFLOW_TESTS_DIR / name).is_file(),
                    f"{name} is missing from tests/workflow/ -- the move (ruling section a) hasn't landed",
                )
                self.assertFalse(
                    (CAIRN_TESTS_DIR / name).exists(),
                    f"{name} must not remain under scripts/cairn/tests/ once moved",
                )


class NoRepoConventionReferenceRemainsInCairnSuiteTests(unittest.TestCase):
    """(f)2: no scripts/cairn/tests/test_*.py line combines a repo-root
    expression with a workflow-doc name -- measured (ruling section a):
    only the five moved files match today."""

    ROOT_EXPRESSIONS = ("REPO_ROOT", "CAIRN_DIR.parent.parent", "TESTS_DIR.parent.parent.parent")
    TARGET_STRINGS = ("STATE.md", "WORKFLOW.md", "CLAUDE.md", "roles", "message_cap.py")

    def test_no_cairn_test_line_combines_a_repo_root_expression_with_a_workflow_doc_name(self):
        offenders = []
        for path in sorted(CAIRN_TESTS_DIR.glob("test_*.py")):
            for lineno, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
                if any(expr in line for expr in self.ROOT_EXPRESSIONS) and \
                        any(target in line for target in self.TARGET_STRINGS):
                    offenders.append(f"{path.name}:{lineno}: {line.strip()}")
        self.assertEqual(
            offenders, [],
            "repo-convention references remain in cairn's own suite (should have moved):\n" + "\n".join(offenders),
        )


class NoWorkflowTestTouchesCairnTests(unittest.TestCase):
    """(f)3: no tests/workflow/*.py imports cairn/helpers or inserts
    scripts/cairn onto sys.path -- this is the property that keeps
    /spin-off-component's extraction of scripts/cairn/ suite-intact."""

    IMPORT_RE = re.compile(r"^\s*(import\s+(cairn|helpers)\b|from\s+(cairn|helpers)\s+import\b)", re.MULTILINE)
    SYS_PATH_CAIRN_RE = re.compile(r"sys\.path\.(insert|append)\([^)]*cairn")

    def test_no_top_level_workflow_test_file_imports_cairn_or_helpers_or_touches_sys_path(self):
        offenders = []
        for path in sorted(WORKFLOW_TESTS_DIR.glob("*.py")):
            text = path.read_text(encoding="utf-8")
            if self.IMPORT_RE.search(text) or self.SYS_PATH_CAIRN_RE.search(text):
                offenders.append(path.name)
        self.assertEqual(offenders, [], f"these tests/workflow/ files couple to cairn's own suite: {offenders!r}")


class CiWorkflowShapeTests(unittest.TestCase):
    """(f)6: `.github/workflows/ci.yml` parses -- a minimal text read
    against the ruling's section (c), no new YAML dependency."""

    RULED_PATHS = (
        "scripts/cairn/",
        ".claude/",
        "process/",
        "tests/workflow/",
        ".github/workflows/",
        ".githooks/",
    )

    def setUp(self):
        if not CI_WORKFLOW.is_file():
            self.fail(f"{CI_WORKFLOW} does not exist yet (ruling section c, devops-engineer's POLY-31)")
        self.text = CI_WORKFLOW.read_text(encoding="utf-8")
        self.lines = self.text.splitlines()

    def test_exactly_one_job_named_cairn(self):
        jobs_idx = next((i for i, l in enumerate(self.lines) if l.strip() == "jobs:"), None)
        self.assertIsNotNone(jobs_idx, "no top-level `jobs:` key found")
        job_ids = [
            m.group(1) for l in self.lines[jobs_idx + 1:]
            for m in [re.match(r"^  ([A-Za-z0-9_-]+):\s*$", l)]
            if m
        ]
        # POLY-96: the app check family sits beside `cairn` in this file; `cairn` stays exactly one job.
        self.assertEqual(job_ids.count("cairn"), 1, f"expected exactly one job `cairn`, got {job_ids!r}")

    def test_no_top_level_on_paths_filter(self):
        on_idx = next((i for i, l in enumerate(self.lines) if l.strip() == "on:" or l.startswith("on:")), None)
        self.assertIsNotNone(on_idx, "no top-level `on:` trigger key found")
        # Scan the `on:` block (until the next zero-indent key) for a `paths:` line.
        block = []
        for l in self.lines[on_idx + 1:]:
            if l and not l[0].isspace():
                break
            block.append(l)
        self.assertFalse(
            any("paths:" in l for l in block),
            "a required check must never trigger with a workflow-level `paths:` filter (ruling section c)",
        )

    def test_a_changes_step_contains_every_ruled_path(self):
        self.assertIn("changes", self.text, "no `changes` step id found")
        detector = changes_detector_text(self._step_block("changes"))
        missing = [p for p in self.RULED_PATHS if p not in detector]
        self.assertEqual(missing, [], f"the changes step is missing these ruled paths: {missing!r}")

    def _step_block(self, step_id: str) -> str:
        """Text from `id: <step_id>` up to (not including) the next step's
        `- name:` marker, or EOF -- good enough for a text-only YAML read
        (no new dependency, per the ruling)."""
        idx = self.text.find(f"id: {step_id}")
        self.assertNotEqual(idx, -1, f"no step with id: {step_id} found")
        rest = self.text[idx:]
        next_step = re.search(r"\n\s*- name:", rest)
        return rest[: next_step.start()] if next_step else rest

    def test_changes_step_never_pipes_echo_into_grep_under_pipefail(self):
        # Architect gate-4 verdict F1 (POLY-32, process/cairn/issues/POLY-6.md
        # @ 0b3a4c5): `echo "$CHANGED" | grep -qE "$PATTERN"` under
        # `set -euo pipefail` -- `grep -q` exits on its first match, closing
        # its end of the pipe; `echo`'s own SIGPIPE write on a >64 KB diff
        # then aborts the step under pipefail, silently landing on
        # `run=false` rather than a red job. Fix: a here-string
        # (`grep -qE "$PATTERN" <<<"$CHANGED"`) has no pipe to break.
        block = changes_detector_text(self._step_block("changes"))
        self.assertNotRegex(
            block, r"echo\b[^\n]*\|\s*grep",
            "the changes step must not pipe `echo ... |` into grep under pipefail (F1)",
        )

    def test_permissions_contents_is_read(self):
        self.assertRegex(
            self.text, r"permissions:\s*\n\s*contents:\s*read",
            "permissions.contents must be read (ruling section c)",
        )

    def test_cairn_test_runs_file_env_is_set(self):
        self.assertIn("CAIRN_TEST_RUNS_FILE", self.text)

    def test_never_pushes_commits_or_uses_pull_request_target(self):
        for forbidden in ("--gate", "git push", "npm ci", "pull_request_target"):
            with self.subTest(forbidden=forbidden):
                self.assertNotIn(forbidden, self.text, f"ci.yml must never contain {forbidden!r}")

    def test_js_exclusion_names_poly_8(self):
        self.assertIn("POLY-8", self.text, "the JS token-chart-logic exclusion must name POLY-8")


class CiExcludePatternTests(unittest.TestCase):
    """POLY-39 (ruling scripts/cairn/docs/estimation.md @ e4c73bf, §0.7):
    the `changes` step gains an `EXCLUDE` regex that filters tracker-data
    paths (`process/cairn/{issues,milestones,majors,archive,reviews}/**`)
    out before `PATTERN` is applied via `grep -vE ... | grep -qE ...`
    semantics (simulated here in Python `re`, never a subprocess -- ci.yml
    itself is the only thing under test). The step never swallows a
    non-zero grep exit status with a bare `|| true`.

    POLY-74 (Principal, 2026-09-28) supersedes POLY-39's "PATTERN stays
    byte-identical" pin: a bare `process/` prefix ran the full suite for
    `process/reviews/**`, `process/DECISIONS.md` and `process/STATE.md`,
    none of which any test reads. `PATTERN`'s `process/` leg is narrowed to
    exactly what `test_ratified_text_scanners.py` (`process/WORKFLOW.md`,
    `process/TRACKER.md`) and `process/cairn/` (config.yml, metrics/ --
    carved down to non-tracker-record files by EXCLUDE) actually read.

    POLY-80 (Principal, 2026-09-28) folds in two more changes, coordinated
    to land after POLY-74 so the two rulings' ci.yml edits don't conflict:
    rulings move from `process/reviews/<ID>/` into the tracker record at
    `process/cairn/reviews/<ID>/`, so EXCLUDE now carves that directory out
    too. POLY-78 removed cairn's last read of `docs/DESIGN/`, so that
    leaves PATTERN as well.

    Team-lead's gate-1 correction (2026-09-28): EXCLUDE runs BEFORE
    PATTERN (`grep -vE "$EXCLUDE" | grep -qE "$PATTERN"`), so a file
    stripped by EXCLUDE never reaches PATTERN at all -- putting the five
    `test_ruling_archive_records.py`-pinned `ruling.md` paths back into
    PATTERN (as POLY-74 originally had them) would be dead code once
    EXCLUDE also covers `reviews/`. A change to one of those five files'
    content, undetected, would go red on some LATER unrelated PR's full
    run instead of the PR that broke it. `PINNED_RULINGS` is therefore a
    THIRD variable, checked against the un-filtered `$CHANGED` (never
    `$RELEVANT`), ORed into both the anchor-skip decision and the main
    run decision -- see `PinnedRulingFilesSurviveExcludeTests` below for
    the carve-out's own coverage."""

    PATTERN_LITERAL = (
        r'^(scripts/cairn/|\.claude/|process/WORKFLOW\.md$|process/TRACKER\.md$'
        r'|process/cairn/|tests/workflow/|\.github/workflows/|\.githooks/)'
    )

    def setUp(self):
        if not CI_WORKFLOW.is_file():
            self.fail(f"{CI_WORKFLOW} does not exist yet")
        self.text = CI_WORKFLOW.read_text(encoding="utf-8")
        self.block = changes_detector_text(self._step_block("changes"))

    def _step_block(self, step_id: str) -> str:
        idx = self.text.find(f"id: {step_id}")
        self.assertNotEqual(idx, -1, f"no step with id: {step_id} found")
        rest = self.text[idx:]
        next_step = re.search(r"\n\s*- name:", rest)
        return rest[: next_step.start()] if next_step else rest

    def _exclude_and_pattern(self):
        m_exclude = re.search(r"EXCLUDE='([^']*)'", self.block)
        m_pattern = re.search(r"PATTERN='([^']*)'", self.block)
        self.assertIsNotNone(
            m_exclude,
            "the changes step has no EXCLUDE='...' literal yet (ruling section 0.7)",
        )
        self.assertIsNotNone(m_pattern, "the changes step has no PATTERN='...' literal")
        return re.compile(m_exclude.group(1)), re.compile(m_pattern.group(1))

    def _pinned_rulings(self):
        m = re.search(r"PINNED_RULINGS='([^']*)'", self.block)
        self.assertIsNotNone(m, "the changes step has no PINNED_RULINGS='...' literal")
        return re.compile(m.group(1))

    def _run(self, changed_paths: list) -> bool:
        """Mirrors the full shell decision: PATTERN_HIT (EXCLUDE-filtered
        survivors against PATTERN) OR PINNED_HIT (PINNED_RULINGS against
        the UN-filtered changed set)."""
        exclude_re, pattern_re = self._exclude_and_pattern()
        pinned_re = self._pinned_rulings()
        relevant = [p for p in changed_paths if not exclude_re.search(p)]
        pattern_hit = any(pattern_re.search(p) for p in relevant)
        pinned_hit = any(pinned_re.search(p) for p in changed_paths)
        return pattern_hit or pinned_hit

    def test_tracker_only_paths_give_run_false(self):
        for p in [
            "process/cairn/issues/POLY-1.md",
            "process/cairn/milestones/POLY-A.md",
            "process/cairn/majors/POLY-V1.md",
            "process/cairn/archive/POLY-0.md",
            "process/cairn/reviews/POLY-57/ruling.md",  # excluded, not pinned
        ]:
            with self.subTest(path=p):
                self.assertFalse(self._run([p]), f"{p} alone must not trigger the cairn job")

    def test_still_relevant_paths_give_run_true(self):
        pinned_paths = [
            f"process/cairn/reviews/{issue_id}/ruling.md"
            for issue_id in sorted(test_ruling_archive_records.RULING_BLOBS)
        ]
        for p in ["process/WORKFLOW.md", "process/TRACKER.md", "process/cairn/config.yml", "scripts/cairn/cairn.py"] + pinned_paths:
            with self.subTest(path=p):
                self.assertTrue(self._run([p]), f"{p} must still trigger the cairn job")

    def test_no_longer_relevant_paths_give_run_false(self):
        # POLY-74: no test reads any of these -- a bare `process/` prefix
        # used to run the full suite for all three. POLY-80: an unpinned
        # ruling (POLY-57, covered above) or a made-up one are tracker
        # records now (process/cairn/reviews/), and docs/DESIGN/ left
        # PATTERN once POLY-78 removed cairn's last read of it.
        for p in [
            "process/STATE.md", "process/DECISIONS.md",
            "process/cairn/reviews/POLY-C/notes.md",
            "docs/DESIGN/tokens.css", "docs/DESIGN/variants.css",
        ]:
            with self.subTest(path=p):
                self.assertFalse(self._run([p]), f"{p} must no longer trigger the cairn job")

    def test_tracker_and_code_mixed_gives_run_true(self):
        self.assertTrue(self._run(["process/cairn/issues/POLY-1.md", "scripts/cairn/cairn.py"]))

    def test_unrelated_doc_path_gives_run_false(self):
        self.assertFalse(self._run(["docs/PRD/index.html"]))

    def test_pattern_literal_matches_the_poly_80_shape(self):
        _, pattern_re = self._exclude_and_pattern()
        self.assertEqual(pattern_re.pattern, self.PATTERN_LITERAL)

    def test_changes_step_never_swallows_grep_exit_status_with_bare_or_true(self):
        self.assertNotRegex(
            self.block, r"\|\|\s*true",
            "the changes step must not swallow a non-zero grep exit status with "
            "`|| true` (ruling section 0.7 fail-closed exclusion)",
        )


class PinnedRulingFilesSurviveExcludeTests(unittest.TestCase):
    """Team-lead's gate-1 correction (2026-09-28): EXCLUDE strips
    `process/cairn/reviews/` before PATTERN is ever checked, so a change
    to a ruling.md `test_ruling_archive_records.py` pins by git blob sha
    would silently stop triggering the cairn job -- the red would land on
    some later, unrelated PR instead of the one that broke the pin. This
    is the dedicated failure-mode guard: it fails loudly, by name, if a
    pinned ruling file is ever excluded rather than folding that case
    into CiExcludePatternTests' general lists above.

    PINNED_IDS is DERIVED from test_ruling_archive_records.RULING_BLOBS's
    own keys (team-lead's gate-1 correction: not hand-typed a second time
    -- a hand copy is exactly how ci.yml's own PINNED_RULINGS regex could
    drift from RULING_BLOBS undetected). Add a ruling to RULING_BLOBS and
    this class's tests automatically cover it; no second edit needed
    here, only in ci.yml's own PINNED_RULINGS literal (which this class's
    tests below fail loudly against if it isn't kept in sync)."""

    PINNED_IDS = tuple(sorted(test_ruling_archive_records.RULING_BLOBS))

    def setUp(self):
        if not CI_WORKFLOW.is_file():
            self.fail(f"{CI_WORKFLOW} does not exist yet")
        self.text = CI_WORKFLOW.read_text(encoding="utf-8")
        self.block = changes_detector_text(self._step_block("changes"))

    def _step_block(self, step_id: str) -> str:
        idx = self.text.find(f"id: {step_id}")
        self.assertNotEqual(idx, -1, f"no step with id: {step_id} found")
        rest = self.text[idx:]
        next_step = re.search(r"\n\s*- name:", rest)
        return rest[: next_step.start()] if next_step else rest

    def _regexes(self):
        m_exclude = re.search(r"EXCLUDE='([^']*)'", self.block)
        m_pinned = re.search(r"PINNED_RULINGS='([^']*)'", self.block)
        self.assertIsNotNone(m_exclude, "the changes step has no EXCLUDE='...' literal")
        self.assertIsNotNone(m_pinned, "the changes step has no PINNED_RULINGS='...' literal")
        return re.compile(m_exclude.group(1)), re.compile(m_pinned.group(1))

    def test_every_ruling_blobs_path_is_a_trigger(self):
        # The end-to-end claim, not just "PINNED_RULINGS matches the
        # path": runs the FULL PATTERN_HIT-or-PINNED_HIT decision (same
        # shape as CiExcludePatternTests._run) for every path
        # RULING_BLOBS names, straight off the live dict -- not PINNED_IDS,
        # so this test alone would still catch a RULING_BLOBS entry this
        # class's own derivation somehow missed.
        m_pattern = re.search(r"PATTERN='([^']*)'", self.block)
        self.assertIsNotNone(m_pattern, "the changes step has no PATTERN='...' literal")
        pattern_re = re.compile(m_pattern.group(1))
        exclude_re, pinned_re = self._regexes()
        for issue_id in test_ruling_archive_records.RULING_BLOBS:
            path = f"process/cairn/reviews/{issue_id}/ruling.md"
            with self.subTest(path=path):
                relevant = exclude_re.search(path) is None
                pattern_hit = relevant and pattern_re.search(path) is not None
                pinned_hit = pinned_re.search(path) is not None
                self.assertTrue(
                    pattern_hit or pinned_hit,
                    f"{path} (from RULING_BLOBS) does not trigger the cairn job",
                )

    def test_every_pinned_ruling_file_would_otherwise_be_excluded(self):
        # Sanity/control: proves this guard exercises a REAL carve-out,
        # not a vacuous one -- if EXCLUDE stopped matching reviews/ paths
        # at all, PINNED_RULINGS would have nothing left to carve out of.
        exclude_re, _ = self._regexes()
        for issue_id in self.PINNED_IDS:
            path = f"process/cairn/reviews/{issue_id}/ruling.md"
            with self.subTest(path=path):
                self.assertIsNotNone(
                    exclude_re.search(path),
                    f"{path} is not matched by EXCLUDE -- the carve-out this guard checks "
                    f"isn't needed for this path (or EXCLUDE regressed)",
                )

    def test_every_pinned_ruling_file_matches_pinned_rulings(self):
        _, pinned_re = self._regexes()
        for issue_id in self.PINNED_IDS:
            path = f"process/cairn/reviews/{issue_id}/ruling.md"
            with self.subTest(path=path):
                self.assertIsNotNone(
                    pinned_re.search(path),
                    f"{path} is excluded from CI's change filter and NOT carved back out by "
                    f"PINNED_RULINGS -- a change to this blob-pinned file would go undetected "
                    f"by the PR that made it",
                )

    def test_an_unpinned_ruling_file_does_not_match_pinned_rulings(self):
        # Negative control: the extractor mechanism itself must be able to
        # fail -- PINNED_RULINGS must not be a blanket `reviews/.*` that
        # would silently re-widen EXCLUDE back to "nothing is ever excluded".
        _, pinned_re = self._regexes()
        self.assertIsNone(pinned_re.search("process/cairn/reviews/POLY-57/ruling.md"))
        self.assertIsNone(pinned_re.search("process/cairn/reviews/POLY-C/notes.md"))


class CiAnchoredSkipTests(unittest.TestCase):
    """POLY-39 addendum 1 (scripts/cairn/docs/estimation.md @ 1f99d10,
    §0.8): the `changes` step gains an anchor-lookup extension -- skip
    (run=false) when every line of the diff against the newest successful
    PR run on this branch matches EXCLUDE, falling through to §0.7 when no
    sound anchor exists. Text-only shape checks, per the addendum's own
    "qa shape test" bullet -- no subprocess, no `gh` call."""

    def setUp(self):
        if not CI_WORKFLOW.is_file():
            self.fail(f"{CI_WORKFLOW} does not exist yet")
        self.text = CI_WORKFLOW.read_text(encoding="utf-8")
        self.block = changes_detector_text(self._step_block("changes"))

    def _step_block(self, step_id: str) -> str:
        idx = self.text.find(f"id: {step_id}")
        self.assertNotEqual(idx, -1, f"no step with id: {step_id} found")
        rest = self.text[idx:]
        next_step = re.search(r"\n\s*- name:", rest)
        return rest[: next_step.start()] if next_step else rest

    # POLY-141 C18/C19: the lookup, ancestry and ANCHOR_DIFF/PINNED_RULINGS decision moved out of this shell
    # block into infra/ci/anchor.mjs. The pins that checked their shape (event=pull_request, status=success,
    # the two ancestry checks, PINNED_RULINGS consulted against ANCHOR_DIFF) now live, as behaviour, in
    # tests/ci/anchor.test.ts; this class keeps only what is still shell text.

    def test_anchor_comes_from_anchor_mjs_not_shell(self):
        self.assertIn("infra/ci/anchor.mjs", self.block, "the changes step must call the one anchor implementation")
        self.assertNotIn("gh api", self.block, "the lookup lives in anchor.mjs, not in the shell")

    def test_workflow_grants_actions_read(self):
        self.assertIn(
            "actions: read", self.text,
            "permissions must add actions: read for the anchor lookup (addendum 1)",
        )

    def test_no_ancestry_check_in_shell(self):
        # POLY-141 C19: the anchor's two ancestry checks live in infra/ci/anchor.mjs only; the ci.yml step itself holds none.
        # POLY-143 D1: the script the step runs holds exactly one, a different check: a dispatch's `base` must be an ancestor of HEAD.
        step = self._step_block("changes")
        self.assertEqual(step.count("merge-base --is-ancestor"), 0, "POLY-141 C19: no ancestry check in the ci.yml step")
        script = CHANGES_SCRIPT.read_text(encoding="utf-8")
        self.assertEqual(
            re.findall(r"merge-base --is-ancestor\s+(\S+\s+\S+?);?\s", script), ['"$BASE" HEAD'],
            "POLY-141 C19: the script holds only the BASE-is-an-ancestor-of-HEAD check; the anchor's two live in anchor.mjs",
        )

    def test_run_false_write_appears_exactly_once(self):
        self.assertEqual(
            len(re.findall(r'\bemit\s+false\b|echo\s+"run=false"', self.block)), 1,
            "POLY-141 C18: the anchor skip no longer writes run=false; only the §0.7 no-match case does (POLY-143 D1: the script writes it through emit)",
        )

    def test_every_git_diff_passes_no_renames(self):
        diffs = [l for l in self.block.splitlines() if re.search(r"\bgit diff\b", l) and not l.lstrip().startswith("#")]
        self.assertTrue(diffs, "the changes step has a git diff")
        for l in diffs:
            with self.subTest(line=l.strip()):
                self.assertRegex(l, r"--no-renames\s+-z", "POLY-141 C16/S1: no renames, and NUL-separated so a name is never quoted or split")

    def test_step_still_has_no_bare_or_true(self):
        self.assertNotRegex(
            self.block, r"\|\|\s*true",
            "the anchor path may only ever add a false -- never a swallowed exit status",
        )



class LedgerReaderGuardTests(unittest.TestCase):
    """POLY-141 C17(b) (ruling addendum 2, item 8): a test whose result depends on real ledger content must be in
    LEDGER_TESTS (read from infra/ci/anchor.mjs), because the cairn job's `run=ledger` leg runs only those. Any file
    under tests/workflow or scripts/cairn/tests whose source (comments stripped) names a real-root constant together
    with STATE.md, DECISIONS.md, a quoted tracker directory name, `git grep` or `ls-files` must be in LEDGER_TESTS or
    in PASS_THROUGH, or this test is red. The first eleven entries are the architect's; the last six are flagged by the
    same rule and were not among the audit's readers (ledger-audit.md @ f4c43c0: no open of a real ledger file, so
    fixture-only), added by qa-141 and reported to the lead."""

    ANCHOR = REPO_ROOT / "infra" / "ci" / "anchor.mjs"
    ROOT_CONST = re.compile(r"\bREPO_ROOT\b|CAIRN_DIR\.parent\.parent")
    LEDGER_NAME = re.compile(
        r"STATE\.md|DECISIONS\.md|[\"'](?:issues|milestones|majors|archive|reviews)[\"']|git grep|ls-files"
    )
    PASS_THROUGH = {
        # architect, addendum 2 items 3 and 4
        "test_backfill_tokens.py": "reads milestones only via cairn.milestone_windows; assertions are on feature-branch fixtures",
        "test_agent_setting_role.py": "same milestone read through backfill_tokens.py; fixture assertions",
        "test_milestone_overhead.py": "lists issues/ only; assertions on fixture records",
        "test_run_tests.py": "lists issues/ only; assertions on fixture records",
        "test_test_run_hooks.py": "lists issues/ only; assertions on fixture records",
        "test_receiver_flush_drop.py": "lists issues/ only; assertions on fixture records",
        "test_otel_receiver.py": "lists issues/ only; assertions on fixture records",
        "test_otel_receiver_engine_staleness.py": "lists issues/ only; assertions on fixture records",
        "test_otel_receiver_self_stop.py": "lists issues/ only; assertions on fixture records",
        "test_otel_receiver_watchdog_attribution.py": "lists issues/ only; assertions on fixture records",
        "test_otel_receiver_windows_root.py": "lists issues/ only; assertions on fixture records",
        # qa-141: flagged by the rule, no real-ledger read in the audit
        "test_archived_milestone_paths.py": "builds its own archive tree under a temp dir",
        "test_comment_guard.py": "tracker names appear in fixture repos only",
        "test_dashboard.py": "fixture tracker; the audit saw no real-ledger open",
        "test_loop_stats.py": "fixture records only",
        "test_skill_id_literals.py": "scans skill text, names tracker directories as literals",
        "test_tokens_endpoint.py": "fixture tracker; the audit saw no real-ledger open",
        # qa-79 (POLY-79c): the repo root is used only to locate .githooks/pre-push; issue files are written in fixture repos
        "test_hook_pre_push.py": "repo root names the real pre-push shim only; issues/ is a fixture repo's",
        # POLY-236: `git ls-files` lists the instruction files (.claude, WORKFLOW, CLAUDE.md); no ledger or tracker read
        "test_poly236_report_rule_text.py": "scans agent, role and workflow instruction text only",
        # POLY-277: ledger paths appear as strings handed to risk.py to classify; no ledger file is opened
        "test_poly277_risk.py": "tracker and STATE paths are classifier inputs only; git reads are in fixture repos",
        # POLY-296: the repo root locates merge_gate.py and two SKILL.md files; STATE, issue and review files are written in fixture repos
        "test_poly296_merge_gate.py": "STATE.md, issue and review paths exist in fixture repos only; no real ledger file is opened",
    }

    def _ledger_tests(self):
        self.assertTrue(self.ANCHOR.is_file(), "infra/ci/anchor.mjs does not exist yet (POLY-141 C17b reads LEDGER_TESTS from it)")
        m = re.search(r"LEDGER_TESTS\s*=\s*\[([^\]]*)\]", self.ANCHOR.read_text(encoding="utf-8"))
        self.assertIsNotNone(m, "anchor.mjs has no LEDGER_TESTS = [...] literal")
        return set(re.findall(r"['\"]([^'\"]+\.py)['\"]", m.group(1)))

    def _flagged(self):
        flagged = set()
        for d in (WORKFLOW_TESTS_DIR, CAIRN_TESTS_DIR):
            for path in sorted(d.glob("test_*.py")):
                if path.name == Path(__file__).name:
                    continue
                code = "\n".join(l for l in path.read_text(encoding="utf-8").splitlines() if not l.lstrip().startswith("#"))
                if self.ROOT_CONST.search(code) and self.LEDGER_NAME.search(code):
                    flagged.add(path.name)
        return flagged

    def test_ledger_tests_is_exactly_the_ruled_files(self):
        # POLY-231 (lead's decision, POLY-231.md @ 8bb410bb6) added test_milestone_order.py.
        # POLY-224 (lead's decision, 2026-12-20): the file that reads a POLY-224 review file.
        self.assertEqual(
            self._ledger_tests(),
            {"test_state_releases_bound.py", "test_ruling_archive_records.py", "test_check_budgets.py", "test_dashboard_roster.py",
             "test_milestone_order.py", "test_poly224_worktree_identity_hook.py"},
        )

    def test_all_ledger_tests_are_flagged_by_the_rule(self):
        # sanity: the heuristic can see the files it exists to protect
        self.assertTrue(self._ledger_tests() <= self._flagged(), f"not flagged: {sorted(self._ledger_tests() - self._flagged())}")

    def test_every_flagged_file_is_in_ledger_tests_or_pass_through(self):
        unaccounted = sorted(self._flagged() - self._ledger_tests() - set(self.PASS_THROUGH))
        self.assertEqual(
            unaccounted, [],
            f"these tests name a real-root constant with a ledger name; add each to anchor.mjs LEDGER_TESTS or to PASS_THROUGH "
            f"with a reason: {unaccounted!r}",
        )

    def test_pass_through_names_only_existing_files_outside_ledger_tests(self):
        existing = {p.name for d in (WORKFLOW_TESTS_DIR, CAIRN_TESTS_DIR) for p in d.glob("test_*.py")}
        self.assertEqual(sorted(set(self.PASS_THROUGH) - existing), [], "PASS_THROUGH lists a file that does not exist")
        self.assertEqual(sorted(set(self.PASS_THROUGH) & self._ledger_tests()), [], "a file is in both LEDGER_TESTS and PASS_THROUGH")


class WorkflowMdSpinOffCleanSentenceTests(unittest.TestCase):
    """(f)7: WORKFLOW.md contains the (e) sentence's first bold clause."""

    def test_workflow_md_states_cairns_test_boundary_is_spin_off_clean(self):
        self.assertTrue(WORKFLOW_MD.is_file())
        text = WORKFLOW_MD.read_text(encoding="utf-8")
        self.assertIn(
            "**cairn's test boundary is spin-off-clean.**", text,
            "WORKFLOW.md is missing the ruled (e) bold clause under Shared / reusable components",
        )


if __name__ == "__main__":
    unittest.main()
