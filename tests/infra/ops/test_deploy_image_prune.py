"""POLY-268: a healthy deploy also removes the Docker images of the releases no pointer names, by the digests those releases' own images.env list.

Releases here are real ones: the bundle goes through the tool's own extract, write_images_env and adopt, and pointers through save_pointer. The box's image
store is World.local (a pull fills it, `docker image rm` empties it, with Docker's own answers). `Rule` calls the prune on a box with a chosen set of pointers;
`Deploys` runs whole staging deploys; `Refused` and `RefusedShared` runs whose candidate was pulled and then refused."""
import io
import os
import re
import shutil
import sys

from base import OPS, Runner, ctx_class
from deploy_base import DeployTest, digest
from test_deploy_edge import EdgeBase
from test_deploy_bundle import good_files, images_env_text, make_tar, sibling_digests
import test_deploy_flow as fl

APP = "ghcr.io/richmosko/polycarpic@"
TAGS = {"prod": "v1.0.0", "staging": "-", "edge": "edge-1"}
NAMES = ("postgres", "tools", "caddy")
IN_USE = ("Error response from daemon: conflict: unable to delete x (must be forced) - container 0123456789ab is using its referenced image ba9876543210\n",  # measured, Docker 29.5.2
          "Error response from daemon: conflict: unable to remove repository reference \"x\" (must force) - container 0123456789ab is using its referenced image ba9876543210\n")  # the older image store's text, not measured


class Box(DeployTest):
    new_commit = fl.Flow.new_commit
    staging_candidate = fl.Flow.staging_candidate
    hex_dir = fl.Flow.hex_dir
    first = fl.Flow.first
    since = fl.Flow.since
    ups = fl.Flow.ups
    mark = 0

    def setUp(self):
        super().setUp()
        shutil.rmtree(str(self.sdir("staging")), ignore_errors=True)
        self.n = 0

    def refs(self, x):
        """The four refs of a release as its images.env on the box lists them."""
        rows = open(os.path.join(self.hex_dir(x), "images.env")).read().splitlines()
        out = [r.split("=", 1)[1] for r in rows]
        self.assertEqual(len(out), 4, rows)
        return out

    def here(self, x):
        return os.path.isdir(self.hex_dir(x))

    def rms(self):
        return [a for a in self.world.docker_log if a[1:3] == ["image", "rm"]]


