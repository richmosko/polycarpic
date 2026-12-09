"""POLY-205 init-keyring: the credential key pair made on the box (ruling §7). The keyring (worker) gets `k1 <scalar>`, web gets `k1 <public key>`, both 0440 in a
0750 directory; the private half reaches openssl on a pipe only and appears in no output, argument, environment or log; a valid keyring is left alone."""
import base64
import hashlib
import os
import shutil
import stat
import subprocess
import sys
import unittest
from unittest import mock

from base import OPS, OpsTest, Runner

P = 2 ** 255 - 19
A24 = 121665
STAGING = "/etc/polycarpic/staging-secrets"
PROD = "/etc/polycarpic/secrets"
SPKI_PREFIX = bytes.fromhex("302a300506032b656e032100")


def x25519(k, u):
    """RFC 7748 §5, the test's oracle for what openssl must compute."""
    k = bytearray(k)
    k[0] &= 248
    k[31] &= 127
    k[31] |= 64
    k = int.from_bytes(k, "little")
    x1, x2, z2, x3, z3, swap = int.from_bytes(u, "little") & (2 ** 255 - 1), 1, 0, int.from_bytes(u, "little") & (2 ** 255 - 1), 1, 0
    for t in range(254, -1, -1):
        bit = (k >> t) & 1
        swap ^= bit
        if swap:
            x2, x3, z2, z3 = x3, x2, z3, z2
        swap = bit
        a, aa = (x2 + z2) % P, 0
        aa = a * a % P
        b = (x2 - z2) % P
        bb = b * b % P
        e = (aa - bb) % P
        c, d = (x3 + z3) % P, (x3 - z3) % P
        da, cb = d * a % P, c * b % P
        x3, z3 = (da + cb) ** 2 % P, x1 * ((da - cb) ** 2) % P
        x2, z2 = aa * bb % P, e * (aa + A24 * e) % P
    if swap:
        x2, x3, z2, z3 = x3, x2, z3, z2
    return (x2 * pow(z2, P - 2, P) % P).to_bytes(32, "little")


BASE = (9).to_bytes(32, "little")


def fake_openssl(argv, stdin):
    """What `openssl pkey -pubout` prints for a PEM PKCS#8 X25519 key on stdin."""
    body = "".join(l for l in stdin.splitlines() if not l.startswith("-----"))
    der = base64.b64decode(body)
    assert der[:16] == bytes.fromhex("302e020100300506032b656e04220420") and len(der) == 48, "not the keyring's PKCS#8 wrapper"
    spki = SPKI_PREFIX + x25519(der[16:], BASE)
    return 0, pem("PUBLIC", spki), ""


def pem(kind, der):
    """PEM text built from parts, so no line of this file reads as a key block to a secret scanner."""
    return "-" * 5 + "BEGIN " + kind + " KEY" + "-" * 5 + "\n" + base64.b64encode(der).decode() + "\n" + "-" * 5 + "END " + kind + " KEY" + "-" * 5 + "\n"


def b64u(raw):
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


