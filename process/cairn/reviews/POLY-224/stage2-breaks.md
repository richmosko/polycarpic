# POLY-224 stage 2: rulings on the breaks (seceng, POLY-224f)

Read at `feature/poly-224-sandbox-stage-2` @ cd7d5adf2 (devops-224's b4a6203f9 and cd7d5adf2). Ruling text: `ruling.md` Addendum 3. Tags as in `ruling.md`: (measured), (docs), (unmeasured).

## B-pnpm. `pnpm install`: an `XDG_RUNTIME_DIR` per command. Accepted, with a check.

Mechanism (devops-224, measured): pnpm 12 puts its store operation locks under `XDG_RUNTIME_DIR`, falling back to bare `/tmp`, which the sandbox refuses. Pointing it at a folder inside `$TMPDIR` makes the install pass with no settings change.

What it opens. `$TMPDIR` for every sandboxed Claude shell on this Mac is `/tmp/claude-501` (measured: this session), shared by every session of this user, in every project. So a fixed path such as `$TMPDIR/xdg-501` is a folder any sandboxed shell, here or in another project, can create first, fill or replace. "Owner-only" (0700) does not separate them: they are the same user. The reach is pnpm's lock: a planted lock or socket can stall an install, or let two installs into the shared store at once (unmeasured whether pnpm then corrupts the store). It is not a route out of the sandbox: nothing there runs.

Ruled form:
1. The variable is set **per command**, never exported for the session (no `CLAUDE_ENV_FILE`, no `env` in settings): other programs read `XDG_RUNTIME_DIR` too.
2. One tracked helper, run sandboxed, creates and checks the folder, then runs pnpm; WORKFLOW names it; `probe.py` L8 uses it. The folder is `$TMPDIR/pnpm-xdg-<uid>`. Before use, `lstat` must show a real folder (not a link), owned by this uid, mode exactly 0700; anything else stops with a named error. It never follows or repairs a wrong folder. `probe.py`'s current `mkdir(exist_ok=True)` has no check and must change to the helper.
3. A fixed path, not a fresh `mktemp -d` per run: the lock must be shared by installs into the same store, or it locks nothing. A per-run folder becomes right only with a store per checkout (below).
4. CI and a sandbox-off session: the helper works the same (the variable is harmless there).

POLY-267 (store per checkout): unchanged in purpose, and no longer needed to unblock installs. Its reason was never the lock; it closes R-SBX-2 (a sandboxed command rewrites packages other checkouts install). The lock dir finding adds one point to it: with a store per checkout, the helper can put the lock folder inside the checkout, out of the user-wide `$TMPDIR`, closing the stall route too.

## T7. Teardown: `ExitWorktree` with `discard_changes: true`, after two checks. Accepted.

Mechanism: the tool refuses `remove` when the worktree branch holds commits not on the branch it was cut from (measured at stage 1). `discard_changes: true` deletes those commits **and** any uncommitted or untracked files, ignored ones included (`temp/`, agent memory).

Ruled order (S8 step 3 replaced):
1. The teammate's closing report carries its pushed sha and an empty `git status --porcelain` (the protocol already asks for both).
2. The lead carries `temp/` and memory first (S8 step 2, unchanged).
3. The lead fetches and checks, from the main checkout: `git merge-base --is-ancestor worktree-<name> origin/<feature-branch>` exits 0. The local branch ref is readable from the main checkout, so no `git -C` is needed.
4. The shutdown request names the sha checked in 3 and asks the teammate to: run `git rev-parse HEAD` and `git status --porcelain`; if HEAD is not that sha or the status is not empty, stop and report; else call `ExitWorktree` with `action: "remove"`, `discard_changes: true`, then approve the shutdown in the same turn.
5. The lead checks `git worktree list`, as today.

Not chosen: `keep` and the lead removes. The lead's `git worktree remove` and `git branch -D` under the sandbox are unmeasured (L10, L11), and `-D` needs the Principal's word. `ExitWorktree`'s git runs outside the sandbox (docs) and removes worktree and branch in one step; the checks in 3 and 4 are the guard. What it leaves open: the R-SBX-6 window after the remove, the same for both forms.

## install.sh: `mktemp -d "${TMPDIR:-/tmp}/…"`. Accepted; a finding it does not cause.

`install.sh` runs on the laptop, not on the box (its header: "Run on the laptop"). On the box only `install_box.py` runs, and it makes its temp folder under `/opt/polycarpic` with `python3 -I`; no `TMPDIR` reaches it. So a caller's `TMPDIR` on the box opens nothing. The change does not widen the laptop side either: BSD and GNU `mktemp -d` with no template already use `TMPDIR`.

**Finding (pre-existing, top severity in reach, deliberate attacker only).** On the laptop, `install.sh` writes `install_box.py` and `bundle.tar` into its temp folder, then ships them over two ssh sessions; the box runs `install_box.py` as root and installs the bundle with no content check (the `id` argument is a name). If that temp folder lies inside a folder a sandboxed command can write — `/tmp/claude-501`, a worktree, the checkout — a sandboxed process of the same user can replace either file during the ssh window, which includes the key's passphrase prompt. That is root on staging or prod from a sandboxed shell. Whether a `!` command typed at the Claude Code prompt inherits `TMPDIR=/tmp/claude-501` is unmeasured; the Principal's own terminal uses `/var/folders/…/T/`, which sandboxed commands cannot write (measured: refused for `export-pdf.sh`).
- Interim control, this loop: `install.sh` stops (exit 2, before any git or ssh) when its resolved temp folder resolves (`pwd -P`) under `/private/tmp/claude` (that prefix covers `/private/tmp/claude` and `/private/tmp/claude-<uid>`, both sandbox-writable) or under the repository. The ops tests that run it sandboxed set a test-only variable the harness alone sets; the real run never does. One red test: the guard planted out, a temp folder under `/private/tmp/claude-501` proceeds.
- Until the guard is built: the Principal runs `install.sh` from a terminal outside Claude Code, never as a `!` command.
- Measure (MANUAL): `! echo $TMPDIR` at the Claude Code prompt.
- Real close, follow-up issue for the lead to file: bind the content. `install.sh` passes the git blob id of `install_box.py` and the tree id of the bundle (taken from git, not from the temp files) in the ssh command; the box hashes stdin before it runs or unpacks anything and refuses a mismatch. Then the temp folder holds no trust.

## Test skips. Accepted, if CI cannot skip them.

The skip conditions detect the fault, not the environment: the setgid case skips only a mode `chmod` did not set (the other modes are still asserted first), and the identity cases skip only when `ps` cannot read an argv. Both are true under the sandbox and false on a CI runner. The risk is a silent skip in CI if a runner ever refuses them too (a `nosuid` mount, a locked-down `ps`), and the guard would then be tested nowhere.
- Ruled: when `CI` is set, each of these conditions fails the test instead of skipping it, naming the cause. One test that sets `CI` and fakes the condition reads red.
- devops-224 shows the two files ran in CI with 0 skips (the `provision` job runs `tests/infra/ops`; `run_tests.py` runs `tests/workflow`).

## Named exceptions

**PDF export: a `!` command. Accepted.** Headless Chrome cannot start under Seatbelt (measured, `MachPortRendezvousServer: Permission denied`), and a nested Chrome would need its own sandbox off. No `excludedCommands` entry: it applies to teammates, and a teammate can edit `export-pdf.sh` in its worktree, then run it excluded. No `allowMachLookup`: the services are Chrome's rendezvous, which would open them to every command. Conditions: the Principal runs it from the main checkout, on a sha the lead has pulled and named, never from a worktree. `scripts/export-pdf.sh`, `scripts/print-pdf.mjs` and the docs server it starts join the files R-SBX-5 names (code that runs outside the sandbox once pulled; review on change). Cost: one paste per doc-touching PR.

**After a merge that changes `.claude/settings.json`: a `!` pull. Accepted.** A sandboxed git cannot write the file, so a checkout or pull stops part-way. Ruled form: one fixed command from the main checkout on `main`, `git pull --ff-only origin main`, after the lead names the merge sha. It runs the repository's git hooks unsandboxed, as any unsandboxed git does (R-SBX-5). The lead's own workaround of 2026-12-21 (`git reset --soft` and an index reset to move `main` over a file it could not write) is not a ruled form and is not repeated: it leaves the work tree and HEAD disagreeing about a file the sandbox reads its own settings from.

## L13 and the lead's local `excludedCommands`: option (b), remove all four

The main checkout's gitignored `.claude/settings.local.json` holds `sandbox.excludedCommands` with `ps *`, `git worktree unlock *`, `git worktree remove *` and `git worktree prune *`.

**It reaches teammates (measured, 2026-12-22, from this seceng worktree session):** `ps -o pid=,comm= -p $PPID` ran and printed the `claude` process, while the control `sh -c 'ps … -p $PPID'` failed with `/bin/ps: Operation not permitted`. Split-pane teammates start in the main checkout and load its local file. So every teammate has these four unsandboxed commands. No managed setting is in force, so nothing makes Claude Code ignore them.

What each one lets a sandboxed session do:
- **`ps *`**: read every process's argv for this user. That includes every teammate's and the lead's `--lead-verify-key`, which S8 relies on the sandbox to keep private. On macOS, `ps -E`/`eww` adds the environment of this user's processes (any exported token). Read-only, but the output returns to the agent, and `github.com` is allowed. A full escape only if a compound command (`ps x; <cmd>`) or an env-prefix form runs whole under the exclusion: unmeasured.
- **`git worktree remove *`**: deletes any registered worktree, with `--force` uncommitted work included: another teammate's, or the metrics worktree. Worse, it is plausibly a full escape (unmeasured, unrun on purpose). Before removing, git checks the worktree is clean by running a child `git status` with `GIT_DIR` set to the worktree's admin folder. A sandboxed command can write that admin folder's files except `config.worktree` (the identity hook's own threat notes name `gitdir`; `commondir` sits beside it). Point `commondir` or the worktree's `.git` file at a folder holding a `config` with `core.fsmonitor=<cmd>`, and the unsandboxed child runs `<cmd>`. The `GIT_CONFIG_COUNT`/`GIT_CONFIG_PARAMETERS` env prefix is a second candidate, if the matcher accepts a prefixed command.
- **`git worktree prune *`, `git worktree unlock *`**: unsandboxed deletes of admin folders and lock files under `.git/worktrees/`. `prune --expire now` drops another live worktree's registration if its folder is not reachable. Smaller, but the same config-read surface as any unsandboxed git.

