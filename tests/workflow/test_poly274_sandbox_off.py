"""POLY-274: no shell sandbox. The tracked settings, the scripts and the instruction texts match that.

- The tracked `.claude/settings.json` has no `sandbox` key.
- `scripts/sandbox/` (probe.py, pnpm_run.py) is gone and nothing under tests/, scripts/ or infra/ci names either script.
- The agent, role and skill texts do not mention a sandbox; WORKFLOW.md does not describe one as on, and no paragraph there
  ties a step for the Principal to it.
"""
from __future__ import annotations

import json
import re
import unittest
from pathlib import Path

import workflow_helpers

ROOT = workflow_helpers.REPO_ROOT
CODE_SUFFIXES = {".py", ".mjs", ".js", ".ts", ".sh", ".json"}
PROBE_RE = re.compile(r"sandbox/probe|pnpm_run|test_poly224_probe|sandbox[\"'],? */? *[\"']probe\.py|with_name\([\"']probe\.py")
# WORKFLOW phrases that are true only while a sandbox confines the shell.
ON_RE = re.compile(
    r"sandbox-block\.json|probe\.py|pnpm_run|allowUnsandboxedCommands|excludedCommands|enableWeakerNetworkIsolation"
    r"|sandbox(?: is)? on\b|sandboxed\b|(?:in|under|outside) the sandbox|(?<!no )(?<!no shell )sandbox (?:confines|closes|denies|refuses|blocks)",
    re.IGNORECASE,
)


def _rel(path: Path) -> str:
    return str(path.relative_to(ROOT))


def _code_files():
    for top in ("tests", "scripts", "infra/ci"):
        for path in sorted((ROOT / top).rglob("*")):
            if path.suffix in CODE_SUFFIXES and path.is_file() and "node_modules" not in path.parts and path != Path(__file__).resolve():
                yield path


def on_paragraphs(text: str) -> list:
    """The paragraphs that describe a sandbox as on, or tie the Principal to one."""
    return [
        p.strip()[:120]
        for p in re.split(r"\n\s*\n", text)
        if ON_RE.search(p) or (re.search(r"sandbox", p, re.IGNORECASE) and "Principal" in p)
    ]


class SettingsTests(unittest.TestCase):
    def test_tracked_settings_have_no_sandbox_key(self):
        settings = json.loads((ROOT / ".claude" / "settings.json").read_text(encoding="utf-8"))
        self.assertIn("hooks", settings, "control: this is the project's settings file")
        self.assertNotIn("sandbox", settings, "POLY-274: the block leaves by the Principal's own commit")


class SandboxScriptsRemovedTests(unittest.TestCase):
    def test_sandbox_scripts_are_gone(self):
        self.assertEqual([n for n in ("probe.py", "pnpm_run.py") if (ROOT / "scripts" / "sandbox" / n).exists()], [])

    def test_no_code_names_a_sandbox_script(self):
        files = list(_code_files())
        self.assertGreater(len(files), 100, "control: the scan reads the tree")
        self.assertEqual([_rel(p) for p in files if PROBE_RE.search(p.read_text(encoding="utf-8", errors="replace"))], [])


class InstructionTextTests(unittest.TestCase):
    def test_agent_role_and_skill_texts_do_not_mention_a_sandbox(self):
        base = ROOT / ".claude"
        files = [*sorted(base.glob("agents/*.md")), *sorted(base.glob("roles/*.md")), *sorted(base.glob("skills/*/SKILL.md"))]
        for kind in ("agents", "roles", "skills"):
            self.assertTrue(any(kind in p.parts for p in files), f"control: no {kind} file found")
        hits = [
            f"{_rel(p)}:{n}"
            for p in files
            for n, line in enumerate(p.read_text(encoding="utf-8").splitlines(), 1)
            if re.search(r"sandbox", line, re.IGNORECASE)
        ]
        self.assertEqual(hits, [])

    def test_workflow_does_not_describe_a_sandbox_as_on(self):
        self.assertEqual(on_paragraphs((ROOT / "process" / "WORKFLOW.md").read_text(encoding="utf-8")), [])

    def test_the_workflow_scan_tells_on_from_off(self):
        for bad in (
            "The sandbox is on only when the settings carry it.",
            "`ssh` is blocked in the sandbox.",
            "A sandboxed shell can run the plan.",
            "Because of the sandbox, the Principal pastes a `!` command.",
        ):
            with self.subTest(bad=bad):
                self.assertEqual(len(on_paragraphs(bad)), 1)
        for good in (
            "No shell sandbox confines a teammate: its shell can write wherever the user can.",
            "The Principal runs `ssh-add`.\n\nThere is no shell sandbox.",
        ):
            with self.subTest(good=good):
                self.assertEqual(on_paragraphs(good), [])


if __name__ == "__main__":
    unittest.main()
