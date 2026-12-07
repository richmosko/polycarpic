"""POLY-98 R3, K2, K3: provision and provision-check wrappers. The scripts themselves are not run here (the container test runs them)."""
import os
import unittest

from base import BUNDLE, FIXED_ENV, OpsTest, Runner


class ProvisionBase(OpsTest):
    def script(self, name):
        return str(self.host.p(BUNDLE + "/infra/" + name))

    def prov(self, *argv, code=0, **kw):
        runner = Runner(None)
        runner.on(("provision.sh",), code=code, term="provision output\n")
        runner.on(("provision-check.sh",), code=code, term="check output\n")
        return self.host.go(*argv, runner=runner, **kw)


class Provision(ProvisionBase):
    BASE = ["provision", "--stage", "host", "--target", "hetzner", "--domain", "polycarpic.com"]

    def test_forwards_exactly_the_flags_given_to_bash_provision_sh_and_passes_output_and_exit_through(self):
        r = self.prov(*self.BASE, "--mail-from", "Polycarpic <noreply@mail.polycarpic.com>", code=0)
        self.assertEqual(r.rc, 0)
        self.assertEqual(r.runner.argvs(), [["/bin/bash", self.script("provision.sh"), "--stage", "host", "--target", "hetzner", "--domain", "polycarpic.com", "--mail-from", "Polycarpic <noreply@mail.polycarpic.com>"]])
        self.assertEqual(r.term.getvalue(), "provision output\n")
        self.assertEqual(r.runner.calls[0]["env"], FIXED_ENV)

    def test_without_stage_nothing_extra_is_forwarded(self):
        r = self.prov("provision", "--target", "hetzner", "--domain", "polycarpic.com")
        self.assertEqual(r.runner.argvs(), [["/bin/bash", self.script("provision.sh"), "--target", "hetzner", "--domain", "polycarpic.com"]])

    def test_the_scripts_exit_code_is_the_exit_code(self):
        for code in (1, 3):
            self.assertEqual(self.prov(*self.BASE, code=code).rc, code)

    # POLY-104 F3b: on the first real box a provision that ended 141 printed nothing at all. 128+n is how bash reports a child killed by
    # signal n; a negative code is how subprocess reports provision.sh itself being killed.
    def test_a_provision_ended_by_a_signal_prints_a_line_naming_it_and_exits_128_plus_n(self):
        for code, signal_name, status in ((141, "SIGPIPE", 141), (137, "SIGKILL", 137), (-13, "SIGPIPE", 141), (-9, "SIGKILL", 137)):
            with self.subTest(code=code):
                r = self.prov(*self.BASE, code=code)
                self.assertEqual(r.rc, status, r.err)
                lines = r.err.splitlines()
                self.assertEqual(len(lines), 1, "one line naming the signal, got %r" % r.err)
                for term in ("provision", signal_name, str(status)):
                    self.assertIn(term, lines[0])

    def test_an_ordinary_exit_adds_no_line(self):  # positive twin
        for code in (0, 1, 2):
            r = self.prov(*self.BASE, code=code)
            self.assertEqual((r.rc, r.err), (code, ""), code)

    def test_target_home_exits_2_with_the_message_and_runs_nothing(self):
        r = self.prov("provision", "--target", "home", "--domain", "polycarpic.com")
        self.assertEqual((r.rc, r.err), (2, "provision: --target home is not available\n"))
        self.assertEqual(r.runner.calls, [])

    def test_domains_that_break_the_pattern_exit_2_and_run_nothing(self):
        for bad in ("-evil.com", "nodot", "UPPER.example", "a b.example", "a.example;rm", "café.example", "a..example", "x" * 64 + ".example", ""):
            r = self.prov("provision", "--target", "hetzner", "--domain", bad)
            self.assertEqual(r.rc, 2, repr(bad))
            self.assertEqual(r.runner.calls, [], repr(bad))
        self.assertEqual(self.prov("provision", "--target", "hetzner", "--domain", "a-b.example.co").rc, 0)  # positive twin

    def test_mail_from_with_a_control_or_non_ascii_character_or_a_leading_dash_exits_2(self):
        for bad in ("a@b.c\x1b[31m", "a@b.c\n", "café@b.c", "-a@b.c", "x" * 255, ""):
            r = self.prov(*self.BASE, "--mail-from", bad)
            self.assertEqual(r.rc, 2, repr(bad))
            self.assertEqual(r.runner.calls, [], repr(bad))
        self.assertEqual(self.prov(*self.BASE, "--mail-from", "Name <a@b.example>").rc, 0)

    def test_alert_email_is_forwarded_to_provision_sh(self):  # POLY-109
        r = self.prov(*self.BASE, "--alert-email", "ops.alerts+box@example.co.uk")
        self.assertEqual(r.rc, 0)
        self.assertEqual(r.runner.argvs(), [["/bin/bash", self.script("provision.sh"), *self.BASE[1:], "--alert-email", "ops.alerts+box@example.co.uk"]])

    def test_alert_email_that_is_not_one_bare_address_exits_2_with_the_exact_message_and_runs_nothing(self):  # POLY-109
        for bad in ("", "no-at-sign", "a@localhost", "a@b.example,c@d.example", "a@b.example c@d.example", "Name <a@b.example>",
                    'a"@b.example', "a$x@b.example", "a@b.example\nB=1", "café@b.example", "-a@b.example", "a" * 250 + "@b.example"):
            r = self.prov(*self.BASE, "--alert-email", bad)
            self.assertEqual((r.rc, r.err, r.runner.calls), (2, "provision: bad --alert-email\n", []), repr(bad))

    def test_mail_from_starting_with_a_dash_exits_2_with_the_exact_message_and_runs_nothing(self):  # B3
        r = self.prov("provision", "--stage", "host", "--target", "hetzner", "--domain", "example.com", "--mail-from", "-x@example.com")
        self.assertEqual((r.rc, r.err, r.runner.calls), (2, "provision: bad --mail-from\n", []))

    def test_unknown_flags_and_abbreviations_exit_2_with_nothing_run(self):  # K2
        for extra in (["--evil"], ["--evil", "x"], ["--dom", "x.example"], ["--stage=host"], ["positional"]):
            r = self.prov("provision", "--target", "hetzner", "--domain", "x.example", *extra)
            self.assertEqual(r.rc, 2, extra)
            self.assertEqual(r.runner.calls, [], extra)

    def test_b2_bucket_is_consumed_writes_ops_conf_once_and_prints_change_only_the_first_time(self):
        conf = self.host.p("/etc/polycarpic/ops.conf")
        r = self.prov(*self.BASE, "--b2-bucket", "polycarpic-hetzner-backups")
        self.assertEqual(r.rc, 0, r.err)
        self.assertEqual(conf.read_text(), "B2_BUCKET=polycarpic-hetzner-backups\n")
        self.assertEqual(oct(os.stat(str(conf)).st_mode & 0o777), "0o644")
        self.assertIn("change: ops.conf B2_BUCKET=polycarpic-hetzner-backups\n", r.out)
        self.assertNotIn("--b2-bucket", " ".join(r.runner.calls[0]["argv"]))
        self.assertNotIn("polycarpic-hetzner-backups", " ".join(r.runner.calls[0]["argv"]))
        again = self.prov(*self.BASE, "--b2-bucket", "polycarpic-hetzner-backups")
        self.assertNotIn("change:", again.out)
        self.assertEqual(conf.read_text(), "B2_BUCKET=polycarpic-hetzner-backups\n")
        third = self.prov(*self.BASE, "--b2-bucket", "polycarpic-other-bucket")
        self.assertIn("change: ops.conf B2_BUCKET=polycarpic-other-bucket\n", third.out)

    def test_b2_bucket_that_breaks_the_pattern_exits_2_and_writes_nothing(self):
        for bad in ("short", "UPPER-bucket-name", "has_underscore1", "x" * 51, "-leading-dash1", "bucket name1"):
            r = self.prov(*self.BASE, "--b2-bucket", bad)
            self.assertEqual(r.rc, 2, bad)
            self.assertFalse(self.host.p("/etc/polycarpic/ops.conf").exists(), bad)
            self.assertEqual(r.runner.calls, [], bad)

    # ---- POLY-99 R10: --b2-endpoint (forwarded to provision.sh, which writes ops.conf), K2
    EP = "https://s3.eu-central-003.backblazeb2.com"

    def test_b2_endpoint_is_forwarded_to_provision_sh_in_the_order_given(self):
        r = self.prov(*self.BASE, "--b2-endpoint", self.EP, "--mail-from", "Name <a@b.example>")
        self.assertEqual(r.rc, 0, r.err)
        self.assertEqual(r.runner.argvs(), [["/bin/bash", self.script("provision.sh"), "--stage", "host", "--target", "hetzner", "--domain", "polycarpic.com", "--b2-endpoint", self.EP, "--mail-from", "Name <a@b.example>"]])

    def test_a_b2_endpoint_that_breaks_the_pattern_exits_2_with_the_message_and_runs_nothing(self):
        for bad in ("http://s3.eu-central-003.backblazeb2.com", "https://s3.eu-central-003.backblazeb2.com/", "https://s3.eu-central-003.backblazeb2.com/x",
                    "https://s3.eu-central-003.backblazeb2.com:443", "https://s3.eu-central-003.backblazeb2.com.evil.example", "https://evil.example",
                    "https://s3.EU-central-003.backblazeb2.com", "https://api.backblazeb2.com", "-https://s3.x.backblazeb2.com", "", "https://s3.a_b.backblazeb2.com"):
            r = self.prov(*self.BASE, "--b2-endpoint", bad)
            self.assertEqual((r.rc, r.err, r.runner.calls), (2, "provision: bad --b2-endpoint\n", []), repr(bad))

    def test_writing_the_bucket_keeps_an_endpoint_line_provision_sh_wrote_and_ops_conf_ends_with_exactly_the_two_ruled_lines(self):
        conf = self.host.p("/etc/polycarpic/ops.conf")

        def child(argv, stdin):  # provision.sh writes the endpoint line (R10); the Python wrapper then writes the bucket line
            conf.parent.mkdir(parents=True, exist_ok=True)
            have = conf.read_text() if conf.exists() else ""
            if "B2_S3_ENDPOINT=" not in have:  # provision.sh adds the line once and keeps the others
                conf.write_text(have + "B2_S3_ENDPOINT=%s\n" % self.EP)
            return (0, "", "")
        runner = Runner(None)
        runner.on(("provision.sh",), fn=lambda a, s: child(a, s))
        r = self.host.go(*self.BASE, "--b2-bucket", "polycarpic-hetzner-backups", "--b2-endpoint", self.EP, runner=runner)
        self.assertEqual(r.rc, 0, r.err)
        self.assertEqual(sorted(conf.read_text().splitlines()), sorted(["B2_BUCKET=polycarpic-hetzner-backups", "B2_S3_ENDPOINT=%s" % self.EP]))
        self.assertEqual(oct(os.stat(str(conf)).st_mode & 0o777), "0o644")
        again = self.host.go(*self.BASE, "--b2-bucket", "polycarpic-hetzner-backups", "--b2-endpoint", self.EP, runner=runner)
        self.assertNotIn("change:", again.out)

    # ---- POLY-104 F4: provision.sh writes edge.env from these three, and the ops tool, the only way it is run on the box, refused them
    EDGE = [("--bind-addr", "192.0.2.10"), ("--staging-allow", "192.0.2.0/24,2001:db8::/32"), ("--acme-email", "ops@polycarpic.com")]

    def test_the_three_edge_flags_are_accepted_and_forwarded_to_provision_sh_with_their_values_unchanged(self):
        r = self.prov(*self.BASE, *[x for pair in self.EDGE for x in pair])
        self.assertEqual((r.rc, r.err), (0, ""))
        argvs = r.runner.argvs()
        self.assertEqual(len(argvs), 1)
        self.assertEqual(argvs[0][:2], ["/bin/bash", self.script("provision.sh")])
        flags = argvs[0][2:]
        got = dict(zip(flags[::2], flags[1::2]))
        self.assertEqual(len(flags), 2 * len(got), flags)
        self.assertEqual(got, dict([("--stage", "host"), ("--target", "hetzner"), ("--domain", "polycarpic.com")] + self.EDGE))

    def test_a_bad_edge_flag_value_exits_2_naming_the_flag_and_runs_nothing(self):
        bad = {
            "--bind-addr": ("", "-1.2.3.4", "example.com", "1.2.3", "1.2.3.4 ", "1.2.3.4\n", "::1"),
            "--staging-allow": ("", "-192.0.2.0/24", "192.0.2.0/24 {", "192.0.2.0/24}", "192.0.2.0/24\nimport x", "example.com", "192.0.2.0/24;rm"),
            "--acme-email": ("", "-a@b.example", "no-at-sign", "a@b.example}", "{a@b.example", "a@b.example\nx", "a b@c.example", 'a"@b.example'),
        }
        for flag, values in bad.items():
            for value in values:
                with self.subTest(flag=flag, value=value):
                    argv = [x for pair in self.EDGE for x in (pair if pair[0] != flag else (flag, value))]
                    r = self.prov(*self.BASE, *argv)
                    self.assertEqual((r.rc, r.err, r.runner.calls), (2, "provision: bad %s\n" % flag, []))

    def test_stage_database_forwards_project_and_refuses_anything_else(self):
        for p in ("prod", "staging"):
            r = self.prov("provision", "--stage", "database", "--project", p)
            self.assertEqual(r.runner.argvs(), [["/bin/bash", self.script("provision.sh"), "--stage", "database", "--project", p]])
        for bad in (["--project", "dev"], ["--project", "-x"], []):
            r = self.prov("provision", "--stage", "database", *bad)
            self.assertEqual(r.rc, 2, bad)
            self.assertEqual(r.runner.calls, [], bad)

    def test_stage_other_than_host_or_database_exits_2(self):
        r = self.prov("provision", "--stage", "everything", "--target", "hetzner", "--domain", "x.example")
        self.assertEqual((r.rc, r.runner.calls), (2, []))


