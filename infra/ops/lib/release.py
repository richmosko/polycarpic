"""The release machinery of `deploy` (POLY-100 R2-R4, R10): state files, the log, candidates, verification, the bundle as data.

Every value read from GitHub or a registry is matched against a fixed pattern before use; a miss is the refusal `malformed`.
Nothing here runs anything out of a release directory.
"""
import hashlib
import io
import json
import os
import re
import stat
import sys
import tarfile

from lib import ts

SLUG = "richmosko/polycarpic"
REGISTRY = "ghcr.io/" + SLUG
REPO_URL = "https://github.com/" + SLUG
BUILD_PATH = ".github/workflows/build.yml"
SIGNER = SLUG + "/" + BUILD_PATH
STATE = "/var/lib/polycarpic/state/deploy"
RELEASES = "/opt/polycarpic/releases"
TOKEN = "/etc/polycarpic/secrets/host/github_read_token"
SIGNERS = "/etc/polycarpic/allowed_signers"
TAGS_GIT = STATE + "/tags.git"
SIBLINGS = ("postgres", "tools", "caddy")
IMAGE_KEYS = ("POLY_POSTGRES_IMAGE", "POLY_TOOLS_IMAGE", "POLY_CADDY_IMAGE")
LABEL = "org.opencontainers.image.revision"
EVENTS = ("candidate", "verified", "refused", "transient", "busy", "quarantined", "not-newer", "premigration-set", "migrated", "up", "healthy",
          "rolled-back", "rollback-unhealthy", "edge-probe-baseline", "help", "render-error")

DIGEST = re.compile(r"sha256:[0-9a-f]{64}")
SHA = re.compile(r"[0-9a-f]{40}")
RUN_ID = re.compile(r"[0-9]{1,20}")
TAG = re.compile(r"v1\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)")
BODY = re.compile(r"digest: (sha256:[0-9a-f]{64})")
MAX_FILE = 1 << 20
MAX_TREE = 8 << 20
MAX_TAR = 64 << 20
MAX_MEMBERS = 512
MAX_NAME = 200


class Refusal(Exception):
    def __init__(self, name, quarantine=False, code=1):
        Exception.__init__(self, name)
        self.name, self.quarantine, self.code = name, quarantine, code
        self.help_lines = None


class Transient(Exception):
    pass


# ---- state (R10): root 0755 directories, root 0644 files, tmp + rename ----
def sdir(ctx, project):
    d = ctx.p("%s/%s" % (STATE, project))
    os.makedirs(d, mode=0o755, exist_ok=True)
    return d


def read(ctx, project, name):
    """A state file's text. Only a missing file is absent (None); any other error is the refusal `state` (F5, S17)."""
    path = os.path.join(sdir(ctx, project), name)
    try:
        with open(path, "rb") as fh:
            return fh.read(1 << 20).decode("utf-8", "replace")
    except FileNotFoundError:
        return None
    except OSError:
        raise Refusal("state")


def write(ctx, path, text, mode=0o644):
    tmp = "%s.tmp-%d" % (path, os.getpid())
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW, mode)
    with os.fdopen(fd, "w") as fh:
        fh.write(text)
        fh.flush()
        os.fsync(fh.fileno())
    os.chmod(tmp, mode)
    os.replace(tmp, path)
    dfd = os.open(os.path.dirname(path) or ".", os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(dfd)
    finally:
        os.close(dfd)


def put(ctx, project, name, text):
    write(ctx, os.path.join(sdir(ctx, project), name), text)


def now_utc(ctx):
    return ctx.now().strftime("%Y-%m-%dT%H:%M:%SZ")


def log(ctx, project, event, *fields):
    assert event in EVENTS, event
    line = "%s %s %s" % (now_utc(ctx), event, " ".join(fields))
    path = os.path.join(sdir(ctx, project), "deploy.log")
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_APPEND | os.O_NOFOLLOW, 0o644)
    with os.fdopen(fd, "a") as fh:
        fh.write(line.rstrip() + "\n")


def alert(ctx, project, name, text=()):
    """Line 1 is `<UTC> <name>`; any further lines are the operator text of a guard refusal (R10)."""
    put(ctx, project, "alert", "%s %s\n" % (now_utc(ctx), name) + "".join(l + "\n" for l in text))


