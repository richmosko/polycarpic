"""POLY-196 seceng SC1, SC2, SC3 (security-conditions.md @ e524bc14b; ruling.md Addendum 2): the box guard on the parser sandbox.
Each case is the committed staging render with ONE edit, refused before any candidate container starts, with the rule named. Controls: the real
bundle passes (the parser with `network_mode: none` is admitted). The policy self-check (SC2) is driven through `load_policy` with a planted policy.
Plants seceng names, and the case that turns red for each: (a) the guard tests the name only -> `host` on parser admitted; (b) the value only ->
`none` on worker admitted; deleting the secrets check -> parser with a secret admitted; deleting the env check -> DATABASE_HOST admitted;
deleting the self-check -> a policy granting parser a secret loads."""
import copy
import json
import os
import sys
import tempfile
import unittest

from base import OPS
from test_deploy_guard import Guard, both, chain, delkey, plain_only, raw_only, svc

STAGING_DIR = "/srv/polycarpic/parser-staging"
PROD_DIR = "/srv/polycarpic/parser-prod"


def bind(name, source, target, read_only=False):
    def f(d):
        v = {"type": "bind", "source": source, "target": target, "bind": {}}
        if read_only:
            v["read_only"] = True
        d["services"][name].setdefault("volumes", []).append(v)
        return d
    return f


def env(name, **kv):
    def f(d):
        d["services"][name].setdefault("environment", {}).update(kv)
        return d
    return f


# (label, hooks, accepted rules): the rule set is the guard's names for the class of fault; a case passes only when the deploy is refused by one of them.
CASES = [
    # SC1: network_mode only as the exact value `none`, only on a service the policy lists
    ("network_mode none on worker (SC1 plant b)", both(svc("worker", network_mode="none")), ("key",)),
    ("network_mode host on parser (SC1 plant a)", both(svc("parser", network_mode="host")), ("key",)),
    ("network_mode bridge on parser", both(svc("parser", network_mode="bridge")), ("key",)),
    ("network_mode container:x on parser", both(svc("parser", network_mode="container:x")), ("key",)),
    ("network_mode service:worker on parser", both(svc("parser", network_mode="service:worker")), ("key",)),
    ("network_mode None (capital) on parser", both(svc("parser", network_mode="None")), ("key",)),
    ('network_mode " none" on parser', both(svc("parser", network_mode=" none")), ("key",)),
    ("network_mode service:parser on worker", both(svc("worker", network_mode="service:parser")), ("key",)),
    ("parser with no network_mode at all (joins default)", both(delkey("parser", "network_mode")), ("key", "network")),
    # SC2: a no-network service carries nothing else
    ("parser on the default network", both(svc("parser", networks={"default": None})), ("network", "key")),
    ("parser with a secret (SC2 plant)", both(svc("parser", secrets=[{"source": "db_password_worker__worker", "target": "db_password_worker"}])), ("network", "key", "secret")),
    ("parser with an env_file", raw_only(svc("parser", env_file=["/etc/polycarpic/staging-host.env"])), ("env", "network", "key")),
    ("parser with a port", both(svc("parser", ports=[{"mode": "ingress", "target": 9000, "published": "9000", "protocol": "tcp"}])), ("ports", "network", "key")),
    ("parser with depends_on", both(svc("parser", depends_on={"postgres": {"condition": "service_started"}})), ("network", "key")),
    ("parser with volumes_from", both(svc("parser", volumes_from=["postgres"])), ("key",)),
    ("parser with links", both(svc("parser", links=["postgres"])), ("key",)),
    ("parser with extra_hosts", both(svc("parser", extra_hosts=["db:10.0.0.1"])), ("key",)),
    ("parser with dns", both(svc("parser", dns=["1.1.1.1"])), ("key",)),
    ("parser with pid", both(svc("parser", pid="host")), ("key",)),
    ("parser with uts", both(svc("parser", uts="host")), ("key",)),
    ("parser with cgroup", both(svc("parser", cgroup="host")), ("key",)),
    ("parser with userns_mode", both(svc("parser", userns_mode="host")), ("key",)),
    ("parser with DATABASE_HOST (SC2 env plant)", both(env("parser", DATABASE_HOST="postgres")), ("env",)),
    ("parser with a *_FILE variable", both(env("parser", DATABASE_PASSWORD_FILE="/run/secrets/x")), ("env",)),
    ("parser with an extra harmless variable", both(env("parser", TZ="UTC")), ("env",)),
    ("parser with no PARSER_SOCKET", both(delkey("parser", "environment")), ("env",)),
    ("parser with a second bind", both(bind("parser", "/srv/polycarpic/spool", "/spool", read_only=True)), ("mount",)),
    # SC4: the socket dir binds on parser (rw) and worker (ro) of the same project only
    ("the parser dir bound on web (web has no volumes key, so the key rule fires first)", both(bind("web", STAGING_DIR, "/run/parser", read_only=True)), ("mount", "key")),
    ("prod's parser dir on the staging parser", both(lambda d: d["services"]["parser"].update(volumes=[{"type": "bind", "source": PROD_DIR, "target": "/run/parser", "bind": {}}]) or d), ("mount",)),
    ("the parser dir bound rw on worker", both(lambda d: [v.update(read_only=False) for v in d["services"]["worker"].get("volumes", []) if v.get("source") == STAGING_DIR] and d or d), ("mount",)),
    # SC3: the container's pins (values, not keys alone)
    ("parser read_only false", both(svc("parser", read_only=False)), ("pinned",)),
    ('parser user "0:0"', both(svc("parser", user="0:0")), ("pinned",)),
    ("parser as the worker's uid", both(svc("parser", user="10102:10102")), ("pinned",)),
    ("parser cap_drop removed", both(delkey("parser", "cap_drop")), ("pinned",)),
    ("parser no-new-privileges removed", both(svc("parser", security_opt=[])), ("pinned",)),
    ("parser with a tmpfs", both(svc("parser", tmpfs=["/tmp"])), ("pinned", "key")),
    ("parser with no pids_limit", both(delkey("parser", "pids_limit")), ("pinned",)),
    ("parser pids_limit raised to 4096", both(svc("parser", pids_limit=4096)), ("pinned",)),
    ("parser with no ipc", both(delkey("parser", "ipc")), ("pinned",)),
    ("parser ipc shareable", both(svc("parser", ipc="shareable")), ("pinned",)),
    ("parser with no cpus", both(delkey("parser", "cpus")), ("pinned",)),
    ("parser cpus 4", both(svc("parser", cpus=4)), ("pinned",)),
    ("parser memswap_limit above mem_limit (swap)", plain_only(svc("parser", memswap_limit="268435456")), ("pinned",)),
    ("parser mem_limit raised", plain_only(svc("parser", mem_limit="1073741824", memswap_limit="1073741824")), ("pinned",)),
    ("parser core ulimit raised", both(svc("parser", ulimits={"core": 1})), ("pinned",)),
    ("parser privileged", both(svc("parser", privileged=True)), ("key",)),
    ("parser cap_add", both(svc("parser", cap_add=["SYS_PTRACE"])), ("key",)),
    ("parser command replaced", both(svc("parser", command=["worker"])), ("pinned",)),
    ("parser with an entrypoint", both(svc("parser", entrypoint=["/bin/sh"])), ("pinned",)),
]


