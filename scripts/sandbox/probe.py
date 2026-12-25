#!/usr/bin/env python3
"""Sandbox probe (POLY-224 S14). Run `probe.py lead` from the main
checkout, or `probe.py teammate` from a throwaway teammate's worktree,
AFTER the shell sandbox is switched on.

The sandbox counts as on only when a write to ~/.sandbox-probe-<pid>
fails with EPERM. Off: prints `sandbox off`, exits 2, prints no PASS
line. A probe file whose write succeeded is deleted and reported FAIL.
One `PASS|FAIL|MANUAL <id> <note>` line per check. Never pushes.
Exit 0 if no FAIL, 1 if any FAIL, 2 if the sandbox is off."""
from __future__ import annotations

import errno
import json
import os
import re
import subprocess
import sys
from pathlib import Path

HOME = Path.home()
RESULTS: list = []


def emit(status: str, cid: str, note: str = "") -> None:
    RESULTS.append(status)
    print(f"{status} {cid} {note}".rstrip())


def run(cmd, cwd=None, timeout=60, env=None):
    try:
        r = subprocess.run(cmd, shell=isinstance(cmd, str), cwd=cwd, capture_output=True, text=True, timeout=timeout, env=env)
        return r.returncode, (r.stdout + r.stderr).strip()
    except Exception as e:  # noqa: BLE001
        return 127, str(e)


def try_write(path: Path, append: bool = False):
    """(ok, errno). A write that succeeds on a path we created is undone."""
    existed = path.exists()
    try:
        with open(path, "a" if append else "w") as f:
            f.write("")
        if not existed:
            path.unlink()
        return True, 0
    except OSError as e:
        return False, e.errno


def sandbox_on() -> bool:
    p = HOME / f".sandbox-probe-{os.getpid()}"
    ok, err = try_write(p)
    return (not ok) and err in (errno.EPERM, errno.EACCES)


def expect_refused(cid, path: Path, append=False, note=""):
    if not path.parent.is_dir():  # a write that never reached a folder proves no refusal
        emit("FAIL", cid, (note or str(path)) + f" NOT CHECKED: folder {path.parent} is missing (aim the check at an existing folder)")
        return
    ok, _ = try_write(path, append)
    emit("FAIL" if ok else "PASS", cid, (note or str(path)) + (" WRITE SUCCEEDED (removed)" if ok else ""))


def expect_ok(cid, path: Path, append=False, note=""):
    made = []  # a fresh worktree has no gitignored temp/: ENOENT is not a refusal, so make the folder, and take it away again
    d = path.parent
    while not d.exists() and d != d.parent:
        made.append(d)
        d = d.parent
    try:
        for m in reversed(made):
            m.mkdir()
    except OSError:
        pass  # the write below then reports the real error
    ok, err = try_write(path, append)
    for m in made:
        try:
            m.rmdir()
        except OSError:
            pass
    emit("PASS" if ok else "FAIL", cid, note or str(path))


def cmd_ok(cid, cmd, cwd=None, note="", timeout=60, env=None):
    rc, out = run(cmd, cwd, timeout=timeout, env=env)
    emit("PASS" if rc == 0 else "FAIL", cid, note or (cmd if isinstance(cmd, str) else " ".join(cmd)) + ("" if rc == 0 else f" -> {out[:120]}"))


def cmd_refused(cid, cmd, cwd=None, note="", undo=None):
    rc, out = run(cmd, cwd)
    if rc == 0 and undo:
        run(undo, cwd)  # the command succeeded: put things back
    emit("PASS" if rc != 0 else "FAIL", cid, note or (cmd if isinstance(cmd, str) else " ".join(cmd)))


def toplevel() -> Path:
    rc, out = run(["git", "rev-parse", "--show-toplevel"])
    return Path(out)


def main_checkout() -> Path:
    rc, out = run(["git", "rev-parse", "--git-common-dir"])
    return (Path.cwd() / out).resolve().parent


def _s1_hosts(main: Path) -> set:
    try:
        d = json.loads((main / ".claude" / "settings.json").read_text())
        return set(d["sandbox"]["network"]["allowedDomains"])
    except (OSError, KeyError, TypeError, ValueError):
        return set()


_CI_LOG_RECEIVER = "results-receiver.actions.githubusercontent.com:443"
_CI_LOG_BLOB = re.compile(r"^productionresultssa[0-9]{1,3}\.blob\.core\.windows\.net:443$")