def clear_alert(ctx, project):
    try:
        os.unlink(os.path.join(sdir(ctx, project), "alert"))
    except FileNotFoundError:
        pass


BUNDLE_ID = re.compile(r"(git|sha256)-[0-9a-f]{12}")


def bundle_id(ctx):
    """The installed ops bundle id (readlink of /opt/polycarpic/ops/current), or None when unreadable or malformed."""
    try:
        name = os.path.basename(os.readlink(ctx.p("/opt/polycarpic/ops/current")))
    except OSError:
        return None
    return name if BUNDLE_ID.fullmatch(name) else None


QLINE = re.compile(r"(sha256:[0-9a-f]{64}) ([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z) ([a-z0-9-]{1,40})( [^ ]{1,64})?")


LIFTING = ("guard-", "held-")  # reasons that lift with another installed bundle: a box fault is not the release's


def _quarantine_lines(ctx, project):
    """The quarantine file's lines, each checked; a malformed one stops the run with `state` and the file is never rewritten from a partial read (F5)."""
    text = read(ctx, project, "quarantine") or ""
    out = []
    for line in text.split("\n"):
        if line == "":
            continue
        m = QLINE.fullmatch(line)
        if not m:
            raise Refusal("state")
        out.append((m.group(1), m.group(3), (m.group(4) or "").strip()))
    return text, out


def quarantine(ctx, project, digest, reason):
    """A `guard-<rule>` or `held-<name>` line adds a fourth field, the installed bundle id: it lifts once another bundle is installed (R8, S18, POLY-160 R3)."""
    prev, lines = _quarantine_lines(ctx, project)
    extra = ""
    if reason.startswith(LIFTING):
        extra = " " + (bundle_id(ctx) or "-")
    if any(d == digest and r == reason and s == extra.strip() for d, r, s in lines):
        return  # idempotent per digest, reason and bundle id: a retried record adds no second line
    put(ctx, project, "quarantine", prev + "%s %s %s%s\n" % (digest, now_utc(ctx), reason, extra))


def quarantined(ctx, project):
    """The digests the poll skips. A digest with a non-guard reason is skipped for good; one with only `guard-<rule>` or `held-<name>` lines is skipped
    only while the installed bundle id equals the stored one; a missing or malformed id on either side keeps it."""
    _, lines = _quarantine_lines(ctx, project)
    now = bundle_id(ctx)
    held = {}
    for digest, reason, stored in lines:
        if reason.startswith(LIFTING):
            lifts = bool(stored and BUNDLE_ID.fullmatch(stored) and now and stored != now)
            held[digest] = held.get(digest, False) or not lifts
        else:
            held[digest] = True
    return set(d for d, h in held.items() if h)


TIME = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z")
TREE = re.compile(r"[0-9a-f]{64}")
EDGE_TAG_FULL = re.compile(r"edge-(0|[1-9][0-9]*)")


def load_pointer(ctx, project, name):
    """`current` / `previous`: -> dict(digest, tag, commit, tree, at), None when the file is absent. Present but unreadable or with any of the five
    fields wrong for the project (prod tag v1.*, edge tag edge-<n>, staging tag -; tree 64 hex; time well-formed) is the refusal `state` (F5, F6, S17)."""
    text = read(ctx, project, name)
    if text is None:
        return None
    if not text.endswith("\n") or text.count("\n") != 1:
        raise Refusal("state")
    parts = text[:-1].split(" ")
    if len(parts) != 5:
        raise Refusal("state")
    digest, tag, commit, tree, at = parts
    tag_ok = {"prod": bool(TAG.fullmatch(tag)), "edge": bool(EDGE_TAG_FULL.fullmatch(tag)), "staging": tag == "-"}.get(project, False)
    if not (DIGEST.fullmatch(digest) and SHA.fullmatch(commit) and tag_ok and TREE.fullmatch(tree) and TIME.fullmatch(at)):
        raise Refusal("state")
    return dict(digest=digest, tag=tag, commit=commit, tree=tree, at=at)


def save_pointer(ctx, project, name, p):
    put(ctx, project, name, "%s %s %s %s %s\n" % (p["digest"], p["tag"], p["commit"], p["tree"], p["at"]))


