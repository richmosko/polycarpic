"""POLY-224 (ninth criterion; ruling Addendum 19 item 6): `scripts/pdf-fetch.sh <run-id> <DOC>...` takes the `pdf` artifact of one
successful run of pdf.yml into temp/, and copies the asked PDFs over docs/<DOC>/<DOC>.pdf only when the run, its source commit and
every file pass.

Each test runs a copy of the script in a throwaway git repo, with a fake `gh` first on PATH that serves planted run facts and
"downloads" a planted folder.
A refusal asserts the exit code, a message that names the bad thing, and that no tracked PDF changed; every bad entry travels
with a good PRD.pdf, so a script that copies as it checks is red too.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

import workflow_helpers

SCRIPT = workflow_helpers.REPO_ROOT / "scripts" / "pdf-fetch.sh"
INPUT_FILES = (
    "docs/PRD/index.html", "docs/_assets/vendor/x.js", "docs/DESIGN/tokens.css", "docs/DESIGN/styled-screens/thumbs/a.png",
    "scripts/export-pdf.sh", "scripts/print-pdf.mjs", "scripts/serve-docs.py", "tools/pdf/package-lock.json", ".github/workflows/pdf.yml",
)
DOCS = ("PRD", "ARCH", "SECURITY", "INFRA", "DESIGN")
NEW = b"%PDF-1.4\nnew\n%%EOF\n"

FAKE_GH = """#!/usr/bin/env bash
printf '%s\\n' "$@" >> "$FAKE_LOG"
printf -- '--end--\\n' >> "$FAKE_LOG"
if [ "$1" = api ]; then
  shift; q=""; url=""
  while [ $# -gt 0 ]; do case "$1" in --jq|-q) q="$2"; shift ;; --jq=*) q="${1#--jq=}" ;; -*) echo "fake gh: unexpected flag $1" >&2; exit 66 ;; *) url="$1" ;; esac; shift; done
  [ "${url#/}" = "repos/richmosko/polycarpic/actions/runs/$FAKE_ID" ] || { echo "fake gh: unexpected url $url" >&2; exit 67; }
  if [ -n "$q" ]; then jq -r "$q" "$FAKE_RUN"; else cat "$FAKE_RUN"; fi
  exit "${FAKE_API_EXIT:-0}"
fi
if [ "$1 $2" != "run download" ]; then echo "fake gh: unexpected: $*" >&2; exit 64; fi
dir=""
while [ $# -gt 0 ]; do case "$1" in --dir|-D) dir="$2"; shift ;; --dir=*) dir="${1#--dir=}" ;; esac; shift; done
[ -n "$dir" ] || { echo "fake gh: no --dir" >&2; exit 65; }
if [ -d "$dir" ]; then ls -ld "$dir" | cut -c1-10 > "$FAKE_LOG.mode"; ls -A "$dir" | wc -l | tr -d ' ' >> "$FAKE_LOG.mode"; fi
mkdir -p "$dir"
cp -RP "$FAKE_PAYLOAD/." "$dir/"
exit "${FAKE_EXIT:-0}"
"""


class PdfFetchTests(unittest.TestCase):
    def setUp(self):
        self.assertTrue(SCRIPT.is_file(), f"expected {SCRIPT} (POLY-224, ninth criterion)")
        self.base = Path(tempfile.mkdtemp(prefix="poly224-pdf-")).resolve()
        self.addCleanup(shutil.rmtree, self.base, True)
        self.repo = self.base / "repo"
        (self.repo / "scripts").mkdir(parents=True)
        (self.repo / "temp").mkdir()
        shutil.copy(SCRIPT, self.repo / "scripts" / "pdf-fetch.sh")
        for d in DOCS:
            (self.repo / "docs" / d).mkdir(parents=True)
            self.tracked(d).write_bytes(self.old(d))
        for f in INPUT_FILES:
            (self.repo / f).parent.mkdir(parents=True, exist_ok=True)
            if not (self.repo / f).exists():
                (self.repo / f).write_text("one\n")
        (self.repo / ".gitignore").write_text("temp/\n")
        self.git("init", "-q")
        self.head = self.commit("one")
        self.payload = self.base / "payload"
        self.payload.mkdir()
        self.log = self.base / "gh.log"
        bin_ = self.base / "bin"
        bin_.mkdir()
        (bin_ / "gh").write_text(FAKE_GH)
        (bin_ / "gh").chmod(0o755)
        self.run_file = self.base / "run.json"
        self.facts()
        self.env = {
            "FAKE_RUN": str(self.run_file), "FAKE_ID": "123", "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1",
            "PATH": f"{bin_}:{os.environ['PATH']}", "HOME": str(self.base), "TMPDIR": str(self.base),
            "FAKE_LOG": str(self.log), "FAKE_PAYLOAD": str(self.payload),
        }

    @staticmethod
    def old(doc):
        return b"%PDF-1.4\nold " + doc.encode() + b"\n%%EOF\n"

    def tracked(self, doc):
        return self.repo / "docs" / doc / f"{doc}.pdf"

    def git(self, *args):
        return subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", *args],
                              cwd=self.repo, check=True, capture_output=True, text=True,
                              env={**os.environ, "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1"}).stdout.strip()

    def commit(self, message):
        self.git("add", "-A")
        self.git("commit", "-q", "--allow-empty", "-m", message)
        return self.git("rev-parse", "HEAD")

    def facts(self, **over):
        """The run as GitHub's API shows it, good unless overridden."""
        run = {"id": 123, "path": ".github/workflows/pdf.yml", "event": "push", "status": "completed", "conclusion": "success",
               "head_sha": self.head, "repository": {"full_name": "richmosko/polycarpic"}, "head_repository": {"full_name": "richmosko/polycarpic"}}
        self.run_file.write_text(json.dumps({**run, **over}))

    def plant(self, name, data=NEW):
        (self.payload / name).write_bytes(data)

    def fetch(self, *args, **env):
        return subprocess.run(["bash", str(self.repo / "scripts" / "pdf-fetch.sh"), *args], cwd=self.repo,
                              env={**self.env, **env}, capture_output=True, text=True, timeout=30)

    def docs_tree(self):
        out = {}
        for p in sorted((self.repo / "docs").rglob("*")):
            rel = str(p.relative_to(self.repo))
            out[rel] = os.readlink(p) if p.is_symlink() else p.read_bytes() if p.is_file() else "dir"
        return out

    def assertRefused(self, says, *args, **env):
        before = self.docs_tree()
        r = self.fetch(*(args or ("123", "PRD")), **env)
        self.assertNotIn("fake gh: unexpected", r.stderr)
        self.assertNotEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn(says, r.stderr)
        self.assertEqual(self.docs_tree(), before, "a refusal leaves docs/ as it was")
        return r

    # --- admitted ---
    def test_one_pdf_replaces_only_its_own_tracked_file(self):
        self.plant("PRD.pdf")
        r = self.fetch("123", "PRD")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual(self.tracked("PRD").read_bytes(), NEW)
        for d in DOCS[1:]:
            self.assertEqual(self.tracked(d).read_bytes(), self.old(d))

    def test_all_five_are_copied(self):
        for d in DOCS:
            self.plant(f"{d}.pdf", NEW + d.encode())
        r = self.fetch("123", *DOCS)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        for d in DOCS:
            self.assertEqual(self.tracked(d).read_bytes(), NEW + d.encode())

    def test_gh_is_asked_for_that_run_and_the_pdf_artifact_into_temp(self):
        self.plant("PRD.pdf")
        self.facts(id=51192981510)
        r = self.fetch("51192981510", "PRD", FAKE_ID="51192981510")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        calls = [c.split("\n") for c in self.log.read_text().split("\n--end--\n") if c]
        argv = next(c for c in calls if c[:2] == ["run", "download"])
        self.assertIn("51192981510", argv)
        self.assertEqual(argv[argv.index("--name") + 1], "pdf")
        self.assertEqual((self.base / "gh.log.mode").read_text().split(), ["drwx------", "0"], "a new 0700 folder")
        # Named outright: without it gh takes the repository from the git remotes, which need not be the one whose run was checked.
        repo = [argv[i + 1] for i, a in enumerate(argv[:-1]) if a in ("--repo", "-R")] + [a[7:] for a in argv if a.startswith("--repo=")]
        self.assertEqual(repo, ["richmosko/polycarpic"], "the download names the checked repository")
        dest = (self.repo / argv[argv.index("--dir") + 1]).resolve()
        self.assertIn((self.repo / "temp").resolve(), dest.parents)

    def test_a_second_fetch_does_not_pick_up_the_first_ones_files(self):
        self.plant("PRD.pdf")
        self.assertEqual(self.fetch("123", "PRD").returncode, 0)
        self.tracked("PRD").write_bytes(self.old("PRD"))
        (self.payload / "PRD.pdf").unlink()
        self.plant("ARCH.pdf")
        r = self.fetch("123", "ARCH")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual(self.tracked("PRD").read_bytes(), self.old("PRD"))
        self.assertEqual(self.tracked("ARCH").read_bytes(), NEW)

    # --- the run id ---
    def test_a_run_id_that_is_not_digits_is_refused_before_gh_runs(self):
        self.plant("PRD.pdf")
        for bad in ("", "abc", "12a", "-1", "--repo=evil/x", "../1", "1 2", "1;id", "12\n--repo=evil/x", "\u0661\u0662"):
            with self.subTest(run_id=bad):
                self.assertRefused("run-id", bad, "PRD")
                self.assertFalse(self.log.exists(), "gh was not called")

    def test_the_doc_names_are_checked_before_gh_runs(self):
        self.plant("PRD.pdf")
        for args in ((), ("123",), ("123", ""), ("123", "README"), ("123", "prd"), ("123", "PRD", "../PRD"), ("123", "PRD", "--x"), ("123", "PRD ARCH")):
            with self.subTest(args=args):
                before = self.docs_tree()
                r = self.fetch(*args)
                self.assertNotEqual(r.returncode, 0)
                self.assertIn("PRD ARCH SECURITY INFRA DESIGN", r.stderr)
                self.assertEqual(self.docs_tree(), before)
                self.assertFalse(self.log.exists(), "gh was not called")

    # --- the run ---
    def assertNoDownload(self):
        self.assertNotIn("download", self.log.read_text().split("\n"), "refused before the download")

    def test_a_dispatched_run_is_admitted(self):
        self.plant("PRD.pdf")
        self.facts(event="workflow_dispatch")
        r = self.fetch("123", "PRD")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_a_run_that_is_not_a_good_run_of_pdf_yml_here_is_refused(self):
        self.plant("PRD.pdf")
        cases = [
            ("repository", {"repository": {"full_name": "evil/polycarpic"}}),
            ("workflow", {"path": ".github/workflows/ci.yml"}),
            ("workflow", {"path": ".github/workflows/pdf.yml.yml"}),
            ("event", {"event": "pull_request"}),
            ("event", {"event": "schedule"}),
            ("conclusion", {"conclusion": "failure"}),
            ("conclusion", {"conclusion": "cancelled"}),
            ("conclusion", {"conclusion": None, "status": "in_progress"}),
        ]
        for says, over in cases:
            with self.subTest(over):
                self.facts(**over)
                self.assertRefused(says)
                self.assertNoDownload()

    def test_a_failed_api_read_is_refused(self):
        self.plant("PRD.pdf")
        self.assertRefused("run", FAKE_API_EXIT="1")
        self.assertNoDownload()

    # --- the source commit ---
    def test_a_later_commit_that_touches_no_render_input_is_admitted(self):
        (self.repo / "README").write_text("x")
        self.commit("later")
        self.plant("PRD.pdf")
        r = self.fetch("123", "PRD")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_a_render_input_that_changed_since_the_run_is_refused(self):
        self.plant("PRD.pdf")
        for how in ("committed", "uncommitted"):
            for f in INPUT_FILES:
                with self.subTest(how=how, file=f):
                    self.git("reset", "-q", "--hard", self.head)
                    (self.repo / f).write_text("two\n")
                    if how == "committed":
                        self.commit("two")
                    self.assertRefused("render input")
                    self.assertNoDownload()

    def test_a_run_of_a_commit_that_is_not_an_ancestor_is_refused_even_with_the_same_files(self):
        self.plant("PRD.pdf")
        other = self.git("commit-tree", "-m", "side", f"{self.head}^{{tree}}")
        self.facts(head_sha=other)
        self.assertRefused("ancestor")
        self.assertNoDownload()

    def test_a_head_sha_that_is_unknown_here_or_not_a_sha_is_refused(self):
        self.plant("PRD.pdf")
        for sha in ("0" * 40, "HEAD", "--output=pwned", "", None):
            with self.subTest(sha):
                self.facts(head_sha=sha)
                self.assertRefused("head_sha")
                self.assertNoDownload()
                self.assertFalse((self.repo / "pwned").exists())

    # --- the download ---
    def test_a_failed_download_is_refused_even_when_a_good_file_arrived(self):
        self.plant("PRD.pdf")
        self.assertRefused("download", FAKE_EXIT="1")

    def test_an_empty_artifact_is_refused(self):
        self.assertRefused("PRD.pdf")

    def test_an_asked_doc_that_is_missing_is_refused(self):
        self.plant("PRD.pdf")
        self.assertRefused("ARCH.pdf", "123", "PRD", "ARCH")

    def test_an_allowed_pdf_that_was_not_asked_for_is_not_copied(self):
        self.plant("PRD.pdf")
        self.plant("ARCH.pdf")
        r = self.fetch("123", "PRD")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual(self.tracked("PRD").read_bytes(), NEW)
        self.assertEqual(self.tracked("ARCH").read_bytes(), self.old("ARCH"))

    def test_the_size_cap_admits_17_mb_and_refuses_100_mib(self):
        self.plant("PRD.pdf", NEW + b"x" * 17_000_000)
        r = self.fetch("123", "PRD")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.tracked("PRD").write_bytes(self.old("PRD"))
        os.truncate(self.payload / "PRD.pdf", 100 * 1024 * 1024)
        self.assertRefused("PRD.pdf")

    # --- the entries, each beside a good PRD.pdf ---
    def test_an_unknown_name_is_refused(self):
        for name in ("README.pdf", "arch.pdf", "ARCH.PDF", "ARCH.html", "ARCH.pdf.sh", "..ARCH.pdf", ".hidden", "ARCH .pdf", "-ARCH.pdf"):
            with self.subTest(name=name):
                self.plant("PRD.pdf")
                self.plant(name)
                self.assertRefused(name)
                (self.payload / name).unlink()

    def test_a_file_in_a_subfolder_is_refused(self):
        self.plant("PRD.pdf")
        (self.payload / "ARCH").mkdir()
        self.plant("ARCH/ARCH.pdf")
        self.assertRefused("ARCH")

    def test_a_folder_with_an_allowed_name_is_refused(self):
        self.plant("PRD.pdf")
        (self.payload / "ARCH.pdf").mkdir()
        self.assertRefused("ARCH.pdf")

    def test_a_symlink_is_refused_even_when_it_points_at_a_real_pdf(self):
        self.plant("PRD.pdf")
        real = self.base / "outside.pdf"
        real.write_bytes(NEW)
        (self.payload / "ARCH.pdf").symlink_to(real)
        self.assertRefused("ARCH.pdf")

    def test_a_file_that_is_not_a_pdf_is_refused(self):
        for what, data in (("html", b"<html></html>"), ("empty", b""), ("late magic", b"\n%PDF-1.4\n"), ("short magic", b"%PDF"), ("other case", b"%pdf-1.4\n")):
            with self.subTest(what):
                self.plant("PRD.pdf")
                self.plant("ARCH.pdf", data)
                self.assertRefused("ARCH.pdf")

    # --- the destination ---
    def test_a_symlink_at_the_tracked_path_is_refused_and_its_target_kept(self):
        victim = self.base / "victim"
        victim.write_bytes(b"keep")
        self.tracked("ARCH").unlink()
        self.tracked("ARCH").symlink_to(victim)
        self.plant("PRD.pdf")
        self.plant("ARCH.pdf")
        self.assertRefused("ARCH", "123", "PRD", "ARCH")
        self.assertEqual(victim.read_bytes(), b"keep")

    def test_a_symlink_in_place_of_the_doc_folder_is_refused(self):
        outside = self.base / "outside"
        shutil.move(self.repo / "docs" / "ARCH", outside)
        (self.repo / "docs" / "ARCH").symlink_to(outside)
        self.plant("PRD.pdf")
        self.plant("ARCH.pdf")
        self.assertRefused("ARCH", "123", "PRD", "ARCH")
        self.assertEqual((outside / "ARCH.pdf").read_bytes(), self.old("ARCH"))

    def test_the_write_is_a_rename_that_leaves_nothing_else(self):
        """A second name for the old file keeps the old bytes: the script never writes into the tracked file in place."""
        kept = self.base / "kept.pdf"
        os.link(self.tracked("PRD"), kept)
        names = set(self.docs_tree())
        self.plant("PRD.pdf")
        r = self.fetch("123", "PRD")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual(self.tracked("PRD").read_bytes(), NEW)
        self.assertEqual(kept.read_bytes(), self.old("PRD"))
        self.assertEqual(set(self.docs_tree()), names)


if __name__ == "__main__":
    unittest.main()
