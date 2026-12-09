"""POLY-205: the status item `keypair` (ruling §7). One line per project, WARN when the pair is off, RED when it is half set or wrong, OK with the key_id and
the public key's fingerprint (16 hex). No key is ever shown."""
import base64
import hashlib
import os
import sys
import unittest

from base import OPS, OpsTest, Runner

STAGING = "/etc/polycarpic/staging-secrets"
PROD = "/etc/polycarpic/secrets"


def b64u(raw):
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


SCALAR, PUBLIC = bytes(range(1, 33)), bytes(range(100, 132))


class StatusKeypair(OpsTest):
    def setUp(self):
        super().setUp()
        if str(OPS) not in sys.path:
            sys.path.insert(0, str(OPS))
        import importlib.util
        spec = importlib.util.spec_from_file_location("st_keypair", str(OPS / "status" / "11_keypair.py"))
        self.mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.mod)

    def put(self, svc, name, text, root=STAGING):
        path = self.host.p("%s/%s/%s" % (root, svc, name))
        if path.exists():
            os.unlink(str(path))
        self.host.write("%s/%s/%s" % (root, svc, name), text, 0o440)

    def lines(self):
        r = self.host.go("status", runner=Runner(None))
        return r, [l for l in r.out.splitlines() if " keypair " in l]

    def item(self):
        return self.mod.run(self.host.go("help").ctx)

    def test_both_none_is_a_warn_that_names_init_keyring(self):
        self.put("worker", "credential_keyring", "none\n")
        self.put("web", "credential_public_key", "none\n")
        (line,) = [l for l in self.item() if l.project == "staging"]
        self.assertEqual((line.state, line.item), ("WARN", "keypair"))
        self.assertIn("init-keyring", line.detail)

    def test_a_valid_pair_is_ok_with_the_key_id_and_the_16_hex_fingerprint_and_no_key(self):
        self.put("worker", "credential_keyring", "k1 %s\n" % b64u(SCALAR))
        self.put("web", "credential_public_key", "k1 %s\n" % b64u(PUBLIC))
        (line,) = [l for l in self.item() if l.project == "staging"]
        self.assertEqual(line.state, "OK")
        self.assertEqual(line.detail, "k1, fingerprint %s" % hashlib.sha256(PUBLIC).hexdigest()[:16])
        self.assertNotIn(b64u(SCALAR), str(line))
        self.assertNotIn(b64u(PUBLIC), str(line))

    def test_one_half_only_is_red_and_names_the_missing_half(self):
        self.put("worker", "credential_keyring", "k1 %s\n" % b64u(SCALAR))
        self.put("web", "credential_public_key", "none\n")
        (line,) = [l for l in self.item() if l.project == "staging"]
        self.assertEqual((line.state, "web"), ("RED", "web"))
        self.assertIn("only the worker half", line.detail)

    def test_a_public_line_for_another_key_id_is_red(self):
        self.put("worker", "credential_keyring", "k1 %s\nk2 %s\n" % (b64u(SCALAR), b64u(SCALAR[::-1])))
        self.put("web", "credential_public_key", "k1 %s\n" % b64u(PUBLIC))
        (line,) = [l for l in self.item() if l.project == "staging"]
        self.assertEqual(line.state, "RED")
        self.assertIn("newest is k2", line.detail)

    def test_the_legacy_placeholder_is_red(self):
        self.put("worker", "credential_keyring", base64.b64encode(SCALAR).decode() + "\n")
        self.put("web", "credential_public_key", "none\n")
        (line,) = [l for l in self.item() if l.project == "staging"]
        self.assertEqual((line.state, "placeholder" in line.detail), ("RED", True))

    def test_a_malformed_file_is_red_and_its_content_is_not_shown(self):
        self.put("worker", "credential_keyring", "k1 SECRETISH\n")
        self.put("web", "credential_public_key", "none\n")
        (line,) = [l for l in self.item() if l.project == "staging"]
        self.assertEqual(line.state, "RED")
        self.assertNotIn("SECRETISH", str(line))

    def test_a_planted_scalar_is_in_no_status_output_and_nothing_is_derived_from_it(self):
        self.put("worker", "credential_keyring", "k1 %s\n" % b64u(SCALAR))
        self.put("web", "credential_public_key", "k1 %s\n" % b64u(PUBLIC))
        r, lines = self.lines()
        fp = hashlib.sha256(PUBLIC).hexdigest()[:16]
        self.assertTrue(any(fp in l for l in lines), r.out)  # the positive control: the line is there and shows the fingerprint
        for form in (b64u(SCALAR), SCALAR.hex(), base64.b64encode(SCALAR).decode(), b64u(PUBLIC)):
            self.assertNotIn(form[:12], r.out + r.err)  # a 12-character prefix: the screen cuts a line at 80 characters, so a whole-value check could miss a leak that is cut
        self.assertEqual([c["argv"] for c in r.runner.calls if "openssl" in " ".join(c["argv"])], [])  # status never derives and runs no child with it
        for line in self.item():  # the unrendered text too: the screen cuts a line at 80 characters, a leak past it would not show above
            for form in (b64u(SCALAR), SCALAR.hex(), base64.b64encode(SCALAR).decode(), b64u(PUBLIC)):
                self.assertNotIn(form, str(line))

    def test_status_shows_the_line_and_a_warn_does_not_make_it_red(self):
        for root in (STAGING, PROD):
            self.put("worker", "credential_keyring", "none\n", root)
            self.put("web", "credential_public_key", "none\n", root)
        r, lines = self.lines()
        self.assertEqual(len(lines), 2, r.out)
        self.assertTrue(all(l.startswith("WARN") for l in lines))
        self.assertEqual([l for l in r.out.splitlines() if l.startswith("RED") and " keypair " in l], [])


if __name__ == "__main__":
    unittest.main()
