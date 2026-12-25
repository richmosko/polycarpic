# POLY-269 ruling: the box checks what `install.sh` sends

seceng, on `966c1497c`. The form: **`install.sh` hashes git's own output, sends the two hashes inside the ssh commands, and a checker that is itself part of the ssh command compares them on the box before anything is run or unpacked.** The temp files stay, and nothing trusts them.

## Why SHA-256 of the bytes and not a blob id and a tree id

- The bundle has no tree id: `PATHS` is 19 paths from several folders. The box would have to rebuild git trees from the tar, in code that has to be sent too.
- `git archive` of one commit gives the same bytes every time (measured: two runs on `966c1497c`, 604,160 bytes, same SHA-256). It takes file times from the commit. It must be given the commit, never a tree: for a tree, git uses the current time.
- One check then covers both files, and SHA-1 is not relied on.

The hashes still come from git and not from the temp files, which is what the criterion protects. Criterion 1's words ("blob id", "tree id") need the lead's edit to "SHA-256 of git's output".

## Rulings

**Laptop**
1. `install.sh` takes each hash from a pipe straight out of git, for the one commit sha it resolved at the start: `git show <sha>:infra/ops/install_box.py` and `git archive --format=tar <sha> -- $PATHS`. It never hashes a file in the temp folder. *Test: files swapped after git wrote them and before the hash tool runs are still refused.*
2. Both hashes are taken, and each is checked to be exactly 64 characters of `0-9a-f`, before the first ssh. Otherwise `install.sh` prints an `install.sh:` line, exits non-zero and makes no ssh call. *Test: a hash tool that fails or prints nothing.*
3. A failing git keeps today's behaviour: git's exit code, a line naming the git command, no ssh. The `git_to` status check stays, because a pipe hides git's status.
4. The hash tool is `sha256sum`, or `shasum -a 256` where that is missing (the form in `infra/backup/restore-lib.sh`).

**Box**
5. The checker is Python text inside the ssh command: `sudo /usr/bin/python3 -I -c '<checker>' …`. It is a literal in `install.sh`, on one line. It is never a file, and never read from the temp folder, from stdin or from the box. Only the two hashes, the id and the host are substituted, each validated first.
6. Session 1 reads all of stdin into memory, compares, and only on a match writes `/opt/polycarpic/.incoming/install_box.py` (folder root, 0700). `tee` goes. *Test: a swapped `install_box.py` is refused; it never runs, a copy already in `.incoming` is unchanged, and no second ssh is made.*
7. Session 2 reads all of stdin into memory, compares, and only on a match starts `install_box.py <id> <host>`, giving it those same bytes on stdin. *Test: a swapped, cut short or empty bundle is refused; `install_box.py` does not start, and `ops/`, `current` and `ssh-target` are unchanged. The same refusal holds when that id is already installed: the comparison comes before `install_box.py`'s "already installed" path.*
8. The check is not put in `install_box.py`: `--commit` ships that commit's copy, and an older one has no check. *Test: `install_box.py` is unchanged and still takes `<id> [<user@host>]`.*
9. The read is capped at 64 MiB (`read(1<<26)`), so an oversized input fails the comparison instead of filling the box's memory.

**Refusal**
10. Exit code 5 from the box, and `install.sh` exits 5. No other path uses 5. stderr has one line: `install.sh: the box refused <install_box.py|bundle.tar>: its sha256 is <got>, git has <want>; nothing was run or unpacked`. There is no retry, and no flag or variable skips the check.
11. On a match, `install_box.py`'s exit code and output reach the operator as they do today.

**The temp-folder guard**
12. The guard (`/private/tmp/claude*`, `/tmp/claude*`, the repo) is removed whole, with `test_install_tmp_guard.py` and the skip rule in the install tests that exists for it. Nothing it refused is still exploitable: the guard only kept other processes from changing the two files, any change to them now fails the box's comparison, and reading them gives away nothing, because they are committed files with no secrets. What is left for such a process is to make an install fail. `mktemp -d` under `${TMPDIR:-/tmp}` stays.

## Reference checker

Run on this Mac with `/usr/bin/python3` through `bash -c`: a match writes or runs, and passes the child's exit code on; swapped, cut and empty input each exit 5. Not run through a real ssh. In `sh` single quotes:

```
CHECK='import hashlib,pathlib,subprocess,sys; d=sys.stdin.buffer.read(1<<26); n,want,p=sys.argv[1:4]; got=hashlib.sha256(d).hexdigest(); got==want or (sys.stderr.write("install.sh: the box refused %s: its sha256 is %s, git has %s; nothing was run or unpacked\n"%(n,got,want)),sys.exit(5));'
session 1: $CHECK pathlib.Path(p).write_bytes(d)
session 2: $CHECK sys.exit(subprocess.run(["/usr/bin/python3","-I",p]+sys.argv[4:],input=d).returncode)
arguments: <name> <hash> /opt/polycarpic/.incoming/install_box.py [<id> <host>]
```

## Existing tests this changes (qa)

- `test_install.py`: the fixed-strings test (`tee`, the exact second command), and the test that wants one `git show` and one `git archive`. It becomes: every call names the same sha.
- `test_install_path.py`: looks for `install_box.py git-<id> ` in the second command. The id is now the checker's argument.
- `tests/infra/provision/ops.test.ts` runs the real commands as polyops with sudo, so it is the proof of rulings 5 to 7 on a real root. Add one swap of each file there (CI).
- Plants that must read red: the hash taken from the temp file; the comparison dropped in session 1; the same in session 2.

## What this closes, and what it does not

**Closes:** changing either file in the temp folder, at any moment, no longer reaches root on the box. A truncated or corrupted transfer is refused too.

**Does not close.** Content comes from git's objects for `HEAD` or `--commit`, never from the working tree, so an edited bundle file is not shipped. But a process running as the Principal can still:
- edit `install.sh` itself before or while it runs (it is read from the working tree, and nothing checks it), or put its own `git`, `ssh` or hash tool earlier on `PATH`, or change `~/.ssh/config`;
- commit to the local branch before the run, or alter `.git`: without `--commit`, `HEAD` is not checked against `origin/main`;
- use the loaded box key directly, with no need of `install.sh`: polyops has full sudo.

These are R-46's reach (agent shells run as the Principal), already accepted. No new risk row is needed. The check also says nothing about bundles installed before it: an id that is already installed is reported as installed and not compared.
