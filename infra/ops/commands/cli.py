"""cli: the app-CLI verbs the operator wrapper enables, `user invite` (R8) and `user reset-mfa`. Output goes container -> terminal, never through us."""
import argparse
import re

from lib import compose

HELP = "app CLI pass-through: user invite <email> [--bootstrap], user reset-mfa <email> (--staging for staging)"
EMAIL = re.compile(r"[^\s@\-][^\s@]*@[^\s@]+\.[^\s@]+")
DIGEST = re.compile(r"[a-z0-9./_-]+(:[A-Za-z0-9._-]+)?@sha256:[0-9a-f]{64}")
VERBS = {"user invite": ("--bootstrap",), "user reset-mfa": ()}  # enabled verb -> the one optional flag it takes, if any
REFUSED = ("membership remove-owner", "entity set-founder", "secrets rotate", "secrets init")


def add_arguments(parser):
    parser.add_argument("--staging", action="store_true")
    parser.add_argument("words", nargs=argparse.REMAINDER)


def run(args, ctx):
    words = args.words
    verb = " ".join(words[:2])
    if verb in REFUSED:
        ctx.err("refused: cli %s is not enabled in polycarpic-ops: it needs its own security review first" % verb)
        return 2
    flags = words[3:]
    if verb not in VERBS or len(words) < 3 or len(flags) > 1 or any(f not in VERBS[verb] for f in flags):
        ctx.err("refused: unknown cli command; available: %s" % ", ".join(VERBS))
        return 2
    email = words[2]
    if not (3 <= len(email) <= 254 and all(0x21 <= ord(c) <= 0x7E for c in email) and EMAIL.fullmatch(email)):
        ctx.err("refused: not a valid operator email address")
        return 2
    project = "staging" if args.staging else "prod"
    name = "polycarpic-" + project
    rows = compose.ps(ctx, name)
    found = {svc: compose.running(rows, svc) for svc in ("web", "postgres")}
    if not all(found.values()):
        ctx.err("%s is not running: deploy it first" % name)
        return 1
    images = {}
    for svc in ("web", "postgres"):
        ref = compose.image_ref(compose.inspect(ctx, found[svc].get("Name", "")))
        if not DIGEST.fullmatch(ref):
            ctx.err("running %s image is not pinned by digest" % svc)
            return 1
        images[svc] = ref
    try:
        cfile, cenv = compose.compose_source(ctx, project, project + ".yml", ctx.bundle("infra/compose/%s.yml" % project))
    except compose.ComposeError:
        ctx.err("cli: refused state (no saved render of current)")
        return 1
    argv = ["docker", "compose"] + compose.file_opts(ctx, cfile) + ["-f", cfile] + cenv + ["-p", name, "--profile", "operator",
            "run", "--rm", "-T", "--pull", "never", "--no-deps", "operator"] + verb.split() + [email] + flags
    return ctx.run_inherit(argv, extra_env={"POLY_APP_IMAGE": images["web"], "POLY_POSTGRES_IMAGE": images["postgres"]})
