"""init-keyring: make the credential key pair on the box, once per environment (POLY-205).

The worker's keyring gets one private key, `k1`, and web's public file gets the matching public line. The private half is made here, handed to openssl on a
pipe and written to its file; it is never printed, never an argument, never in a log. A valid keyring is left as it is (no --replace in this release).
"""
import os
import secrets as _random
import stat

from lib import compose, keypair

HELP = "make the credential key pair (private half to the worker, public line to web); never prints the private half (--staging for staging)"
ROOT = {"prod": "/etc/polycarpic/secrets", "staging": "/etc/polycarpic/staging-secrets"}


def add_arguments(parser):
    parser.add_argument("--staging", action="store_true")


def _open_dir(ctx, project, svc):
    logical = "%s/%s" % (ROOT[project], svc)
    want = compose.gid(project, svc)
    try:
        dfd = os.open(ctx.p(logical), os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    except OSError:
        ctx.err("init-keyring: %s is missing or a link: run provision" % logical)
        return None
    st = os.fstat(dfd)
    uid, gid = ctx.owner_of(dfd, logical)
    if uid != ctx.trusted_uid or gid != want or stat.S_IMODE(st.st_mode) != 0o750:
        os.close(dfd)
        ctx.err("init-keyring: %s is not root:%d 0750: run provision" % (logical, want))
        return None
    return dfd, logical, want


def _read(dfd, name):
    """-> (bytes or None, reason or None). Opens without following a link; a file that is not a regular 0440 one is a reason and is never read."""
    try:
        fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=dfd)
    except FileNotFoundError:
        return None, None
    except OSError:
        return None, "is not readable (a link?)"
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode) or st.st_size > keypair.MAX:
            return None, "is not a regular file of a sane size"
        if stat.S_IMODE(st.st_mode) != 0o440:
            return None, "has mode %04o, not 0440" % stat.S_IMODE(st.st_mode)
        return os.read(fd, keypair.MAX + 1), None
    finally:
        os.close(fd)


def _write(ctx, dfd, name, data, gid):
    tmp = ".%s.tmp-%s" % (name, _random.token_hex(8))
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o440, dir_fd=dfd)
    try:
        ctx.chown(fd, 0, gid)
        os.fchmod(fd, 0o440)
        os.write(fd, data)
        os.fsync(fd)
        os.close(fd)
        fd = None
        os.rename(tmp, name, src_dir_fd=dfd, dst_dir_fd=dfd)
        os.fsync(dfd)
    except OSError:
        if fd is not None:
            os.close(fd)
        try:
            os.unlink(tmp, dir_fd=dfd)
        except OSError:
            pass
        raise


def run(args, ctx):
    project = "staging" if args.staging else "prod"
    wd = _open_dir(ctx, project, "worker")
    if wd is None:
        return 4
    try:
        bd = _open_dir(ctx, project, "web")
        if bd is None:
            return 4
        try:
            return _run(ctx, "--staging " if args.staging else "", wd, bd)
        finally:
            os.close(bd[0])
    finally:
        os.close(wd[0])


def _run(ctx, flag, wd, bd):
    (wfd, wlog, wgid), (bfd, blog, bgid) = wd, bd
    ring, why = _read(wfd, "credential_keyring")
    if why:
        ctx.err("init-keyring: %s%s %s; not touching it" % (wlog, keypair.KEYRING, why))
        return 1
    pub, why = _read(bfd, "credential_public_key")
    if why:
        ctx.err("init-keyring: %s%s %s; not touching it" % (blog, keypair.PUBLIC, why))
        return 1
    state = keypair.classify_keyring(ring)
    pstate, pair = keypair.classify_public(pub)
    if state == "invalid":
        ctx.err("init-keyring: the keyring is neither empty, `none`, the old placeholder nor a valid keyring; not touching it")
        return 1
    if pstate == "invalid":
        ctx.err("init-keyring: the public file is not `none` or one `<key_id> <key>` line; not touching it")
        return 1
    if state == "valid":
        key_id, scalar = keypair.parse_lines(ring)[-1]  # the newest key is the last line
    else:
        key_id, scalar = keypair.FIRST_KEY_ID, os.urandom(32)
    public = keypair.public_of(ctx, scalar)
    if public is None:
        ctx.err("init-keyring: openssl could not derive the public key; nothing written")
        return 1
    if pstate == "valid" and pair != (key_id, public):
        ctx.err("init-keyring: the public line does not match the keyring's newest key; not changing either")
        return 1
    wrote = []
    try:
        if state != "valid":
            _write(ctx, wfd, "credential_keyring", ("%s %s\n" % (key_id, keypair.b64u(scalar))).encode("ascii"), wgid)
            wrote.append("%s%s (worker, 0440 root:%d)" % (wlog, keypair.KEYRING, wgid))
        del scalar
        if pstate != "valid":
            _write(ctx, bfd, "credential_public_key", ("%s %s\n" % (key_id, keypair.b64u(public))).encode("ascii"), bgid)
            wrote.append("%s%s (web, 0440 root:%d)" % (blog, keypair.PUBLIC, bgid))
    except OSError as err:
        ctx.err("init-keyring: write failed (%s); run it again" % (err.strerror or "error"))
        return 1
    fp = keypair.fingerprint(public)
    if not wrote:
        ctx.out("init-keyring: the key pair is in place (key_id %s, fingerprint %s); nothing changed" % (key_id, fp))
        return 0
    for w in wrote:
        ctx.out("written: " + w)
    ctx.out("init-keyring: key_id %s, fingerprint %s; run: sudo polycarpic-ops restart %sworker web" % (key_id, fp, flag))
    return 0
