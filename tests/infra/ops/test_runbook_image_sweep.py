"""POLY-268: the one-time image sweep of INFRA 8.17, run as the page gives it. The Principal pastes it as root, so it must fail closed: a remaining release whose
list is unreadable, missing or damaged stops it before anything is removed (a rollback starts with `--pull never`). `docker` and `flock` are fakes on PATH; paths move to a temp tree."""
import hashlib
import html
import os
import re
import subprocess
import tempfile
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
KINDS = (("POSTGRES", "polycarpic-postgres"), ("TOOLS", "polycarpic-tools"), ("CADDY", "polycarpic-caddy"), ("APP", "polycarpic"))
DOCKER = '''#!/usr/bin/env python3
import os, re, sys
W, a = os.environ["W"], sys.argv[1:]
imgs = dict(l.split() for l in open(W + "/images"))
if a[0] in os.environ.get("DOWN", "").split(","):
    sys.exit("Cannot connect to the Docker daemon")
if a[:2] == ["image", "inspect"]:
    rc = 0
    for r in [x for x in a[2:] if x in imgs or "@sha256:" in x]:
        if r in imgs:
            print(imgs[r])
        else:
            rc = 1
            print("Error response from daemon: No such image: " + r, file=sys.stderr)
    sys.exit(rc)
if a[:2] == ["image", "ls"]:
    if os.environ.get("NO_LS"):
        sys.exit("Cannot connect to the Docker daemon")
    form, rest = "{{.ID}}", a[2:]
    while rest:
        o = rest.pop(0)
        if o == "--format":
            form = rest.pop(0)
        elif o.startswith("--format="):
            form = o[9:]
        elif o not in ("-a", "-q", "-aq", "-qa", "--all", "--quiet", "--no-trunc", "--digests"):
            sys.exit("FAKE docker image ls: " + o)
    out = set()
    for ref, i in imgs.items():
        repo, dig = ref.split("@")
        row = form.replace("{{.ID}}", i).replace("{{.Repository}}", repo).replace("{{.Tag}}", "<none>").replace("{{.Digest}}", dig)
        if "{{" in row:
            sys.exit("FAKE docker image ls --format: " + form)
        out.add(row)
    print("\\n".join(sorted(out)))
elif a[:2] == ["image", "rm"]:
    open(W + "/rm", "a").write(" ".join(a[2:]) + "\\n")
elif a[0] == "ps":
    print("c1")
elif a[0] in ("inspect", "container"):
    print(open(W + "/running").read())
elif a[:2] != ["system", "df"]:
    sys.exit("FAKE docker: %r" % (a,))
'''
FLOCK = '''#!/usr/bin/env python3
import os, sys
a = sys.argv[1:]
open(os.environ["W"] + "/flock", "a").write(" ".join(a) + "\\n")
while a and a[0].startswith("-"):
    a = a[2:] if a[0] in ("-w", "--timeout", "--wait", "-E") else a[1:]
if os.environ.get("BUSY"):
    sys.exit(1)
if a[1:]:
    os.execvp(a[1], a[1:])
'''


def sha(s):
    return "sha256:" + hashlib.sha256(s.encode()).hexdigest()


def command():
    doc = (REPO / "docs" / "INFRA" / "index.html").read_text()
    sec = doc[doc.index('id="rb-image-sweep"'):]
    pre = html.unescape(re.sub(r"<[^<>]*>", "", re.search(r"<pre.*?</pre>", sec, re.S).group(0)))
    return pre.split("box$ sudo ", 1)[1]