Ruling: **(b).** The four entries go: the lead removes them, or hands the Principal the edit, since no session edits a settings file. L13 stays as Addendum 2 rules it, and any `sandbox` key in `settings.local.json` is a FAIL. Teardown needs none of them: the teammate's `ExitWorktree` (Addendum 3) runs its git outside the sandbox by design, liveness is the shutdown approval plus `git worktree list` (S8), and a worktree left behind is one `!` command for the Principal (S8 step 5). Option (a) is refused: any exclusion applies to every teammate (now measured), and `git worktree remove` is the one command in the set that runs a child git against folders a sandboxed process can write.

## tests/db: E1–E3 (`db-suite-exceptions.md` @ 00c66ac65). All three accepted as CI-only, with one shared condition

**Shared condition.** Each local skip uses the skip rule pinned at 253b220c8. A test skips only when the fault itself is seen (`EPERM` on the socket `listen`; the Mach rendezvous refusal; `ps` refused) and `CI` is unset. With `CI` set, the same fault fails the test, naming the cause. It is never a guess from the environment. The red test for each skip site follows the 253b220c8 form. devops shows the eight files in CI with 0 skips, at the push that adds them.

- **E1, Unix socket bind (6 files): CI-only, accepted.** No `allowUnixSockets` entry. The paths are random per run under the shared `$TMPDIR`, so only a glob would fit. That would let any sandboxed session on this Mac, in any project, bind sockets there, and whether the key takes globs is unmeasured. A TCP parser would stop testing the socket's permission model, which is what these files exist for. What is lost: a teammate cannot see these six red before a build; CI's run is the evidence.
- **E2, Chromium (1 file): CI-only, accepted.** No `allowMachLookup` and no exclusion, for the PDF export's reason. When the lead's local pre-PR exception for new pages applies, this file may run as a `!` command for the Principal, under the PDF export's conditions: from the main checkout, at a sha the lead has pulled and named, in the container slot.
- **E3, `ps` (1 file): CI-only, accepted.** No `ps` exclusion (Addendum 4). Nothing on macOS reads a child's RSS without `ps` inside the sandbox. Fixed: `rssMiB` must not throw on an undefined stdout. The refusal is detected and handled by the shared condition, so a refused `ps` never shows up as a `.trim` crash.
- **Cause 2 (`secret-env.ts`): no objection.** It is harness-only (imported only by `tests/db/helpers/connections.ts` and its test), it removes names and never adds or allows one, and `check.ts` and the registry are unchanged.