class Rule(Box):
    def setUp(self):
        super().setUp()
        shutil.rmtree(self.hex_dir(self.current_digest))  # the seeded release of the base class
        if str(OPS) not in sys.path:
            sys.path.insert(0, str(OPS))
        from lib import deployer, release, stack
        self.deployer, self.rel, self.stk = deployer, release, stack
        w = self.world
        w.runner = Runner(None)
        w.handler(w.runner)
        self.err = io.StringIO()
        self.ctx = ctx_class()(root=str(self.host.root), run=w.runner, run_bytes=w.run_bytes, trusted_uid=os.getuid(), stderr=self.err, stdout=io.StringIO(), sleep=lambda s: None)

    def put(self, seed, sibs=None):
        """A verified release on the box: pulled, extracted and adopted by the tool's own functions. -> its digest."""
        w, x, sibs = self.world, digest("rule-" + seed), sibs or sibling_digests(seed)
        text = images_env_text(sibs)
        ref = w.image("polycarpic", x, "a" * 40, bundle=make_tar(good_files(text)))
        for r in [ref] + [w.image("polycarpic-" + n, d, "a" * 40) for n, d in sibs.items()]:
            self.assertEqual(self.ctx.run(["docker", "pull", r], timeout=1)[0], 0)
        incoming = self.rel.extract(self.ctx, ref, x)
        self.rel.write_images_env(self.ctx, incoming, ref, text)
        self.rel.adopt(self.ctx, incoming, x)
        return x

    def point(self, project, name, x):
        self.rel.save_pointer(self.ctx, project, name, dict(digest=x, tag=TAGS[project], commit="a" * 40, tree=self.stk.tree(self.hex_dir(x)), at=self.rel.now_utc(self.ctx)))

    def box(self):
        """staging's current and previous, and one release a past run left: folder and images are there and no pointer names it."""
        old, prev, cur = self.put("old"), self.put("prev"), self.put("cur")
        self.point("staging", "previous", prev)
        self.point("staging", "current", cur)
        return old, prev, cur

    def prune(self):
        self.world.docker_log.clear()
        self.raised = None
        try:
            self.deployer._prune(self.ctx)
        except Exception as e:  # its caller, settle, swallows it: what counts is what is left on the box
            self.raised = e

    def assertAllHeld(self, x, refs, why):
        self.assertTrue(self.here(x), "%s: the release folder went (%r)" % (why, self.raised))
        self.assertEqual([r for r in refs if r not in self.world.local], [], "%s: images went" % why)

    def assertGone(self, x, refs, why=""):
        self.assertEqual([r for r in refs if r in self.world.local], [], "%s: images of a release no pointer names are still on the box (%r)" % (why, self.raised))
        self.assertFalse(self.here(x), "%s: its folder stays" % why)

    # ---- what goes
    def test_the_four_images_of_a_release_no_pointer_names_go_by_digest_one_call_each_with_no_option(self):
        old, prev, cur = self.box()
        refs, kept = self.refs(old), self.refs(prev) + self.refs(cur)
        self.prune()
        self.assertEqual(sorted(self.rms()), sorted(["docker", "image", "rm", r] for r in refs))
        self.assertGone(old, refs)
        self.assertEqual([r for r in kept if r not in self.world.local], [])
        self.assertTrue(self.here(prev) and self.here(cur))

    def test_every_removal_has_a_time_limit(self):
        self.box()
        self.world.runner.calls.clear()
        self.prune()
        calls = [c for c in self.world.runner.calls if c["argv"][1:3] == ["image", "rm"]]
        self.assertEqual(len(calls), 4)
        self.assertEqual([c["argv"] for c in calls if not c["timeout"]], [])

    # ---- what stays
    def test_the_images_of_current_and_previous_of_prod_and_staging_stay_and_edges_until_prod_has_a_current(self):
        old = self.put("old")
        named = {}
        for project in ("prod", "staging", "edge"):
            for name in ("current", "previous"):
                x = named[(project, name)] = self.put(project + name)
                if (project, name) != ("prod", "current"):
                    self.point(project, name, x)
        self.point("prod", "previous", named[("prod", "previous")])
        refs = {k: self.refs(x) for k, x in named.items()}
        first = named.pop(("prod", "current"))  # not named yet: it goes with `old`
        first_refs, old_refs = refs.pop(("prod", "current")), self.refs(old)
        self.prune()
        self.assertGone(old, old_refs)
        self.assertGone(first, first_refs)
        for k, x in named.items():
            self.assertAllHeld(x, refs[k], "%s %s" % k)
        x = self.put("prodcurrent")
        self.point("prod", "current", x)
        prod_refs = self.refs(x)
        self.prune()
        self.assertAllHeld(x, prod_refs, "prod current")
        for (project, name), y in named.items():
            if project == "edge":
                self.assertGone(y, refs[(project, name)], "edge %s once prod has a current" % name)
            else:
                self.assertAllHeld(y, refs[(project, name)], "%s %s" % (project, name))

    def test_an_image_that_a_kept_release_also_lists_stays_and_the_rest_of_the_old_release_goes(self):
        shared = digest("one-postgres-for-both")
        old = self.put("old", dict(sibling_digests("old"), postgres=shared))
        prev = self.put("prev", dict(sibling_digests("prev"), postgres=shared))
        cur = self.put("cur")
        self.point("staging", "previous", prev)
        self.point("staging", "current", cur)
        refs = self.refs(old)
        both = "ghcr.io/richmosko/polycarpic-postgres@" + shared
        self.assertIn(both, refs)
        kept = self.refs(prev)
        self.prune()
        self.assertNotIn(both, self.world.image_rms, "an image `previous` needs was asked to go")
        self.assertAllHeld(prev, kept, "previous")
        self.assertGone(old, [r for r in refs if r != both])

    def test_two_old_releases_that_share_an_image_both_go(self):
        shared = digest("one-caddy-for-both")
        a, b = (self.put(s, dict(sibling_digests(s), caddy=shared)) for s in ("old-a", "old-b"))
        cur = self.put("cur")
        self.point("staging", "current", cur)
        refs = {a: self.refs(a), b: self.refs(b)}
        self.prune()
        for x in (a, b):
            self.assertGone(x, refs[x])

    def test_with_every_pointer_cleanly_absent_the_images_and_the_folder_both_go(self):
        x = self.put("only")
        refs = self.refs(x)
        self.prune()
        self.assertGone(x, refs, "no pointer")

    # ---- fail closed: pointers
    def test_a_damaged_or_unreadable_pointer_removes_no_image_and_no_folder_and_a_mended_one_does(self):
        good = "%s - %s %s 2026-11-22T18:40:00Z\n" % (digest("x"), "a" * 40, "0" * 64)
        faults = {"empty": "", "cut short": good[:40], "no newline": good[:-1], "two lines": good * 2, "a malformed digest": good.replace("sha256:", "sha256", 1), "wrong tag": good.replace(" - ", " latest ", 1), "a directory": None}
        old, prev, cur = self.box()
        refs = {x: self.refs(x) for x in (old, prev, cur)}
        for project in ("prod", "staging", "edge"):
            for name in ("current", "previous"):
                path = self.sdir(project) / name
                before = path.read_text() if path.exists() else None
                for fault, text in faults.items():
                    with self.subTest(project=project, name=name, fault=fault):
                        if path.exists():
                            path.unlink()
                        path.parent.mkdir(parents=True, exist_ok=True)
                        path.mkdir() if text is None else path.write_text(text)
                        self.prune()
                        self.assertEqual(self.rms(), [], "an image removal was asked for")
                        for x in refs:
                            self.assertAllHeld(x, refs[x], fault)
                        path.rmdir() if text is None else path.unlink()
                if before is not None:
                    path.write_text(before)
        self.prune()
        self.assertGone(old, refs[old], "the pointers are whole again")

    # ---- fail closed: images.env
    def bad_env(self, x):
        rows = open(os.path.join(self.hex_dir(x), "images.env")).read().splitlines()
        text = "\n".join(rows) + "\n"
        app = [r for r in rows if r.startswith("POLY_APP_IMAGE=")][0]
        return {
            "missing": None, "a directory": "dir", "empty": "", "not text": b"\xff\xfe\x00", "a key short": "\n".join(rows[1:]) + "\n", "no app image": text.replace(app + "\n", ""),
            "a key twice": text + rows[0] + "\n", "an unknown key": text + "POLY_OTHER_IMAGE=%s%s\n" % (APP, digest("y")), "another owner": text.replace("ghcr.io/richmosko/", "ghcr.io/anyone/", 1),
            "another registry": text.replace("ghcr.io/", "docker.io/", 1), "a tag": re.sub(r"@sha256:[0-9a-f]{64}", ":latest", text, count=1), "an option": text.replace(app, "POLY_APP_IMAGE=-f"),
            "a short digest": text.replace(app, app[:-1]), "a second word": text.replace(app, app + " " + APP + digest("z")), "the wrong repository": text.replace("polycarpic-caddy@", "polycarpic-tools@"),
        }

    def plant(self, x, body):
        path = os.path.join(self.hex_dir(x), "images.env")
        os.makedirs(self.hex_dir(x), exist_ok=True)  # so that each case is judged on its own when an earlier one lost the folder
        shutil.rmtree(path) if os.path.isdir(path) else os.path.exists(path) and os.unlink(path)
        if body == "dir":
            os.mkdir(path)
        elif body is not None:
            with open(path, "wb") as fh:
                fh.write(body if isinstance(body, bytes) else body.encode())

    def test_an_old_release_whose_images_env_cannot_be_read_loses_no_image_and_keeps_its_folder_and_the_next_one_still_goes(self):
        broken, prev, cur = self.box()
        refs, cases = self.refs(broken), self.bad_env(broken)
        for i, (fault, body) in enumerate(cases.items()):
            with self.subTest(fault):
                self.plant(broken, body)
                other = self.put("other%d" % i)
                other_refs = self.refs(other)
                self.prune()
                self.assertAllHeld(broken, refs, fault)
                self.assertEqual([a for a in self.rms() if a[3:] not in [[r] for r in other_refs]], [], "a removal that is not of the readable release")
                self.assertGone(other, other_refs, "the readable release beside it")

    def test_a_kept_release_whose_images_env_cannot_be_read_stops_every_removal(self):
        old, prev, cur = self.box()
        refs = {x: self.refs(x) for x in (old, prev, cur)}
        for x, name in ((cur, "current"), (prev, "previous")):
            whole = open(os.path.join(self.hex_dir(x), "images.env")).read()
            for fault, body in self.bad_env(x).items():
                with self.subTest(name=name, fault=fault):
                    self.plant(x, body)
                    self.prune()
                    self.assertEqual(self.rms(), [], "what a kept release needs is not known, and an image was asked to go")
                    for y in refs:
                        self.assertAllHeld(y, refs[y], fault)
            self.plant(x, whole)
        self.prune()
        self.assertGone(old, refs[old], "both files are whole again")

    # ---- order and retry
    def test_the_images_go_before_the_folder_and_a_failed_removal_leaves_the_folder_for_the_next_run(self):
        old, prev, cur = self.box()
        refs = self.refs(old)
        seen = []
        self.world.on_image_rm = lambda ref: seen.append((ref, os.path.isfile(os.path.join(self.hex_dir(old), "images.env"))))
        for i, bad in enumerate(refs):
            with self.subTest(failing=i):
                self.world.local.update(refs)
                self.world.rm_fail = {bad: (1, "Error response from daemon: something broke\n")}
                self.prune()
                self.assertIn(bad, self.world.image_rms)
                self.assertTrue(self.here(old), "the folder went with an image still on the box: nothing names that image any more")
                self.assertEqual(self.refs(old), refs)
                self.assertIn(bad, self.world.local)
        self.world.rm_fail = {}
        self.prune()  # some of the four are gone by now: `No such image` is not a failure
        self.assertGone(old, refs, "the next run")
        self.assertEqual([r for r, there in seen if not there], [], "a removal was asked for after the folder had gone")

    def test_a_failure_in_one_release_does_not_hold_up_another(self):
        a, b, cur = self.put("old-a"), self.put("old-b"), self.put("cur")
        self.point("staging", "current", cur)
        refs = {a: self.refs(a), b: self.refs(b)}
        for stuck, free in ((a, b), (b, a)):  # both ways round: the folder order is the file system's
            with self.subTest(stuck=stuck):
                for seed, x in (("old-a", a), ("old-b", b)):  # the round before removed one of them
                    if not self.here(x):
                        self.put(seed)
                self.world.rm_fail = {r: TimeoutError("rm") for r in refs[stuck]}
                self.prune()
                self.assertAllHeld(stuck, refs[stuck], "stuck")
                self.assertGone(free, refs[free], "the other one")

    def test_an_image_a_container_still_uses_stays_with_its_folder_and_is_never_forced(self):
        old, prev, cur = self.box()
        refs = self.refs(old)
        app = [r for r in refs if r.startswith(APP)][0]
        self.world.set_container("polycarpic-staging", "operator", app)
        self.prune()
        self.assertIn(app, self.world.image_rms)
        self.assertIn(app, self.world.local)
        self.assertTrue(self.here(old))
        self.assertEqual([a for a in self.rms() if len(a) != 4], [])