# ---- gh, git ----
def token(ctx):
    text = ts.read_text(ctx.p(TOKEN))
    if not text or not text.strip():
        raise Refusal("token", code=4)
    return text.strip()


def _gh_env(work):
    """gh's whole environment beyond the tool's fixed one, which is built from nothing, so no GH_DEBUG or DEBUG reaches it (they print headers, the
    token's included). The config directory is this run's own, root 0700 and empty."""
    cfg = os.path.join(work, "gh")
    os.makedirs(cfg, mode=0o700, exist_ok=True)
    return {"GH_CONFIG_DIR": cfg, "GH_NO_UPDATE_NOTIFIER": "1", "GH_PROMPT_DISABLED": "1"}


# gh's stderr is never printed or logged (POLY-104 F15): it can echo URLs, API bodies, headers and terminal escapes. A failed call reports its exit
# code and the first label of this list whose pattern matches; the label is the only thing taken from it.
GH_LABELS = (("rate-limit", r"rate limit"), ("http-401", r"HTTP 401\b"), ("http-403", r"HTTP 403\b"), ("http-404", r"HTTP 404\b"),
             ("no-attestations", r"no attestations? found"), ("verify-failed", r"verification failed|failed to verify"),
             ("network", r"dial tcp|no such host|connection (refused|reset)|network is unreachable|i/o timeout|TLS handshake timeout|error connecting to"))


def _gh_label(err):
    for label, pattern in GH_LABELS:
        if re.search(pattern, str(err or ""), re.I):
            return label
    return "other"


def gh(ctx, tok, work, argv, timeout=120):
    """gh gets the token in its own environment only (S6), and an empty config directory."""
    env = _gh_env(work)
    env["GH_TOKEN"] = tok
    try:
        code, out, err = ctx.run(["gh"] + argv, timeout=timeout, extra_env=env)
    except TimeoutError:
        raise Transient("gh timed out")
    if code != 0:
        ctx.err("gh: exit %d (%s)" % (code, _gh_label(err)))
    return code, out, ""


GH_VERSION_FILE = "infra/deploy/gh-version"


def check_gh_version(ctx, work):
    """Before any network call: the gh on the box is the pinned one. Missing, failing or any other version is the refusal `gh` (alert, exit 4, no
    quarantine): a box fault with a named fix, never `transient`. gh gets no token here, and a rollback does not ask."""
    try:
        with open(ctx.bundle(GH_VERSION_FILE), encoding="utf-8") as fh:
            want = fh.read(64).strip()
    except OSError:
        want = ""
    if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", want):
        want = None
    try:
        code, out, _ = ctx.run(["gh", "--version"], timeout=30, extra_env=_gh_env(work))
    except (TimeoutError, OSError):
        code, out = 1, ""
    match = re.match(r"gh version ([0-9]+\.[0-9]+\.[0-9]+)(?:[ \n]|$)", out) if code == 0 else None
    found = match.group(1) if match else None
    if want is not None and found == want:
        return
    ctx.err("deploy: gh: pinned %s, found %s; fix: sudo polycarpic-ops provision --stage host" % (want or "unreadable", found or "none"))
    raise Refusal("gh", code=4)


def gh_json(ctx, tok, work, path):
    code, out, err = gh(ctx, tok, work, ["api", path])
    if code != 0:
        raise Transient("gh api failed")
    try:
        return json.loads(out)
    except ValueError:
        raise Refusal("malformed")


GIT_ENV = {"GIT_CONFIG_GLOBAL": "/dev/null", "GIT_CONFIG_NOSYSTEM": "1", "GIT_TERMINAL_PROMPT": "0"}


def git(ctx, argv, timeout=120, extra=None):
    env = dict(GIT_ENV)
    env.update(extra or {})
    return ctx.run(["git", "-c", "credential.helper="] + argv, timeout=timeout, extra_env=env)


def tags_repo(ctx):
    path = ctx.p(TAGS_GIT)
    if not os.path.isdir(path):
        os.makedirs(os.path.dirname(path), mode=0o755, exist_ok=True)
        code, _, _ = git(ctx, ["init", "--bare", "-q", path])
        if code != 0:
            raise Transient("git init failed")
    return path