## pre-pr under the sandbox (e7acc2fb0)

**Test env: accepted.** The pre-pr tests now pass `TMPDIR` to the child, and the gitleaks tests set an `XDG_CACHE_HOME`. `TMPDIR` is a path, not a secret. It is placed before the test's own `...env`, so each test still sets what it asserts on. The secret-forwarding test (`DEPLOY_KEY`/`GITHUB_TOKEN` = `LEAKED`) is unchanged in substance.

**WORKFLOW's `pnpm pre-pr` line: changed.** `$TMPDIR` is `/tmp/claude-501`, shared by every sandboxed session of this user in every project (measured). The ruled line stages two things there that the lead's shell then runs: the clean checkout pre-pr tests in, and the actionlint tarball, hash-checked and then unpacked into the step-log folder and run. A sandboxed session in any other project can list that folder, find the random-named folders and change files in them between creation and use. Mode 0700 does not stop it: it runs as the same user. What it gains is code run in the lead's sandbox, which can write the main checkout. That is a cross-project route this loop must not open. The window is the whole pre-pr run for the clean checkout, and the gap between hash and exec for actionlint.

Ruled form: the lead's sandboxed pre-pr keeps its temp files and cache inside its own checkout, which no other session can write (teammates are refused the main checkout, and other projects are refused this repo):
`TMPDIR="$PWD/temp/tmp" XDG_CACHE_HOME="$PWD/temp/xdg-cache" scripts/sandbox/pnpm_run.py pre-pr [--keys …]` from the main checkout root, with both folders created at mode 0700 first. `pnpm_run.py` then puts its lock folder under the same `temp/tmp`, which also closes the B-pnpm stall route for that run. `temp/` is gitignored.
- Measure at the lead's first run (unmeasured): the clean checkout's `git worktree add` under `temp/tmp` works, and no main-checkout test run (vitest, `run_tests.py`) collects files from `temp/tmp/**` (memory: vitest path filters sweep nested trees). If either fails, the fallback is the pre-pr run as a `!` command, not the shared `$TMPDIR`.
- General rule, C-99: nothing the lead's or a teammate's shell executes is staged in the shared `$TMPDIR`. Scratch that is only written and read back (test fixtures, logs no one runs) may stay there.