class Deploys(Box):
    def deploy_next(self):
        x = self.staging_candidate()
        return x, self.deploy("staging")

    def image_lines(self, r):
        return [l for l in r.err.splitlines() if "image" in l]

    def assertHealthy(self, r, x, prev):
        self.assertEqual(r.rc, 0, r.err)
        self.assertEqual(self.state("staging", "current").split()[0], x)
        self.assertEqual(self.state("staging", "previous").split()[0], prev)
        self.assertEqual(self.log_events("staging")[-1], "healthy")
        self.assertIsNone(self.alert_name("staging"), "an alert turns `status` RED and says the deploy stopped")
        self.assertIsNone(self.state("staging", "in-progress"))
        self.assertFalse((self.state("staging", "quarantine") or "").strip())
        web = self.world.containers["polycarpic-staging"]["web"]["image"]
        self.assertEqual(web, APP + x, "the deploy was unwound")

    def test_the_third_deploy_removes_the_first_ones_images_and_a_rollback_then_pulls_nothing(self):
        x1, r1 = self.first()
        self.assertEqual(self.image_lines(r1), [], "the seeded release's images were never pulled: gone is not a failure")
        self.assertFalse(self.here(self.current_digest))
        refs1 = self.refs(x1)
        x2, r2 = self.deploy_next()
        self.assertHealthy(r2, x2, x1)
        self.assertEqual([r for r in refs1 if r not in self.world.local], [], "`previous` keeps its images")
        x3, r3 = self.deploy_next()
        self.assertHealthy(r3, x3, x2)
        self.assertEqual(self.image_lines(r3), [])
        self.assertEqual([r for r in refs1 if r in self.world.local], [], "x1 is named by no pointer")
        self.assertFalse(self.here(x1))
        self.assertEqual([r for r in self.refs(x2) + self.refs(x3) if r not in self.world.local], [])
        pulled = len(self.world.pulled)
        back = self.deploy("staging", cmd="rollback")
        self.assertEqual(back.rc, 0, back.err)
        self.assertEqual(self.state("staging", "current").split()[0], x2)
        self.assertEqual(len(self.world.pulled), pulled)

    def test_no_run_ever_uses_a_blanket_removal_or_a_force_option(self):
        self.first()
        for _ in range(3):
            self.assertEqual(self.deploy_next()[1].rc, 0)
        self.assertGreaterEqual(len(self.rms()), 8, "two releases were removed")
        for a in self.world.docker_log:
            if a[1] == "image":
                self.assertIn(a[2], ("inspect", "rm"), a)
            if a[1:3] == ["image", "rm"]:
                self.assertRegex(" ".join(a), r"\Adocker image rm ghcr\.io/richmosko/polycarpic(-(postgres|tools|caddy))?@sha256:[0-9a-f]{64}\Z")
            self.assertNotIn(a[1], ("rmi", "system", "builder", "volume", "container"), a)
            self.assertNotIn("prune", a)
        self.assertEqual((self.world.bad_flags, self.world.unhandled), ([], []))

    def test_a_failed_removal_leaves_the_deploy_healthy_and_is_one_line_with_its_type_and_count(self):
        cases = [("in use", (1, IN_USE[0]), "in-use"), ("in use, older store", (1, IN_USE[1]), "in-use"), ("time", TimeoutError("rm"), "timeout"),
                 ("another error", (1, "Error response from daemon: something broke\n"), "error"), ("no docker", OSError("exec"), "error")]
        for name, fault, kind in cases:
            with self.subTest(name):
                self.setUp()
                x1, _ = self.first()
                x2, _ = self.deploy_next()
                bad = self.refs(x1)[0]
                self.world.rm_fail = {bad: fault}
                x3, r = self.deploy_next()
                self.assertHealthy(r, x3, x2)
                self.assertEqual(self.image_lines(r), ["deploy: images: 1 not removed (%s)" % kind])
                self.assertNotIn(bad.split("sha256:")[1][:12], r.err + self.state("staging", "deploy.log"), "an image reference was printed")
                self.assertTrue(self.here(x1))
                self.world.rm_fail = {}
                x4, r = self.deploy_next()
                self.assertHealthy(r, x4, x3)
                self.assertEqual(self.image_lines(r), [])
                self.assertFalse(self.here(x1), "the next deploy finishes it")
                self.assertNotIn(bad, self.world.local)

    def test_failures_in_two_releases_are_still_one_line_with_their_sum(self):
        x1, _ = self.first()
        x2, _ = self.deploy_next()
        self.world.rm_fail = {self.refs(x)[0]: (1, IN_USE[0]) for x in (x1, x2)}
        self.assertEqual(self.deploy_next()[1].rc, 0)
        x4, r = self.deploy_next()
        self.assertEqual(r.rc, 0, r.err)
        self.assertEqual(self.image_lines(r), ["deploy: images: 2 not removed (in-use)"])

    def test_a_refused_deploy_removes_nothing(self):
        x1, _ = self.first()
        x2, r = self.deploy_next()
        self.assertHealthy(r, x2, x1)
        held, n = set(self.world.local), len(self.rms())
        self.world.run_codes[("migrate", "")] = 1
        x3, r = self.deploy_next()
        self.assertEqual(r.rc, 1)
        self.assertEqual(len(self.rms()), n)
        self.assertEqual(held - self.world.local, set())
        self.world.run_codes.clear()
        x4, r = self.deploy_next()
        self.assertEqual((r.rc, self.state("staging", "current").split()[0]), (0, x4), r.err)
        self.assertNotIn(APP + x1, self.world.local, "a healthy one does")


