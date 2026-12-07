"""POLY-100 G3: the compose guard (R5; T8, S3, S10, S14). The renders are the committed fixtures (fixtures/gen_compose.py); a case edits them."""
import copy

from deploy_base import DeployTest, digest
from test_deploy_bundle import good_files, make_tar, sibling_digests

EDGE = "polycarpic-edge-prod"
S_HOST = "/etc/polycarpic/staging-host.env"
S_MAIL = "/etc/polycarpic/staging-mail.env"


def both(fn):
    return {("staging", None): fn}


def raw_only(fn):
    return {("staging", True): fn}


def plain_only(fn):
    return {("staging", False): fn}


def svc(name, **kv):
    def f(d):
        d["services"][name].update(copy.deepcopy(kv))
        return d
    return f


def chain(*fns):
    def f(d):
        for fn in fns:
            d = fn(d) or d
        return d
    return f


def net(key, entry, join=True):
    def f(d):
        d.setdefault("networks", {})[key] = entry
        if join:
            d["services"]["web"].setdefault("networks", {})[key] = {}
        return d
    return f


def add_vol(name, v):
    def f(d):
        d["services"][name].setdefault("volumes", []).append(copy.deepcopy(v))
        return d
    return f


def delkey(name, key):
    def f(d):
        d["services"][name].pop(key, None)
        return d
    return f


def add_service(name):
    def f(d):
        d["services"][name] = copy.deepcopy(d["services"]["worker"])
        return d
    return f


