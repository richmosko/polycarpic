# The SessionStart line that sets extensions.worktreeConfig. Per-worktree git config is read only while it is set,
# and the metrics folder is a linked worktree. Kept from test_agent_git_identity.py (POLY-283).
from __future__ import annotations

import json
import re
import unittest

import workflow_helpers

SETTINGS_PATH = workflow_helpers.REPO_ROOT / ".claude" / "settings.json"

# Same idempotent shape as the existing hooksPath line:
#   [ -d .githooks ] && git config core.hooksPath .githooks 2>/dev/null; exit 0
# i.e. a `git config <key> <value>` invocation naming this exact key/value,
# guarded so re-running it is a no-op.
WORKTREE_CONFIG_KEY = "extensions.worktreeConfig"
WORKTREE_CONFIG_VALUE = "true"


class SessionStartSetsExtensionsWorktreeConfigTests(unittest.TestCase):
    """AC1: `extensions.worktreeConfig=true` is set idempotently by the
    SessionStart hook, same pattern as `core.hooksPath`."""

    def _session_start_hook_commands(self) -> list:
        self.assertTrue(SETTINGS_PATH.is_file(), f"expected {SETTINGS_PATH} to exist")
        data = json.loads(SETTINGS_PATH.read_text(encoding="utf-8"))
        hooks = data.get("hooks", {}).get("SessionStart", [])
        commands = []
        for entry in hooks:
            for hook in entry.get("hooks", []):
                cmd = hook.get("command", "")
                if cmd:
                    commands.append(cmd)
        return commands

    def test_a_session_start_hook_command_sets_extensions_worktree_config_true(self):
        commands = self._session_start_hook_commands()
        self.assertTrue(commands, "expected at least one SessionStart hook command")
        matches = [
            cmd for cmd in commands
            if re.search(
                r"git\s+config\s+" + re.escape(WORKTREE_CONFIG_KEY) + r"\s+" + re.escape(WORKTREE_CONFIG_VALUE),
                cmd,
            )
        ]
        self.assertTrue(
            matches,
            f"expected a SessionStart hook command running "
            f"`git config {WORKTREE_CONFIG_KEY} {WORKTREE_CONFIG_VALUE}` -- got commands: {commands!r}",
        )

    def test_the_extensions_worktree_config_command_is_idempotent_like_hookspath(self):
        # The existing hooksPath line's idempotent shape: guarded by a
        # directory/file existence check, stderr-suppressed, and always
        # exits 0 so a re-run (or a repo lacking the guarded prerequisite)
        # never fails the hook. The new line must follow the same shape:
        # a `2>/dev/null`-suppressed `git config` call ending `exit 0`
        # (directly or via the same `; exit 0` trailer convention already
        # used by every other command in this hooks array).
        commands = self._session_start_hook_commands()
        candidates = [
            cmd for cmd in commands
            if WORKTREE_CONFIG_KEY in cmd and WORKTREE_CONFIG_VALUE in cmd
        ]
        self.assertTrue(
            candidates,
            f"expected a SessionStart hook command mentioning {WORKTREE_CONFIG_KEY}={WORKTREE_CONFIG_VALUE} "
            f"-- got commands: {commands!r}",
        )
        idempotent = [
            cmd for cmd in candidates
            if "2>/dev/null" in cmd and re.search(r"exit\s+0\s*;?\s*$", cmd.strip())
        ]
        self.assertTrue(
            idempotent,
            f"expected the extensions.worktreeConfig command to be idempotent (stderr-suppressed, "
            f"exits 0) matching the existing core.hooksPath line's pattern -- got: {candidates!r}",
        )


if __name__ == "__main__":
    unittest.main()
