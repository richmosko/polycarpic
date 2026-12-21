"""status item disk: used space of / and /srv/polycarpic (R7)."""
import json

from lib.out import Line

PROJECTS = ("host",)


def _pct(ctx, path):
    sv = ctx.statvfs(path)
    used = sv.f_blocks - sv.f_bfree  # df's figure: root's reserved blocks count as full
    total = used + sv.f_bavail
    return -(-used * 100 // total) if total else 0


WARN = 70  # percent of either filesystem: the reclaimable-images text warns before the RED line at 80


def _reclaimable(ctx):
    """The `Reclaimable` text of the Images row of `docker system df` (e.g. `57GB`), or None when it cannot be read."""
    try:
        code, out, _ = ctx.run(["docker", "system", "df", "--format", "{{json .}}"], timeout=8)
        if code != 0:
            return None
        for line in out.splitlines():
            row = json.loads(line)
            if row.get("Type") == "Images":
                return str(row.get("Reclaimable", "")).split(" ", 1)[0][:12] or None
    except Exception:
        return None
    return None


def run(ctx):
    try:
        root = _pct(ctx, "/")
    except OSError:
        return [Line("RED", "disk", "host", "/ cannot be read")]
    try:
        srv = _pct(ctx, "/srv/polycarpic")
    except OSError:
        return [Line("RED", "disk", "host", "/ %d%%, /srv/polycarpic not mounted" % root)]
    detail = "/ %d%%, /srv/polycarpic %d%%" % (root, srv)
    rec = _reclaimable(ctx)
    detail += ", images %s reclaimable" % rec if rec else ", images unread"
    if max(root, srv) >= WARN:
        detail += " (RED at 80%)"
    return [Line("RED" if max(root, srv) >= 80 else "OK", "disk", "host", detail)]