# (label, hooks, rule)
CASES = [
    ("privileged: true", both(svc("web", privileged=True)), "key"),
    ("a bind of /", both(add_vol("postgres", {"type": "bind", "source": "/", "target": "/host"})), "mount"),
    ("the Docker socket", both(add_vol("postgres", {"type": "bind", "source": "/var/run/docker.sock", "target": "/var/run/docker.sock"})), "mount"),
    ("an image outside the verified set", plain_only(svc("web", image="ghcr.io/anyone/x@sha256:" + "9" * 64)), "image"),
    ("top-level name polycarpic-prod in a staging bundle", both(lambda d: d.update(name="polycarpic-prod") or d), "name"),
    ("a staging service on polycarpic-edge-prod", both(net("edge-prod", {"name": EDGE, "external": True})), "network"),
    ("container_name", both(svc("web", container_name="polycarpic-prod-web-1")), "name"),
    ("a quoted-key include adding a service (raw and plain renders)", both(add_service("x")), "service"),
    ("a service not allowlisted for the project", both(add_service("sidecar")), "service"),
    ("build:", both(svc("web", build={"context": "."})), "service"),
    ('network_mode: "container:polycarpic-prod-web-1"', both(svc("web", network_mode="container:polycarpic-prod-web-1")), "key"),
    ("network_mode: host", both(svc("web", network_mode="host")), "key"),
    ("pid: host", both(svc("web", pid="host")), "key"),
    ("volumes_from", both(svc("web", volumes_from=["postgres"])), "key"),
    ("cap_add", both(svc("web", cap_add=["SYS_ADMIN"])), "key"),
    ("devices", both(svc("web", devices=["/dev/sda:/dev/sda"])), "key"),
    ("a named volume with driver_opts bind /", both(lambda d: d.update(volumes={"v": {"driver": "local", "driver_opts": {"type": "none", "o": "bind", "device": "/"}}}) or
                                                    d["services"]["web"].update(volumes=[{"type": "volume", "source": "v", "target": "/v"}]) or d), ("mount", "key")),
    ("a configs file /etc/shadow", both(lambda d: d.update(configs={"c": {"file": "/etc/shadow"}}) or d["services"]["web"].update(configs=[{"source": "c", "target": "/c"}]) or d), ("file", "key")),
    ("a staging env_file of /etc/polycarpic/host.env", raw_only(svc("web", env_file=[{"path": "/etc/polycarpic/host.env", "required": True}])), "env"),
    ('user: "0"', both(svc("web", user="0")), "pinned"),
    ("a service without cap_drop: [ALL]", both(delkey("web", "cap_drop")), "pinned"),
    ("security_opt widened", both(svc("web", security_opt=["seccomp=unconfined"])), "pinned"),
    ("read_only false", both(svc("web", read_only=False)), "pinned"),
    ("external name polycarpic-prod_default behind key default (S14)", both(lambda d: d["networks"].update(default={"name": "polycarpic-prod_default", "external": True}) or d), "network"),
    ("an edge alias naming polycarpic-edge-prod behind the staging edge key (S14)", both(lambda d: d["networks"].update({"edge-staging": {"name": EDGE, "external": True}}) or d), "network"),
    ("a published port on a non-caddy service", both(svc("web", ports=[{"mode": "ingress", "target": 3000, "published": "3000", "protocol": "tcp"}])), ("ports", "key")),
    # F14 (build review): logging, ulimits, mem_limit and tmpfs values are pinned too (operator's output carries invite links)
    ("operator logging json-file", both(svc("operator", logging={"driver": "json-file"})), "pinned"),
    ("operator logging with options", both(svc("operator", logging={"driver": "none", "options": {"x": "y"}})), "pinned"),
    ("a raised core ulimit", both(svc("operator", ulimits={"core": 1})), "pinned"),
    ("no core ulimit at all", both(delkey("operator", "ulimits")), "pinned"),
    ("an extra ulimit", both(svc("web", ulimits={"core": {}, "nofile": 1048576})), "pinned"),
    ("a raised mem_limit on web", both(svc("web", mem_limit="99999999999")), "pinned"),
    ("a larger tmpfs on operator", both(svc("operator", tmpfs=["/tmp:size=10g"])), "pinned"),
    ("an extra tmpfs on web", both(svc("web", tmpfs=["/tmp", "/var/lib/x"])), "pinned"),
    # A18 (ruling 13e43e26): a bind's mount propagation is pinned; rshared would let a mount made inside the container appear on the host
    ("a bind with propagation rshared on postgres", plain_only(lambda d: d["services"]["postgres"]["volumes"][0].setdefault("bind", {}).update(propagation="rshared") or d), ("mount", "key")),
    # G14 (ruling.md, section G): every service's command and entrypoint is the exact value or absent; the image's own default is `web`, which the worker must never run
    ("worker with no command (the image default, web)", both(delkey("worker", "command")), "pinned"),
    ("worker command web", both(svc("worker", command=["web"])), "pinned"),
    ("worker command with an extra argument", both(svc("worker", command=["worker", "--x"])), "pinned"),
    ("auth command replaced", both(svc("auth", command=["web"])), "pinned"),
    ("migrate with no command", both(delkey("migrate", "command")), "pinned"),
    ("web with an entrypoint", both(svc("web", entrypoint=["/bin/sh"])), "pinned"),
    ("web with a command that is not web", both(svc("web", command=["worker"])), "pinned"),
    ("operator with no entrypoint", both(delkey("operator", "entrypoint")), "pinned"),
    ("operator with a command", both(svc("operator", command=["x"])), "pinned"),
    ("postgres without its config_file command", both(delkey("postgres", "command")), "pinned"),
    ("postgres with an entrypoint", both(svc("postgres", entrypoint=["/bin/sh"])), "pinned"),
    # G15: web's health check is /api/v1/health and requires exactly 200; the old one (/ and any status below 500) passes a 404
    ("web healthcheck on / accepting anything below 500", both(svc("web", healthcheck={"interval": "30s", "timeout": "5s", "test": ["CMD", "node", "-e", "fetch('http://127.0.0.1:3000/').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"]})), "pinned"),
    ("web healthcheck on the health path accepting anything below 500", both(svc("web", healthcheck={"interval": "30s", "timeout": "5s", "test": ["CMD", "node", "-e", "fetch('http://127.0.0.1:3000/api/v1/health').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"]})), "pinned"),
    ("web with no healthcheck", both(delkey("web", "healthcheck")), "pinned"),
    # S27 (ruling-review.md @ d6cb5d6b): the env_file list of each service is exact and ordered; only the raw render keeps it
    ("mail.env on web", raw_only(svc("web", env_file=[S_HOST, S_MAIL])), "env"),
    ("auth missing its mail.env (a subset)", raw_only(svc("auth", env_file=[S_HOST])), "env"),
    ("auth with the two files swapped", raw_only(svc("auth", env_file=[S_MAIL, S_HOST])), "env"),
    ("auth naming prod's mail.env in staging", raw_only(svc("auth", env_file=[S_HOST, "/etc/polycarpic/mail.env"])), "env"),
    ("a third file on worker", raw_only(svc("worker", env_file=[S_HOST, S_MAIL, "/etc/polycarpic/extra.env"])), "env"),
    ("a duplicate on auth", raw_only(svc("auth", env_file=[S_HOST, S_HOST, S_MAIL])), "env"),
    # POLY-109: OPERATOR_ALERT_EMAIL's file is listed by the worker alone, always, and required
    ("worker without its alert file", raw_only(svc("worker", env_file=[S_HOST, S_MAIL])), "env"),
    ("worker with the alert file not required", raw_only(svc("worker", env_file=[S_HOST, S_MAIL, {"path": "/etc/polycarpic/staging-alert.env", "required": False}])), "env"),
    ("worker naming prod's alert file in staging", raw_only(svc("worker", env_file=[S_HOST, S_MAIL, "/etc/polycarpic/prod-alert.env"])), "env"),
    ("the alert file on auth", raw_only(svc("auth", env_file=[S_HOST, S_MAIL, "/etc/polycarpic/staging-alert.env"])), "env"),
    ("the alert file on web", raw_only(svc("web", env_file=[S_HOST, "/etc/polycarpic/staging-alert.env"])), "env"),
    ("required: false on web", raw_only(svc("web", env_file=[{"path": S_HOST, "required": False}])), "env"),
    ("a relative path on web", raw_only(svc("web", env_file=["staging-host.env"])), "env"),
    ("a .. path resolving to the allowed one", raw_only(svc("web", env_file=["/etc/polycarpic/../polycarpic/staging-host.env"])), "env"),
    ("web with no list at all", raw_only(delkey("web", "env_file")), "env"),
    ("postgres with a list", raw_only(svc("postgres", env_file=[S_HOST])), ("env", "key")),
]