class ParserGuard(Guard):
    """Runs the parser cases through the same refusal assertions as test_deploy_guard's T8."""

    def test_t8_each_unsafe_render_is_refused_before_any_candidate_container(self):
        for label, hooks, rules in CASES:
            with self.subTest(label):
                self.setUp_again()
                x = self.candidate(hooks)
                r = self.deploy("staging")
                self.assertEqual(r.rc, 1, label + "\n" + r.err)
                self.assertIn(r.err.splitlines()[-1], ["deploy: refused guard-" + x for x in rules], label)
                self.assertIn(x, self.state("staging", "quarantine"))
                self.assertEqual(self.started(r), [], label)

    def test_sc1_control_the_shipped_parser_with_network_mode_none_passes(self):
        self.candidate()
        r = self.deploy("staging")
        self.assertEqual(r.rc, 0, r.err)

    # Guard's other tests run in test_deploy_guard.py; not again here.
    test_t8_positive_the_real_bundle_passes_the_guard = None
    test_t8_a_permissive_policy_inside_the_bundle_is_ignored = None


def guard_module():
    if str(OPS) not in sys.path:
        sys.path.insert(0, str(OPS))
    from lib import compose_guard
    from lib.release import Refusal
    return compose_guard, Refusal


REPO_POLICY = os.path.join(os.path.dirname(__file__), "..", "..", "..", "infra", "deploy", "compose-allow.json")


class PolicySelfCheck(unittest.TestCase):
    """SC2: the installed policy refuses itself when a noNetwork service is given any reach."""

    def setUp(self):
        self.guard, self.Refusal = guard_module()
        self.tmp = tempfile.mkdtemp(prefix="poly196-policy-")
        self.addCleanup(__import__("shutil").rmtree, self.tmp, True)
        with open(REPO_POLICY, encoding="utf-8") as fh:
            self.policy = json.load(fh)

    def load(self, policy):
        path = os.path.join(self.tmp, "compose-allow.json")
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(policy, fh)

        class Ctx:
            def bundle(self, _rel):
                return path
        return self.guard.load_policy(Ctx())

    def test_the_shipped_policy_loads(self):
        self.assertIn("parser", self.load(self.policy)["projects"]["staging"]["noNetwork"])

    def widened(self, project, **kv):
        p = copy.deepcopy(self.policy)
        p["projects"][project]["services"]["parser"].update(kv)
        return p

    def test_each_widening_of_the_parser_is_refused_as_guard_policy(self):
        for project in ("staging", "prod"):
            for label, kv in [
                ("a secret", {"secrets": {"db_password_worker": "db_password_worker__worker"}}),
                ("an env_file", {"env_files": ["/etc/polycarpic/host.env"]}),
                ("a network", {"networks": {"default": []}}),
                ("a port", {"ports": [9000]}),
                ("a second bind", {"binds": self.policy["projects"][project]["services"]["parser"]["binds"] + [{"read_only": True, "source": "/srv/polycarpic/spool", "target": "/spool"}]}),
            ]:
                with self.subTest(project=project, widening=label):
                    with self.assertRaises(self.Refusal) as cm:
                        self.load(self.widened(project, **kv))
                    self.assertEqual(cm.exception.name, "guard-policy")

    def test_worker_listed_as_no_network_with_its_secrets_is_refused(self):
        p = copy.deepcopy(self.policy)
        p["projects"]["staging"]["noNetwork"] = ["parser", "worker"]
        with self.assertRaises(self.Refusal) as cm:
            self.load(p)
        self.assertEqual(cm.exception.name, "guard-policy")