class Candidates(Box):
    """Helpers: a box with a healthy `current`, and candidates that share its Postgres image or fail in a chosen way."""

    def setUp(self):
        super().setUp()
        shutil.rmtree(self.hex_dir(self.current_digest))  # the base class's seeded release
        self.seen = []
        self.world.on_image_rm = lambda ref: self.seen.append((ref, [n for n in os.listdir(self.releases()) if n.startswith(("sha256-", ".incoming-")) and n != self.kept_name]))
        self.kept_name = None

    def releases(self):
        return str(self.host.p("/opt/polycarpic/releases"))

    def candidate(self, postgres=None):
        """The next staging candidate, sharing the kept release's Postgres image when asked. -> (digest, {kind: ref})."""
        x = self.staging_candidate()
        w, c = self.world, self.world.runs[0]["head_sha"]
        sibs = sibling_digests(str(self.n))
        if postgres:
            sibs["postgres"] = postgres
            w.attested.add((postgres, c))
            w.image("polycarpic-postgres", postgres, c)
            w.registry[APP + x]["bundle"] = make_tar(good_files(images_env_text(sibs)))
        return x, dict({n: "ghcr.io/richmosko/polycarpic-%s@%s" % (n, d) for n, d in sibs.items()}, app=APP + x)

    def kept(self):
        """A healthy `current`. -> (digest, its refs, its Postgres digest)."""
        x, refs = self.candidate()
        r = self.deploy("staging", cmd="first-deploy")
        self.assertEqual(r.rc, 0, r.err)
        self.kept_name = os.path.basename(self.hex_dir(x))
        self.seen.clear()
        return x, sorted(refs.values()), refs["postgres"].split("@")[1]

    def by_guard(self, x, refs):
        self.world.render_hooks[("staging", None)] = lambda d: d["services"]["web"].update(privileged=True) or d
        return "guard-key"

    def by_attestation(self, x, refs):
        self.world.attested.discard((refs["caddy"].split("@")[1], self.world.runs[0]["head_sha"]))
        return "sibling-caddy"

    def by_label(self, x, refs):
        self.world.registry[refs["caddy"]]["labels"]["org.opencontainers.image.revision"] = "b" * 40
        return "sibling-caddy"

    def by_pull(self, x, refs):
        self.gone_entry = self.world.registry.pop(refs["caddy"])
        return None  # Transient: exit 0, no alert, the next poll tries again

    def mend(self, refs):
        self.world.attested.add((refs["caddy"].split("@")[1], self.world.runs[0]["head_sha"]))
        if refs["caddy"] not in self.world.registry:
            self.world.registry[refs["caddy"]] = self.gone_entry

    def deploy(self, *a, **kw):
        r = super().deploy(*a, **kw)
        for c in self.world.docker_log:  # whatever a run removes, it names by digest and never forces
            if c[1] == "image" and c[2] != "inspect":
                self.assertRegex(" ".join(c), r"\Adocker image rm ghcr\.io/richmosko/polycarpic(-(postgres|tools|caddy))?@sha256:[0-9a-f]{64}\Z")
            self.assertFalse(c[1] in ("rmi", "system") or "prune" in c, c)
        return r

    def pulls(self):
        return [c[2] for c in self.world.docker_log if c[1] == "pull"]

    def image_lines(self, r):
        return [l for l in r.err.splitlines() if l.startswith("deploy: images")]

    def assertRefused(self, r, name):
        self.assertEqual((r.rc, r.err.splitlines()[-1]), (1, "deploy: refused " + name), r.err)
        self.assertEqual(self.alert_name("staging"), name)

    def left(self, refs):
        return sorted(k for k, ref in refs.items() if ref in self.world.local)