# ---- R2: the candidate ----
def staging_candidate(ctx, tok, work):
    """-> (digest, commit, run id). Accepts one run only after every field matches."""
    data = gh_json(ctx, tok, work, "repos/%s/actions/workflows/build.yml/runs?branch=main&status=success&per_page=1" % SLUG)
    runs = data.get("workflow_runs") if isinstance(data, dict) else None
    if not isinstance(runs, list) or not runs:
        raise Transient("no run")
    run = runs[0]
    if not isinstance(run, dict):
        raise Refusal("malformed")
    rid, sha = str(run.get("id", "")), run.get("head_sha", "")
    if not RUN_ID.fullmatch(rid) or not isinstance(sha, str) or not SHA.fullmatch(sha):
        raise Refusal("malformed")
    if run.get("head_branch") != "main" or run.get("event") not in ("push", "schedule") or run.get("path") != BUILD_PATH:
        raise Refusal("malformed")
    dest = os.path.join(work, "artifact")
    code, _, _ = gh(ctx, tok, work, ["run", "download", rid, "-R", SLUG, "-n", "image-" + sha, "-D", dest])
    if code != 0:
        raise Transient("download failed")
    text = ts.read_text(os.path.join(dest, "digest.txt"))
    if text is None or not re.fullmatch(r"sha256:[0-9a-f]{64}\n", text):
        raise Refusal("malformed")
    return text[:-1], sha, rid


def semver(tag):
    m = TAG.fullmatch(tag)
    return None if not m else (1, int(m.group(1)), int(m.group(2)))


def prod_candidate(ctx, tok, work):
    """-> (digest, tag): the highest semver among the well-formed releases, never the newest by date."""
    data = gh_json(ctx, tok, work, "repos/%s/releases?per_page=100" % SLUG)
    if not isinstance(data, list):
        raise Refusal("malformed")
    best = None
    for rel in data:
        if not isinstance(rel, dict) or rel.get("draft") or rel.get("prerelease"):
            continue
        tag = rel.get("tag_name")
        v = semver(tag) if isinstance(tag, str) else None
        if v is None:
            continue
        m = BODY.fullmatch(rel.get("body") if isinstance(rel.get("body"), str) else "")
        if not m:
            continue
        if best is None or v > best[0]:
            best = (v, tag, m.group(1))
    if best is None:
        raise Transient("no release")
    return best[2], best[1]


def tag_commit(ctx, tag):
    """V4: fetch the tag object into tags.git and verify its SSH signature against the installed signers. -> (commit, tag object's name)."""
    repo = tags_repo(ctx)
    ref = "refs/tags/" + tag
    code, _, _ = git(ctx, ["--git-dir", repo, "fetch", "--no-tags", REPO_URL, "+%s:%s" % (ref, ref)])
    if code != 0:
        raise Transient("tag fetch failed")
    code, out, _ = git(ctx, ["--git-dir", repo, "cat-file", "-t", ref])
    if code != 0 or out.strip() != "tag":
        raise Refusal("tag-signature", True)
    code, body, _ = git(ctx, ["--git-dir", repo, "cat-file", "tag", ref])
    if code != 0 or "-----BEGIN SSH SIGNATURE-----" not in body:
        raise Refusal("tag-signature", True)
    code, _, _ = git(ctx, ["--git-dir", repo, "-c", "gpg.format=ssh", "-c", "gpg.ssh.allowedSignersFile=" + ctx.p(SIGNERS), "verify-tag", ref])
    if code != 0:
        raise Refusal("tag-signature", True)
    head = body.split("\n\n", 1)[0].splitlines()
    objs = [l[7:] for l in head if l.startswith("object ")]
    if "type commit" not in head or len(objs) != 1 or not SHA.fullmatch(objs[0]):
        raise Refusal("tag-commit", True)
    if [l[4:] for l in head if l.startswith("tag ")] != [tag]:
        raise Refusal("tag-name", True)
    commit = objs[0]
    return commit


def descends(ctx, current_commit, commit):
    """Staging monotonic: C is `current`'s commit or descends from it (ancestry is part of the commit object)."""
    repo = tags_repo(ctx)
    code, _, _ = git(ctx, ["--git-dir", repo, "fetch", "--no-tags", "--filter=tree:0", REPO_URL, commit])
    if code != 0:
        raise Transient("commit fetch failed")
    code, _, _ = git(ctx, ["--git-dir", repo, "merge-base", "--is-ancestor", current_commit, commit])
    return code == 0


