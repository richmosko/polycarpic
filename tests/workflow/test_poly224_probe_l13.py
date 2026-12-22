"""POLY-224 probe L13 as re-ruled (ruling.md Addendum 2 @ 5a7cecec4).

User settings may hold a `sandbox` object with exactly two keys,
`network.strictAllowlist: true` and `network.allowedDomains`, and every
host in that list must be in S1's list (the project's
`sandbox.network.allowedDomains`). Any other `sandbox` key, or an
`Edit`/`Write`/`WebFetch` allow rule, is a FAIL.

Each case builds a throwaway home and main checkout, writes one user
settings file, and calls `user_settings_checks()` for real. A FAIL case
plants one fault on top of the admitted shape, so the guard under test is
the only one that can trip. Every case asserts the L13 status and the
note text.

Not pinned here, on purpose: the `settings.local.json` half (with
seceng-224 for a ruling) and "staging in the user list is a FAIL" (only
if the Principal picks option B).
"""
from __future__ import annotations

import contextlib
import copy
import importlib.util
import io
import json
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import workflow_helpers

ROOT = workflow_helpers.REPO_ROOT
PROBE = ROOT / "scripts" / "sandbox" / "probe.py"

S1_HOSTS = ["github.com", "api.github.com", "registry.npmjs.org", "staging.polycarpic.com"]
PROJECT = {"sandbox": {"enabled": True, "network": {"allowedDomains": S1_HOSTS}}}
# The admitted shape: the one the Principal's user settings hold today.
ADMITTED = {"sandbox": {"network": {"strictAllowlist": True, "allowedDomains": list(S1_HOSTS)}}}

SHAPE = "user settings sandbox holds more than network.strictAllowlist and network.allowedDomains"
OUTSIDE = "user allowedDomains outside S1's list"


def _load_probe():
    spec = importlib.util.spec_from_file_location("poly224_probe_l13", PROBE)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)  # main() runs only under __main__
    return module


def _with(**changes):
    """ADMITTED with one change applied to sandbox.network (None deletes a key)."""
    d = copy.deepcopy(ADMITTED)
    for k, v in changes.items():
        if v is None:
            d["sandbox"]["network"].pop(k)
        else:
            d["sandbox"]["network"][k] = v
    return d


