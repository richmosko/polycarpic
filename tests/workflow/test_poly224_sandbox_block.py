"""POLY-224 N1 (ruling S1, S2, S10, S7's "no ssh exclusion"): the sandbox
block kept as text beside the ruling holds exactly S1's keys and values.

`process/cairn/reviews/POLY-224/ruling.md` § 1 is the source; the
expected object below is copied from it. `.claude/settings.json` has no
`sandbox` key until the Principal's own commit, so the equality check
applies only once it has one -- this module must pass today.
"""
from __future__ import annotations

import json
import unittest

import workflow_helpers

REVIEW_DIR = workflow_helpers.REPO_ROOT / "process" / "cairn" / "reviews" / "POLY-224"
BLOCK_PATH = REVIEW_DIR / "sandbox-block.json"
SETTINGS_PATH = workflow_helpers.REPO_ROOT / ".claude" / "settings.json"

EXPECTED = {
    "enabled": True,
    "failIfUnavailable": True,
    "autoAllowBashIfSandboxed": False,
    "allowUnsandboxedCommands": False,
    "enableWeakerNetworkIsolation": True,
    "filesystem": {
        "allowWrite": ["~/Library/pnpm", "~/Library/Caches/pnpm"],
    },
    "network": {
        "allowedDomains": ["github.com", "api.github.com", "registry.npmjs.org", "staging.polycarpic.com"],
        "allowUnixSockets": ["~/.colima/default/docker.sock"],
        "allowLocalBinding": True,
    },
}

# Ruling § 1: "The rulings name these keys as not set". Searched at every
# depth, so a key slipped into `network` or `filesystem` is caught too.
NOT_SET = (
    "excludedCommands",
    "disabled",
    "allowAllUnixSockets",
    "allowMachLookup",
    "allowAppleEvents",
    "httpProxyPort",
    "socksProxyPort",
    "ignoreViolations",
)


def _all_keys(obj, prefix=""):
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield k, f"{prefix}{k}"
            yield from _all_keys(v, f"{prefix}{k}.")


def _load_block(testcase):
    if not BLOCK_PATH.is_file():
        testcase.fail(f"expected {BLOCK_PATH} (ruling S1: the block kept as text)")
    return json.loads(BLOCK_PATH.read_text(encoding="utf-8"))


class SandboxBlockMatchesRulingS1Tests(unittest.TestCase):
    def test_block_file_exists(self):
        self.assertTrue(BLOCK_PATH.is_file(), f"expected {BLOCK_PATH} (ruling S1: the block kept as text)")

    def test_block_is_the_sandbox_object_alone(self):
        block = _load_block(self)
        self.assertIsInstance(block, dict)
        self.assertNotIn("sandbox", block, "the file holds the `sandbox` object alone, not wrapped in a `sandbox` key")

    def test_block_equals_s1_exactly(self):
        self.assertEqual(_load_block(self), EXPECTED)

    def test_allow_unsandboxed_commands_is_false(self):
        # S10, named separately so a failure names the ruling it breaks.
        self.assertIs(_load_block(self).get("allowUnsandboxedCommands"), False)

    def test_no_not_set_key_appears_at_any_depth(self):
        found = [path for key, path in _all_keys(_load_block(self)) if key in NOT_SET]
        self.assertEqual(found, [], f"ruling § 1 names these keys as not set; found {found}")


class SettingsSandboxEqualsBlockOnceCommittedTests(unittest.TestCase):
    def test_settings_sandbox_equals_the_block_when_present(self):
        settings = json.loads(SETTINGS_PATH.read_text(encoding="utf-8"))
        if "sandbox" not in settings:
            # Today's state, by the lead's call 2 on POLY-224: the block
            # reaches settings.json only by the Principal's commit.
            return
        self.assertEqual(settings["sandbox"], _load_block(self))

    def test_settings_local_has_no_sandbox_key(self):
        # Ruling S1: the trial's settings.local.json stays deleted.
        local = SETTINGS_PATH.parent / "settings.local.json"
        if not local.exists():
            return
        self.assertNotIn("sandbox", json.loads(local.read_text(encoding="utf-8")))


if __name__ == "__main__":
    unittest.main()