# B5 (verdict.md): G14 covers every service the staging bundle has, for both keys: missing, replaced, extended, added
_WANT = {
    "postgres": {"command": ["postgres", "-c", "config_file=/etc/postgresql/postgresql.conf"]},
    "web": {"command": ["web"]}, "auth": {"command": ["auth"]}, "worker": {"command": ["worker"]}, "migrate": {"command": ["migrate"]},
    "operator": {"entrypoint": ["/app/bin/polycarpic", "cli"]},
}
for _s, _w in _WANT.items():
    for _k in ("command", "entrypoint"):
        if _k in _w:
            CASES.append((f"G14 {_s} {_k} removed", both(delkey(_s, _k)), "pinned"))
            CASES.append((f"G14 {_s} {_k} replaced", both(svc(_s, **{_k: ["/bin/sh"]})), "pinned"))
            CASES.append((f"G14 {_s} {_k} extended", both(svc(_s, **{_k: _w[_k] + ["--extra"]})), "pinned"))
        else:
            CASES.append((f"G14 {_s} {_k} added", both(svc(_s, **{_k: ["/bin/sh"]})), "pinned"))


class Guard(DeployTest):
    def candidate(self, hooks=None):
        w = self.world
        x = digest("x")
        w.image("polycarpic", x, w.commit_b, bundle=make_tar(good_files()))
        w.attested.add((x, w.commit_b))
        for n, d in sibling_digests().items():
            w.image("polycarpic-" + n, d, w.commit_b)
            w.attested.add((d, w.commit_b))
        w.staging_run(w.commit_b, x)
        w.render_hooks.update(hooks or {})
        return x

    def started(self, r):
        return [c for c in r.world.compose_log if c["cmd"] in ("up", "run")]

    def test_t8_each_unsafe_render_is_refused_before_any_candidate_container(self):
        for label, hooks, rule in CASES:
            with self.subTest(label):
                self.setUp_again()
                x = self.candidate(hooks)
                r = self.deploy("staging")
                rules = rule if isinstance(rule, tuple) else (rule,)
                self.assertEqual(r.rc, 1, label + "\n" + r.err)
                self.assertIn(r.err.splitlines()[-1], ["deploy: refused guard-" + x for x in rules], label)
                self.assertIn(self.alert_name("staging"), ["guard-" + x for x in rules])
                self.assertIn(x, self.state("staging", "quarantine"))
                self.assertEqual(self.started(r), [], label)
                self.assertEqual([a for a in r.world.docker_log if a[1] == "start"], [])

    def setUp_again(self):
        import shutil
        shutil.rmtree(str(self.sdir("staging")), ignore_errors=True)
        shutil.rmtree(str(self.host.p("/opt/polycarpic/releases")), ignore_errors=True)
        self.seed("staging", self.current_digest, "-", self.world.commit_a)
        w = self.world
        w.registry.clear(), w.attested.clear(), w.runs.clear(), w.artifacts.clear(), w.render_hooks.clear(), w.docker_log.clear(), w.compose_log.clear()

    def test_t8_positive_the_real_bundle_passes_the_guard(self):
        self.candidate()
        r = self.deploy("staging")
        self.assertFalse((self.alert_name("staging") or "").startswith("guard-"), r.err)
        self.assertEqual(self.alert_name("staging"), None, r.err)
        self.assertEqual(r.rc, 0, r.err)

    def test_t8_a_permissive_policy_inside_the_bundle_is_ignored(self):
        # the policy is the installed one: a release that ships its own compose-allow.json cannot widen it (mutant: policy read from the release)
        f = good_files()
        f["infra/deploy/compose-allow.json"] = b"{}"
        self.candidate(both(svc("web", privileged=True)))
        self.world.registry[[k for k in self.world.registry if k.endswith("polycarpic@" + digest("x"))][0]]["bundle"] = make_tar(f)
        r = self.deploy("staging")
        self.assertEqual(r.err.splitlines()[-1], "deploy: refused bundle")  # off-manifest, refused before the guard even reads it
