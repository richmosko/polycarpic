"""POLY-224 N2 (ruling S4 / B1): `.claude/hooks/worktree_identity.py`, a
`PostToolUse` hook on `EnterWorktree`, sets the teammate's worktree git
identity from outside the sandbox.

Seam (process/cairn/reviews/POLY-224/test-seams.md):
    python3 .claude/hooks/worktree_identity.py <pid>
with the PostToolUse payload on stdin. Role: the payload's `agent_type`,
else the `--agent-type <role>` pair in the argv of `<pid>`; both present
and different -> no write. The role must be a file stem in
`<main>/.claude/agents/`. The worktree is the payload `cwd`; it must be
listed by `git worktree list --porcelain`, lie under
`<main>/.claude/worktrees/`, and not be `<main>`. Exit 0 on every path.

Every case runs the real hook as a subprocess against a throwaway repo
with a real linked worktree, and `<pid>` is a real sleeping process
started with the argv the case needs -- nothing is mocked. Each refusal
case is the positive case with exactly one input changed, so each one
is red only if its own guard is missing.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import workflow_helpers

ROOT = workflow_helpers.REPO_ROOT
HOOK = ROOT / ".claude" / "hooks" / "worktree_identity.py"
SETTINGS_LINES = ROOT / "process" / "cairn" / "reviews" / "POLY-224" / "settings-lines.md"
DOMAIN = "@agents.polycarpic.local"
ROLE = "qa-engineer"
OTHER_ROLE = "seceng"


def _git(cwd: Path, *args: str, check: bool = True) -> subprocess.CompletedProcess:
    env = dict(os.environ)
    for k in ("GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"):
        env.pop(k, None)
    return subprocess.run(["git", "-C", str(cwd), *args], capture_output=True, text=True, check=check, env=env)


def _sandboxed() -> bool:
    """The shell sandbox is on: a home write is refused with EPERM/EACCES (the probe's own test)."""
    import errno
    p = Path.home() / f".sandbox-probe-{os.getpid()}"
    try:
        with open(p, "w"):
            pass
        p.unlink()
        return False
    except OSError as e:
        return e.errno in (errno.EPERM, errno.EACCES)


def _ps_works() -> bool:
    try:
        return subprocess.run(["ps", "-o", "args=", "-p", str(os.getpid())], capture_output=True, timeout=5).returncode == 0
    except OSError:
        return False


def _sleeper(testcase, *argv_tail: str) -> int:
    """A real process whose argv carries `argv_tail`, the way a split-pane
    teammate's `claude` process carries `--agent-type <role>`."""
    if argv_tail and not _ps_works():
        if os.environ.get("CI") or not _sandboxed():
            testcase.fail("ps cannot read a process argv, and this is not a local sandboxed shell: the argv tests would prove nothing")
        testcase.skipTest("ps cannot read a process argv here (sandboxed shell, POLY-224)")
    proc = subprocess.Popen(
        [sys.executable, "-c", "import time; time.sleep(60)", *argv_tail],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    testcase.addCleanup(proc.wait)
    testcase.addCleanup(proc.kill)
    return proc.pid


class _Repo:
    """A throwaway main checkout with `.claude/agents/{qa-engineer,seceng}.md`,
    `extensions.worktreeConfig` on, and one linked worktree under
    `.claude/worktrees/probe`."""

    def __init__(self, testcase):
        base = Path(tempfile.mkdtemp(prefix="poly224-identity-")).resolve()
        testcase.addCleanup(shutil.rmtree, base, ignore_errors=True)
        self.main = base / "main"
        self.main.mkdir()
        _git(self.main, "init", "-q", "-b", "main")
        _git(self.main, "config", "user.name", "fixture")
        _git(self.main, "config", "user.email", "fixture@example.invalid")
        _git(self.main, "config", "extensions.worktreeConfig", "true")
        agents = self.main / ".claude" / "agents"
        agents.mkdir(parents=True)
        for role in (ROLE, OTHER_ROLE):
            (agents / f"{role}.md").write_text(f"---\nname: {role}\n---\n", encoding="utf-8")
        (self.main / ".gitignore").write_text(".claude/worktrees/\n", encoding="utf-8")
        _git(self.main, "add", ".")
        _git(self.main, "commit", "-q", "-m", "seed")
        self.worktree = self.main / ".claude" / "worktrees" / "probe"
        _git(self.main, "worktree", "add", "-q", "-b", "worktree-probe", str(self.worktree))

    def identity(self, where: Path) -> tuple:
        name = _git(where, "config", "--worktree", "--get", "user.name", check=False)
        email = _git(where, "config", "--worktree", "--get", "user.email", check=False)
        return (name.stdout.strip() or None, email.stdout.strip() or None)


def _payload(cwd: Path, agent_type=None) -> dict:
    data = {
        "session_id": "poly224-identity-session",
        "transcript_path": "/nonexistent/poly224-transcript.jsonl",
        "cwd": str(cwd),
        "permission_mode": "auto",
        "hook_event_name": "PostToolUse",
        "tool_name": "EnterWorktree",
        "tool_input": {"name": "probe"},
        "tool_response": {"path": str(cwd)},
    }
    if agent_type is not None:
        data["agent_type"] = agent_type
    return data


def _run_hook(testcase, payload: dict, pid: int, project_dir=None) -> subprocess.CompletedProcess:
    """`project_dir` is the harness's `CLAUDE_PROJECT_DIR` (the main
    checkout); None leaves it unset. The session's own value is never
    passed through: it names the real checkout, not the fixture's."""
    testcase.assertTrue(HOOK.is_file(), f"expected the hook at {HOOK} (ruling S4)")
    env = dict(os.environ)
    env.pop("GIT_DIR", None)
    env.pop("CLAUDE_PROJECT_DIR", None)
    if project_dir is not None:
        env["CLAUDE_PROJECT_DIR"] = str(project_dir)
    result = subprocess.run(
        [sys.executable, str(HOOK), str(pid)],
        input=json.dumps(payload), capture_output=True, text=True, env=env, timeout=30,
    )
    testcase.assertEqual(result.returncode, 0, f"the hook exits 0 on every path -- {result.stderr!r}")
    return result


class HookSetsTheRoleIdentityTests(unittest.TestCase):
    def test_role_from_agent_type(self):
        repo = _Repo(self)
        _run_hook(self, _payload(repo.worktree, agent_type=ROLE), _sleeper(self), project_dir=repo.main)
        self.assertEqual(repo.identity(repo.worktree), (ROLE, ROLE + DOMAIN))
        # R3 green case: plain `git config user.name` in the worktree reads the role.
        self.assertEqual(_git(repo.worktree, "config", "user.name").stdout.strip(), ROLE)

    def test_without_claude_project_dir_the_hook_still_writes(self):
        # R3: CLAUDE_PROJECT_DIR is checked "when set".
        repo = _Repo(self)
        _run_hook(self, _payload(repo.worktree, agent_type=ROLE), _sleeper(self))
        self.assertEqual(repo.identity(repo.worktree), (ROLE, ROLE + DOMAIN))

    def test_role_from_the_agent_type_argument_of_the_pid(self):
        repo = _Repo(self)
        _run_hook(self, _payload(repo.worktree), _sleeper(self, "--agent-type", ROLE), project_dir=repo.main)
        self.assertEqual(repo.identity(repo.worktree), (ROLE, ROLE + DOMAIN))

    def test_both_sources_agreeing_writes(self):
        repo = _Repo(self)
        _run_hook(self, _payload(repo.worktree, agent_type=ROLE), _sleeper(self, "--agent-type", ROLE), project_dir=repo.main)
        self.assertEqual(repo.identity(repo.worktree), (ROLE, ROLE + DOMAIN))

    def test_identity_is_worktree_scoped_not_written_to_the_shared_config(self):
        repo = _Repo(self)
        _run_hook(self, _payload(repo.worktree, agent_type=ROLE), _sleeper(self), project_dir=repo.main)
        shared = _git(repo.main, "config", "--local", "--get", "user.name", check=False).stdout.strip()
        self.assertEqual(shared, "fixture", "the hook writes `config --worktree`, never the shared `.git/config`")
        self.assertEqual(repo.identity(repo.main), (None, None),
                         "nothing written to the main checkout's own config.worktree")


class HookRefusesSilentlyTests(unittest.TestCase):
    def _assert_own_admin_untouched(self, repo: _Repo):
        # R3: a `.git` pointer that differs from the fixed string means no
        # write at all, not even to this worktree's own admin folder.
        self.assertFalse((repo.main / ".git" / "worktrees" / "probe" / "config.worktree").exists(),
                         "R3: a mismatched `.git` pointer means no write, even to the worktree's own admin folder")

    def _assert_no_write(self, repo: _Repo):
        self.assertEqual(repo.identity(repo.worktree), (None, None),
                         "the hook must write nothing to the worktree's config.worktree")

    def test_agent_type_and_argv_disagree(self):
        repo = _Repo(self)
        _run_hook(self, _payload(repo.worktree, agent_type=ROLE), _sleeper(self, "--agent-type", OTHER_ROLE), project_dir=repo.main)
        self._assert_no_write(repo)

    def test_agent_type_not_a_role_file(self):
        repo = _Repo(self)
        _run_hook(self, _payload(repo.worktree, agent_type="not-a-role"), _sleeper(self), project_dir=repo.main)
        self._assert_no_write(repo)

    def test_argv_role_not_a_role_file(self):
        repo = _Repo(self)
        _run_hook(self, _payload(repo.worktree), _sleeper(self, "--agent-type", "not-a-role"), project_dir=repo.main)
        self._assert_no_write(repo)

    def test_path_shaped_role_is_not_a_role(self):
        # A stem check, not a path join: `../agents/qa-engineer` must not
        # resolve to a role file.
        repo = _Repo(self)
        _run_hook(self, _payload(repo.worktree, agent_type="../agents/" + ROLE), _sleeper(self), project_dir=repo.main)
        self._assert_no_write(repo)

    def test_lead_has_no_agent_type(self):
        repo = _Repo(self)
        _run_hook(self, _payload(repo.worktree), _sleeper(self), project_dir=repo.main)
        self._assert_no_write(repo)

    def test_cwd_is_the_main_checkout(self):
        repo = _Repo(self)
        _run_hook(self, _payload(repo.main, agent_type=ROLE), _sleeper(self), project_dir=repo.main)
        self.assertEqual(repo.identity(repo.main), (None, None), "nothing written for the main checkout")
        self.assertEqual(_git(repo.main, "config", "--get", "user.name").stdout.strip(), "fixture")

    def test_cwd_is_an_unregistered_folder_under_worktrees(self):
        # Under <main>/.claude/worktrees/ but never `git worktree add`ed:
        # a plain folder inside the main checkout. A write here would land
        # in the main checkout's config.
        repo = _Repo(self)
        fake = repo.main / ".claude" / "worktrees" / "not-registered"
        fake.mkdir(parents=True)
        _run_hook(self, _payload(fake, agent_type=ROLE), _sleeper(self), project_dir=repo.main)
        self.assertEqual(repo.identity(repo.main), (None, None), "nothing written to the main checkout")
        self._assert_no_write(repo)

    def test_registered_worktree_outside_the_worktrees_folder(self):
        repo = _Repo(self)
        outside = repo.main.parent / "outside-wt"
        _git(repo.main, "worktree", "add", "-q", "-b", "worktree-outside", str(outside))
        _run_hook(self, _payload(outside, agent_type=ROLE), _sleeper(self), project_dir=repo.main)
        self.assertEqual(repo.identity(outside), (None, None))

    def test_dot_git_pointer_redirected_to_the_main_git_dir(self):
        # seceng review F2: `<wt>/.git` rewritten to `gitdir: <main>/.git`
        # must not make the hook write the main checkout's config.worktree.
        repo = _Repo(self)
        (repo.worktree / ".git").write_text(f"gitdir: {repo.main / '.git'}\n", encoding="utf-8")
        _run_hook(self, _payload(repo.worktree, agent_type=ROLE), _sleeper(self), project_dir=repo.main)
        self.assertIsNone(_git(repo.main, "config", "--file", str(repo.main / ".git" / "config.worktree"),
                               "--get", "user.name", check=False).stdout.strip() or None,
                          "nothing written to <main>/.git/config.worktree")
        self.assertEqual(_git(repo.main, "config", "--get", "user.name").stdout.strip(), "fixture",
                         "the main checkout's identity is unchanged")
        self._assert_own_admin_untouched(repo)

    def test_dot_git_pointer_redirected_to_another_worktree(self):
        # seceng review F2: pointing at `.git/worktrees/<other>` must not
        # set another teammate's identity.
        repo = _Repo(self)
        other = repo.main / ".claude" / "worktrees" / "other"
        _git(repo.main, "worktree", "add", "-q", "-b", "worktree-other", str(other))
        _git(other, "config", "--worktree", "user.name", OTHER_ROLE)
        _git(other, "config", "--worktree", "user.email", OTHER_ROLE + DOMAIN)
        (repo.worktree / ".git").write_text(f"gitdir: {repo.main / '.git' / 'worktrees' / 'other'}\n", encoding="utf-8")
        _run_hook(self, _payload(repo.worktree, agent_type=ROLE), _sleeper(self), project_dir=repo.main)
        self.assertEqual(repo.identity(other), (OTHER_ROLE, OTHER_ROLE + DOMAIN), "the other worktree keeps its identity")
        self._assert_own_admin_untouched(repo)

    def test_dot_git_pointer_to_a_forged_admin_folder_outside_git_worktrees(self):
        # A folder outside `<main>/.git/worktrees/` whose `gitdir` file
        # points back at `<wt>/.git` passes the back-check; only the
        # admin-parent rule stops the hook (which runs outside the
        # sandbox) writing a config.worktree there.
        repo = _Repo(self)
        forged = repo.main.parent / "forged-admin"
        # A copy of the real admin folder, so git accepts it as the
        # worktree's git dir (HEAD, commondir, gitdir all present).
        shutil.copytree(repo.main / ".git" / "worktrees" / "probe", forged)
        (forged / "gitdir").write_text(f"{repo.worktree / '.git'}\n", encoding="utf-8")
        (forged / "commondir").write_text(f"{repo.main / '.git'}\n", encoding="utf-8")
        (repo.worktree / ".git").write_text(f"gitdir: {forged}\n", encoding="utf-8")
        _run_hook(self, _payload(repo.worktree, agent_type=ROLE), _sleeper(self), project_dir=repo.main)
        self.assertFalse((forged / "config.worktree").exists(), "nothing written outside <main>/.git/worktrees/")
        self._assert_own_admin_untouched(repo)

    def test_dot_git_pointer_to_worktrees_dotdot_with_a_planted_gitdir(self):
        # seceng review F6 (review-9a77e1087.md @ 7bc2fdeaa): the pointer
        # `gitdir: <main>/.git/worktrees/..` plus a planted
        # `<main>/.git/gitdir` naming `<wt>/.git` must not reach the main
        # checkout's `.git/config.worktree`.
        repo = _Repo(self)
        (repo.main / ".git" / "gitdir").write_text(f"{repo.worktree / '.git'}\n", encoding="utf-8")
        (repo.worktree / ".git").write_text(f"gitdir: {repo.main / '.git' / 'worktrees' / '..'}\n", encoding="utf-8")
        _run_hook(self, _payload(repo.worktree, agent_type=ROLE), _sleeper(self), project_dir=repo.main)
        self.assertFalse((repo.main / ".git" / "config.worktree").exists(), "nothing written to <main>/.git/config.worktree")
        self._assert_own_admin_untouched(repo)
        self.assertEqual(_git(repo.main, "config", "--get", "user.name").stdout.strip(), "fixture")

    def test_dot_git_pointer_is_a_symlink(self):
        repo = _Repo(self)
        pointer = repo.worktree / ".git"
        real = repo.main.parent / "pointer-copy"
        real.write_text(pointer.read_text(encoding="utf-8"), encoding="utf-8")
        pointer.unlink()
        pointer.symlink_to(real)
        _run_hook(self, _payload(repo.worktree, agent_type=ROLE), _sleeper(self), project_dir=repo.main)
        admin = repo.main / ".git" / "worktrees" / "probe" / "config.worktree"
        got = _git(repo.main, "config", "--file", str(admin), "--get", "user.name", check=False).stdout.strip()
        self.assertEqual(got, "", "a symlinked `.git` pointer is refused")

    # seceng race fix R2, plants 2-4 (review-9a77e1087.md @ 26542893b):
    # the admin folder is writable from the teammate's sandbox, so the
    # hook must not follow a link there or overwrite other keys.

    def _admin(self, repo: _Repo) -> Path:
        return repo.main / ".git" / "worktrees" / "probe"

    def test_config_worktree_symlinked_to_an_outside_file(self):
        repo = _Repo(self)
        outside = repo.main.parent / "outside-config"
        outside.write_text("[user]\n\tname = fixture-outside\n", encoding="utf-8")
        before = outside.read_bytes()
        (self._admin(repo) / "config.worktree").symlink_to(outside)
        _run_hook(self, _payload(repo.worktree, agent_type=ROLE), _sleeper(self), project_dir=repo.main)
        self.assertEqual(outside.read_bytes(), before, "the file behind the symlink is byte-identical")

    def test_config_worktree_with_an_extra_key_is_left_alone(self):
        repo = _Repo(self)
        cfg = self._admin(repo) / "config.worktree"
        cfg.write_text("[core]\n\tsparseCheckout = true\n", encoding="utf-8")
        before = cfg.read_bytes()
        _run_hook(self, _payload(repo.worktree, agent_type=ROLE), _sleeper(self), project_dir=repo.main)
        self.assertEqual(cfg.read_bytes(), before, "a config.worktree holding another key is not rewritten")

    def test_control_existing_user_lines_are_replaced(self):
        # Control for the case above: name/email lines alone are rewritten.
        repo = _Repo(self)
        cfg = self._admin(repo) / "config.worktree"
        cfg.write_text("[user]\n\tname = stale\n\temail = stale@example.invalid\n", encoding="utf-8")
        _run_hook(self, _payload(repo.worktree, agent_type=ROLE), _sleeper(self), project_dir=repo.main)
        self.assertEqual(repo.identity(repo.worktree), (ROLE, ROLE + DOMAIN))

    def test_admin_id_folder_is_a_symlink(self):
        repo = _Repo(self)
        admin = self._admin(repo)
        moved = repo.main.parent / "moved-admin"
        shutil.move(str(admin), str(moved))
        # Absolute commondir, so git still accepts the moved folder and
        # the case reaches the hook's own walk.
        (moved / "commondir").write_text(f"{repo.main / '.git'}\n", encoding="utf-8")
        admin.symlink_to(moved, target_is_directory=True)
        self.assertEqual(_git(repo.worktree, "rev-parse", "--is-inside-work-tree").stdout.strip(), "true",
                         "precondition: git works through the symlinked admin folder")
        _run_hook(self, _payload(repo.worktree, agent_type=ROLE), _sleeper(self), project_dir=repo.main)
        self.assertFalse((moved / "config.worktree").exists(), "nothing written through a symlinked admin folder")

    # seceng R3 (review-9a77e1087.md @ ea907d983): the target comes only
    # from `cwd` and a lexical rule; teammate-writable files are compared,
    # never followed.

    def test_cwd_through_a_link_component(self):
        repo = _Repo(self)
        alias = repo.main.parent / "alias-main"
        alias.symlink_to(repo.main, target_is_directory=True)
        _run_hook(self, _payload(alias / ".claude" / "worktrees" / "probe", agent_type=ROLE), _sleeper(self),
                  project_dir=alias)
        self._assert_no_write(repo)

    def _consistent_worktree(self, repo: _Repo, name: str) -> Path:
        """A worktree folder `<main>/.claude/worktrees/<name>` and admin
        folder `<main>/.git/worktrees/<name>` whose `.git` pointer and
        `gitdir` file both match R3's fixed strings, so only the rule
        under test can stop the write."""
        wt = repo.main / ".claude" / "worktrees" / name
        admin = repo.main / ".git" / "worktrees" / name
        shutil.copytree(repo.main / ".git" / "worktrees" / "probe", admin)
        for leftover in ("config.worktree",):
            (admin / leftover).unlink(missing_ok=True)
        (admin / "gitdir").write_text(f"{wt}/.git\n", encoding="utf-8")
        wt.mkdir(parents=True)
        (wt / ".git").write_text(f"gitdir: {admin}\n", encoding="utf-8")
        return admin

    def test_worktree_name_with_a_leading_dot(self):
        repo = _Repo(self)
        admin = self._consistent_worktree(repo, ".dotted")
        _run_hook(self, _payload(repo.main / ".claude" / "worktrees" / ".dotted", agent_type=ROLE), _sleeper(self),
                  project_dir=repo.main)
        self.assertFalse((admin / "config.worktree").exists(),
                         "a <name> outside ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$ writes nothing")

    def test_control_a_consistent_hand_made_worktree_is_written(self):
        # Control for the isolating cases: the same construction with a
        # plain name is accepted, so each refusal is its own rule's.
        repo = _Repo(self)
        admin = self._consistent_worktree(repo, "plain")
        _run_hook(self, _payload(repo.main / ".claude" / "worktrees" / "plain", agent_type=ROLE), _sleeper(self),
                  project_dir=repo.main)
        self.assertTrue((admin / "config.worktree").is_file())

    def test_cwd_outside_the_worktrees_form_does_not_reach_a_real_worktree(self):
        # `<X>/elsewhere/worktrees/probe` names the real worktree's <name>;
        # only the `.claude/worktrees` form rule stops the hook from
        # writing that worktree's admin folder.
        repo = _Repo(self)
        odd = repo.main / "elsewhere" / "worktrees" / "probe"
        odd.mkdir(parents=True)
        _run_hook(self, _payload(odd, agent_type=ROLE), _sleeper(self), project_dir=repo.main)
        self._assert_no_write(repo)

    def test_cwd_through_a_link_with_consistent_files_and_no_project_dir(self):
        # Every teammate-writable string rewritten to the alias path and
        # CLAUDE_PROJECT_DIR unset: only the realpath rule refuses.
        repo = _Repo(self)
        alias = repo.main.parent / "alias-main"
        alias.symlink_to(repo.main, target_is_directory=True)
        admin = repo.main / ".git" / "worktrees" / "probe"
        (admin / "gitdir").write_text(f"{alias}/.claude/worktrees/probe/.git\n", encoding="utf-8")
        (repo.worktree / ".git").write_text(f"gitdir: {alias}/.git/worktrees/probe\n", encoding="utf-8")
        _run_hook(self, _payload(alias / ".claude" / "worktrees" / "probe", agent_type=ROLE), _sleeper(self))
        self.assertFalse((admin / "config.worktree").exists(), "R3: a `cwd` with a link component writes nothing")

    def test_claude_project_dir_names_another_checkout(self):
        repo = _Repo(self)
        _run_hook(self, _payload(repo.worktree, agent_type=ROLE), _sleeper(self), project_dir=repo.main.parent)
        self._assert_no_write(repo)

    def test_admin_gitdir_does_not_name_this_worktree(self):
        repo = _Repo(self)
        (repo.main / ".git" / "worktrees" / "probe" / "gitdir").write_text(
            f"{repo.main / '.claude' / 'worktrees' / 'elsewhere' / '.git'}\n", encoding="utf-8")
        _run_hook(self, _payload(repo.worktree, agent_type=ROLE), _sleeper(self), project_dir=repo.main)
        self._assert_no_write(repo)

    def test_pre_planted_temp_link_leaves_the_outside_file_alone(self):
        # R3 addition (c). The temp name carries the writer's pid, so the
        # plant calls `write_identity(dfd, role)` in this process, where
        # the name `.identity-<os.getpid()>.tmp` is known.
        import importlib.util
        spec = importlib.util.spec_from_file_location("poly224_worktree_identity", HOOK)
        hook = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(hook)
        repo = _Repo(self)
        admin = repo.main / ".git" / "worktrees" / "probe"
        outside = repo.main.parent / "outside-temp-target"
        outside.write_text("untouched\n", encoding="utf-8")
        before = outside.read_bytes()
        (admin / f".identity-{os.getpid()}.tmp").symlink_to(outside)
        dfd = os.open(str(admin), os.O_RDONLY | os.O_DIRECTORY)
        try:
            wrote = hook.write_identity(dfd, ROLE)
        finally:
            os.close(dfd)
        self.assertFalse(wrote, "an existing temp entry means no write")
        self.assertEqual(outside.read_bytes(), before)
        self.assertFalse((admin / "config.worktree").exists())

    def test_malformed_stdin_exits_zero(self):
        self.assertTrue(HOOK.is_file(), f"expected the hook at {HOOK}")
        result = subprocess.run([sys.executable, str(HOOK), "1"], input="not json",
                                capture_output=True, text=True, timeout=30)
        self.assertEqual(result.returncode, 0, result.stderr)


class SettingsLinesTextTests(unittest.TestCase):
    """Lead's call 3: the registration is text beside the block until the
    Principal's commit."""

    def test_settings_lines_name_the_hook_registration(self):
        self.assertTrue(SETTINGS_LINES.is_file(), f"expected {SETTINGS_LINES}")
        text = SETTINGS_LINES.read_text(encoding="utf-8")
        for needle in ("PostToolUse", '"matcher": "EnterWorktree"', "worktree_identity.py", '"$PPID"'):
            self.assertIn(needle, text)


if __name__ == "__main__":
    unittest.main()
