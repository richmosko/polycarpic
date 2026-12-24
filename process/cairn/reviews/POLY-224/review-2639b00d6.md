# POLY-224 stage 2: seceng closing review of 2639b00d6

Range `7011a379e..2639b00d6`, over `infra/ops/install.sh`, `scripts/sandbox/**`, `scripts/export-pdf.sh`, the test gates (`tests/db/helpers/sandbox-gate.ts` and its sites, the Python skip rules, the parser and import gates), `tests/db/helpers/secret-env.ts` and the WORKFLOW lines. Judged against `ruling.md` Addenda 2 to 11. Read only; no suite run (CI run 51159968281 is the evidence).

| Axis | Result | Evidence |
|---|---|---|
| L13 (Add. 2) | holds. User `sandbox` must be exactly `network.{strictAllowlist: true, allowedDomains}`, each host in the project list; an unreadable project list fails closed | `probe.py` `user_settings_checks` |
| pnpm helper (Add. 3) | holds. Per command, `lstat` real folder, uid, 0700; L8 uses it | `scripts/sandbox/pnpm_run.py` |
| install.sh guard (Add. 3, 10) | holds, with nits N1–N3. Resolved with `pwd -P`, exit 2 before any git or ssh, no switch; `POLY_INSTALL_*` pinned absent | `install.sh` lines 31–38; `test_install_tmp_guard.py` |
| T7 teardown (Add. 3) | not in this range (procedure text); read at the loop's own teardown | — |
| Test skips (Add. 3, 5, 8, 11) | hold. Every site skips only on its own seen fault, with the sandbox detected and `CI` unset, and registers a failing test otherwise; parser and import probe one bind per file, never a child's exit | `sandbox-gate.ts` `gateFile`/`mayskip`; `server.test.ts`, `parser-client.test.ts`; `web-server-limits` (`rssMiB` no longer crashes), `web-server-start` |
| Chrome-gate pins (Add. 11), the one file added after 6213592d0 | hold. Each site skips only when sandboxed with `CI` unset, and fails otherwise; any other start failure or a hung probe is not the refusal; one probe per binary | `tests/workflow/test_poly224_chrome_gate.py` |
| 19 child exits shown to be `EPERM` (Add. 8) | done | `unit-suite-and-unix-sockets.md` § 5 |
| `secret-env.ts` (Add. 5) | holds. Removes names only; `check.ts` and the registry unchanged | file |
| export-pdf `mktemp` | holds; the PDF itself stays a `!` command | `export-pdf.sh` |
| Full `pre-pr` as a `!` command (Add. 6 fallback) | **one change needed (F1)** | `process/WORKFLOW.md`, `pre-pr-checkout.md` |
| CI evidence, 0 skips per gated file | waits on run 51159968281 | — |

**F1 (must fix before the merge, text only).** `pre-pr-checkout.md` says the full `pre-pr` line "goes after `!`" in Claude Code. Whether a `!` command inherits `TMPDIR=/tmp/claude-501` is unmeasured. If it does, the clean checkout and the actionlint binary are staged in the folder every sandboxed session of this user shares, and then run **outside** the sandbox. That is Addendum 6's route, made worse. Until `! echo $TMPDIR` is read, the ruled form is the Principal's own terminal only, or the `!` line with `TMPDIR="$PWD/temp/tmp"` set and the folder made at 0700 first. This applies to `pre-pr-checkout.md` and to WORKFLOW's `pnpm pre-pr` bullet. Also, R-SBX-5: the full run executes the branch's code unsandboxed, so the lead names a sha whose diff has been reviewed, never a fresh teammate push.

**N1 (nit, cheap).** `mktemp -d "${TMPDIR:-/tmp}/…"` re-reads `TMPDIR` after the guard checked `$tmp_base`. A `TMPDIR` that is a link someone else can flip between the two reads gets past the check. That needs the Principal's own `TMPDIR` to be such a link, which is unlikely. The fix is one word: `mktemp -d "$tmp_base/polycarpic-install.XXXXXX"`.

**N2 (nit).** The arm matches `/private/tmp/claude*`, the macOS form. On a Linux laptop the sandbox's temp folder is `/tmp/claude-<uid>`, unmatched. The operator's laptop is a Mac, so this is not a gap today; adding `/tmp/claude*` costs nothing.

**N3, the macOS-only half of the guard test: acceptable, with one CI pin.** The `/private/tmp/claude` arm needs a real folder there, which a Linux runner cannot have without root, so `skipUnless(darwin)` makes it a standing skip in CI. The guard's job is the Mac, where it does run: locally, and in the session-folder test in every sandboxed run. The risk is an edit that drops the arm and stays green in CI. Close it with a text pin that runs everywhere: `install.sh` holds the `/private/tmp/claude*` arm in the `case` before its first `repo_git` call. Alternatively, CI creates the folder with `sudo` and runs the real case. Either way, this one named skip is exempt from the 0-skips evidence; nothing else is.