class Sweep(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.w = Path(t.name)
        for d in ("bin", "run/polycarpic", "opt/polycarpic/releases"):
            (self.w / d).mkdir(parents=True)
        for n, text in (("docker", DOCKER), ("flock", FLOCK)):
            (self.w / "bin" / n).write_text(text)
            (self.w / "bin" / n).chmod(0o755)
        self.images, self.names = {}, {}
        for rel in ("current", "previous", "old", "running"):
            rows = []
            for k, repo in KINDS:
                ref = "ghcr.io/richmosko/%s@%s" % (repo, sha(rel + k))
                self.images[ref] = sha("id" + rel + k)
                self.names[self.images[ref]] = rel
                rows.append("POLY_%s_IMAGE=%s\n" % (k, ref))
            if rel in ("current", "previous"):
                d = self.w / "opt/polycarpic/releases" / ("sha256-" + sha(rel)[7:])
                d.mkdir()
                (d / "images.env").write_text("".join(rows))
        self.env_file = self.w / "opt/polycarpic/releases" / ("sha256-" + sha("previous")[7:]) / "images.env"
        (self.w / "running").write_text(self.images["ghcr.io/richmosko/polycarpic@" + sha("runningAPP")])

    def sweep(self, **env):
        (self.w / "images").write_text("".join("%s %s\n" % i for i in self.images.items()))
        cmd = command().replace("/opt/polycarpic", str(self.w / "opt/polycarpic")).replace("/run/", str(self.w / "run") + "/").replace("/var/lib/polycarpic", str(self.w / "var"))
        p = subprocess.run(["bash", "-c", cmd], env=dict(os.environ, W=str(self.w), PATH="%s:%s" % (self.w / "bin", os.environ["PATH"]), **env), capture_output=True, text=True, timeout=60)
        f = self.w / "rm"
        self.asked = f.read_text().splitlines() if f.exists() else []
        return p

    def pointer(self, project, name, text):
        f = self.w / "var/state/deploy" / project / name
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(text)
        return f

    def assertNothing(self, p):
        self.assertEqual(sorted(set(self.names.get(x, x) for x in self.asked)), [], "images were removed")
        self.assertNotEqual(p.returncode, 0, "it must say that it stopped")
        self.assertIn("nothing removed", p.stdout + p.stderr)

    def test_it_removes_by_id_only_what_no_remaining_release_lists_and_no_container_uses(self):
        p = self.sweep()
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertEqual(sorted(self.names[x] for x in self.asked), ["old"] * 4 + ["running"] * 3, "one id a call, no option")
        self.assertNotIn(sha("idrunningAPP"), self.asked)

    def test_an_image_of_any_other_repository_is_left_and_listed_as_skipped(self):
        """Measured, Docker 29.5.2: an image pulled by digest keeps its repository in `docker image ls`, with the tag <none>."""
        others = ("postgres", "ghcr.io/richmosko/polycarpic-other", "ghcr.io/richmosko/polycarpicx", "ghcr.io/someone/polycarpic", "example.test/ghcr.io/richmosko/polycarpic", "polycarpic-tools", "ghcrxio/richmosko/polycarpic", "<none>")
        for repo in others:
            self.images["%s@%s" % (repo, sha(repo))] = sha("id" + repo)
            self.names[sha("id" + repo)] = repo
        for only_others in (False, True):
            with self.subTest(only_others=only_others):
                (self.w / "rm").unlink(missing_ok=True)
                p = self.sweep()
                self.assertEqual(p.returncode, 0, p.stderr)
                self.assertEqual(sorted(self.names[x] for x in self.asked), [] if only_others else ["old"] * 4 + ["running"] * 3)
                skipped = [l.split() for l in p.stdout.splitlines() if l.startswith("skipped ")]
                self.assertEqual(sorted(skipped), sorted(["skipped", sha("id" + r), r] for r in others), "one line each: skipped <id> <repository>")
                for x in self.asked:
                    self.images = {r: i for r, i in self.images.items() if i != x}

    def test_an_image_that_also_carries_another_repositorys_name_is_left_and_listed_and_one_with_two_of_ours_goes(self):
        both, ours = sha("idoldAPP"), sha("idoldCADDY")
        self.images["postgres@" + sha("x")] = both
        self.images["ghcr.io/richmosko/polycarpic-tools@" + sha("y")] = ours
        p = self.sweep()
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertNotIn(both, self.asked)
        self.assertIn("skipped %s postgres" % both, p.stdout.splitlines())
        self.assertEqual(self.asked.count(ours), 1)
        self.assertEqual(len(self.asked), 6)

    def test_a_remaining_release_whose_list_is_unreadable_missing_or_damaged_stops_it_before_any_removal(self):
        good = self.env_file.read_text()
        rows = good.splitlines(True)
        faults = {"missing": None, "a directory": "dir", "empty": "", "a line short": "".join(rows[:3]), "a key twice": "".join(rows[:3] + rows[:1]), "a tag": good.replace("@" + sha("previousAPP"), ":latest"), "not a list": "x\n"}
        for name, text in faults.items():
            with self.subTest(name):
                if self.env_file.is_dir():
                    self.env_file.rmdir()
                elif self.env_file.exists():
                    self.env_file.unlink()
                if text == "dir":
                    self.env_file.mkdir()
                elif text is not None:
                    self.env_file.write_text(text)
                (self.w / "rm").unlink(missing_ok=True)
                self.assertNothing(self.sweep())

    def test_whole_pointers_let_it_run_and_a_damaged_one_or_one_whose_folder_is_gone_stops_it(self):
        row = "%s - " + "a" * 40 + " " + "0" * 64 + " 2026-11-22T18:40:00Z\n"
        self.pointer("staging", "current", row % sha("current"))
        self.pointer("staging", "previous", row % sha("previous"))
        self.assertEqual(self.sweep().returncode, 0)
        self.assertEqual(len(self.asked), 7)
        for project in ("prod", "staging", "edge"):
            for name in ("current", "previous"):
                for text in ("", "damaged\n", (row % sha("current"))[1:], row % sha("a folder that is gone")):
                    with self.subTest(project=project, name=name, text=text[:12]):
                        f = self.w / "var/state/deploy" / project / name
                        was = f.read_text() if f.exists() else None
                        self.pointer(project, name, text)
                        (self.w / "rm").unlink(missing_ok=True)
                        self.assertNothing(self.sweep())
                        f.unlink() if was is None else f.write_text(was)

    def test_edge_pointers_left_behind_once_prod_has_a_current_do_not_stop_it(self):
        row = "%s v1.0.0 " + "a" * 40 + " " + "0" * 64 + " 2026-11-22T18:40:00Z\n"
        self.pointer("edge", "current", row % sha("a folder that is gone"))
        self.assertNothing(self.sweep())
        self.pointer("prod", "current", row % sha("current"))
        p = self.sweep()
        self.assertEqual((p.returncode, len(self.asked)), (0, 7), p.stdout + p.stderr)
        (self.w / "rm").unlink()
        self.pointer("prod", "current", "damaged\n")
        self.assertNothing(self.sweep())

    def test_a_listed_image_the_box_lacks_or_a_docker_that_does_not_answer_stops_it(self):
        self.assertNothing(self.sweep(DOWN="ps"))
        self.assertNothing(self.sweep(DOWN="inspect"))
        self.assertNothing(self.sweep(NO_LS="1"))
        del self.images["ghcr.io/richmosko/polycarpic-caddy@" + sha("previousCADDY")]
        self.assertNothing(self.sweep())

    def test_it_holds_the_deploy_lock_and_a_running_deploy_stops_it(self):
        """The timer deploys every 5 minutes: a candidate's images are pulled before any folder or container names them."""
        self.assertNothing(self.sweep(BUSY="1"))
        self.assertIn("/run/polycarpic/deploy.lock", command())
        self.assertTrue((self.w / "flock").exists())


if __name__ == "__main__":
    unittest.main()
