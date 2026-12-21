"""status item deploy: what each project runs, whether a deploy stopped, and when GitHub was last read (POLY-100 R10).

`alert` is read before `current`, so a refused first deploy is RED; a guard refusal's operator text follows the RED line, unwrapped and uncut.
"""
import os

from lib import release as rel, ts
from lib.out import Line, clean

PROJECTS = ("prod", "staging")
STALE = 3600


def _held(ctx, project):
    """` , images held` when the project keeps a retried candidate's images, `, images held unreadable` when that record is damaged."""
    h = rel.held_lines(ctx, project)
    return ", images held unreadable" if h is None else ", images held" if h else ""


def _one(ctx, project):
    d = ctx.p("%s/%s" % (rel.STATE, project))
    alert = (ts.read_text(os.path.join(d, "alert"), limit=8192) or "").strip("\n") if os.path.isdir(d) else ""
    if alert:
        rows = alert.split("\n")
        parts = rows[0].split()
        return Line("RED", "deploy", project, "stopped: %s" % clean(parts[1] if len(parts) > 1 else "unknown"), tuple(clean(r) for r in rows[1:]))
    try:
        cur = rel.load_pointer(ctx, project, "current") if os.path.isdir(d) else None
    except rel.Refusal:
        return Line("RED", "deploy", project, "state")
    if os.path.lexists(os.path.join(d, "in-progress")) and (project == "edge" or not cur):
        return Line("RED", "deploy", project, "interrupted or running; run the command again")
    if not cur:
        return Line("WAIT", "deploy", project, "not deployed" + _held(ctx, project))
    poll = ts.parse((ts.read_text(os.path.join(d, "last-poll"), limit=64) or "").strip())
    age = None if poll is None else ctx.epoch() - poll
    tag = cur["tag"] if cur["tag"] != "-" else cur["commit"][:7]
    detail = "%s %s, %s old" % (tag, cur["digest"][7:19], ts.age(ctx.epoch() - (ts.parse(cur["at"]) or ctx.epoch()))) + _held(ctx, project)
    if age is None or age > STALE:
        return Line("WARN", "deploy", project, detail + "; GitHub not read for over 1 h")
    return Line("OK", "deploy", project, detail)


def _edge(ctx):
    """`edge` is shown until prod has a `current`, without the last-poll WARN (no timer runs it)."""
    d = ctx.p("%s/edge" % rel.STATE)
    if not os.path.isdir(d):
        return []
    try:
        if rel.load_pointer(ctx, "prod", "current"):
            return []
    except rel.Refusal:
        return []
    line = _one(ctx, "edge")
    if line.state == "WARN":
        line = Line("OK", line.item, line.project, line.detail.split("; GitHub")[0])
    return [line]


def run(ctx):
    return [_one(ctx, p) for p in PROJECTS] + _edge(ctx)
