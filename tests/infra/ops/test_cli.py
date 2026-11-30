"""POLY-98 R8, K3, K7: the cli pass-through, run --rm -T, deployed images only, inherited stdout. POLY-171 W1-W6: two verbs, `user invite` and `user reset-mfa`."""
import re
import unittest
from pathlib import Path

from base import APP_REF, BUNDLE, FIXED_ENV, OpsTest, PG_REF, Runner, load_dispatcher, stack

LINK = "https://app.example.com/accept?t=" + "q" * 8  # an obviously fake invite link
UNKNOWN = "refused: unknown cli command; available: user invite, user reset-mfa\n"
BAD_EMAIL = "refused: not a valid operator email address\n"
NO_RENDER = "cli: refused state (no saved render of current)\n"
VERBS = ("invite", "reset-mfa")
BAD_EMAILS = ["-a@example.com", "a b@example.com", "a@example", "nodomain", "a@example.com\x1b[31m", "a\x1b@example.com", "a\u0085@example.com",
              "café@example.com", "a@@example.com", "x" * 250 + "@a.co", "a@b.c\n", "@example.com", "ab"]
GOOD_EMAILS = ("a+tag@example.com", "o.brien@sub.example.co", "a" * (254 - len("@bc.example")) + "@bc.example")


class Cli(OpsTest):
    def go(self, argv, project="prod", services=None, refs=None, code=0):
        runner = Runner(None)
        stack(runner, project, services, refs)
        runner.on(("run", "--rm"), code=code, term=LINK + "\n")
        r = self.host.go("cli", *argv, runner=runner)
        r.runs = [c for c in runner.calls if "run" in c["argv"]]
        return r

    def argv(self, project, email, *tail, verb="invite"):
        return ["docker", "compose", "-f", str(self.host.p(BUNDLE + "/infra/compose/%s.yml" % project)), "-p", "polycarpic-" + project, "--profile", "operator",
                "run", "--rm", "-T", "--pull", "never", "--no-deps", "operator", "user", verb, email] + list(tail)

    def refused(self, *words):
        """A refusal with a runner that knows no child process: (code, stderr, every child process call)."""
        r = self.host.go("cli", *words, runner=Runner(None))
        return (r.rc, r.err, r.runner.calls)

    def test_exact_argv_and_image_env_stdout_inherited(self):
        r = self.go(["user", "invite", "owner@example.com"])
        self.assertEqual(r.rc, 0, r.err)
        self.assertEqual([c["argv"] for c in r.runs], [self.argv("prod", "owner@example.com")])
        self.assertEqual(r.runs[0]["kind"], "inherit")
        self.assertEqual(r.runs[0]["env"], dict(FIXED_ENV, POLY_APP_IMAGE=APP_REF, POLY_POSTGRES_IMAGE=PG_REF))
        self.assertEqual(r.term.getvalue(), LINK + "\n")

    def test_the_link_never_passes_through_the_wrapper(self):
        r = self.go(["user", "invite", "owner@example.com"])
        self.assertNotIn("q" * 8, r.out + r.err)
        for c in r.runner.calls:
            if c["kind"] == "run":
                self.assertNotIn(LINK, repr(c))
        self.assertEqual([c for c in r.runner.calls if c["kind"] == "run" and "invite" in c["argv"]], [])

    def test_bootstrap_goes_after_the_email_and_staging_uses_its_own_project(self):
        r = self.go(["--staging", "user", "invite", "owner@example.com", "--bootstrap"], project="staging")
        self.assertEqual([c["argv"] for c in r.runs], [self.argv("staging", "owner@example.com", "--bootstrap")])

    def test_the_apps_exit_code_is_passed_through(self):
        for code in (0, 1, 2):
            self.assertEqual(self.go(["user", "invite", "owner@example.com"], code=code).rc, code)

    # ---- POLY-171 W4: the four other verbs stay refused, one case each ----
    def assertNotEnabled(self, verb, *words):
        self.assertEqual(self.refused(*words), (2, "refused: cli %s is not enabled in polycarpic-ops: it needs its own security review first\n" % verb, []))

    def test_membership_remove_owner_stays_refused(self):
        self.assertNotEnabled("membership remove-owner", "membership", "remove-owner", "x")

    def test_entity_set_founder_stays_refused(self):
        self.assertNotEnabled("entity set-founder", "entity", "set-founder", "x")

    def test_secrets_rotate_stays_refused(self):
        self.assertNotEnabled("secrets rotate", "secrets", "rotate")

    def test_secrets_init_stays_refused(self):
        self.assertNotEnabled("secrets init", "secrets", "init")

    def test_the_unknown_command_line_names_both_enabled_verbs(self):  # W4
        for words in (("frobnicate", "x"), ("user", "reset", "a@example.com")):
            self.assertEqual(self.refused(*words), (2, UNKNOWN, []), words)

    def test_help_names_both_verbs(self):  # R1.4
        load_dispatcher()
        from commands import cli
        self.assertIn("user invite <email> [--bootstrap]", cli.HELP)
        self.assertIn("user reset-mfa <email>", cli.HELP)

    def test_invite_with_a_wrong_word_count_or_flag_is_unknown(self):
        for argv in (["user", "invite"], ["user", "invite", "a@example.com", "--evil"], ["user", "invite", "a@example.com", "b@example.com"], ["user", "invite", "a@example.com", "--boot"]):
            self.assertEqual(self.refused(*argv), (2, UNKNOWN, []), argv)

    # ---- POLY-171: user reset-mfa ----
    def test_reset_mfa_exact_argv_element_by_element_and_image_env(self):  # W1 [red]
        r = self.go(["user", "reset-mfa", "owner@example.com"])
        self.assertEqual((r.rc, r.err), (0, ""))
        self.assertEqual([c["argv"] for c in r.runs], [self.argv("prod", "owner@example.com", verb="reset-mfa")])
        self.assertEqual(r.runs[0]["kind"], "inherit")
        self.assertEqual(r.runs[0]["env"], dict(FIXED_ENV, POLY_APP_IMAGE=APP_REF, POLY_POSTGRES_IMAGE=PG_REF))

    def test_reset_mfa_with_staging_runs_in_polycarpic_staging(self):  # W1 [red]
        r = self.go(["--staging", "user", "reset-mfa", "owner@example.com"], project="staging")
        self.assertEqual((r.rc, r.err), (0, ""))
        self.assertEqual([c["argv"] for c in r.runs], [self.argv("staging", "owner@example.com", verb="reset-mfa")])
        self.assertIn("polycarpic-staging", r.runs[0]["argv"])
        self.assertNotIn("polycarpic-prod", r.runs[0]["argv"])

    def test_reset_mfa_takes_exactly_three_words(self):  # W2 [red]; W6: no --yes, no reason
        for argv in (["user", "reset-mfa"], ["user", "reset-mfa", "a@example.com", "b@example.com"], ["user", "reset-mfa", "a@example.com", "--bootstrap"],
                     ["user", "reset-mfa", "a@example.com", "--yes"], ["user", "reset-mfa", "a@example.com", "lost", "phone"],
                     ["user", "reset-mfa", "a@example.com", "--staging"], ["user", "reset-mfa", "--bootstrap", "a@example.com"]):
            self.assertEqual(self.refused(*argv), (2, UNKNOWN, []), argv)

    def test_reset_mfa_asks_nothing(self):  # W6: Host.go raises on any confirm or getpass; run with no terminal
        runner = Runner(None)
        stack(runner)
        runner.on(("run", "--rm"), code=0)
        r = self.host.go("cli", "user", "reset-mfa", "owner@example.com", runner=runner, tty=False)
        self.assertEqual((r.rc, r.prompts, r.confirms), (0, [], []))
        self.assertEqual([c["stdin"] for c in runner.calls if "run" in c["argv"]], [None])

    def test_reset_mfa_passes_the_apps_exit_code_through(self):  # W5
        for code in (0, 1, 2):
            r = self.go(["user", "reset-mfa", "owner@example.com"], code=code)
            self.assertEqual((r.rc, len(r.runs), r.err), (code, 1, ""), code)

    def test_the_wrappers_own_exit_2_lines_start_refused_and_never_say_no_such_user(self):  # W5: the app's "refused: no such user" stays distinct
        for argv in (["user", "reset-mfa"], ["user", "reset-mfa", "nodomain"], ["secrets", "init"]):
            rc, err, calls = self.refused(*argv)
            self.assertEqual((rc, err.startswith("refused: "), calls), (2, True, []), (argv, err))
            self.assertNotIn("no such user", err)

    # ---- POLY-171 W3: every failing input gives both verbs the same refusal, line and code, and nothing is run ----
    def assertBothRefuse(self, expected_code, expected_err, label, **kw):
        for verb in VERBS:
            r = self.go(["user", verb, "owner@example.com"], **kw)
            self.assertEqual((r.rc, r.err, r.runs), (expected_code, expected_err, []), (verb, label))

    def test_both_verbs_refuse_the_same_emails_with_the_same_line(self):
        for e in BAD_EMAILS:
            for verb in VERBS:
                self.assertEqual(self.refused("user", verb, e), (2, BAD_EMAIL, []), (verb, e))

    def test_both_verbs_accept_the_same_boundary_emails(self):
        for e in GOOD_EMAILS:
            for verb in VERBS:
                r = self.go(["user", verb, e])
                self.assertEqual((r.rc, [c["argv"] for c in r.runs]), (0, [self.argv("prod", e, verb=verb)]), (verb, e))

    def test_both_verbs_refuse_a_stopped_service_the_same_way(self):
        for services in ({"web": ("running", "healthy")}, {"postgres": ("running", "healthy")}, {"postgres": ("running", "healthy"), "web": ("exited", "")}):
            self.assertBothRefuse(1, "polycarpic-prod is not running: deploy it first\n", services, services=services)

    def test_both_verbs_refuse_an_unpinned_image_the_same_way(self):  # K7: regex, not substring
        for refs, who in (({"web": "ghcr.io/richmosko/polycarpic:latest"}, "web"), ({"postgres": "postgres:16"}, "postgres"),
                          ({"web": "ghcr.io/x/y@sha256:" + "z" * 64}, "web"), ({"web": "ghcr.io/x/y@sha256:" + "a" * 63}, "web")):
            self.assertBothRefuse(1, "running %s image is not pinned by digest\n" % who, refs, refs=refs)

    def test_both_verbs_refuse_without_a_saved_render_the_same_way(self):
        self.host.write("/var/lib/polycarpic/state/deploy/prod/current", "not a pointer\n")
        self.assertBothRefuse(1, NO_RENDER, "unreadable current pointer")

    # ---- POLY-169 R8: the read-out code goes to the operator's terminal and nowhere the box keeps ----
    def test_the_operator_services_logging_driver_stays_none(self):
        for name in ("prod", "staging"):
            text = (Path(__file__).resolve().parents[3] / "infra" / "compose" / (name + ".yml")).read_text()
            block = re.search(r"^  operator:\n((?:    .*\n|\s*\n)+)", text, re.M)
            self.assertIsNotNone(block, name)
            self.assertEqual(re.findall(r"^    logging:.*$", block.group(1), re.M), ['    logging: {driver: "none"}'], name)

    def test_the_read_out_code_reaches_the_terminal_and_no_file_deploy_log_included(self):
        line = "read this code to them on the call: 4920 1857 (works for 30 minutes and 5 tries; if it runs out, reset again)\n"
        runner = Runner(None)
        stack(runner)
        runner.on(("run", "--rm"), term=line)
        before = self.host.tree()
        r = self.host.go("cli", "user", "reset-mfa", "owner@example.com", runner=runner)
        self.assertEqual((r.rc, r.term.getvalue()), (0, line))
        self.assertEqual([c["kind"] for c in r.runner.calls if "run" in c["argv"]], ["inherit"], "the wrapper never captures the child's output")
        for text in (r.out, r.err):
            self.assertNotRegex(text, r"4920 ?1857")
        after = self.host.tree()
        self.assertEqual([p for p, v in after.items() if isinstance(v, bytes) and re.search(rb"4920 ?1857", v)], [])
        self.assertEqual([p for p in after if p.endswith("deploy.log") and after[p] != before.get(p)], [], "nothing reaches deploy.log")

    def test_emails_that_break_the_pattern_exit_2_and_run_nothing(self):  # R8, K3
        for e in BAD_EMAILS:
            self.assertEqual(self.refused("user", "invite", e), (2, BAD_EMAIL, []), repr(e))

    def test_positive_twins_plus_address_and_the_254_limit(self):
        for e in GOOD_EMAILS:
            r = self.go(["user", "invite", e])
            self.assertEqual(r.rc, 0, repr(e))


if __name__ == "__main__":
    unittest.main()
