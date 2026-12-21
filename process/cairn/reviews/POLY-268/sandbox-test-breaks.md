# Ops tests that fail under the shell sandbox (POLY-224), macOS

Measured one file at a time over `tests/infra/ops/test_*.py`, `python3 -m unittest discover -s tests/infra/ops -t tests/infra/ops -p <file>`, with the `TMPDIR` fix of `deploy_base.py` in. Not fixed. CI (Linux, no sandbox) is not affected by either cause.

| File | Fails | Exact error | Cause |
|---|---|---|---|
| `test_install.py` | 6 | `mktemp: mkdtemp failed on /var/folders/tj/<...>/T/tmp.<random>: Operation not permitted` | `install.sh` line 58 calls `mktemp -d`; macOS `mktemp` uses the per-user folder even with `TMPDIR` set, and the sandbox refuses it |
| `test_install_path.py` | 12 | the same `mktemp` line; 5 show it as `1 != 42 : install.sh must exit with git's code; got 1` | the same |
| `test_install_commit.py` | 3 | the same `mktemp` line | the same |
| `test_deploy_paths.py` | 1 (`test_a_mode_beyond_0755_...`, mode 02755) | `Tuples differ: (0, 'gh: exit 1 (other)') != (1, 'deploy: refused render-path')` | the sandbox's `TMPDIR` is under `/tmp`, whose folders have group `wheel`; the user is not in it, so macOS drops the setgid bit without an error (`chmod 02755` reads back `0755`) and the planted fault is not there |

Fixed with the lead's word: `git ... tag -s` in the fixtures, `error: could not create temporary file: Operation not permitted` (`World._genv`, `World._real`).