## E1 widened; pre-pr's clean checkout as a local clone

**E1, seven files plus one package test: accepted, the same as E1.** `import-couple-staging` joins the six. `packages/import/src/parser-client.test.ts` (`srv.listen(path)`, in the package suite) takes the same gate: it skips locally only on the `listen` `EPERM` with `CI` unset, and fails with `CI` set, with a red test in the 253b220c8 form. The CI evidence at that push covers the package suite too. No `allowUnixSockets` entry, as before.

**pre-pr: `git clone --local --no-checkout` in place of `git worktree add`. Accepted, inside the checkout only.** The worktree form fails because a sandboxed command cannot create `.git/worktrees/<name>` (lead, measured). The clone writes nothing under the repository's `.git`, and the clean-checkout properties hold: committed HEAD only, tracked files only, detached, full history for gitleaks and the cairn diffs.
- **Placement is the condition.** `--local` hard-links the object files, so the clone's object files are the main repository's object files: same inodes. In the shared `$TMPDIR`, any sandboxed session of this user, in any project, could open a linked object and rewrite it in place, changing the main repository's history under its hash. That is worse than the Addendum 6 route. So the clone goes under `$PWD/temp/tmp` (Addendum 6), which only the lead's shell can write, and the lead's shell already reaches `.git/objects`, so nothing is added there. If the clone is ever placed anywhere else, it takes `--no-hardlinks`.
- The clone's `.git/config` is written by the lead's shell alone, under the checkout. It carries no `core.hooksPath`, so no repository hook runs in the clean checkout. That is unchanged from the worktree form only if pre-pr never relied on a hook there; devops confirms.
- `fetch` of `refs/remotes/origin/main` from the local repository is as fresh as the lead's last fetch, the same as the shared refs of the worktree form.
- Cleanup with `rm -rf` must not follow links. A plain `rm -rf` on the clone's root does not follow them; no `rm -rf` of a path built from a value read inside the clone.

## Unit suite: 78 socket tests (`unit-suite-and-unix-sockets.md` @ 4a1895c9a)

**No `allowUnixSockets` entry: agreed.** The key takes exact paths (docs). The tests need a fresh private folder each, and a fixed path under the shared `$TMPDIR` would be bindable and connectable by every sandboxed session of this user, in every project. That is a socket the parser trusts by its path, placed where another project can take it first.

