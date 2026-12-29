"""POLY-269 (ruling: process/cairn/reviews/POLY-269/ruling.md): the box checks what install.sh sends before it runs or unpacks anything.

The fake ssh here RUNS the remote command, in sh, on a throwaway box: `sudo` is a pass-through, /opt/polycarpic is mapped under the test's folder and
/usr/bin/python3 is a shim that logs each run of install_box.py (and stubs only euid, chown and the root folder for it). Before a given ssh call, or
before the hash tool reads, it can overwrite the files in install.sh's temp folder in place, as a process of the same user could.
Real root, real sudo and ownership are tests/infra/provision/ops.test.ts, which swaps both files too.
"""
import hashlib
import io
import os
import shutil
import subprocess
import sys
import tarfile
import unittest

import test_install as ti

HOST = "polyops@box.example"
CAP = 1 << 26
SWAP_FN = r'''
swap() { # the files of $SWAP/$1 overwrite install.sh's own, in place (same inode: an already opened stdin sees them)
  for s in "$SWAP/$1"/*; do
    [ -e "$s" ] || continue
    for f in "$TMPDIR"/polycarpic-install.*/"${s##*/}"; do
      if [ -e "$f" ]; then cat "$s" > "$f"; echo "$1 ${s##*/}" >> "$LOG/swapped"; fi
    done
  done
}
'''
SSH = r'''#!/bin/sh
n=$(ls "$LOG" | grep -c "^cmd-"); n=$((n+1))
while [ $# -gt 1 ]; do shift; done
printf "%s" "$1" > "$LOG/cmd-$n"
swap "$n"
cmd=$(printf "%s" "$1" | sed -e "s|/opt/polycarpic|$BOX/opt/polycarpic|g" -e "s|/usr/bin/python3|$BOXBIN/python3|g")
PATH="$BOXBIN:$PATH" exec sh -c "$cmd"
'''
PYTHON = r'''#!/bin/sh
case "$2" in
  */install_box.py) printf "%%s\n" "$*" >> "$LOG/ran"; shift; exec "%(py)s" -B -I "%(wrap)s" "$@" ;;
  *) exec "%(py)s" -B "$@" ;;
esac
'''
WRAP = r'''import functools, importlib.util, os, sys
path, argv = sys.argv[1], sys.argv[2:]
os.geteuid = lambda: 0
os.lchown = lambda *a, **k: None
spec = importlib.util.spec_from_file_location("install_box", path)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
mod.install = functools.partial(mod.install, root=%r)
sys.exit(mod.main(argv))
'''


def sha(data):
    return hashlib.sha256(data).hexdigest()