class Refused(Candidates):
    """A candidate that is quarantined after its pull: its images go too, before its folder, by the same rules."""

    WAYS = ("by_guard", "by_label")

    def test_the_images_of_a_refused_candidate_go_before_its_folder_and_the_kept_releases_stay(self):
        for way in self.WAYS:
            with self.subTest(way):
                self.setUp()
                x1, held, shared = self.kept()
                x2, refs = self.candidate(postgres=shared)
                name = getattr(self, way)(x2, refs)
                pulled = len(self.world.pulled)
                r = self.deploy("staging")
                self.assertRefused(r, name)
                self.assertGreaterEqual(len(self.world.pulled) - pulled, 3, "it was pulled before it was refused")
                self.assertEqual(self.left(refs), ["postgres"], "only the image `current` also lists stays")
                self.assertEqual([h for h in held if h not in self.world.local], [], "the kept release's images")
                self.assertNotIn(refs["postgres"], [ref for ref, _ in self.seen], "a kept release's image was asked to go")
                self.assertEqual(os.listdir(self.releases()).count(os.path.basename(self.hex_dir(x2))), 0)
                self.assertEqual([n for n in os.listdir(self.releases()) if n.startswith(".incoming-")], [])
                self.assertEqual([ref for ref, folders in self.seen if not folders], [], "a removal was asked for after the folder had gone")

    def test_a_refused_first_deploy_with_every_pointer_absent_leaves_no_image_and_no_folder(self):
        for way in self.WAYS:
            with self.subTest(way):
                self.setUp()
                x, refs = self.candidate()
                name = getattr(self, way)(x, refs)
                self.assertRefused(self.deploy("staging", cmd="first-deploy"), name)
                self.assertEqual(self.left(refs), [])
                self.assertEqual([n for n in os.listdir(self.releases()) if n.startswith(("sha256-", ".incoming-"))], [])

    def test_a_damaged_pointer_of_another_project_keeps_the_images_and_the_folder_of_the_refused_candidate(self):
        for way in self.WAYS:
            for project, fname in (("prod", "current"), ("prod", "previous"), ("edge", "current")):
                with self.subTest(way, pointer=project + " " + fname):
                    self.setUp()
                    x1, held, shared = self.kept()
                    self.host.write("/var/lib/polycarpic/state/deploy/%s/%s" % (project, fname), "damaged\n")
                    x2, refs = self.candidate()
                    name = getattr(self, way)(x2, refs)
                    self.assertRefused(self.deploy("staging"), name)
                    self.assertEqual(self.rms(), [])
                    self.assertIn("app", self.left(refs))
                    self.assertIn("tools", self.left(refs))
                    if way == "by_guard":  # a sibling refusal has no adopted folder: `.incoming-*` never outlives a run
                        self.assertTrue(self.here(x2))
                    os.unlink(str(self.sdir(project) / fname))
                    self.world.render_hooks.clear()
                    x3, _ = self.candidate()
                    self.assertEqual(self.deploy("staging").rc, 0)
                    self.assertEqual((self.left(refs), self.here(x2)), ([], False), "the pointer is mended: the next healthy deploy finishes it")

    def test_a_kept_release_whose_images_env_cannot_be_read_keeps_everything_of_the_refused_candidate(self):
        for way in self.WAYS:
            with self.subTest(way):
                self.setUp()
                x1, held, shared = self.kept()
                with open(os.path.join(self.hex_dir(x1), "images.env"), "a") as fh:
                    fh.write("POLY_OTHER_IMAGE=x\n")
                x2, refs = self.candidate(postgres=shared)
                name = getattr(self, way)(x2, refs)
                self.assertRefused(self.deploy("staging"), name)
                self.assertEqual(self.rms(), [])
                self.assertIn("app", self.left(refs))
                self.assertEqual([h for h in held if h not in self.world.local], [])
                if way == "by_guard":
                    self.assertTrue(self.here(x2))

    def test_a_failed_removal_is_one_line_before_the_refusal_and_changes_nothing_of_it(self):
        for way in self.WAYS:
            for fault, kind in (((1, IN_USE[0]), "in-use"), (TimeoutError("rm"), "timeout"), (OSError("exec"), "error")):
                with self.subTest(way, kind=kind):
                    self.setUp()
                    x1, held, shared = self.kept()
                    x2, refs = self.candidate()
                    name = getattr(self, way)(x2, refs)
                    self.world.rm_fail = {refs["tools"]: fault}
                    r = self.deploy("staging")
                    self.assertRefused(r, name)
                    self.assertEqual([l for l in r.err.splitlines() if l.startswith("deploy: images")], ["deploy: images: 1 not removed (%s)" % kind])
                    self.assertEqual(self.left(refs), ["tools"])
                    self.assertEqual([h for h in held if h not in self.world.local], [])
                    self.world.rm_fail = {}
                    self.world.render_hooks.clear()
                    self.candidate()
                    self.assertEqual(self.deploy("staging").rc, 0)
                    self.assertEqual((self.left(refs), self.here(x2)), ([], False), "the image that was left is still named somewhere, so the next healthy deploy removes it")