**Items 1 and 2 (CI plus the E1 gate): accepted, with the gate reading the fault once per file.** In 19 of the 33 parser tests the bind happens in a child (`parser exited 1`, `runner exited 1`), so the test never sees the `EPERM`. A gate keyed on a child's exit code would skip any child failure, the real one included. So:
- Each gated file probes once, before its tests: `listen` on a fresh `mkdtemp` socket under `$TMPDIR`. The tests skip only if that probe gets `EPERM` and `CI` is unset. With `CI` set, the same probe result fails the file, naming the cause. When the probe binds, every test runs, unchanged.
- Before gating, devops reads the child's stderr in one sandboxed run and shows it is the `EPERM` (now unmeasured). Any other cause is a separate break, not gated.
- The CI evidence at that push shows `@poly/parser` and `@poly/import` with 0 skips.

**Item 3 (a `!` run before each PR touching `apps/parser/` or `packages/import/`): not ruled.** It would run teammate code outside the sandbox before review, which R-SBX-5 limits to code already pulled and reviewed. It also proves nothing CI does not. The parser runs on Linux in production, and CI's Linux runner is the platform that counts for SC5 and SC7, not macOS. CI on the PR is the proof. If the lead wants a local run anyway, it follows the PDF export's conditions (main checkout, a sha the lead has pulled and named, after the diff's review), as a one-off, not a standing step.

## CI logs under `strictAllowlist` (devops-224, measured)

`gh run view --log[-failed]` asks `api.github.com` (allowed), which redirects to a pre-signed URL on `results-receiver.actions.githubusercontent.com` (refused), and the log itself sits on an Azure blob shard (`productionresultssa8.blob.core.windows.net`, the lead's reading).

Ruling: **the full log is a `!` read; no host is added.**
- `*.blob.core.windows.net` is refused. It matches every Azure storage account in the world, so any sandboxed command, in every project (the list is user-wide), could upload anything it reads to an account the attacker owns. A single shard name is not stable, so no exact entry works either.
- `results-receiver.actions.githubusercontent.com` alone is refused too. It gets no log while the blob host stays closed, and it is one more upload endpoint on the user-wide list for no gain.
- First read, sandboxed, `api.github.com` only: `gh api repos/{owner}/{repo}/actions/runs/<id>/jobs` (the failed job and step) and `gh api repos/{owner}/{repo}/check-runs/<job_id>/annotations` (the `::error` lines most failing steps print; whether ours do is unmeasured). Often enough to act on.
- Full log: the lead hands the Principal one `!` command from the main checkout, `gh run view <id> --log-failed > temp/ci-<id>.log`, then reads the file. A CI log can echo environment values and fixture secrets, so the file stays in `temp/` and is never committed (gitleaks would also trip on it).

## install.sh guard: no override (lint-poly99 red on 2159fe7d2)

Ruling: **the guard takes no switch. `POLY_INSTALL_TMP_OK` goes, and it does not join `ALLOW`.**
- **Why:** the guard protects the Principal's real run, the one whose temp files become root code on the box. An environment variable that turns it off is one line in a `!` command the lead hands over. That command can carry text a teammate wrote, and a teammate is exactly who the guard stands against. B-2's rule that `infra/ops` reads no test-only variable exists for this reason, and `ALLOW` is for keys of root-owned env files, which this is not. POLY-269, the box-side content check, is the real close. Once it lands, the temp folder holds no trust and the guard can be removed whole; it is not weakened before then.
- **The tests (devops-224 builds, qa-224 pins):**
  - Refusal tests run wherever they can. Locally under the sandbox, `install.sh` with the session's own `TMPDIR` (under `/private/tmp/claude-…`) must exit 2 with the guard's message, before any git or ssh. In CI, a `TMPDIR` inside the checkout must exit 2 the same way: the repo arm. Neither arm skips anywhere it can be planted.
  - Tests that need `install.sh` to get past the guard skip locally by the pinned rule. They skip only when the guard's own exit 2 and message are seen and `CI` is unset; with `CI` set the same result fails, naming the cause. They run in CI, where `TMPDIR` is outside both arms. The CI evidence shows them with 0 skips (the `provision` job runs `tests/infra/ops`).
  - lint-poly99 stays as it is and goes green once the variable is gone.
- **Cost:** the install tests do not run in a sandboxed shell. They were already broken there (22 ops errors on POLY-268), and CI is their proof.

## CI logs, revisited: the Principal calls log reading build-critical

Facts: the lead read `gh api meta --jq .domains.actions` on 2026-12-22. GitHub publishes `*.actions.githubusercontent.com` and 140 exact hosts `productionresultssa<N>.blob.core.windows.net` (N = 0–19, 30–49, 100–199). The refused hosts were `results-receiver.actions.githubusercontent.com` and one `productionresultssa<N>`.

Docs (settings-reference § `allowedDomains`, read 2026-12-22): an entry is an exact host, or `*.example.com` for subdomains, with an optional `:port`. "A `*` inside or at the end of a name, as in `example.*`, matches nothing." So `productionresultssa*.blob.core.windows.net` cannot be written. The choice is 140 exact entries or `*.blob.core.windows.net`. A `deniedDomains` entry only takes hosts away, and deny wins over allow, so it cannot narrow a wildcard down to GitHub's accounts. There is no narrower form.

**What the 141 hosts add for an attacker, beyond `github.com`:**
- **Write:** a storage account accepts a write only through a signed URL. An attacker can mint one for their own repository's run (artifact or results upload) and post anything a sandboxed command reads to it. They get no more than they have today through `github.com`: push to their own repository with a token they bring, or a gist with the Principal's readable token (R-SBX-3). The host list already gives no exfiltration barrier while `github.com` is on it.
- **Read:** fetch a payload the attacker staged, which `github.com` raw content already allows.
- **Domain fronting (unmeasured):** the proxy checks the host name only (docs warn of fronting). If Azure Storage's front end routes by the `Host` header across accounts, one allowed name could reach any storage account. That is again no more than the upload route `github.com` gives. It is still the reason the wildcard stays refused: with the wildcard, fronting is not even needed.
- **Which account a run uses:** GitHub picks the account and does not say how. Only the full published set is reliable.
- **Drift:** when GitHub changes the list, a log read is refused. That is fail-closed: the lead reports it and the Principal reruns the command below.

**Ruling: add the 141 exact hosts, port 443 only, to the user list. Not `*.actions.githubusercontent.com`. Never `*.blob.core.windows.net`.** The hosts are `results-receiver.actions.githubusercontent.com:443`, plus each `productionresultssa<N>.blob.core.windows.net:443` from `gh api meta`. If a log read is refused on another `*.actions.githubusercontent.com` host, that one exact host is added the same way, with an addendum.
- **L13 / S1:** the project list (S1) stays as it is; 141 lines would not be readable in `.claude/settings.json`. L13 admits a user host if it is in S1, or is exactly `results-receiver.actions.githubusercontent.com:443`, or matches `^productionresultssa[0-9]{1,3}\.blob\.core\.windows\.net:443$`. Anything else, the same host without `:443` included, is a FAIL. qa pins each arm and a near miss (`productionresultssa1.blob.core.windows.net` without a port, `x.blob.core.windows.net:443`, `evil-results-receiver.actions.githubusercontent.com:443`).
- **SECURITY:** once the Principal applies it, C-99's host list names the log hosts, and the GitHub-token limit says this changes no exfiltration reach. That is a SECURITY version bump and one PDF export, done at that time and not before.

**The settings change, for the Principal's own terminal** (not a `!` line; it writes `~/.claude/settings.json`). It needs `gh` and `jq`, and I have not run it:

```
f=~/.claude/settings.json; cp "$f" "$f.bak-$(date -u +%Y%m%dT%H%M%SZ)" && h=$(mktemp) && gh api meta --jq '[.domains.actions[] | select(test("^productionresultssa[0-9]{1,3}\\.blob\\.core\\.windows\\.net$")) | . + ":443"] + ["results-receiver.actions.githubusercontent.com:443"]' > "$h" && test "$(jq length "$h")" -ge 100 && jq --slurpfile add "$h" '.sandbox.network.allowedDomains = ((.sandbox.network.allowedDomains // []) + $add[0] | unique)' "$f" > "$f.new" && mv "$f.new" "$f" && rm -f "$h" && jq '.sandbox.network.allowedDomains | length' "$f"
```

Expect it to print 145 (the four hosts plus 141). The `test … -ge 100` stops it on an empty or short answer from `gh api meta`. Then, with no restart (the host list applies in the same session, as observed on 2026-12-22), the lead runs `gh run view <id> --log-failed` sandboxed and `probe.py lead`, where L13 must PASS.