class BoxCheck(unittest.TestCase):
    git = ti.Install.git

    def setUp(self):
        ti.Install.setUp(self)
        self.box, self.boxbin, self.swap, self.tmp = self.t / "box", self.t / "boxbin", self.t / "swap", self.t / "tmp"
        for d in (self.box, self.boxbin, self.swap, self.tmp):
            d.mkdir()
        self.script(self.bin / "ssh", SSH.replace("\n", "\n" + SWAP_FN, 1))
        wrap = self.t / "wrap.py"
        wrap.write_text(WRAP % str(self.box))
        self.script(self.boxbin / "python3", PYTHON % {"py": sys.executable, "wrap": wrap})
        self.script(self.boxbin / "sudo", '#!/bin/sh\nexec "$@"\n')
        # both names, whichever install.sh picks: swap first, then the real hash
        for name in ("sha256sum", "shasum"):
            real = shutil.which(name)
            if real:
                self.script(self.bin / name, '#!/bin/sh\n%s\necho %s >> "$LOG/hashed"\nswap hash\nexec %s "$@"\n' % (SWAP_FN, name, real))
        self.opt = self.box / "opt" / "polycarpic"
        self.incoming = self.opt / ".incoming" / "install_box.py"
        self.canary = self.t / "canary"

    @staticmethod
    def script(path, text):
        path.write_text(text)
        os.chmod(str(path), 0o755)

    def install(self, *args, tmpdir=None, path=None, shell="bash"):
        env = dict(os.environ, **ti.ENV_GIT, PATH=path or "%s:%s" % (self.bin, os.environ["PATH"]), LOG=str(self.log), SWAP=str(self.swap), BOX=str(self.box), BOXBIN=str(self.boxbin), TMPDIR=str(tmpdir or self.tmp))
        p = subprocess.run([shutil.which(shell), "infra/ops/install.sh", HOST] + list(args), cwd=str(self.repo), env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=60)
        return p.returncode, p.stdout, p.stderr

    # what git holds, read here and not through install.sh
    def raw(self, *a):
        return subprocess.run([ti.REAL_GIT] + list(a), cwd=str(self.repo), env=dict(os.environ, **ti.ENV_GIT), capture_output=True, check=True).stdout

    def installer(self, commit="HEAD"):
        return self.raw("show", commit + ":infra/ops/install_box.py")

    def bundle(self, commit="HEAD"):
        line = [l for l in (self.repo / "infra" / "ops" / "install.sh").read_text().splitlines() if l.startswith('PATHS="')][0]
        return self.raw("archive", "--format=tar", self.git("rev-parse", commit), "--", *line[len('PATHS="'):-1].split())

    def evil_installer(self):
        return ("open(%r, 'w').close()\n" % str(self.canary)).encode() + self.installer()

    def evil_bundle(self):
        buf = io.BytesIO(self.bundle())
        with tarfile.open(fileobj=buf, mode="a") as tar:
            info = tarfile.TarInfo("infra/ops/evil")
            info.size = 1
            tar.addfile(info, io.BytesIO(b"x"))
        return buf.getvalue()

    def plan(self, when, name, data):
        d = self.swap / str(when)
        d.mkdir(exist_ok=True)
        (d / name).write_bytes(data)

    def lines(self, name):
        p = self.log / name
        return p.read_text().splitlines() if p.exists() else []

    def commands(self):
        return [p.read_text() for p in sorted(self.log.glob("cmd-*"))]

    def clear_log(self):
        for p in self.log.iterdir():
            p.unlink()

    def tree(self):
        out = {}
        for p in sorted(self.opt.rglob("*")):
            out[str(p.relative_to(self.opt))] = os.readlink(str(p)) if p.is_symlink() else p.read_bytes() if p.is_file() else None
        return out

    def next_commit(self):
        p = self.repo / "infra" / "provision.sh"
        p.write_text(p.read_text() + "# next\n")
        self.git("commit", "-q", "-am", "next")

    def refusal(self, name, got, want):
        return "install.sh: the box refused %s: its sha256 is %s, git has %s; nothing was run or unpacked" % (name, sha(got), sha(want))

    def assert_refused(self, result, name, got, want):
        rc, out, err = result
        self.assertEqual([l for l in err.splitlines() if l], [self.refusal(name, got, want)], out)
        self.assertEqual(rc, 5, out + err)

    def assert_installed(self, result):
        rc, out, err = result
        self.assertEqual(rc, 0, out + err)
        bid = "git-" + self.git("rev-parse", "HEAD")[:12]
        self.assertIn("installed polycarpic-ops %s at /opt/polycarpic/ops/current" % bid, out)
        self.assertEqual(os.readlink(str(self.opt / "ops" / "current")), bid)
        self.assertEqual((self.opt / "ops" / bid / "infra" / "provision.sh").read_bytes(), self.raw("show", "HEAD:infra/provision.sh"))

    # --- the unaltered path

    def test_unaltered_files_install_and_the_installer_gets_only_the_id_and_the_host(self):  # rulings 6, 7, 8, 11
        self.assert_installed(self.install())
        self.assertEqual(len(self.commands()), 2)
        self.assertEqual(self.incoming.read_bytes(), self.installer())
        self.assertEqual(self.incoming.parent.stat().st_mode & 0o777, 0o700)
        ran = self.lines("ran")
        self.assertEqual(len(ran), 1)
        self.assertTrue(ran[0].endswith("/install_box.py git-%s %s" % (self.git("rev-parse", "HEAD")[:12], HOST)), ran[0])

    def test_the_installers_own_exit_code_and_output_reach_the_operator(self):  # ruling 11
        (self.repo / "infra" / "ops" / "install_box.py").write_text('import sys\nprint("own out")\nsys.stderr.write("own err\\n")\nsys.exit(3)\n')
        self.git("commit", "-q", "-am", "an installer that fails")
        self.assertEqual(self.install(), (3, "own out\n", "own err\n"))

    def test_an_installer_killed_by_a_signal_reaches_the_operator_as_128_plus_the_signal(self):  # ruling 11, POLY-287
        import signal
        for sig in (signal.SIGTERM, signal.SIGKILL):
            with self.subTest(sig.name):
                self.clear_log()
                (self.repo / "infra" / "ops" / "install_box.py").write_text("import os\nos.kill(os.getpid(), %d)\n" % sig)
                self.git("commit", "-q", "-am", "an installer killed by %s" % sig.name)
                rc, out, err = self.install()
                self.assertEqual(len(self.lines("ran")), 1, "the installer did not start: this test would prove nothing")
                self.assertEqual(rc, 128 + sig, out + err)

    # --- a swap during the ssh window

    def test_a_swapped_installer_is_refused_and_never_runs(self):  # rulings 6, 10
        evil = self.evil_installer()
        self.plan(1, "install_box.py", evil)
        result = self.install()
        self.assertEqual(self.lines("swapped"), ["1 install_box.py"], "the harness swapped nothing: this test would prove nothing")
        self.assertFalse(self.canary.exists(), "the swapped install_box.py ran on the box")
        self.assert_refused(result, "install_box.py", evil, self.installer())
        self.assertEqual(self.lines("ran"), [])
        self.assertFalse(self.incoming.exists(), "the refused file was written on the box")
        self.assertFalse((self.opt / "ops").exists())
        self.assertEqual(len(self.commands()), 1, "a second ssh was made after the refusal")

    def test_a_refused_installer_leaves_the_copy_already_on_the_box(self):  # ruling 6
        self.assert_installed(self.install())
        self.next_commit()
        self.clear_log()
        before = self.tree()
        self.plan(1, "install_box.py", self.evil_installer())
        result = self.install()
        self.assertEqual(self.lines("swapped"), ["1 install_box.py"])
        self.assertFalse(self.canary.exists(), "the swapped install_box.py ran on the box")
        self.assertEqual(self.tree(), before)
        self.assert_refused(result, "install_box.py", self.evil_installer(), self.installer())

    def check_bundle(self, sent):
        self.assert_installed(self.install())
        self.next_commit()
        self.clear_log()
        before = self.tree()
        self.plan(2, "bundle.tar", sent)
        result = self.install()
        self.assertEqual(self.lines("swapped"), ["2 bundle.tar"], "the harness swapped nothing: this test would prove nothing")
        self.assertEqual(self.lines("ran"), [], "install_box.py was started on a bundle git does not have")
        self.assertEqual(self.tree(), before)
        self.assert_refused(result, "bundle.tar", sent, self.bundle())
        self.assertEqual(len(self.commands()), 2)

    def test_a_swapped_bundle_is_refused_and_nothing_is_unpacked(self):  # rulings 7, 10
        self.check_bundle(self.evil_bundle())

    def test_a_bundle_cut_short_is_refused(self):  # ruling 7
        self.check_bundle(self.bundle()[:102400])

    def test_an_empty_bundle_is_refused(self):  # ruling 7
        self.check_bundle(b"")

    def test_a_swapped_bundle_is_refused_when_that_id_is_already_installed(self):  # ruling 7
        self.assert_installed(self.install())
        self.clear_log()
        before = self.tree()
        evil = self.evil_bundle()
        self.plan(2, "bundle.tar", evil)
        result = self.install()
        self.assertEqual(self.lines("swapped"), ["2 bundle.tar"])
        self.assertEqual(self.lines("ran"), [], "install_box.py was started on a bundle git does not have")
        self.assert_refused(result, "bundle.tar", evil, self.bundle())
        self.assertEqual(self.tree(), before)

    def test_the_box_reads_at_most_64_mib(self):  # ruling 9: the hash it reports is of the first 64 MiB
        self.plan(2, "bundle.tar", b"\0" * (CAP + 1))
        result = self.install()
        self.assertEqual(self.lines("swapped"), ["2 bundle.tar"])
        self.assertEqual(self.lines("ran"), [], "install_box.py was started on a bundle git does not have")
        self.assert_refused(result, "bundle.tar", b"\0" * CAP, self.bundle())

    # --- the hashes come from git, not from the temp folder

    def check_swap_before_hash(self, call, name, evil, want):
        self.plan("hash", name, evil)
        self.plan(call, name, evil)  # also at the ssh call, for an install.sh that hashes before it writes the file
        result = self.install()
        self.assertIn("%d %s" % (call, name), self.lines("swapped"))
        self.assertFalse(self.canary.exists(), "the swapped install_box.py ran on the box")
        self.assertFalse((self.opt / "ops").exists(), "a swapped file was installed")
        self.assertTrue(self.lines("hashed"), "install.sh ran no hash tool")
        self.assert_refused(result, name, evil, want)

    def test_an_installer_swapped_before_the_hash_tool_reads_is_refused(self):  # ruling 1
        self.check_swap_before_hash(1, "install_box.py", self.evil_installer(), self.installer())

    def test_a_bundle_swapped_before_the_hash_tool_reads_is_refused(self):  # ruling 1
        self.check_swap_before_hash(2, "bundle.tar", self.evil_bundle(), self.bundle())

    def test_the_commands_carry_gits_hashes_and_a_fixed_checker(self):  # rulings 5, 6
        self.assert_installed(self.install())
        first = self.commands()
        for cmd, want in zip(first, (self.installer(), self.bundle())):
            self.assertIn(sha(want), cmd)
            self.assertIn("sudo /usr/bin/python3 -I -c ", cmd)
            self.assertNotIn("\n", cmd)
            self.assertNotIn(str(self.tmp), cmd)
        self.assertNotIn("tee ", first[0])
        # the same text for another commit, but for that commit's hash and id
        blank = lambda cmds: [c.replace(sha(self.installer()), "I").replace(sha(self.bundle()), "B").replace(self.git("rev-parse", "HEAD")[:12], "ID") for c in cmds]
        was = blank(first)
        p = self.repo / "infra" / "ops" / "install_box.py"
        p.write_text(p.read_text() + "# next\n")
        self.git("commit", "-q", "-am", "next")
        self.clear_log()
        self.assert_installed(self.install())
        self.assertEqual(blank(self.commands()), was)

    def test_a_commit_install_is_checked_against_that_commit(self):  # rulings 1, 8
        commit = self.git("rev-parse", "HEAD")
        self.git("update-ref", "refs/remotes/origin/main", commit)
        self.next_commit()
        evil = self.evil_bundle()
        self.plan(2, "bundle.tar", evil)
        result = self.install("--commit", commit)
        self.assertEqual(self.lines("ran"), [], "install_box.py was started on a bundle git does not have")
        self.assert_refused(result, "bundle.tar", evil, self.bundle(commit))

    # --- the hash tool

    def test_a_hash_that_is_not_64_lower_case_hex_stops_before_any_ssh(self):  # ruling 2
        for label, body in (("fails", "exit 1"), ("prints nothing", "exit 0"), ("short", "echo %s" % ("a" * 63)), ("long", "echo %s" % ("a" * 65)), ("upper case", "echo %s" % ("A" * 64)), ("not hex", "echo %s" % ("g" * 64))):
            with self.subTest(label):
                self.clear_log()
                for name in ("sha256sum", "shasum"):
                    self.script(self.bin / name, "#!/bin/sh\ncat > /dev/null\n%s\n" % body)
                rc, out, err = self.install()
                self.assertEqual(self.commands(), [], "ssh was called without a usable hash")
                self.assertNotEqual(rc, 0)
                self.assertTrue([l for l in err.splitlines() if l.startswith("install.sh: ")], err)

    def test_a_hash_tool_that_prints_the_right_hash_and_exits_non_zero_stops_before_any_ssh(self):  # ruling 2, POLY-287
        for name in ("sha256sum", "shasum"):
            self.script(self.bin / name, '#!/bin/sh\n"%s" -c "import hashlib,sys; print(hashlib.sha256(sys.stdin.buffer.read()).hexdigest() + chr(32) * 2 + chr(45))"\nexit 3\n' % sys.executable)
        for shell in ("bash", "sh"):  # sh is what the operator's #!/bin/sh gives: dash on the CI runner
            with self.subTest(shell):
                rc, out, err = self.install(shell=shell)
                self.assertEqual(self.commands(), [], "ssh was called although the hash tool failed")
                self.assertEqual(rc, 1, out + err)
                self.assertTrue([l for l in err.splitlines() if l.startswith("install.sh: could not take the sha256")], err)

    def test_under_sh_unaltered_files_install(self):  # POLY-287: every other test here starts install.sh with bash
        self.assert_installed(self.install(shell="sh"))
        self.assertTrue(self.lines("hashed"), "install.sh ran no hash tool")

    def test_a_bad_hash_of_the_bundle_alone_stops_before_the_first_ssh(self):  # ruling 2: both are checked before session 1
        want = sha(self.installer())
        for name in ("sha256sum", "shasum"):
            self.script(self.bin / name, '#!/bin/sh\nh=$("%s" -c "import hashlib,sys; print(hashlib.sha256(sys.stdin.buffer.read()).hexdigest())")\n[ "$h" = %s ] && echo "$h  -"\nexit 0\n' % (sys.executable, want))
        rc, out, err = self.install()
        self.assertEqual(self.commands(), [], "ssh was called without a usable hash")
        self.assertNotEqual(rc, 0)
        self.assertTrue([l for l in err.splitlines() if l.startswith("install.sh: ")], err)

    def test_shasum_is_used_where_sha256sum_is_missing(self):  # ruling 4
        farm = self.t / "farm"
        farm.mkdir()
        for d in [str(self.bin)] + os.environ["PATH"].split(os.pathsep) + ["/usr/bin", "/bin"]:
            for n in os.listdir(d) if os.path.isdir(d) else []:
                if n != "sha256sum" and not os.path.lexists(str(farm / n)):
                    os.symlink(os.path.join(d, n), str(farm / n))
        self.assert_installed(self.install(path=str(farm)))
        self.assertEqual(set(self.lines("hashed")), {"shasum"})

    # --- the temp folder holds no trust, so no folder is refused

    def test_a_temp_folder_inside_the_repo_is_admitted(self):  # ruling 12
        inside = self.repo / "tmp.ignored"
        inside.mkdir()
        self.assert_installed(self.install(tmpdir=inside))
        self.assertEqual(list(inside.iterdir()), [], "the temp folder is removed")

    def test_install_sh_names_no_agent_temp_area(self):  # ruling 12: the /tmp/claude arms went with the repo arm
        self.assertNotIn("/tmp/claude", (ti.OPS / "install.sh").read_text())


if __name__ == "__main__":
    unittest.main()
