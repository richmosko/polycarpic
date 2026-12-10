"""status item keypair: the credential key pair of each project (POLY-205). Never prints a key; the only value shown is the public key's fingerprint.

Both files `none` or absent: WARN, links are switched off (the pair is optional until a provider is connected). One half only, a half that is not
well formed, or a public line naming another key_id than the keyring's newest: RED, because web would seal to a key the worker does not hold.
The keyring is read in this process for its key_ids alone; no key byte is kept, printed or logged.
"""
from lib import keypair
from lib.out import Line

PROJECTS = ("prod", "staging")
ROOT = {"prod": "/etc/polycarpic/secrets", "staging": "/etc/polycarpic/staging-secrets"}


def _read(ctx, path):
    try:
        with open(ctx.p(path), "rb") as fh:
            return fh.read(keypair.MAX + 1)
    except FileNotFoundError:
        return None
    except OSError:
        return b"\x00unreadable"


def _one(ctx, project):
    root = ROOT[project]
    ring, pub = _read(ctx, root + "/worker" + keypair.KEYRING), _read(ctx, root + "/web" + keypair.PUBLIC)
    if ring is None and pub is None:
        return None  # a box whose secrets were never provisioned has other items to say so
    state = keypair.classify_keyring(ring)
    pstate, pair = keypair.classify_public(pub)
    if state in ("absent", "off") and pstate in ("absent", "off"):
        return Line("WARN", "keypair", project, "off: links switched off; run init-keyring")
    if state == "placeholder":
        return Line("RED", "keypair", project, "keyring is the old placeholder: run init-keyring")
    if state == "invalid" or pstate == "invalid":
        return Line("RED", "keypair", project, "%s is not well formed" % ("keyring" if state == "invalid" else "public line"))
    if state != "valid" or pstate != "valid":
        return Line("RED", "keypair", project, "only the %s half is set: run init-keyring" % ("worker" if state == "valid" else "web"))
    newest = keypair.parse_lines(ring)[-1][0]
    if pair[0] != newest:
        return Line("RED", "keypair", project, "public line names %s, the keyring's newest is %s" % (pair[0], newest))
    return Line("OK", "keypair", project, "%s, fingerprint %s" % (newest, keypair.fingerprint(pair[1])))


def run(ctx):
    return [x for x in (_one(ctx, p) for p in PROJECTS) if x is not None]