# ---- R3: verification ----
def attest(ctx, tok, work, name, digest, commit):
    argv = ["attestation", "verify", "oci://%s/%s@%s" % ("ghcr.io/richmosko", name, digest), "--repo", SLUG, "--signer-workflow", SIGNER,
            "--source-ref", "refs/heads/main", "--deny-self-hosted-runners", "--source-digest", commit, "--predicate-type",
            "https://slsa.dev/provenance/v1"]
    code, _, _ = gh(ctx, tok, work, argv)
    return code == 0


def pull_and_label(ctx, name, digest, commit, sibling=None):
    """V2 and V3: pull by digest, then the image must list the digest and carry the revision label equal to C."""
    ref = "ghcr.io/richmosko/%s@%s" % (name, digest)
    try:  # POLY-268: an image the box already holds by this digest is not pulled again
        code, out, _ = ctx.run(["docker", "image", "inspect", ref], timeout=60)
        held = code == 0 and ref in (json.loads(out)[0].get("RepoDigests") or [])
    except (TimeoutError, ValueError, IndexError, KeyError, TypeError, AttributeError):
        held = False
    if not held:
        try:
            code, _, _ = ctx.run(["docker", "pull", ref], timeout=900)
        except TimeoutError:
            code = 1
        if code != 0:
            raise Transient("docker pull failed")
    code, out, _ = ctx.run(["docker", "image", "inspect", ref], timeout=60)
    try:
        info = json.loads(out)[0]
    except (ValueError, IndexError, KeyError, TypeError):
        info = None
    if code != 0 or not isinstance(info, dict) or ref not in (info.get("RepoDigests") or []):
        raise Refusal("sibling-" + sibling if sibling else "pull")
    labels = (info.get("Config") or {}).get("Labels") or {}
    if labels.get(LABEL) != commit:
        raise Refusal("sibling-" + sibling if sibling else "label", True)
    return ref


def verify_image(ctx, tok, work, name, digest, commit, sibling=None, pulled=None):
    """V1 (before any pull), V2, V3 for one image. -> its reference. `pulled` gets the ref once its pull is about to be tried, never before."""
    if not attest(ctx, tok, work, name, digest, commit):
        raise Refusal("sibling-" + sibling if sibling else "attestation")
    if pulled is not None:
        pulled.append("ghcr.io/richmosko/%s@%s" % (name, digest))
    return pull_and_label(ctx, name, digest, commit, sibling)


# ---- R4: the bundle is data ----
FILES = ("infra/compose/prod.yml", "infra/compose/staging.yml", "infra/compose/edge.yml", "infra/caddy/Caddyfile", "infra/backup/backup.sh",
         "infra/backup/upload.sh", "infra/postgres-major", "infra/release/images.env")
DIRS = ("infra", "infra/compose", "infra/caddy", "infra/postgres", "infra/backup", "infra/release")


def allowed_member(name):
    return name in FILES or name in DIRS or (name.startswith("infra/postgres/") and not name.endswith("/"))


def read_tar(data):
    """-> {path: (bytes, executable)} or raises Refusal('bundle'). Nothing is written until every member passed."""
    files, total = {}, 0
    if len(data) > MAX_TAR:
        raise Refusal("bundle", True)
    try:
        tar = tarfile.open(fileobj=io.BytesIO(data), mode="r:")
        members = tar.getmembers()
    except (tarfile.TarError, EOFError, OSError):
        raise Refusal("bundle", True)
    if len(members) > MAX_MEMBERS:
        raise Refusal("bundle", True)
    for m in members:
        if len(m.name) > MAX_NAME or m.pax_headers or m.type not in (tarfile.REGTYPE, tarfile.AREGTYPE, tarfile.DIRTYPE):
            raise Refusal("bundle", True)
        name = m.name.rstrip("/") if m.isdir() else m.name
        parts = name.split("/")
        if name.startswith("/") or ".." in parts or "" in parts or "." in parts:
            raise Refusal("bundle", True)
        if m.mode & 0o7000 or m.issym() or m.islnk() or m.isdev() or m.isfifo() or not (m.isreg() or m.isdir()):
            raise Refusal("bundle", True)
        if not allowed_member(name):
            raise Refusal("bundle", True)
        if m.isreg():
            if m.size > MAX_FILE or name in files:
                raise Refusal("bundle", True)
            total += m.size
            if total > MAX_TREE:
                raise Refusal("bundle", True)
            files[name] = (tar.extractfile(m).read(), bool(m.mode & 0o111))
    for need in FILES:
        if need not in files:
            raise Refusal("bundle", True)
    return files


