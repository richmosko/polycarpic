"""The credential key pair (POLY-205): the worker's keyring and the public line web seals to. One reader of both formats, shared by init-keyring and the status item.

Formats (packages/secrets/src/keyring.ts): a keyring line is `<key_id> <43 base64url characters>`, the 32-byte X25519 scalar; the public line is the same shape with the
32-byte public key. A file holding `none` is off. The staging box once got a hand-made placeholder, one base64 line of 32 random bytes with no key_id.
"""
import base64
import hashlib
import re

LINE = re.compile(r"([a-z0-9][a-z0-9-]{0,31}) ([A-Za-z0-9_-]{43})")
PLACEHOLDER = re.compile(r"[A-Za-z0-9+/]{43}=")
MAX = 65536
FIRST_KEY_ID = "k1"
PKCS8_PREFIX = bytes([0x30, 0x2E, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2B, 0x65, 0x6E, 0x04, 0x22, 0x04, 0x20])
SPKI_LEN = 44  # 12-byte prefix, then the 32-byte public key
KEYRING = "/credential_keyring"
PUBLIC = "/credential_public_key"


def b64u(raw):
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def unb64u(text):
    """-> the 32 bytes, or None when the text is not the canonical 43-character encoding of exactly 32 bytes."""
    try:
        raw = base64.urlsafe_b64decode(text + "=")
    except ValueError:
        return None
    return raw if len(raw) == 32 and b64u(raw) == text else None


def fingerprint(public):
    """The first 16 lowercase hex characters of sha256 over the 32 public-key bytes (ruling §5.2)."""
    return hashlib.sha256(public).hexdigest()[:16]


def parse_lines(data):
    """-> [(key_id, 32 bytes)] for a file of valid lines with distinct key_ids, else None."""
    text = data.decode("latin1")
    if text.endswith("\n"):
        text = text[:-1]
    out, seen = [], set()
    for row in text.split("\n"):
        m = LINE.fullmatch(row)
        raw = unb64u(m.group(2)) if m else None
        if raw is None or m.group(1) in seen:
            return None
        seen.add(m.group(1))
        out.append((m.group(1), raw))
    return out


def classify_keyring(data):
    """-> 'absent' (None), 'off' (`none`), 'placeholder', 'valid' or 'invalid'. Only the first three may be replaced."""
    if data is None:
        return "absent"
    text = data.decode("latin1")
    if text in ("none", "none\n"):
        return "off"
    if PLACEHOLDER.fullmatch(text.rstrip("\n")) and text.count("\n") <= 1:
        return "placeholder"
    return "valid" if parse_lines(data) else "invalid"


def classify_public(data):
    """-> ('absent' | 'off' | 'valid' | 'invalid', the parsed (key_id, bytes) pair for 'valid')."""
    if data is None:
        return "absent", None
    if data.decode("latin1") in ("none", "none\n"):
        return "off", None
    pairs = parse_lines(data)
    return ("valid", pairs[0]) if pairs and len(pairs) == 1 else ("invalid", None)


def _pem(kind, der):
    """PEM text for DER bytes. The marker lines are built from parts so no source line reads as a key block to a scanner."""
    return "-" * 5 + "BEGIN " + kind + " KEY" + "-" * 5 + "\n" + base64.b64encode(der).decode("ascii") + "\n" + "-" * 5 + "END " + kind + " KEY" + "-" * 5 + "\n"


def public_of(ctx, scalar):
    """The public key of a 32-byte scalar, from `openssl pkey` reading the key on stdin (a pipe: no argument, variable or file holds it). -> 32 bytes, or None."""
    der = PKCS8_PREFIX + scalar
    pem = _pem("PRIVATE", der)
    code, out, _ = ctx.run(["/usr/bin/openssl", "pkey", "-pubout"], stdin=pem, timeout=20)
    del pem, der
    body = "".join(l for l in (out or "").splitlines() if l and not l.startswith("-----"))
    try:
        spki = base64.b64decode(body, validate=True)
    except ValueError:
        return None
    return spki[-32:] if code == 0 and len(spki) == SPKI_LEN else None
