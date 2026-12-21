"""POLY-268: a healthy deploy also removes the Docker images of the releases no pointer names, by the digests those releases' own images.env list.

Releases here are real ones: the bundle goes through the tool's own extract, write_images_env and adopt, and pointers through save_pointer. The box's image
store is World.local (a pull fills it, `docker image rm` empties it, with Docker's own answers). `Rule` calls the prune on a box with a chosen set of pointers;
`Deploys` runs whole staging deploys."""
import io
import os
import re
import shutil
import sys

from base import OPS, Runner, ctx_class
from deploy_base import DeployTest, digest
from test_deploy_bundle import good_files, images_env_text, make_tar, sibling_digests
import test_deploy_flow as fl

APP = "ghcr.io/richmosko/polycarpic@"
TAGS = {"prod": "v1.0.0", "staging": "-", "edge": "edge-1"}
NAMES = ("postgres", "tools", "caddy")
IN_USE = ("Error response from daemon: conflict: unable to remove repository reference \"x\" (must force) - container 0123456789ab is using its referenced image ba9876543210\n",
          "Error response from daemon: conflict: unable to delete ba9876543210 (cannot be forced) - image is being used by running container 0123456789ab\n")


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

    def test_with_no_pointer_at_all_a_folder_never_goes_without_its_images(self):
        x = self.put("only")
        refs = self.refs(x)
        self.prune()
        left = [r for r in refs if r in self.world.local]
        self.assertEqual((self.here(x), len(left)), (True, 4) if self.here(x) else (False, 0), "the folder is the only list of these images: both go, or neither")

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
        cases = [("in use, by reference", (1, IN_USE[0]), "in-use"), ("in use, by id", (1, IN_USE[1]), "in-use"), ("time", TimeoutError("rm"), "timeout"),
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