class ProbeL13Tests(unittest.TestCase):
    def _l13(self, user, project=PROJECT) -> tuple:
        probe = _load_probe()
        tmp = Path(tempfile.mkdtemp(prefix="poly224-l13-"))
        self.addCleanup(shutil.rmtree, tmp, True)
        home, main = tmp / "home", tmp / "main"
        (home / ".claude").mkdir(parents=True)
        (main / ".claude").mkdir(parents=True)
        if project is not None:
            (main / ".claude" / "settings.json").write_text(json.dumps(project))
        if user is not None:
            (home / ".claude" / "settings.json").write_text(json.dumps(user))
        out = io.StringIO()
        with mock.patch.object(probe, "HOME", home), mock.patch.object(probe, "RESULTS", []), \
                contextlib.redirect_stdout(out):
            probe.user_settings_checks(main)
        lines = [l for l in out.getvalue().splitlines() if l.split()[1:2] == ["L13"]]
        self.assertEqual(len(lines), 1, f"one L13 line -- {out.getvalue()!r}")
        status, _, note = lines[0].split(" ", 2)
        return status, note

    def assertPass(self, user, project=PROJECT):
        status, note = self._l13(user, project)
        self.assertEqual((status, note), ("PASS", "no widening settings"))

    def assertFail(self, user, *expected, project=PROJECT):
        status, note = self._l13(user, project)
        self.assertEqual(status, "FAIL", note)
        for text in expected:
            self.assertIn(text, note)

    # --- admitted ---
    def test_no_user_settings_file_passes(self):
        self.assertPass(None)

    def test_user_settings_without_sandbox_passes(self):
        self.assertPass({"permissions": {"allow": ["Bash(git status)"]}})

    def test_the_ruled_shape_with_s1_hosts_passes(self):
        self.assertPass(ADMITTED)

    def test_a_subset_of_s1_hosts_passes(self):
        self.assertPass(_with(allowedDomains=["github.com", "registry.npmjs.org"]))

    # --- hosts ---
    def test_a_host_outside_s1_fails(self):
        self.assertFail(_with(allowedDomains=S1_HOSTS + ["example.com"]), OUTSIDE, "example.com")

    def test_a_wildcard_host_fails(self):
        self.assertFail(_with(allowedDomains=["*.github.com"]), OUTSIDE, "*.github.com")

    def test_any_user_host_fails_when_the_project_has_no_s1_list(self):
        self.assertFail(ADMITTED, OUTSIDE, "github.com", project={"permissions": {}})

    def test_allowed_domains_not_a_list_fails_without_a_crash(self):
        # A number cannot be iterated: the check must still print its FAIL line.
        self.assertFail(_with(allowedDomains=5), SHAPE)

    def test_allowed_domains_a_string_fails_as_the_shape(self):
        self.assertFail(_with(allowedDomains="github.com"), SHAPE)

    # --- Addendum 15: the CI log hosts (8784fef3d) ---
    def test_the_results_receiver_on_443_passes(self):
        self.assertPass(_with(allowedDomains=S1_HOSTS + ["results-receiver.actions.githubusercontent.com:443"]))

    def test_a_production_results_blob_host_on_443_passes(self):
        for host in ("productionresultssa1.blob.core.windows.net:443", "productionresultssa19.blob.core.windows.net:443",
                     "productionresultssa123.blob.core.windows.net:443"):
            with self.subTest(host=host):
                self.assertPass(_with(allowedDomains=S1_HOSTS + [host]))

    def test_near_misses_of_the_ci_log_hosts_fail(self):
        for host in ("productionresultssa1.blob.core.windows.net",          # no port
                     "x.blob.core.windows.net:443",                         # not a results account
                     "evil-results-receiver.actions.githubusercontent.com:443",
                     "*.blob.core.windows.net",
                     "results-receiver.actions.githubusercontent.com",     # no port
                     "results-receiver.actions.githubusercontent.com:80",
                     "productionresultssa.blob.core.windows.net:443",       # no digits
                     "productionresultssa1234.blob.core.windows.net:443",   # four digits
                     "productionresultssa1.blob.core.windows.net:4430",
                     "productionresultssa1.blob.core.windows.net.evil.com:443",
                     "xproductionresultssa1.blob.core.windows.net:443",
                     "productionresultssa1.blob.core.windows.net:443\n"):
            with self.subTest(host=host):
                self.assertFail(_with(allowedDomains=S1_HOSTS + [host]), OUTSIDE)

    # --- shape: exactly two keys ---
    def test_strict_allowlist_false_fails(self):
        self.assertFail(_with(strictAllowlist=False), SHAPE)

    def test_strict_allowlist_truthy_non_bool_fails(self):
        self.assertFail(_with(strictAllowlist=1), SHAPE)

    def test_strict_allowlist_missing_fails(self):
        self.assertFail(_with(strictAllowlist=None), SHAPE)

    def test_allowed_domains_missing_fails(self):
        # "exactly two keys": strictAllowlist alone is not the ruled shape.
        self.assertFail(_with(allowedDomains=None), SHAPE)

    def test_extra_network_key_fails(self):
        for key, value in (("allowUnixSockets", ["/var/run/docker.sock"]), ("allowLocalBinding", True)):
            with self.subTest(key=key):
                self.assertFail(_with(**{key: value}), SHAPE)

    def test_extra_sandbox_key_fails(self):
        for key, value in (("filesystem", {"allowWrite": ["~"]}), ("excludedCommands", ["ps"]),
                           ("allowUnsandboxedCommands", True), ("enabled", False)):
            with self.subTest(key=key):
                d = copy.deepcopy(ADMITTED)
                d["sandbox"][key] = value
                self.assertFail(d, SHAPE)

    def test_empty_sandbox_object_fails(self):
        self.assertFail({"sandbox": {}}, SHAPE)

    def test_sandbox_not_an_object_fails(self):
        self.assertFail({"sandbox": True}, SHAPE)

    # --- allow rules ---
    def test_edit_write_webfetch_allow_rules_fail(self):
        for rule in ("Edit(~/**)", "Write(/Users/**)", "WebFetch(domain:example.com)"):
            with self.subTest(rule=rule):
                d = copy.deepcopy(ADMITTED)
                d["permissions"] = {"allow": [rule]}
                self.assertFail(d, rule)


if __name__ == "__main__":
    unittest.main()