class LintGuardAgree(unittest.TestCase):
    """SC1 plant (c): one list. The lint reads noNetwork from compose-allow.json; policy.json carries none."""

    def test_policy_json_has_no_second_no_network_list(self):
        path = os.path.join(os.path.dirname(__file__), "..", "..", "..", "infra", "lint", "policy.json")
        with open(path, encoding="utf-8") as fh:
            self.assertNotIn("noNetwork", json.load(fh))

    def test_each_project_with_a_worker_lists_exactly_parser(self):
        with open(REPO_POLICY, encoding="utf-8") as fh:
            projects = json.load(fh)["projects"]
        for name, proj in projects.items():
            with self.subTest(project=name):
                want = ["parser"] if "worker" in proj["services"] else []
                self.assertEqual(sorted(proj.get("noNetwork") or []), want)


if __name__ == "__main__":
    unittest.main()


class Isolating(unittest.TestCase):
    """security-conditions.md @ 34655431c, "Each check holds alone": the policy fixture widens the second check (the per-service `keys`, the
    secret listing), and the case is judged by the guard's network rule directly (no policy load, so `_policy_self_check` does not run).
    Only the check under test can then refuse; its plant admits the case."""

    def setUp(self):
        self.guard, self.Refusal = guard_module()
        with open(REPO_POLICY, encoding="utf-8") as fh:
            self.policy = json.load(fh)

    def judge(self, pol, services):
        with self.assertRaises(self.Refusal) as cm:
            self.guard._networks(pol, {"services": services}, services)
        return cm.exception.name

    def admitted(self, pol, services):
        self.guard._networks(pol, {"services": services}, services)

    def parser_fixture(self, **sp):
        pol = copy.deepcopy(self.policy["projects"]["staging"])
        pol["services"]["parser"]["keys"] = sorted(set(pol["services"]["parser"]["keys"]) | set(sp.pop("keys", [])))
        pol["services"]["parser"].update(sp)
        return pol

    def parser(self, **kv):
        s = {"network_mode": "none", "environment": {k: "/run/parser/parser.sock" for k in self.policy["projects"]["staging"]["services"]["parser"]["env_keys"]}}
        s.update(kv)
        return {"parser": s}

    def test_control_the_shipped_parser_is_admitted_by_the_network_rule(self):
        self.admitted(self.parser_fixture(), self.parser())

    def test_sc1_b_none_on_worker_with_network_mode_in_its_keys_is_refused_by_the_name_rule(self):
        pol = copy.deepcopy(self.policy["projects"]["staging"])
        pol["services"]["worker"]["keys"] = sorted(set(pol["services"]["worker"]["keys"]) | {"network_mode"})
        self.assertNotIn("worker", pol.get("noNetwork") or [])
        self.assertEqual(self.judge(pol, {"worker": {"network_mode": "none"}}), "guard-key")

    def test_sc2_each_key_on_the_parser_with_its_policy_widened_is_refused_by_the_no_network_rule(self):
        for label, sp, kv in [
            ("a secret", {"keys": ["secrets"], "secrets": {"db_password_worker__worker": "/etc/polycarpic/secrets/db_password_worker"}}, {"secrets": [{"source": "db_password_worker__worker", "target": "db_password_worker"}]}),
            ("a port", {"keys": ["ports"], "ports": [{"target": 9000, "published": "9000", "protocol": "tcp"}]}, {"ports": [{"target": 9000, "published": "9000", "protocol": "tcp"}]}),
            ("an env_file", {"keys": ["env_file"], "env_files": ["/etc/polycarpic/staging-host.env"]}, {"env_file": ["/etc/polycarpic/staging-host.env"]}),
            ("a dependency", {"keys": ["depends_on"]}, {"depends_on": {"postgres": {"condition": "service_started"}}}),
            ("a network", {"keys": ["networks"], "networks": {"default": []}}, {"networks": {"default": None}}),
        ]:
            with self.subTest(label):
                self.assertEqual(self.judge(self.parser_fixture(**sp), self.parser(**kv)), "guard-network")