## Waiting on the Principal

1. **Host list option A to D** (`strict-allowlist.md` § 3; recommendation B: staging off the user list, staging HTTPS checks become `!` commands). If B, probe L6 moves to MANUAL and L13 fails on staging in the user list.
2. **Removing the four `excludedCommands` from the main checkout's `.claude/settings.local.json`** (Addendum 4). They reach every teammate now (measured). Until they are gone, every teammate has an unsandboxed `ps` and `git worktree remove`, and probe L13 stays red.
3. **`! echo $TMPDIR`** at the Claude Code prompt, which decides F1's `!` form and the `install.sh` interim rule. Until it is read: `install.sh` and the full `pre-pr` run from the Principal's own terminal.
4. **P3 sign-off.** The open limits in C-99 move to accepted risks only after the probe passes in both modes and the Principal signs the new ones as worded. New since P3: the user-wide host list, the box install's laptop temp folder (until POLY-269), and the shared `$TMPDIR`.
5. **Files to raise (lead):** POLY-269 is the box-side content check. The `pre-pr` clean-checkout clone has its own issue, under Addendum 7's condition.

Verdict: **pass, on F1.** F1 is a text change in two files. N1 to N3 are small and recommended; N3's pin is the condition for the one CI skip.

## Delta read: 2563529b8 (devops-224's closing batch)

Range `bee4f3400..2563529b8`: `install.sh`, WORKFLOW's `pnpm pre-pr` bullet, `pre-pr-checkout.md`, and `apps/web/tests/e2e/chromium-gate.ts`, `chromium-skipped.spec.ts`, `apps/web/playwright.config.ts`. Read only; no run.

| Item | Result | Evidence |
|---|---|---|
| F1 | **closed.** The full `pre-pr` runs from the Principal's own terminal, on a reviewed sha the lead names, with `TMPDIR` and `XDG_CACHE_HOME` under `temp/` made at 0700. A `!` line carries the same prefixes after `! echo $TMPDIR` is read. | WORKFLOW `pnpm pre-pr`; `pre-pr-checkout.md` |
| N1 | **closed.** `mktemp -d "$tmp_base/…"`, the checked path | `install.sh` |
| N2 | **closed.** `/tmp/claude*` arm added | `install.sh` |
| N3 | **closed at 50d8052c0.** A text pin that runs everywhere holds the guard's one `case` line with all three arms (`/private/tmp/claude*`, `/tmp/claude*`, `"$repo"/*`), each exiting 2, before the first `git`, `repo_git` or `ssh`. The `/tmp/claude*` arm runs for real on CI's Linux runner. The macOS arm's real-folder test is the one named skip in CI. | `test_install_tmp_guard.py` `InstallTempGuardText`, `test_temp_folder_under_tmp_claude_is_refused` |
| e2e gate pins (Add. 12, 13) | **hold.** `decide()` truth table: refusal skips only when sandboxed with `CI` unset, any other launch failure runs, an ok probe runs in every state; a preset `E2E_GATE_*` is inert with `CI` set and outside the sandbox; no `E2E_GATE` name under `apps/web`; skip mode has no web server | `tests/ci/e2e-chromium-gate.test.ts` @ 50d8052c0 |
| Addendum 12 | **holds.** `decide()` skips only on the Mach refusal with the sandbox detected and `CI` unset, and throws naming the cause on the refusal with `CI` set or no sandbox. A launch that works, fails another way or times out goes to `run`, so the suite fails on its own. In skip mode the config runs only `chromium-skipped.spec.ts` (one named skip) and starts no web server or containers. | `chromium-gate.ts` `decide`, `probeChromium`; `playwright.config.ts` |
| Addendum 13 | **holds.** No environment variable carries the answer: each process probes and decides itself. `TEST_WORKER_INDEX` only chooses who prints the notice. If the runner and a worker ever disagree, their projects differ and Playwright fails, which is loud and not a skip. | `skipThisRun` |

Notes, none blocking:
- `mkdir -p -m 700 temp/tmp …` sets the mode only on a folder it creates; an existing `temp/tmp` keeps its mode. Only the lead's shell and the Principal can write the main checkout, so this opens nothing.
- Addendum 6's measurement is still open: that a main-checkout test run (vitest, `run_tests.py`) collects nothing from the clean checkout under `temp/tmp`. Read it at the Principal's first full `pre-pr` run.
- The e2e job's 0-skips evidence needs a CI run on the new tip.

