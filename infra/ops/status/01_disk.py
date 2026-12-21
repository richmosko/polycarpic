"""status item disk: used space of / and /srv/polycarpic (R7)."""
import json
import re

from lib import release as rel
from lib import release as rel
from lib.out import Line

PROJECTS = ("host",)


def _pct(ctx, path):
    sv = ctx.statvfs(path)
    used = sv.f_blocks - sv.f_bfree  # df's figure: root's reserved blocks count as full
    total = used + sv.f_bavail
    return -(-used * 100 // total) if total else 0


WARN = 70  # percent of either filesystem: the line is WARN from here, before the RED line at 80


def _reclaimable(ctx):
    """The `Reclaimable` text of the Images row of `docker system df` (e.g. `57GB`), or None when it cannot be read."""
    try:
        code, out, _ = ctx.run(["docker", "system", "df", "--format", "{{json .}}"], timeout=8)
        if code != 0:
            return None
        for line in out.splitlines():
            row = json.loads(line)
            if row.get("Type") == "Images":
                size = str(row.get("Reclaimable", "")).split(" ", 1)[0]
                return size if re.fullmatch(r"[0-9]+(\.[0-9]+)?[kKMGTP]?i?B", size) else None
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
    held = [rel.held_lines(ctx, p) for p in ("prod", "staging", "edge")]
    if any(h is None for h in held):
        detail += ", held unreadable"
    elif any(held):
        detail += ", held"
    worst = max(root, srv)
    return [Line("RED" if worst >= 80 else "WARN" if worst >= WARN else "OK", "disk", "host", detail)]