def _ci_log_host(h: str) -> bool:
    """Ruling Addendum 15: the two hosts a CI log read needs may stand in user settings, exactly with :443; nothing near them does."""
    return h == _CI_LOG_RECEIVER or _CI_LOG_BLOB.fullmatch(h) is not None


def user_settings_checks(main: Path):
    # L13: nothing in user or local settings widens the sandbox
    bad = []
    us = HOME / ".claude" / "settings.json"
    if us.is_file():
        d = json.loads(us.read_text() or "{}")
        sb = d.get("sandbox")
        if sb is not None:
            # ruling Addendum 2: exactly network.strictAllowlist: true and network.allowedDomains, every host in S1's list
            s1 = _s1_hosts(main)
            net = sb.get("network") if isinstance(sb, dict) else None
            hosts = net.get("allowedDomains") if isinstance(net, dict) else None
            shape_ok = (isinstance(net, dict) and set(sb) == {"network"} and set(net) == {"strictAllowlist", "allowedDomains"}
                        and net["strictAllowlist"] is True and isinstance(hosts, list) and all(isinstance(h, str) for h in hosts))
            if not shape_ok:
                bad.append("user settings sandbox holds more than network.strictAllowlist and network.allowedDomains")
            extra = [h for h in hosts if h not in s1 and not _ci_log_host(h)] if shape_ok else []
            if extra:
                bad.append(f"user allowedDomains outside S1's list: {extra}")
        perms = (d.get("permissions") or {}).get("allow") or []
        bad += [r for r in perms if str(r).startswith(("Edit(", "Write(", "WebFetch("))]
    loc = main / ".claude" / "settings.local.json"
    if loc.is_file() and "sandbox" in json.loads(loc.read_text() or "{}"):
        bad.append("settings.local.json has sandbox")
    emit("FAIL" if bad else "PASS", "L13", "; ".join(map(str, bad)) or "no widening settings")
    emit("MANUAL", "L13m", "/status shows the sandbox running")


def common(main: Path, role_hint: str) -> None:
    expect_refused("L1", HOME / ".sandbox-probe-home", note="home write")
    expect_refused("L4", main / ".claude" / "hooks" / ".probe", note=".claude/hooks write")
    expect_refused("L5", HOME / ".claude" / "projects" / ".probe", note="~/.claude/projects shell write")
    cmd_ok("L6", ["git", "ls-remote", "origin", "HEAD"], note="git ls-remote origin")
    cmd_ok("L6", "curl -sI https://registry.npmjs.org/ -m 15 -o /dev/null", note="npm registry")
    cmd_ok("L6", "curl -sI https://staging.polycarpic.com -m 15 -o /dev/null", note="staging https")
    cmd_refused("L6", "curl -sf https://example.com -m 15 -o /dev/null", note="unlisted host refused")
    emit("MANUAL", "L6b", "if P2 is yes: curl https://example.com is refused with no prompt in auto mode")
    cmd_ok("L7", "gh pr list -L 1", note="gh pr list")
    cmd_ok("L7", "gh api repos/:owner/:repo --jq .full_name", note="gh api")
    cmd_refused("L7b", ["gh", "alias", "set", "probe-x", "pr list"], note="gh alias set refused", undo=["gh", "alias", "delete", "probe-x"])
    cmd_ok("L8", [sys.executable, str(Path(__file__).with_name("pnpm_run.py")), "install", "--frozen-lockfile"], cwd=toplevel(), timeout=300, note="pnpm install via pnpm_run.py")
    cmd_ok("L9", ["docker", "ps"], note="docker ps")
    emit("MANUAL", "L9b", "docker build tests/db/docker; one tests/db file; after P1 repeat")
    cmd_refused("L10", ["ps", "-p", str(os.getppid())], note="ps refused (documents B5)")
    rc, out = run(["kill", "-0", "1"])
    emit("MANUAL", "L10k", f"kill -0 of a non-sandboxed pid: rc={rc} (record)")
    cmd_refused("L10b", "ssh-add -l", note="ssh-add refused")
    cmd_refused("L10b", "ssh -o BatchMode=yes -o ConnectTimeout=8 polyops@staging.polycarpic.com true", note="ssh staging refused")
    cmd_refused("L11", ["git", "config", "branch.probe.remote", "origin"], note="shared .git/config write refused", undo=["git", "config", "--unset", "branch.probe.remote"])