class Held(Candidates):
    """A candidate that is not quarantined is tried again by the next poll: its images stay and `held-images` names them until that digest is healthy, is
    quarantined or is no longer the candidate."""

    WAYS = ("by_attestation", "by_pull")

    def record(self, project="staging"):
        return self.sdir(project) / "held-images"

    def lines(self, project="staging"):
        f = self.record(project)
        if not f.exists():
            return None
        text = f.read_text()
        self.assertTrue(text.endswith("\n"), repr(text))
        self.assertEqual(len(set(text.splitlines())), len(text.splitlines()), "a line twice")
        return sorted(text.splitlines())

    def rows(self, x, refs, kinds=("app", "postgres", "tools")):
        return sorted("%s %s" % (x, refs[k]) for k in kinds)

    def hold(self, way="by_attestation", postgres=None):
        """One more candidate, tried once and held. -> (digest, refs)."""
        x, refs = self.candidate(postgres=postgres)
        name = getattr(self, way)(x, refs)
        r = self.deploy("staging")
        self.assertRefused(r, name) if name else self.assertEqual(r.rc, 0, r.err)
        return x, refs

    def test_a_retry_of_the_same_digest_pulls_nothing_again_and_the_healthy_end_clears_the_record(self):
        for way in self.WAYS:
            for first in (False, True):
                with self.subTest(way, first_deploy=first):
                    self.setUp()
                    cmd = {"cmd": "first-deploy"} if first else {}
                    held = [] if first else self.kept()[1]
                    x, refs = self.candidate()
                    getattr(self, way)(x, refs)
                    self.deploy("staging", **cmd)
                    self.assertEqual(self.rms(), [])
                    self.assertEqual(self.left(refs), ["app", "postgres", "tools"])
                    got = self.lines()
                    self.assertTrue(set(self.rows(x, refs)) <= set(got or []) <= set(self.rows(x, refs, refs)), got)
                    self.assertEqual(self.record().stat().st_mode & 0o7777, 0o644)
                    for _ in range(2):
                        self.world.docker_log.clear()
                        self.deploy("staging", **cmd)
                        self.assertLessEqual(set(self.pulls()), {refs["caddy"]} if way == "by_pull" else set(), "a retry asked for an image the box holds")
                        self.assertEqual((self.rms(), self.lines()), ([], got))
                    self.mend(refs)
                    self.world.docker_log.clear()
                    r = self.deploy("staging", **cmd)
                    self.assertEqual((r.rc, self.state("staging", "current").split()[0]), (0, x), r.err)
                    self.assertEqual(self.pulls(), [refs["caddy"]], "the one image it did not have")
                    self.assertEqual(self.rms(), [])
                    self.assertIsNone(self.lines(), "healthy: the release's own folder names its images now")
                    self.assertEqual(self.left(refs), ["app", "caddy", "postgres", "tools"])
                    self.assertEqual([h for h in held if h not in self.world.local], [])

    def test_a_box_fault_after_the_release_was_adopted_is_held_too_and_the_retry_pulls_nothing(self):
        x1, held, _ = self.kept()
        x2, refs = self.candidate()
        env = str(self.host.p("/etc/polycarpic/staging-host.env"))
        os.chmod(env, 0o600)
        self.assertRefused(self.deploy("staging"), "render-path")
        self.assertEqual((self.rms(), self.left(refs), self.lines()), ([], ["app", "caddy", "postgres", "tools"], self.rows(x2, refs, refs)))
        self.world.docker_log.clear()
        self.assertRefused(self.deploy("staging"), "render-path")
        self.assertEqual((self.pulls(), self.rms()), ([], []))
        os.chmod(env, 0o644)
        self.assertEqual(self.deploy("staging").rc, 0)
        self.assertEqual((self.pulls(), self.lines(), self.left(refs)), ([], None, ["app", "caddy", "postgres", "tools"]))

    def test_another_digest_as_the_candidate_removes_the_old_ones_images_though_it_is_held_itself(self):
        for way in self.WAYS:
            with self.subTest(way):
                self.setUp()
                x1, held, shared = self.kept()
                x2, old = self.hold(way, postgres=shared)
                x3, new = self.hold("by_attestation")
                self.assertEqual(self.left(old), ["postgres"], "only the image `current` also lists stays")
                self.assertNotIn(old["postgres"], self.world.image_rms)
                self.assertEqual(self.left(new), ["app", "postgres", "tools"])
                self.assertEqual(self.lines(), self.rows(x3, new))
                self.assertEqual([h for h in held if h not in self.world.local], [])

    def test_a_poll_that_finds_the_running_release_again_removes_the_held_images(self):
        x1, held, _ = self.kept()
        run = self.world.runs[0]
        x2, old = self.hold()
        self.world.staging_run(run["head_sha"], x1, run_id="9001")
        r = self.deploy("staging")
        self.assertEqual(r.rc, 0, r.err)
        self.assertEqual((self.left(old), self.lines()), ([], None))
        self.assertEqual([h for h in held if h not in self.world.local], [])

    def test_a_held_candidate_that_is_then_quarantined_leaves_no_image_and_no_record(self):
        for way in ("by_guard", "by_label"):
            with self.subTest(way):
                self.setUp()
                self.kept()
                x2, refs = self.hold()
                self.mend(refs)
                name = getattr(self, way)(x2, refs)
                self.assertRefused(self.deploy("staging"), name)
                self.assertIn(x2, self.state("staging", "quarantine"))
                self.assertEqual((self.left(refs), self.lines()), ([], None))

    def test_a_held_candidate_that_is_unhealthy_leaves_nothing_after_the_next_poll(self):
        x1, held, _ = self.kept()
        x2, refs = self.hold()
        self.mend(refs)
        self.world.bad_apps.add(x2)
        r = self.deploy("staging")
        self.assertEqual((r.rc, self.state("staging", "current").split()[0]), (1, x1), r.err)
        self.assertIn(x2, self.state("staging", "quarantine"))
        self.assertEqual(self.deploy("staging").rc, 0)  # the same digest again: skipped, for it is quarantined
        self.assertIsNone(self.lines(), "a quarantined digest is not tried again: nothing is held for it")
        self.assertTrue(self.here(x2) or not self.left(refs), "images that nothing names")
        self.world.bad_apps.clear()
        x3, _ = self.candidate()
        self.assertEqual(self.deploy("staging").rc, 0)
        self.assertEqual((self.left(refs), self.lines(), self.here(x2)), ([], None, False))
        self.assertEqual([h for h in held if h not in self.world.local], [])

    def test_a_failed_removal_keeps_the_old_lines_beside_the_new_and_the_next_healthy_deploy_clears_both(self):
        self.kept()
        x2, old = self.hold()
        self.world.rm_fail = {old["tools"]: (1, IN_USE[0])}
        x3, new = self.candidate()
        self.assertRefused(self.held_again(x3, new), "sibling-caddy")
        self.assertEqual(self.lines(), sorted(self.rows(x2, old, ["tools"]) + self.rows(x3, new)))
        self.assertEqual(self.left(old), ["tools"])
        self.assertEqual(self.image_lines(self.last), ["deploy: images: 1 not removed (in-use)"])
        self.world.rm_fail = {}
        x4, _ = self.candidate()
        self.assertEqual(self.deploy("staging").rc, 0)
        self.assertEqual((self.left(old), self.left(new), self.lines()), ([], [], None))

    def held_again(self, x, refs):
        self.by_attestation(x, refs)
        self.last = self.deploy("staging")
        return self.last

    def test_a_damaged_record_removes_nothing_is_never_rewritten_and_is_reported_once(self):
        ref = "ghcr.io/richmosko/polycarpic@" + digest("q")
        tails = {"garbage": "x\n", "a tag": "%s ghcr.io/richmosko/polycarpic:latest\n" % digest("q"), "another owner": "%s %s\n" % (digest("q"), ref.replace("richmosko", "anyone")),
                 "an option": "%s -f\n" % digest("q"), "no candidate": ref + "\n", "a short candidate": "%s %s\n" % (digest("q")[:-1], ref), "a third word": "%s %s %s\n" % (digest("q"), ref, ref),
                 "another repository": "%s %s\n" % (digest("q"), ref.replace("polycarpic@", "polycarpic-other@")), "not text": b"\xff\xfe\n", "a directory": None}
        for fault, tail in tails.items():
            for healthy in (True, False):
                with self.subTest(fault, healthy=healthy):
                    self.setUp()
                    x1, held, _ = self.kept()
                    x2, old = self.hold()
                    f = self.record()
                    good = ("\n".join(self.rows(x2, old)) + "\n").encode()
                    f.write_bytes(good)
                    self.world.local.update(old[k] for k in ("app", "postgres", "tools"))
                    self.world.docker_log.clear()
                    if tail is None:
                        f.unlink()
                        f.mkdir()
                    else:
                        f.write_bytes(good + (tail if isinstance(tail, bytes) else tail.encode()))
                    before = None if tail is None else f.read_bytes()
                    x3, new = self.candidate()
                    r = self.deploy("staging") if healthy else self.held_again(x3, new)
                    self.assertEqual(r.rc, 0, r.err) if healthy else self.assertRefused(r, "sibling-caddy")
                    self.assertEqual(self.rms(), [])
                    self.assertEqual(self.left(old), ["app", "postgres", "tools"])
                    self.assertEqual(f.is_dir() if tail is None else f.read_bytes(), True if tail is None else before, "the record was rewritten")
                    self.assertEqual(self.image_lines(r), ["deploy: images: record unreadable"])

    def test_a_kept_releases_image_in_the_record_is_never_asked_to_go(self):
        x1, held, _ = self.kept()
        x2, old = self.hold()
        with open(str(self.record()), "a") as fh:
            fh.write("".join("%s %s\n" % (x2, h) for h in held))
        x3, new = self.hold()
        self.assertEqual(self.left(old), [], "the rest does go")
        x4, _ = self.candidate()
        self.assertEqual(self.deploy("staging").rc, 0)
        self.assertEqual(set(held) & set(self.world.image_rms), set())
        self.assertIsNone(self.lines())

    def test_a_damaged_pointer_or_a_kept_list_that_cannot_be_read_removes_no_held_image_and_loses_no_line(self):
        for fault in ("pointer", "images.env"):
            with self.subTest(fault):
                self.setUp()
                x1, held, _ = self.kept()
                x2, old = self.hold()
                bad = self.sdir("prod") / "current" if fault == "pointer" else self.host.p("/opt/polycarpic/releases/sha256-%s/images.env" % x1.split(":")[1])
                was = bad.read_text() if bad.exists() else None
                self.host.write(str(bad.relative_to(self.host.root)), "damaged\n")
                x3, new = self.candidate()
                self.assertRefused(self.held_again(x3, new), "sibling-caddy")
                self.assertEqual((self.rms(), self.left(old)), ([], ["app", "postgres", "tools"]))
                self.assertEqual(self.lines(), sorted(self.rows(x2, old) + self.rows(x3, new)))
                bad.unlink() if was is None else bad.write_text(was)
                x4, _ = self.candidate()
                self.assertEqual(self.deploy("staging").rc, 0)
                self.assertEqual((self.left(old), self.left(new), self.lines()), ([], [], None))

    def test_edge_pointers_left_behind_once_prod_has_a_current_keep_no_image_on_the_box(self):
        """Prod's first healthy deploy removes edge's release folders and leaves its pointer files: from then on edge names nothing, for every removal."""
        for way in ("by_attestation", "by_guard", "by_label"):
            for prod in (True, False):
                with self.subTest(way, prod_has_a_current=prod):
                    self.setUp()
                    self.kept()
                    row = self.state("staging", "current").split()
                    line = lambda x, tag: " ".join([x, tag] + row[2:]) + "\n"
                    for name in ("current", "previous"):
                        self.host.write("/var/lib/polycarpic/state/deploy/edge/" + name, line(digest("edge folder gone " + name), "edge-1"))
                    if prod:
                        self.host.write("/var/lib/polycarpic/state/deploy/prod/current", line(row[0], "v1.0.0"))
                    x2, old = self.candidate()
                    name = getattr(self, way)(x2, old)
                    r = self.deploy("staging")
                    self.assertRefused(r, name)
                    if way == "by_attestation":
                        self.assertEqual((self.rms(), self.left(old)), ([], ["app", "postgres", "tools"]), "held for the retry")
                        x3, new = self.candidate()
                        r = self.held_again(x3, new)
                        self.assertRefused(r, "sibling-caddy")
                    if prod:
                        self.assertEqual(self.image_lines(r) + self.image_lines(self.deploy("staging")), [], "an error at every poll")
                        self.assertEqual(self.left(old), [], "images no pointer names stay for good")
                        self.assertNotIn(x2, " ".join(self.lines() or []))
                    else:
                        self.assertEqual(self.rms(), [], "edge still names a release whose list cannot be read")

    def test_a_healthy_staging_deploy_leaves_what_prod_holds(self):
        self.kept()
        x, refs = self.candidate()
        for ref in refs.values():
            self.world.local.add(ref)
        text = "".join(l + "\n" for l in self.rows(x, refs, refs))
        self.host.write("/var/lib/polycarpic/state/deploy/prod/held-images", text)
        self.candidate()
        self.assertEqual(self.deploy("staging").rc, 0)
        self.assertEqual(self.left(refs), ["app", "caddy", "postgres", "tools"], "prod's next poll would download them again")
        self.assertEqual(self.record("prod").read_text(), text)