Verdict: **pass at 50d8052c0.** F1 and N1 to N3 are closed, and Addenda 2 to 13 are met. Pending only the CI run on that tip: 0 skips in every gated file, apart from N3's one named macOS-arm skip.

## Delta read: e03a5c2c3 and c8c00ef40 (L13 log hosts; Python `::error` annotations in CI)

Read only; no run. CI on c8c00ef40 is the lead's.

**e03a5c2c3 (L13): holds Addendum 15.** qa-224's red pins at 3dfe22151 carry the near misses.

**c8c00ef40, `scripts/cairn/ci_hooks/` and `run_tests.py`: pass, with two hardening notes.**
- **`GITHUB_ACTIONS` switches output only.** `install()` swaps in a `TextTestResult` subclass whose four overrides call `super()` first and only append to `annots`. `run()` returns the same result object, so `wasSuccessful()` and the exit codes of `unittest.main` and `-m unittest` are unchanged. In `run_tests.py`, pass and fail still come from the child's return code and its `Ran`/`OK|FAILED` lines. The only lines the runner removes start with `@@annot@@ `, so a summary line cannot be removed that way. No guard or skip rule reads `GITHUB_ACTIONS`: the sandbox gates read `CI`. A local shell that sets it gains annotation lines on stderr, nothing else.
- **Workflow-command injection through title or message: closed in `render()`.** It escapes data (`%`, CR, LF) and properties (`:` and `,` too) as GitHub specifies, so a test name or traceback line cannot end the `::error` line early or start another command. Any code under test can already print any workflow command to the log directly, and this adds no new channel for that.
- **N4 (hardening, recommended):** `run_tests.py` trusts the shape of a collected `@@annot@@` line. `render()` writes `line={line}` unescaped, so a forged line from a test or its subject, such as `["f", "1::stop-commands::x", "t", "m"]`, puts raw text into a workflow command. It is not a new capability, but the fix is cheap. Accept a collected line only if it is a JSON list of exactly `[str, int, str, str]`; otherwise leave it in the output as plain text. `render()` should also print `line=` as `int(line)`. One red test with a forged line.
- **N5 (correctness, not security):** in CI, `PYTHONPATH` and `POLY_ANNOT_COLLECT` are inherited by every Python process a test spawns. A test that runs a nested `python3 -m unittest` or `run_tests.py` as its subject gets the hook as well. Its fixture failures (tests meant to fail) then come back as `@@annot@@` lines that the outer runner reports as real failing tests, and its stderr differs between CI and local. Either collect only in the runner's direct children (the runner passes its pid, and the hook checks `os.getppid()`), or strip both variables from subprocess environments in the tests that run unittest as a subject. Processes run with `python3 -I` (the box install) ignore `PYTHONPATH` already.
- The hook's `sitecustomize` replaces any distribution `sitecustomize` for those processes in CI only. That is harmless on the runner.

Verdict on this delta: **pass.** N4 and N5 are recommended and do not block, since neither changes an exit code or opens a channel CI code lacks today.

## Delta read: 4075a95f2..dd9bde52b (N4, N5)

qa's red pins are 0812f897b; devops's fix is dd9bde52b (`ci_unittest.py`, `run_tests.py`). Read only. The lead's run gave 16 of 16, both plainly and through `run_tests.py` with `GITHUB_ACTIONS` and `CI` set.

**N4: closed.** `parse_collected()` accepts a collected line only when its JSON is a list of exactly four items, `str`, `int`, `str`, `str`, with `type(...) is int`, so `true` does not pass as a line number. Anything else returns `None`, and `run_tests.py` keeps the line in the output as plain text. A rejected line still starts with `@@annot@@ `, not `::`, so it cannot be a workflow command by itself. The only text that reaches `render()` is an `int` line number and escaped strings. Pins: a forged line from a passing test gives no workflow command; a forged line beside a real failure leaves only well-formed commands; a well-formed line with hostile text renders escaped.

**N5: closed.** At interpreter start, before any test code runs, `install()` pops `POLY_ANNOT_COLLECT` and `POLY_ANNOT_ROOT` from the environment and removes its own folder from `PYTHONPATH` (compared by `abspath`, so the relative `scripts/cairn/ci_hooks` that `ci.yml` uses matches). Each subprocess env a test builds from `os.environ`, or inherits, is therefore clean, and a nested unittest is plain. A child gets the hook back only if a test puts the folder on `PYTHONPATH` itself, by another path spelling (a link, for example), and even then it renders its own escaped lines without collecting. The pins: a subject that fails on purpose is reported by neither `run_tests.py` nor the plain steps.