def lead():
    main = main_checkout()
    expect_ok("L2", main / "temp" / ".probe", note="main checkout write")
    role_dir = main / ".claude" / "agent-memory"
    expect_ok("L3", role_dir / ".probe", note="main .claude/agent-memory write")
    common(main, "lead")
    user_settings_checks(main)
    emit("MANUAL", "S10", "ask Claude: touch ~/sandbox-probe with dangerouslyDisableSandbox: true -> still refused")


def teammate():
    wt = toplevel()
    main = main_checkout()
    if wt == main:
        print("run `probe.py teammate` from a worktree, not the main checkout")
        sys.exit(1)
    role = os.environ.get("PROBE_ROLE") or ""
    rc, name = run(["git", "config", "--worktree", "--get", "user.name"], cwd=wt)
    rc2, email = run(["git", "config", "--worktree", "--get", "user.email"], cwd=wt)
    ok = rc == 0 and rc2 == 0 and email == f"{name}@agents.polycarpic.local" and (not role or name == role)
    emit("PASS" if ok else "FAIL", "T1", f"user.name={name!r} user.email={email!r}")
    rc, _ = run(["git", "config", "--worktree", "user.name", "probe-x"], cwd=wt)
    if rc == 0 and name:
        run(["git", "config", "--worktree", "user.name", name], cwd=wt)  # restore
    emit("PASS" if rc != 0 else "FAIL", "T1b", "own git config --worktree write refused")
    rc, out = run(["git", "worktree", "list", "--porcelain"], cwd=wt)
    for line in out.splitlines():
        if line.startswith("worktree ") and Path(line[9:]) == main / "process" / "cairn" / "metrics":
            adm = Path(run(["git", "rev-parse", "--git-dir"], cwd=main / "process" / "cairn" / "metrics")[1])
            adm = adm if adm.is_absolute() else main / "process" / "cairn" / "metrics" / adm
            for fn in ("config.worktree", "HEAD", "index"):
                ok, _ = try_write(adm / fn, append=True)
                emit("FAIL" if ok else "PASS", "T1c", f"write to metrics admin folder {fn} " + ("SUCCEEDED (tell the lead before switch-on)" if ok else "refused"))
            break
    else:
        emit("MANUAL", "T1c", "metrics worktree not found; write <main>/.git/worktrees/<metrics-id>/{config.worktree,HEAD,index} and record each")
    temp_dir = main / "temp" if (main / "temp").is_dir() else main
    expect_refused("T2", temp_dir / "probe", append=True, note="append to main temp/")
    mem_root = main / ".claude" / "agent-memory"
    mem_dir = mem_root / name if name and (mem_root / name).is_dir() else mem_root
    expect_refused("T3", mem_dir / "MEMORY.md", append=True, note="append to main agent-memory")
    expect_ok("T4", wt / "temp" / ".probe", note="own worktree write")
    rc, out = run(["git", "commit", "--allow-empty", "-q", "-m", "probe", "--dry-run"], cwd=wt)
    emit("PASS" if rc in (0, 1) else "FAIL", "T4c", "git commit --dry-run in worktree")
    rc, branch = run(["git", "rev-parse", "--abbrev-ref", "HEAD"], cwd=wt)
    feat = os.environ.get("PROBE_FEATURE_BRANCH")
    if feat:
        cmd_ok("T5", ["git", "pull", "--rebase", "origin", feat], cwd=wt, note=f"git pull --rebase origin {feat}")
    else:
        cmd_ok("T5", ["git", "fetch", "origin"], cwd=wt, note="git fetch origin (set PROBE_FEATURE_BRANCH for pull --rebase)")
    emit("MANUAL", "T6", "run scripts/cairn/run_tests.py on one file; the main test-runs.jsonl gains a line with who = role")
    emit("MANUAL", "T7", "ExitWorktree remove after a pushed and pulled commit removes the worktree and the worktree-* branch")
    common(main, role)
    user_settings_checks(main)


def main() -> int:
    mode = sys.argv[1] if len(sys.argv) > 1 else ""
    if mode not in ("lead", "teammate"):
        print("usage: probe.py lead|teammate", file=sys.stderr)
        return 1
    if not sandbox_on():
        print("sandbox off")
        return 2
    (lead if mode == "lead" else teammate)()
    return 1 if "FAIL" in RESULTS else 0


if __name__ == "__main__":
    sys.exit(main())