class ProvisionCheck(ProvisionBase):
    CAPS = "/infra/operator/b2-capabilities.json"

    def argv(self, bucket, *more):
        return ["/bin/bash", self.script("provision-check.sh"), "--b2-capabilities", str(self.host.p(BUNDLE + self.CAPS)), "--b2-bucket", bucket] + list(more)

    def test_bucket_from_ops_conf_exact_argv_output_passed_through(self):
        self.host.write("/etc/polycarpic/ops.conf", "B2_BUCKET=polycarpic-hetzner-backups\n")
        r = self.prov("provision-check")
        self.assertEqual(r.rc, 0)
        self.assertEqual(r.runner.argvs(), [self.argv("polycarpic-hetzner-backups")])
        self.assertEqual(r.term.getvalue(), "check output\n")
        self.assertEqual(r.runner.calls[0]["env"], FIXED_ENV)

    def test_the_flag_beats_ops_conf_and_prod_is_forwarded(self):
        self.host.write("/etc/polycarpic/ops.conf", "B2_BUCKET=polycarpic-hetzner-backups\n")
        r = self.prov("provision-check", "--prod", "--b2-bucket", "polycarpic-flag-bucket")
        self.assertEqual(r.runner.argvs(), [self.argv("polycarpic-flag-bucket", "--prod")])

    def test_no_bucket_anywhere_exits_2_with_the_hint_and_runs_nothing(self):
        r = self.prov("provision-check")
        self.assertEqual((r.rc, r.err, r.runner.calls), (2, "no bucket: run provision --b2-bucket <name> once, or pass --b2-bucket\n", []))

    def test_exit_codes_0_1_3_pass_through(self):
        self.host.write("/etc/polycarpic/ops.conf", "B2_BUCKET=polycarpic-hetzner-backups\n")
        for code in (0, 1, 3):
            self.assertEqual(self.prov("provision-check", code=code).rc, code)

    def test_unknown_flags_and_bad_buckets_exit_2_with_nothing_run(self):  # K2
        for extra in (["--evil"], ["--b2-bucket", "Bad"], ["--pro"], ["--b2-bucket", "-bucket-name-1"]):
            r = self.prov("provision-check", *extra)
            self.assertEqual((r.rc, r.runner.calls), (2, []), extra)


if __name__ == "__main__":
    unittest.main()