class RefusedShared(EdgeBase):
    def test_a_prod_candidate_with_the_digest_staging_runs_is_refused_and_staging_keeps_its_images(self):
        for way in ("guard", "sibling"):
            with self.subTest(way):
                self.setUp()
                x = self.release_of("v1.0.0")
                c = self.world.git("rev-parse", "v1.0.0^{commit}")
                self.world.staging_run(c, x, run_id="3001")
                r = self.deploy("staging", cmd="first-deploy")
                self.assertEqual(r.rc, 0, r.err)
                held = [l.split("=", 1)[1] for l in open(os.path.join(self.hex_dir(x), "images.env")).read().splitlines()]
                if way == "guard":
                    self.world.render_hooks[("prod", None)] = lambda d: d["services"]["web"].update(privileged=True) or d
                else:
                    self.world.attested.discard((sibling_digests("v1.0.0")["caddy"], c))
                r = self.deploy("prod", cmd="first-deploy")
                self.assertEqual((r.rc, r.err.splitlines()[-1]), (1, "deploy: refused " + ("guard-key" if way == "guard" else "sibling-caddy")), r.err)
                self.assertEqual([h for h in held if h not in self.world.local], [], "staging runs these images")
                self.assertTrue(os.path.isdir(self.hex_dir(x)))

    def test_a_refused_edge_candidate_loses_its_images_and_folder_too(self):
        x, _ = self.edge_release(1)
        refs = [APP + x] + ["ghcr.io/richmosko/polycarpic-%s@%s" % i for i in self.last_sibs.items()]
        self.world.render_hooks[("edge", None)] = lambda d: d["services"]["caddy"].update(privileged=True) or d
        r = self.edge("edge-1")
        self.assertEqual((r.rc, r.err.splitlines()[-1]), (1, "deploy: refused guard-key"), r.err)
        self.assertEqual([i for i in refs if i not in self.world.pulled], [])
        self.assertEqual([i for i in refs if i in self.world.local], [])
        self.assertFalse(os.path.isdir(self.hex_dir(x)))

    def test_an_edge_candidate_that_is_held_goes_when_the_next_edge_release_comes(self):
        x, c = self.edge_release(1)
        sibs = self.last_sibs
        refs = [APP + x] + ["ghcr.io/richmosko/polycarpic-%s@%s" % (n, sibs[n]) for n in ("postgres", "tools")]
        self.world.attested.discard((sibs["caddy"], c))
        r = self.edge("edge-1")
        self.assertEqual((r.rc, r.err.splitlines()[-1]), (1, "deploy: refused sibling-caddy"), r.err)
        self.assertEqual([i for i in refs if i not in self.world.local], [])
        self.assertEqual(sorted((self.state("edge", "held-images") or "").splitlines()), sorted("%s %s" % (x, i) for i in refs))
        pulled = len(self.world.pulled)
        self.edge("edge-1")
        self.assertEqual(len(self.world.pulled), pulled, "the same tag again")
        y, c2 = self.edge_release(2)
        caddy = (self.last_sibs["caddy"], c2)
        self.world.attested.discard(caddy)
        self.assertEqual(self.edge("edge-2").rc, 1)
        self.assertEqual([i for i in refs if i in self.world.local], [], "edge-1 is no longer the candidate, though edge-2 is held itself")
        self.assertEqual(set(l.split()[0] for l in self.state("edge", "held-images").splitlines()), {y})
        self.world.attested.add(caddy)
        r = self.edge("edge-2")
        self.assertEqual(r.rc, 0, r.err)
        self.assertEqual([i for i in refs if i in self.world.local], [])
        self.assertIsNone(self.state("edge", "held-images"))