class InitKeyring(OpsTest):
    def setUp(self):
        super().setUp()
        if str(OPS) not in sys.path:
            sys.path.insert(0, str(OPS))
        from lib import compose
        self.compose = compose
        self.seen_owner = []

        def owner(fd, path):
            self.seen_owner.append(path)
            svc = path.rsplit("/", 1)[1]
            return os.getuid(), compose.gid("staging" if "staging" in path else "prod", svc)

        self.owner = owner

    def runner(self, openssl=True):
        r = Runner(None)
        if openssl:
            r.on(["openssl", "pkey", "-pubout"], fn=fake_openssl)
        return r

    def go(self, *args, runner=None, **kw):
        return self.host.go("init-keyring", *args, runner=runner or self.runner(), ctx_extra={"owner_of": self.owner}, **kw)

    def ring(self, staging=True):
        return self.host.p("%s/worker/credential_keyring" % (STAGING if staging else PROD))

    def pub(self, staging=True):
        return self.host.p("%s/web/credential_public_key" % (STAGING if staging else PROD))

    def put(self, name, svc, text, staging=True, mode=0o440):
        try:
            os.unlink(str(self.host.p("%s/%s/%s" % (STAGING if staging else PROD, svc, name))))
        except FileNotFoundError:
            pass
        return self.host.write("%s/%s/%s" % (STAGING if staging else PROD, svc, name), text, mode)

    def make_pair(self, **kw):
        r = self.go("--staging", **kw)
        self.assertEqual(r.rc, 0, r.err)
        return r

    # ---- the oracle itself ----
    def test_the_oracle_matches_rfc_7748_section_6_1(self):
        alice = bytes.fromhex("77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a")
        self.assertEqual(x25519(alice, BASE).hex(), "8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a")

    # ---- making the pair ----
    def test_an_absent_pair_gets_k1_in_both_files_0440_and_the_public_half_matches(self):
        self.put("credential_public_key", "web", "none\n")
        r = self.make_pair()
        ring, pub = self.ring().read_text(), self.pub().read_text()
        self.assertRegex(ring, r"\Ak1 [A-Za-z0-9_-]{43}\n\Z")
        kid, scalar = ring.split()
        self.assertEqual(pub, "k1 %s\n" % b64u(x25519(base64.urlsafe_b64decode(scalar + "="), BASE)))
        for f in (self.ring(), self.pub()):
            self.assertEqual(stat.S_IMODE(f.stat().st_mode), 0o440)
        self.assertEqual([c[1] for c in r.chowns], [0, 0])
        self.assertEqual(sorted(c[2] for c in r.chowns), [10101, 10102])

    def test_the_legacy_staging_placeholder_is_replaced_without_a_flag(self):
        self.put("credential_keyring", "worker", "Zm9vYmFyZm9vYmFyZm9vYmFyZm9vYmFyZm9vYmFyZm9v\n"[:43] + "=\n")
        self.put("credential_public_key", "web", "none\n")
        self.make_pair()
        self.assertRegex(self.ring().read_text(), r"\Ak1 [A-Za-z0-9_-]{43}\n\Z")

    def test_a_none_keyring_and_an_absent_public_file_are_both_made(self):
        self.put("credential_keyring", "worker", "none\n")
        self.make_pair()
        self.assertEqual(self.pub().read_text().split()[0], "k1")

    def test_prod_uses_the_prod_tree_and_gids_and_no_staging_flag_in_the_tail(self):
        r = self.go()
        self.assertEqual(r.rc, 0, r.err)
        self.assertTrue(self.ring(False).exists() and not self.ring().exists())
        self.assertEqual(sorted(c[2] for c in r.chowns), [10001, 10002])
        self.assertIn("run: sudo polycarpic-ops restart worker web", r.out)

    def test_the_staging_tail_names_the_restart_and_the_fingerprint_is_16_hex_of_the_public_bytes(self):
        r = self.make_pair()
        pub = base64.urlsafe_b64decode(self.pub().read_text().split()[1] + "=")
        self.assertIn("fingerprint %s" % hashlib.sha256(pub).hexdigest()[:16], r.out)
        self.assertIn("run: sudo polycarpic-ops restart --staging worker web", r.out)

    # ---- the private half is never shown ----
    def test_the_private_half_is_in_no_output_argument_environment_or_log(self):
        r = self.make_pair()
        scalar = self.ring().read_text().split()[1]
        raw = base64.urlsafe_b64decode(scalar + "=")
        for text in (r.out, r.err):
            self.assertNotIn(scalar, text)
            self.assertNotIn(raw.hex(), text)
            self.assertNotIn(base64.b64encode(raw).decode(), text)
        for c in r.runner.calls:
            self.assertEqual(c["argv"], ["/usr/bin/openssl", "pkey", "-pubout"])  # no key in an argument
            self.assertNotIn(scalar, repr(c["env"]))
        self.assertEqual(len(r.runner.calls), 1)

    def test_owner_and_mode_are_set_before_the_first_key_byte_lands(self):  # KP2
        events = []
        real_write, real_fchmod = os.write, os.fchmod

        def spy_write(fd, data):
            if b"k1 " in bytes(data):
                events.append(("write", stat.S_IMODE(os.fstat(fd).st_mode), len(seen_chowns)))
            return real_write(fd, data)

        def spy_fchmod(fd, mode):
            events.append(("fchmod", mode, len(seen_chowns)))
            return real_fchmod(fd, mode)

        seen_chowns = []

        class Chowns(list):
            def append(self, item):
                seen_chowns.append(item)
                super().append(item)

        with mock.patch.object(os, "write", spy_write), mock.patch.object(os, "fchmod", spy_fchmod):
            r = self.go("--staging", on_ready=lambda res: setattr(res, "chowns", Chowns()))
        self.assertEqual(r.rc, 0, r.err)
        writes = [e for e in events if e[0] == "write"]
        self.assertEqual(len(writes), 2)  # a control that the spy sees both halves
        for _, mode, chowns_done in writes:
            self.assertEqual(mode, 0o440)  # the file is 0440 when its first byte lands, not 0600 or whatever the umask gave
            self.assertGreaterEqual(chowns_done, 1)  # and the chown to root:<gid> has already been called
        first = [i for i, e in enumerate(events) if e[0] == "write"][0]
        self.assertTrue(any(e[0] == "fchmod" and e[1] == 0o440 for e in events[:first]))

    def test_the_scalar_is_in_no_other_file_under_the_root(self):  # KP1
        r = self.make_pair()
        scalar = self.ring().read_text().split()[1]
        forms = [scalar.encode(), base64.urlsafe_b64decode(scalar + "=").hex().encode(), base64.b64encode(base64.urlsafe_b64decode(scalar + "=")),
                 base64.urlsafe_b64decode(scalar + "=")]
        holders = []
        for dirpath, _, files in os.walk(str(self.host.root)):
            for n in files:
                f = os.path.join(dirpath, n)
                if os.path.islink(f):
                    continue
                data = open(f, "rb").read()
                if any(form in data for form in forms):
                    holders.append(os.path.relpath(f, str(self.host.root)))
        self.assertEqual(holders, ["etc/polycarpic/staging-secrets/worker/credential_keyring"])  # the keyring itself is the positive control; no temp, log or copy
        self.assertEqual([n for n in os.listdir(str(self.ring().parent)) if n.startswith(".")], [])

    def test_openssl_failing_echoes_none_of_its_stderr_or_stdout(self):  # KP1
        r = Runner(None)
        r.on(["openssl", "pkey", "-pubout"], code=1, out="OUT-LEAK-7f3a", err="ERR-LEAK-9c1d: bad key")
        res = self.go("--staging", runner=r)
        self.assertEqual(res.rc, 1)
        for text in (res.out, res.err):
            self.assertNotIn("LEAK", text)
        self.assertIn("openssl could not derive the public key", res.err)  # the fixed text

    def test_no_terminal_is_needed_and_nothing_is_asked(self):
        r = self.make_pair(tty=False)
        self.assertEqual((r.prompts, r.confirms), ([], []))

    # ---- what it leaves alone ----
    def test_a_valid_pair_is_left_as_it_is_exit_0_and_says_so(self):
        self.make_pair()
        before = (self.ring().read_bytes(), self.pub().read_bytes())
        r = self.go("--staging")
        self.assertEqual(r.rc, 0, r.err)
        self.assertIn("nothing changed", r.out)
        self.assertEqual((self.ring().read_bytes(), self.pub().read_bytes()), before)
        self.assertEqual(r.chowns, [])

    def test_a_valid_keyring_with_a_none_public_file_gets_only_the_public_line(self):
        self.make_pair()
        ring = self.ring().read_bytes()
        pub = self.pub().read_bytes()
        self.put("credential_public_key", "web", "none\n")
        r = self.go("--staging")
        self.assertEqual(r.rc, 0, r.err)
        self.assertEqual((self.ring().read_bytes(), self.pub().read_bytes()), (ring, pub))
        self.assertEqual(len(r.chowns), 1)

    def test_the_newest_key_is_the_last_line_and_the_public_line_follows_it(self):
        self.make_pair()
        second = b64u(bytes(range(32)))
        self.put("credential_keyring", "worker", self.ring().read_text() + "k2 %s\n" % second)
        self.put("credential_public_key", "web", "none\n")
        self.go("--staging")
        self.assertEqual(self.pub().read_text(), "k2 %s\n" % b64u(x25519(bytes(range(32)), BASE)))
        self.assertEqual(self.ring().read_text().count("\n"), 2)

    def test_a_public_line_that_does_not_match_the_newest_key_changes_nothing_exit_1(self):
        self.make_pair()
        other = "k1 %s\n" % b64u(bytes(32))
        self.put("credential_public_key", "web", other)
        before = self.ring().read_bytes()
        r = self.go("--staging")
        self.assertEqual(r.rc, 1)
        self.assertIn("does not match", r.err)
        self.assertEqual((self.ring().read_bytes(), self.pub().read_text()), (before, other))

    def test_a_keyring_that_is_neither_valid_nor_off_nor_the_placeholder_is_not_touched(self):
        for junk in ("k1 short\n", "hello world\n", "k1 " + b64u(bytes(32)) + "\nk1 " + b64u(bytes(32)) + "\n", "\n"):
            self.put("credential_keyring", "worker", junk)
            r = self.go("--staging")
            self.assertEqual(r.rc, 1, junk)
            self.assertEqual(self.ring().read_text(), junk)
            self.assertFalse(self.pub().exists())
            if junk.strip():
                self.assertNotIn(junk.strip(), r.out + r.err)  # a refused file's content is never echoed

    def test_a_bad_public_file_is_not_touched(self):
        self.put("credential_public_key", "web", "garbage\n")
        r = self.go("--staging")
        self.assertEqual(r.rc, 1)
        self.assertEqual(self.pub().read_text(), "garbage\n")
        self.assertFalse(self.ring().exists())

    # ---- refusals ----
    def test_a_file_with_the_wrong_mode_is_refused_and_never_read(self):
        self.put("credential_keyring", "worker", "none\n", mode=0o644)
        r = self.go("--staging")
        self.assertEqual(r.rc, 1)
        self.assertIn("0644", r.err)

    def test_a_link_in_place_of_the_file_is_refused(self):
        os.symlink("/etc/passwd", str(self.ring()))
        r = self.go("--staging")
        self.assertEqual(r.rc, 1)
        self.assertEqual(os.readlink(str(self.ring())), "/etc/passwd")

    def test_a_service_directory_with_the_wrong_mode_or_owner_says_run_provision_exit_4(self):
        os.chmod(str(self.host.p(STAGING + "/worker")), 0o755)
        r = self.go("--staging")
        self.assertEqual(r.rc, 4)
        self.assertIn("run provision", r.err)
        self.assertFalse(self.pub().exists())
        os.chmod(str(self.host.p(STAGING + "/worker")), 0o750)
        self.owner = lambda fd, path: (os.getuid(), 1)  # a directory in the wrong group
        self.assertEqual(self.go("--staging").rc, 4)

    def test_a_missing_directory_is_exit_4(self):
        shutil.rmtree(str(self.host.p(STAGING + "/web")))
        self.assertEqual(self.go("--staging").rc, 4)
        self.assertFalse(self.ring().exists())

    def test_openssl_failing_writes_nothing(self):
        r = Runner(None)
        r.on(["openssl", "pkey", "-pubout"], code=1, err="no such algorithm")
        out = self.go("--staging", runner=r)
        self.assertEqual(out.rc, 1)
        self.assertFalse(self.ring().exists() or self.pub().exists())

    def test_set_secret_refuses_both_names_and_names_init_keyring(self):
        for name in ("credential_keyring", "credential_public_key"):
            r = self.host.go("set-secret", "--staging", name)
            self.assertEqual(r.rc, 2)
            self.assertIn("init-keyring", r.err)

    def test_it_is_listed_in_help(self):
        self.assertIn("init-keyring", self.host.go("help").out)


@unittest.skipUnless(shutil.which("openssl"), "no openssl")
class RealOpenssl(unittest.TestCase):
    """The same derivation, through the box's real openssl: the fake above is only as good as this."""

    def test_openssl_pkey_pubout_gives_the_rfc_oracle_for_the_keyrings_own_wrapper(self):
        scalar = bytes(range(1, 33))
        text = pem("PRIVATE", bytes.fromhex("302e020100300506032b656e04220420") + scalar)
        p = subprocess.run([shutil.which("openssl"), "pkey", "-pubout"], input=text, capture_output=True, text=True)
        if p.returncode != 0:
            self.skipTest("this openssl has no X25519")
        spki = base64.b64decode("".join(l for l in p.stdout.splitlines() if not l.startswith("-----")))
        self.assertEqual(spki, SPKI_PREFIX + x25519(scalar, BASE))


if __name__ == "__main__":
    unittest.main()