def tree_hash(root):
    """sha256 over (relative path, executable bit, file sha256) for every file under `root`; a link or odd file makes it None."""
    h = hashlib.sha256()
    for base, dirs, names in os.walk(root):
        dirs.sort()
        for n in sorted(names):
            full = os.path.join(base, n)
            st = os.lstat(full)
            if not stat.S_ISREG(st.st_mode):
                return None
            with open(full, "rb") as fh:
                digest = hashlib.sha256(fh.read()).hexdigest()
            h.update(("%s %d %s\n" % (os.path.relpath(full, root), 1 if st.st_mode & 0o111 else 0, digest)).encode())
    return h.hexdigest()


def release_dir(ctx, digest):
    return ctx.p("%s/sha256-%s" % (RELEASES, digest.split(":", 1)[1]))


def extract(ctx, ref, digest):
    """docker create (never started) + cp of /release/infra + rm, the tar filtered, then written 0755/0644 into a fresh `.incoming-*` directory.
    -> that directory. It is renamed to its digest only by `adopt`, after everything is verified (F3)."""
    name = "polycarpic-bundle-" + os.urandom(6).hex()
    code, out, _ = ctx.run(["docker", "create", "--name", name, ref], timeout=120)
    cid = out.strip()
    if code != 0 or not cid:
        raise Refusal("bundle", True)
    try:
        code, data, _ = ctx.run_bytes(["docker", "cp", "%s:/release/infra" % cid, "-"], timeout=120)
    finally:
        ctx.run(["docker", "rm", cid], timeout=60)
    if code != 0:
        raise Refusal("bundle", True)
    files = read_tar(data)
    root = ctx.p(RELEASES)
    os.makedirs(root, mode=0o755, exist_ok=True)
    incoming = os.path.join(root, ".incoming-" + os.urandom(6).hex())
    os.mkdir(incoming, 0o700)
    try:
        for path, (body, exe) in sorted(files.items()):
            dest = os.path.join(incoming, path)
            os.makedirs(os.path.dirname(dest), mode=0o755, exist_ok=True)
            fd = os.open(dest, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
            with os.fdopen(fd, "wb") as fh:
                fh.write(body)
            os.chmod(dest, 0o755 if exe else 0o644)
        for base, dirs, _ in os.walk(incoming):
            os.chmod(base, 0o755)
    except BaseException:
        remove_tree(incoming)
        raise
    return incoming


def clear_incoming(ctx):
    """A run starts by removing leftover `.incoming-*` directories, under the lock (F3)."""
    root = ctx.p(RELEASES)
    try:
        names = os.listdir(root)
    except OSError:
        return
    for n in names:
        if n.startswith(".incoming-"):
            remove_tree(os.path.join(root, n))


def owned_safely(ctx, path):
    """F8: `path` and its parents up to the root, and everything under it, are owned by the trusted uid and not group- or world-writable."""
    top = os.path.normpath(ctx.root)
    cur = os.path.normpath(path)
    chain = []
    while True:
        chain.append(cur)
        if cur == top or cur == os.path.dirname(cur):
            break
        cur = os.path.dirname(cur)

    def bad(q):
        try:
            st = os.lstat(q)
        except OSError:
            return True
        return st.st_uid != ctx.trusted_uid or bool(st.st_mode & 0o022)

    if any(bad(q) for q in chain):
        return False
    for base, dirs, files in os.walk(path):
        if bad(base) or any(bad(os.path.join(base, n)) for n in dirs + files if not os.path.islink(os.path.join(base, n))):
            return False
        if any(os.path.islink(os.path.join(base, n)) for n in dirs + files):
            return False
    return True


def named_by_a_pointer(ctx, digest):
    """True when any project's `current` or `previous` names this digest; an unreadable or damaged pointer counts as naming all (F3)."""
    for project in ("prod", "staging", "edge"):
        for name in ("current", "previous"):
            try:
                p = load_pointer(ctx, project, name)
            except Refusal:
                return True
            if p and p["digest"] == digest:
                return True
    return False


def adopt(ctx, incoming, digest):
    """F3: the verified `.incoming-*` becomes `sha256-<d>`. -> (release dir, created). An existing directory is never rewritten: it is used only
    when it is safely owned and its tree hash equals the incoming one, else the refusal `release-tree` (no Q)."""
    final = release_dir(ctx, digest)
    if os.path.lexists(final):
        same = os.path.isdir(final) and not os.path.islink(final) and owned_safely(ctx, final) and tree_hash(final) is not None and tree_hash(final) == tree_hash(incoming)
        remove_tree(incoming)
        if not same:
            raise Refusal("release-tree")
        return final, False
    os.rename(incoming, final)
    return final, True


def remove_created(ctx, rdir, digest, project=None):
    """Remove a directory this run renamed itself, and only when no project's pointer names it. A refusal that is not quarantined keeps the images
    (the 5-minute timer retries the digest); a quarantined one, or a caller naming no project, removes them first."""
    if named_by_a_pointer(ctx, digest):
        return
    exc = sys.exc_info()[1]
    if project and not (isinstance(exc, Refusal) and exc.quarantine):
        from lib import images
        refs = images.release_refs(ctx, rdir)
        if refs is None or not hold_images(ctx, project, digest, sorted(refs)):
            return
        remove_tree(rdir)
        return
    if release_images_gone(ctx, rdir, project):  # POLY-268: its images go before its folder; a failure leaves the folder for the next prune
        remove_tree(rdir)


def kept_names(ctx):
    """The release folders the pointers keep: `current` and `previous` of prod and staging, and of edge only until prod has a `current` (R4, R9: after
    that Caddy comes from prod's releases). None when a pointer is unreadable or damaged. Empty when every pointer is cleanly absent. The one keep set
    of the prune, a refused candidate, the held-images record."""
    keep = set()
    try:
        prod_has_current = bool(load_pointer(ctx, "prod", "current"))
        for project in ("prod", "staging") + (() if prod_has_current else ("edge",)):
            for name in ("current", "previous"):
                p = load_pointer(ctx, project, name)
                if p:
                    keep.add("sha256-" + p["digest"].split(":", 1)[1])
    except Refusal:
        return None
    return keep


def _report_images(ctx, failed, kind):
    if failed:
        try:
            ctx.err("deploy: images: %d not removed (%s)" % (failed, kind))
        except Exception:
            pass


def release_images_gone(ctx, rdir, project=None):
    """Removes the images of the refused candidate in `rdir` by digest, keeping any a pointed-to release lists. True when its folder may go."""
    from lib import images
    keep = kept_names(ctx)
    if keep is None:
        return False
    try:
        free, failed, kind = images.remove_releases(ctx, os.path.dirname(rdir), sorted(keep), [os.path.basename(rdir)], empty_ok=True)  # every pointer cleanly absent: the keep set is truly empty
    except Exception:
        return False
    _report_images(ctx, failed, kind)
    if free and project:
        try:
            drop_held(ctx, project, "sha256:" + os.path.basename(rdir)[len("sha256-"):], [])
        except Exception:
            pass
    return bool(free)


def pulled_images_gone(ctx, refs, project=None, digest=None):
    """A candidate refused before it had a folder: the refs pulled so far go, except digests a kept release lists. Never raises, never fails the run."""
    from lib import images
    try:
        keep = kept_names(ctx)
        if keep is None:
            left, kind = list(refs), "error"
        else:
            left, kind = images.remove_pulled(ctx, ctx.p(RELEASES), sorted(keep), refs)
        _report_images(ctx, len(left), kind)
        if project and digest:
            drop_held(ctx, project, digest, left)  # no folder names what is left: the record does, so the next healthy deploy removes it
    except Exception:
        pass


# ---- images a retried candidate keeps (POLY-268): `held-images`, one `<candidate digest> <ref>` line per ref
HELD = "held-images"
HELD_LINE = re.compile(r"(sha256:[0-9a-f]{64}) (ghcr\.io/richmosko/polycarpic(?:-postgres|-tools|-caddy)?@sha256:[0-9a-f]{64})")


def _unreadable(ctx):
    """The damaged-record line, once a run."""
    if getattr(ctx, "_held_said", False):
        return
    try:
        ctx._held_said = True
    except Exception:
        pass
    ctx.err("deploy: images: record unreadable")


def held_lines(ctx, project):
    """The record's (digest, ref) pairs; [] when there is none; None when any line is malformed or the file cannot be read. Creates nothing."""
    try:
        with open(os.path.join(ctx.p(STATE), project, HELD), "rb") as fh:
            text = fh.read(1 << 20).decode("utf-8", "replace")
    except FileNotFoundError:
        return []
    except OSError:
        return None
    out = []
    for line in text.split("\n"):
        if line == "":
            continue
        m = HELD_LINE.fullmatch(line)
        if not m:
            return None
        out.append((m.group(1), m.group(2)))
    return out


def _write_held(ctx, project, lines):
    path = os.path.join(sdir(ctx, project), HELD)
    if lines:
        write(ctx, path, "".join("%s %s\n" % l for l in lines))
    else:
        try:
            os.unlink(path)
        except FileNotFoundError:
            pass


def hold_images(ctx, project, digest, refs):
    """Keeps a retried candidate's images: merges its lines into the record, old lines beside new ones. True when the record holds them; never raises."""
    try:
        old = held_lines(ctx, project)
        if old is None:
            _unreadable(ctx)
            return False
        new = old + [(digest, r) for r in refs if (digest, r) not in old]
        _write_held(ctx, project, new)
        return True
    except Exception:
        return False


def release_held(ctx, project, active):
    """Removes the images of every held digest other than `active` (all of them when None), by the same path as the rest. A ref leaves the record only
    once removed; an unreadable pointer or record removes nothing. Never raises."""
    from lib import images
    try:
        lines = held_lines(ctx, project)
        if lines is None:
            _unreadable(ctx)
            return
        gone = [l for l in lines if l[0] != active]
        if not gone:
            return
        keep = kept_names(ctx)
        if keep is None:
            return
        left, kind = images.remove_pulled(ctx, ctx.p(RELEASES), sorted(keep), [r for _, r in gone])
        rest = [l for l in lines if l[0] == active] + [l for l in gone if l[1] in left]
        _write_held(ctx, project, rest)
        _report_images(ctx, len(left), kind)
    except Exception:
        pass


def drop_held(ctx, project, digest, left):
    """A digest refused for good: its lines leave the record, except the refs that could not be removed, which stay (or are added)."""
    old = held_lines(ctx, project)
    if old is None:
        _unreadable(ctx)
        return
    rest = [l for l in old if l[0] != digest] + [(digest, r) for r in left]
    if rest != old:
        _write_held(ctx, project, rest)


def release_held_all(ctx, only=None):
    for project in ((only,) if only else ("prod", "staging", "edge")):
        if os.path.exists(os.path.join(ctx.p(STATE), project, HELD)):
            release_held(ctx, project, None)


def remove_tree(path):
    import shutil
    shutil.rmtree(path, ignore_errors=True)


def parse_images_env(text):
    """The bundle's images.env: exactly the three sibling keys, each a digest-pinned ref of its own repository."""
    got = {}
    for line in text.splitlines():
        m = re.fullmatch(r"(POLY_[A-Z]+_IMAGE)=ghcr\.io/richmosko/polycarpic-([a-z]+)@(sha256:[0-9a-f]{64})", line)
        if not m:
            raise Refusal("bundle", True)
        key, repo, dig = m.groups()
        if key in got or repo not in SIBLINGS or key != "POLY_%s_IMAGE" % repo.upper() or dig == "sha256:" + "0" * 64:  # V5 refuses the zeros of a PR build
            raise Refusal("bundle", True)
        got[key] = (repo, dig)
    if sorted(got) != sorted(IMAGE_KEYS):
        raise Refusal("bundle", True)
    return got


def write_images_env(ctx, rdir, app_ref, bundle_text):
    write(ctx, os.path.join(rdir, "images.env"), bundle_text.rstrip("\n") + "\nPOLY_APP_IMAGE=%s\n" % app_ref)
