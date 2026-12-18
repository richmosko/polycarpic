"""status item app: the five long-running services of each project, healthy and on one image (R7)."""
import re

from lib import compose, ts
from lib.out import Line, stamp

PROJECTS = ("prod", "staging")
NEED = ("postgres", "web", "auth", "worker", "parser")


def _word(text):
    return re.sub(r"[^a-z]", "?", str(text))[:12]


def _digest(info):
    m = re.search(r"@sha256:([0-9a-f]{12})", compose.image_ref(info))
    if m:
        return "sha256:" + m.group(1)
    m = re.match(r"sha256:([0-9a-f]{12})", str((info or {}).get("Image", "")))
    return "sha256:" + m.group(1) if m else "unknown"


CGROUP = re.compile(r"0::(/[A-Za-z0-9_.@/-]*)")


def _oom_kills(ctx, pid):
    """`oom_kill` of the cgroup (v2) the process sits in, as the host sees it. None when any step cannot be read."""
    if not isinstance(pid, int) or pid <= 0:
        return None
    own = ts.read_text(ctx.p("/proc/%d/cgroup" % pid), limit=4096) or ""
    m = CGROUP.fullmatch(own.strip())
    if not m or ".." in m.group(1).split("/"):
        return None
    events = ts.read_text(ctx.p("/sys/fs/cgroup%s/memory.events" % m.group(1)), limit=4096) or ""
    for row in events.split("\n"):
        n = re.fullmatch(r"oom_kill ([0-9]{1,12})", row)
        if n:
            return int(n.group(1))
    return None


def _auth_memory(ctx, info):
    """POLY-170 R7: what is wrong with auth since its container was made: restarts by Docker, and OOM kills in its running cgroup (the kernel can
    kill the health check's process and leave the service up). A new container from a deploy starts at zero. A value not read is a fault.
    This shows on a screen someone asked for; it is not an alert."""
    restarts = (info or {}).get("RestartCount")
    kills = _oom_kills(ctx, ((info or {}).get("State") or {}).get("Pid"))
    out = []
    if not isinstance(restarts, int):
        out.append("auth restarts unread")
    elif restarts:
        out.append("auth restarted %dx" % restarts)
    if kills is None:
        out.append("auth oom_kill unread")
    elif kills:
        out.append("auth oom_kill %d" % kills)
    return out


def _parser_drift(info):
    """POLY-196 SC13: what `docker inspect` of the parser says against the pins its compose file and the guard hold: no network, a read-only root, every capability
    dropped, no new privileges, a task limit, memory equal to memory plus swap, no shared memory, and one bind mount. Anything unread is a fault."""
    hc = (info or {}).get("HostConfig")
    if not isinstance(hc, dict):
        return ["parser hardening unread"]
    out = []
    if hc.get("NetworkMode") != "none":
        out.append("parser network is not none")
    if hc.get("ReadonlyRootfs") is not True:
        out.append("parser root is writable")
    if "ALL" not in [str(c).upper() for c in hc.get("CapDrop") or []]:
        out.append("parser keeps capabilities")
    if not any(re.fullmatch(r"no-new-privileges(:true|=true)?", str(o)) for o in hc.get("SecurityOpt") or []):
        out.append("parser may gain privileges")
    if not (isinstance(hc.get("PidsLimit"), int) and hc["PidsLimit"] > 0):
        out.append("parser has no task limit")
    if not (isinstance(hc.get("Memory"), int) and hc["Memory"] > 0 and hc.get("MemorySwap") == hc["Memory"]):
        out.append("parser memory is not capped or can swap")
    if hc.get("IpcMode") != "none":
        out.append("parser has shared memory")
    mounts = (info or {}).get("Mounts")
    if not isinstance(mounts, list) or len(mounts) != 1 or (mounts[0] or {}).get("Type") != "bind":
        out.append("parser mounts are not exactly one bind")
    return out


def _one(ctx, project):
    rows = compose.ps(ctx, "polycarpic-" + project)
    if rows is None:
        return Line("RED", "app", project, "docker compose ps failed")
    if not rows:
        return Line("WAIT", "app", project, "not deployed")
    by = {r.get("Service"): r for r in rows}
    bad = []
    for svc in NEED:
        r = by.get(svc)
        if r is None:
            bad.append("%s missing" % svc)
        elif r.get("State") != "running":
            bad.append("%s %s" % (svc, _word(r.get("State", "?"))))
        elif r.get("Health") not in ("", None, "healthy"):
            bad.append("%s %s" % (svc, _word(r.get("Health"))))
    if bad:
        return Line("RED", "app", project, ", ".join(bad))
    info = {s: compose.inspect(ctx, by[s].get("Name", "")) for s in ("web", "auth", "worker", "parser")}
    memory = _auth_memory(ctx, info["auth"])
    if memory:
        return Line("RED", "app", project, ", ".join(memory))
    drift = _parser_drift(info["parser"])
    if drift:
        return Line("RED", "app", project, ", ".join(drift))
    if len({compose.image_ref(i) for i in info.values()}) != 1:
        return Line("RED", "app", project, "web, auth, worker and parser run different images")
    created = ts.parse_docker((info["web"] or {}).get("Created", ""))
    when = "deployed %s (%s)" % (stamp(created), ts.age(ctx.epoch() - created)) if created is not None else "deployed ?"
    return Line("OK", "app", project, "%s, %s" % (_digest(info["web"]), when))


def run(ctx):
    return [_one(ctx, p) for p in PROJECTS]