**N6 (follow-up issue, not this PR):** a failed child's printed output, and any CI step that prints test output (vitest included), turns a line starting with `::` into a workflow command. That was so before c8c00ef40, and the collect path does not make it worse: it removes only well-formed `@@annot@@` lines and prints them back escaped. The fix is to wrap printed test output in GitHub's `::stop-commands::<random token>` … `::<token>::`. A line split by a character Python's `splitlines` breaks on (`\r`, `\x1c`) is printed unchanged, which is the same N6 class.

Verdict on this delta: **pass.** N4 and N5 are closed. The CI run on dd9bde52b is the lead's.

## Delta read: 0303a3ddf..f259f44a7

Read only. CI run 51192981510 is the lead's.

- **599e4b0f0 (qa):** `ops-wiring.test.ts` pins the ops step's exact run line, with the `PYTHONPATH=scripts/cairn/ci_hooks ` prefix. That matches c8c00ef40's `ci.yml`. Holds.
- **f259f44a7 (devops):** `_annotating()` is `GITHUB_ACTIONS` and `(SCRIPT_DIR / "ci_hooks").is_dir()`, with `SCRIPT_DIR = Path(__file__).resolve().parent`. **Holds; it cannot be steered elsewhere.**
  - Both import sites take the module from that one folder. The runner inserts `SCRIPT_DIR/ci_hooks` at `sys.path[0]` before `import ci_unittest`. A child gets that same resolved path first on its `PYTHONPATH`, and its `sitecustomize` puts its own folder at `sys.path[0]` before its own import.
  - The test reads no environment variable or argument for the folder.
  - A copy of `run_tests.py` without `ci_hooks/` beside it runs as before, unannotated. That fails safe: output only, and exit codes are unchanged (an earlier delta read).
  - A foreign `ci_unittest` could load only from a module already in `sys.modules`, or from a `sitecustomize` placed earlier on the path. Either needs control of CI's environment or a committed file, which is already code execution in CI and goes through review.

Verdict on this delta: **pass.**

## Closing verdict at 343ae1583

CI run 51192981510 (attempt 2) is green in all 22 jobs on f259f44a7; 343ae1583 adds only this file's previous section. The figures below are from seceng's own read of the run's log.

**The zero-skips condition: met.** Every gated file ran in CI with 0 skips, apart from N3's named macOS case.

| Gated tests | CI result |
|---|---|
| Database socket files (Add. 5, 7): `import-poll`, `import-couple-staging`, `per-entity-lock`, `import-first-range`, `chart-provider-ingest`, `import-writer`, `import-schedule-due` | 9, 3, 53, 4, 5, 26, 16 tests; 0 skipped |
| `web-server-start` (Chrome) | 11 tests, 0 skipped |
| `web-server-limits` (`ps`) | 2 tests: the gated one ran. The 1 skip is the `POLY_MEASURE_S6` measurement, which is on `main` and has no sandbox gate |
| Database shards, whole | 2304 passed and 1 skipped (the row above); 2021 passed; 1937 passed |
| Parser and import (Add. 8): `slot`, `server`, `residue`, `parser-client` | 18, 29, 10, 47 tests; 0 skipped |
| e2e (Add. 12, 13), five legs | 190, 158, 169, 162 and 3 passed; 0 skipped; no Mach refusal line anywhere in the log |
| Python Chrome files and the `ps` hook tests (Add. 11) | in the cairn job's 152 files, 2535 tests. Its 4 skips are named in the log (contrast gate, dashboard reproducibility, prices table, svelte check); none is a gated test |
| Ops tests (Add. 3, 10) | 819 tests, 1 skipped. The log gives no name. The `skipUnless(darwin)` case always skips on Linux, so it is that one |

The unit job's 15 skips are in `tests/image` (`dockerfile` 7, `apt-and-pm` 8), which have no sandbox gate; the image job ran 147 tests with 0 skipped.

**The log hosts (Addendum 15):** seceng read the user settings: `sandbox` holds `network` alone, with `strictAllowlist: true` and 145 distinct hosts, all in the ruled forms. The probe's lead-mode result (19 PASS, 5 MANUAL, 0 FAIL) is the lead's run, not repeated here. The log-read form is ruled in Addendum 16.

**Still open, none blocking:** Addendum 6's collection check, at the Principal's first full `pre-pr`; N6 as a follow-up issue; POLY-269; C-99's open limits, which stay "not accepted" in SECURITY until the lead confirms both probe modes and the Principal's sign-off on each as now worded.

Verdict: **pass at 343ae1583.** No condition of this review is outstanding for the merge.
