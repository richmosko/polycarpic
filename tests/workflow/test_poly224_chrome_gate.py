"""POLY-224 E2 (Python headless-Chrome sites, ruling f566bbba6): `chrome_gate` skips a Chrome test only when the probe saw the Mach
rendezvous refusal, the shell sandbox is on and CI is unset; in every other state the refusal fails the test, naming the cause.

One pin per site, run on any machine: the site's test method is called directly (no setUp, no class-level skip), with
`find_chrome` reporting a dummy binary, `chrome_mach_refused` reporting the fault and `_sandboxed` set. A site whose gate call is
missing goes on to launch the dummy and errors, so it cannot read as the gate's skip or failure. The detector itself is pinned on
stderr fakes: it answers on the probe's own stderr, once per binary.
"""
from __future__ import annotations

import os
import subprocess
import unittest
from unittest import mock

import test_docs_csp_pages as csp
import test_docs_mermaid_linebreaks as mer
import test_poly224_worktree_identity_hook as hook
import test_print_pdf_cleanup as pdf

DUMMY = "/nonexistent-poly224/chrome-headless-shell"
FAILS = "headless Chrome was refused at start (Mach rendezvous), and this is not a local sandboxed shell: the test would prove nothing"
SKIPS = "headless Chrome is refused at start in a sandboxed shell (Mach rendezvous, POLY-224 E2)"

SITES = {
    "mermaid: every diagram parses": (mer, mer.EveryDiagramParsesTests, lambda tc: tc.test_no_doc_renders_a_mermaid_syntax_error()),
    "mermaid: ARCH labels break": (mer, mer.MermaidLineBreakTests, lambda tc: tc.test_arch_labels_break_onto_two_lines()),
    "csp: state switcher": (csp, csp.ServedHeaderAndStateSwitcherTests, lambda tc: tc.test_a_styled_screen_state_switcher_works_under_the_csp()),
    "print-pdf: normal export": (pdf, pdf.PrintPdfNormalRunTests, lambda tc: tc.test_a_normal_export_leaves_no_profile_dir()),
    "print-pdf: straggler helper": (pdf, pdf.PrintPdfNormalRunTests, lambda tc: tc.test_a_helper_that_outlives_chrome_cannot_recreate_the_profile()),
}


def _run_site(module, cls, call, sandboxed: bool, ci):
    env = {k: v for k, v in os.environ.items() if k != "CI"}
    if ci is not None:
        env["CI"] = ci
    tc = cls("run")  # an instance only: setUp and the class's skip decorator never run
    with mock.patch.dict(os.environ, env, clear=True), \
            mock.patch.object(module, "find_chrome", return_value=DUMMY), \
            mock.patch.object(mer, "chrome_mach_refused", return_value=True), \
            mock.patch.object(hook, "_sandboxed", return_value=sandboxed):
        try:
            call(tc)
        except unittest.SkipTest as exc:
            return "skip", str(exc)
        except AssertionError as exc:
            return "fail", str(exc)
        except Exception as exc:  # noqa: BLE001 - a site past its gate launches the dummy binary
            return "error", f"{type(exc).__name__}: {exc}"
        finally:
            tc.doCleanups()
    return "ran", ""


class ChromeGateSiteTests(unittest.TestCase):
    def test_each_site_skips_only_when_sandboxed_and_ci_unset(self):
        for name, (module, cls, call) in SITES.items():
            with self.subTest(site=name):
                self.assertEqual(_run_site(module, cls, call, sandboxed=True, ci=None), ("skip", SKIPS))

    def test_each_site_fails_naming_the_cause_otherwise(self):
        for name, (module, cls, call) in SITES.items():
            for sandboxed, ci in ((True, "true"), (False, None), (False, "true")):
                with self.subTest(site=name, sandboxed=sandboxed, ci=ci):
                    self.assertEqual(_run_site(module, cls, call, sandboxed, ci), ("fail", FAILS))


class ChromeGateTests(unittest.TestCase):
    def test_no_refusal_returns_without_asking_for_the_sandbox(self):
        tc = unittest.TestCase()
        with mock.patch.object(mer, "chrome_mach_refused", return_value=False), \
                mock.patch.object(hook, "_sandboxed", side_effect=AssertionError("asked")):
            self.assertIsNone(mer.chrome_gate(tc, DUMMY))


class ChromeMachRefusedTests(unittest.TestCase):
    def setUp(self):
        self.cache = mock.patch.dict(mer._MACH_REFUSED, clear=True)
        self.cache.start()
        self.addCleanup(self.cache.stop)

    def _probe(self, stderr=None, raises=None):
        run = mock.Mock(side_effect=raises) if raises else mock.Mock(return_value=subprocess.CompletedProcess([], 133, "", stderr))
        with mock.patch.object(mer.subprocess, "run", run):
            return mer.chrome_mach_refused(DUMMY), run.call_count

    def test_the_mach_rendezvous_stderr_is_the_refusal(self):
        for err in ("FATAL:base/apple/mach_port_rendezvous_mac.cc:159] Check failed: kr == KERN_SUCCESS.",
                    "bootstrap_check_in org.chromium.Chromium.MachPortRendezvousServer.1: Permission denied (1100)"):
            with self.subTest(err=err[:30]):
                mer._MACH_REFUSED.clear()
                self.assertEqual(self._probe(err), (True, 1))

    def test_any_other_start_failure_is_not_the_refusal(self):
        for err in ("No usable sandbox! Update your kernel", "error while loading shared libraries: libnss3.so", ""):
            with self.subTest(err=err[:30]):
                mer._MACH_REFUSED.clear()
                self.assertEqual(self._probe(err), (False, 1))

    def test_a_probe_that_cannot_start_or_hangs_is_not_the_refusal(self):
        for exc in (FileNotFoundError(2, "No such file"), subprocess.TimeoutExpired(DUMMY, 30)):
            with self.subTest(exc=type(exc).__name__):
                mer._MACH_REFUSED.clear()
                self.assertEqual(self._probe(raises=exc), (False, 1))

    def test_one_probe_per_binary(self):
        run = mock.Mock(return_value=subprocess.CompletedProcess([], 133, "", "bootstrap_check_in x"))
        with mock.patch.object(mer.subprocess, "run", run):
            self.assertTrue(mer.chrome_mach_refused(DUMMY))
            self.assertTrue(mer.chrome_mach_refused(DUMMY))
        self.assertEqual(run.call_count, 1)


if __name__ == "__main__":
    unittest.main()
