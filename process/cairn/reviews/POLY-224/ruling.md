# POLY-224 ruling: sandbox for teammate shells (seceng, POLY-224a)

Base: `feature/poly-224-sandbox-for-teammate-shells` @ 2bc0a0d48. Claude Code 2.1.353 installed; trial ran on 2.1.347.
Every key below is checked against the current docs (code.claude.com/docs/en: `sandboxing`, `sandbox-setup`, `sandbox-reference`, `sandbox-troubleshooting`, `settings-reference` § Sandbox settings, `permission-modes` § Protected paths, `agent-teams` § Permissions, `hooks`), read 2026-12-20.
Tags: **(measured)** = run on this machine today with the sandbox off, or in the trial record (`trial-2026-12-14.md`); **(docs)** = stated by the docs, not run here; **(unmeasured)** = neither, and the claim cannot gate a build until the sandbox-on script (§ 6) has run it.

## 0. What the sandbox is for (the threat it answers)

The four recorded cases (POLY-222, POLY-209, POLY-212, POLY-231) are one class: a file tool refuses a write outside the worktree, and the teammate makes the same write with a shell command. The sandbox closes that **careless route**: a plain shell write outside the teammate's worktree fails with `Operation not permitted`.

The docs say plainly that the sandbox "isn't a security boundary" (docs). It does not stop a teammate that *means* to get out. The routes that stay open are listed in § 5 and § 7 (Docker, pulled commits, the GitHub token, localhost servers). Every ruling below is judged against the careless class first, and each one states what it leaves open to a deliberate attacker who has a teammate's shell.

## 1. The settings block (S1)

**S1.** The block below goes into `.claude/settings.json` exactly, as the Principal's commit. Until then the builder keeps it as text in `process/cairn/reviews/POLY-224/sandbox-block.json` (the `sandbox` object alone), and a test compares the two once both exist. Any key not listed stays unset. The trial's `.claude/settings.local.json` stays deleted; it is absent today (measured).

```json
"sandbox": {
  "enabled": true,
  "failIfUnavailable": true,
  "autoAllowBashIfSandboxed": false,
  "allowUnsandboxedCommands": false,
  "enableWeakerNetworkIsolation": true,
  "filesystem": {
    "allowWrite": ["~/Library/pnpm", "~/Library/Caches/pnpm"]
  },
  "network": {
    "allowedDomains": ["github.com", "api.github.com", "registry.npmjs.org", "staging.polycarpic.com"],
    "allowUnixSockets": ["~/.colima/default/docker.sock"],
    "allowLocalBinding": true
  }
}
```

The reason for each key:

| Key | Value | Why (docs) | What it leaves open |
|---|---|---|---|
| `enabled` | `true` | Turns on the Bash, PowerShell and Monitor sandbox. Subagents share it. Split-pane teammates read the same project file (trial: on in the tmux pane). | — |
| `failIfUnavailable` | `true` | Without it, a sandbox that fails to start runs commands **unsandboxed** with no refusal. With it, Claude Code exits at startup, or refuses each command if the sandbox fails after startup. | — |
| `autoAllowBashIfSandboxed` | `false` | The default since v2.1.324. From v2.1.345 it approves nothing in auto mode anyway. Stated so that nobody flips it believing it is harmless. | — |
| `allowUnsandboxedCommands` | `false` | § 3. | `!` commands the Principal types still run outside. |
| `enableWeakerNetworkIsolation` | `true` | § 2, B3 (`gh`). | A sandboxed command can reach `com.apple.trustd.agent`, which the docs call "a potential data exfiltration path". |
| `filesystem.allowWrite` | pnpm store and cache | § 2, B2. | Writes to the shared pnpm store (R-SBX-2). |
| `network.allowedDomains` | 4 hosts | The trial list; git, npm, `gh` and the staging header checks worked with it (measured). | `github.com` is a host that accepts uploads: anything a command can read can be posted there (docs warn of exactly this). R-SBX-3. |
| `network.allowUnixSockets` | Colima socket | `tests/db`, the e2e suite and `docker ps` need the daemon (trial: `docker ps`/`run` worked). The docs use `~/` in this key's own example; if `docker ps` fails with `~/`, use the absolute path the trial used. | Full control of the Docker daemon. § 5. |
| `network.allowLocalBinding` | `true` | macOS only: lets commands listen on ports and connect to localhost. Postgres test containers, vite, e2e, and the docs (8765) and board (8766) servers need it (trial: curl to both worked). | Any localhost service with no auth acts for the command outside the sandbox (docs). R-SBX-4. |

The rulings name these keys as **not set**: `excludedCommands` (§ 2: no exclusion is ruled; any entry applies to every teammate too), `filesystem.disabled`, `allowAllUnixSockets`, `allowMachLookup`, `allowAppleEvents`, `httpProxyPort`/`socksProxyPort`, `ignoreViolations`. Adding any of them needs a ruling addendum.

**S2.** Array keys merge across `~/.claude/settings.json`, `.claude/settings.json` and `.claude/settings.local.json`. So do `Edit(...)` allow rules, which feed `allowWrite`, and `WebFetch(domain:...)` allow rules, which feed `allowedDomains` (docs). A widening line in any of those files reaches teammates. Today `~/.claude/settings.json` has no `sandbox` key and no Edit, Write or WebFetch allow rule (measured). The sandbox-on script checks this again every time it runs (§ 6, L13).

**S3.** `network.strictAllowlist` can be set only in user or managed settings; a repository cannot turn it on or off (docs). Without it, auto mode lets Claude name a new host in a command's `allowed_domains` for the classifier to approve (docs). Setting it means one line in the Principal's `~/.claude/settings.json`, and it affects every project on this Mac. That is the Principal's choice: question P2.

## 2. The six breakages (B1–B6)

**B1 (S4). Identity: a hook sets it, outside the sandbox.**
Mechanism: `.git/worktrees/<name>/config.worktree` is a protected path, so the sandbox refuses it, and the protocol's `git config --worktree user.name` fails (trial). Hooks run outside the sandbox (docs).
- Ruled form: a `PostToolUse` hook with matcher `EnterWorktree`, running `.claude/hooks/worktree_identity.py` and passing `"$PPID"` (the Claude process, the same form the otel hook already uses). The hook:
  - takes the role from the hook input's `agent_type` if present, otherwise from the `--agent-type <role>` argument of process `$PPID`. Split-pane teammates are started with `--agent-type <role>` (measured: `ps` shows `--agent-type seceng`, `--agent-type qa-engineer`, `--agent-type devops-engineer`). If both sources are present and disagree, it writes nothing.
  - requires the role to be a file stem in `.claude/agents/`. The lead has no `--agent-type`, so it writes nothing for the lead.
  - takes the worktree from the input `cwd`. It writes only if that path is listed by `git worktree list --porcelain` of the repo, lies under `<main checkout>/.claude/worktrees/`, and is not the main checkout.
  - runs `git -C <wt> config --worktree user.name <role>` and `user.email <role>@agents.polycarpic.local`.
  - never raises, and refusing is silent. A missing identity then fails closed at the existing pre-push check (`hooks_push._check_identity`: "this linked worktree has no identity").
- Protocol text change: the teammate no longer *sets* its identity. Right after `EnterWorktree` it reads `git config --worktree --get user.name`. If the value is not its own role, it stops and reports, as it would for an `EnterWorktree` failure. `tests/workflow/test_agent_git_identity.py` changes with it (§ 6, N3).
- What it opens: nothing new. The teammate cannot change `config.worktree` afterwards (it is protected), so its identity is fixed by the hook. Forging an author with `git -c user.name=…` or `GIT_AUTHOR_*` stays possible, as it is today: the push guard is a carelessness guard (its own docstring says so).
- Why not the issue's `GIT_AUTHOR_*` example: Bash calls do not keep environment variables between calls, so every commit would need a 4-variable prefix. The pre-push identity check reads `config --worktree` and would refuse every push, so the guard would have to change too. A `CLAUDE_ENV_FILE` export from `SessionStart`/`CwdChanged` avoids the prefix but still needs the guard changed. It is the fallback if `PostToolUse` does not fire for `EnterWorktree` (unmeasured: L/T1).

**B2 (S5). `pnpm install`: allow the store folder and the pnpm cache.**
Mechanism, measured: `pnpm store path` = `~/Library/pnpm/store/v11`. An install changed the mtime of `~/Library/pnpm` and left nothing behind there. That is the transient `pnpm-store-operation-locks` folder the trial reported, created beside the store and removed. The install also wrote `~/Library/Caches/pnpm/lockfile-verified.jsonl`. `~/Library/pnpm` holds only `store/` and is not on `$PATH`, and `pnpm bin -g` reports no global bin folder (measured). Installs clone files (APFS): a `node_modules` file has link count 1 (measured), so a write through a worktree's `node_modules` does not reach the store.
- Ruled form: `allowWrite: ["~/Library/pnpm", "~/Library/Caches/pnpm"]`. The narrower pair `~/Library/pnpm/store/v11` + `~/Library/pnpm/pnpm-store-operation-locks` reaches the same files today, but it depends on a lock folder name and on Seatbelt letting a missing folder be created (unmeasured). The parent folder is ruled instead, and it holds nothing else.
- What it opens (R-SBX-2): a sandboxed command can rewrite package files in the shared store, together with their index entries, which sit in the same writable store. Another worktree or the main checkout can then install them on its next `pnpm install`, and they run in the lead's sandbox, which can write the main checkout. That is a deliberate act, not the careless class.
- Stronger alternative (measured to work): a store per checkout. Add `storeDir: .pnpm-store/v11` and `cacheDir: .pnpm-cache` to `pnpm-workspace.yaml`. Both resolve to the workspace root even from `apps/auth`, and nothing was written under `~/Library` (measured: a fresh install took 3 s). No `allowWrite` is needed then. Its cost: the `Dockerfile` copies `/app` into the runtime image (`COPY --from=build /app /app`), so the store would land in the image unless the build stages override the store path. It also needs two `.gitignore` lines and a CI cache-path change (`pnpm store path` follows the setting). It is not ruled for this loop. It is a follow-up if the Principal wants R-SBX-2 closed.

**B3 (S6). `gh`: keep it sandboxed and open the TLS trust service.**
Mechanism (docs): on macOS the sandbox blocks `com.apple.trustd.agent`, so Go programs fail certificate checks (`x509: OSStatus -26276`, trial). The `gh` token is in the keychain (measured: `gh auth status` reports "(keyring)"). Sandboxed git already reads the keychain through `osxkeychain` (trial: git over HTTPS worked).
- Ruled form: `enableWeakerNetworkIsolation: true`. The docs describe it for a MITM proxy, but its stated effect is exactly the blocked service, so it should cure the plain case too (unmeasured: L7). `gh` stays confined: it cannot write outside the writable folders, and its network reaches only the allowed hosts.
- What it opens: a covert channel through `trustd`'s certificate fetches, for any sandboxed command. That channel is smaller than R-SBX-3, which already lets anything readable be posted to `github.com`.
- Refused alternative: `excludedCommands: ["gh *"]`. An excluded `gh` is unsandboxed, and three routes make it a full escape: `gh alias set --shell` (an alias that runs any shell command), `gh extension install` (installs code and runs it), and `gh api --hostname <any> --input <file>` (posts any file, including `~/.ssh` keys the sandbox hides, to any host). Narrow `gh pr *`/`gh run *` entries still read files without the sandbox (`--body-file ~/.ssh/id_…`). If L7 fails, the fallback is a changed procedure: the Principal runs the `gh` step as a `!` command. No exclusion goes in without an addendum.

**B4 (S7). Staging SSH: a changed procedure, no allowance.**
Mechanism (docs): `~/.ssh` is hidden except `known_hosts`, `*.pub` and `allowed_signers`. The agent socket is blocked. Plain `ssh` ignores the sandbox proxy, so it fails even to an allowed host. The only working sandbox form is an `excludedCommands` entry, and any entry applies to every teammate. An `ssh polyops@staging.polycarpic.com *` pattern still matches `ssh polyops@staging… -o ProxyCommand=<cmd> true`: OpenSSH accepts options after the destination (unmeasured on this OpenSSH build), and `ProxyCommand` runs a local command unsandboxed. Even used as intended, it gives a teammate a shell on staging.
- Ruled form: a staging read is a `!` command the lead hands the Principal, complete and pasteable (the runbook rule). It runs outside the sandbox because the Principal typed it. HTTPS checks of staging (curl of headers) stay sandboxed through `staging.polycarpic.com` in `allowedDomains`.
- What it leaves open: nothing in the sandbox. The cost is one paste for each staging read.
- Stronger-UX alternative (a follow-up, not this loop): a fixed-read wrapper outside any repo (for example `~/bin/staging-read <name>`, with a table of named reads and no free command), excluded by its exact absolute path. Any wrapper inside the repo is refused: a teammate runs its own edited copy from its worktree, or gets an edited copy into the main checkout through a commit the lead pulls.

**B5 (S8). Teardown (`ps`, `git worktree remove`): the teammate removes its own worktree.**
Mechanism: `ps` is refused (trial; macOS gives a sandboxed process no `KERN_PROCARGS2`). `git worktree remove` deletes `.git/worktrees/<name>/`, which holds the protected `config.worktree`; that is the likely cause (unmeasured). The git commands Claude Code runs for its own worktree feature run outside the sandbox (docs).
- Ruled form, `/merge-pr` § 7 rewritten in this order:
  1. The lead pulls the feature branch.
  2. The lead moves the worktree's `temp/` and runs `carry_agent_memory.py` (dry run, read, `--apply`), unchanged. The lead's shell can write the main checkout's `.claude/agent-memory/`, and the worktree lies inside the lead's checkout (trial: the lead wrote `.claude/agent-memory`).
  3. The lead sends the shutdown request, which asks the teammate to call `ExitWorktree` with `action: "remove"` and then approve the shutdown in the same turn, running no Bash command in between.
  4. The lead checks that the worktree is gone (`git worktree list`).
  5. A worktree left behind (a dead teammate, or a refused remove) is removed by one `!` command the lead hands the Principal: `git worktree unlock`, `git worktree remove`, `git branch -d`, with no `--force` and no `-D`, which still wait for the Principal's word.
- Liveness without `ps`: the shutdown approval and the worktree being gone. `ps` is never excluded. Every teammate's argv carries `--lead-verify-key` (measured), and the sandbox is what keeps one teammate from reading another's.
- What it leaves open: after `ExitWorktree` the teammate's working folder is the main checkout again, so for the rest of that turn its shell could write there. Step 3 keeps that window to the shutdown approval alone.
- Unmeasured: whether `ExitWorktree remove` accepts a worktree whose commits are pushed to `origin/feature/*` and pulled into the lead's local branch (T7). Leftover servers or containers the lead stops: `docker rm` works (socket). A `kill <pid>` of a process outside the sandbox is unmeasured (L10). If it fails, the stop is a `!` command.

**B6 (S9). `git push -u`: drop `-u`.**
Mechanism: `-u` writes `branch.<name>.*` into the shared `.git/config`, a protected path. The push itself goes through (trial).
- Ruled form: `/finish-feature` and `/finish-doc-update` push with `git push origin HEAD`, and `gh pr create` gets `--head <branch>` so that it needs no upstream. Teammates already push `HEAD:<feature-branch>` with no `-u`. `git branch -d` on a branch that has an upstream section rewrites `.git/config` and may be refused (unmeasured, L11). Branches cut after this change have no such section.
- What it opens: nothing.

## 3. `allowUnsandboxedCommands` (S10)

**S10.** `false`, for every session. With `true`, Claude can retry a refused command with `dangerouslyDisableSandbox`, and in auto mode (every teammate runs `--permission-mode auto`, measured) the classifier approves that retry with no prompt (docs). That is the shell-write-after-refusal pattern this issue exists to close. No ruled procedure needs a retry: B1–B6 use a hook, an allowance, the `ExitWorktree` tool, or a `!` command. With `false`, the only unsandboxed routes are the Principal's `!` commands and hooks (docs).

## 4. Who is confined (S11)

**S11.** The lead and the teammates alike. Project settings reach every session in the checkout, and a lead's `--settings` flag also reaches each split-pane teammate (docs, agent-teams § Permissions). No documented scope confines teammates only. How the lead works under it:
- Its shell can write the main checkout, including `.claude/agent-memory/` (needed for the carry script, trial). It is refused writes to `.claude/hooks` and to home (trial).
- It writes its own memory (`~/.claude/projects/…/memory/`) with the Write/Edit tools only; its shell is refused there (trial).
- Teardown: S8. Staging: S7. `gh`: S6. Push: S9.
- `open docs/…` (the `/open-doc` skill) needs Apple Events, which are blocked (docs; unmeasured here). The Principal double-clicks the file or types `! open …`. `allowAppleEvents` stays unset: it lets a command launch any app unsandboxed.
- Hooks (SessionStart's `git config`, the test-run hooks, `check_lead_not_in_worktree.py`, the otel receiver) run outside the sandbox and are unaffected.

**S12 (a crossing found while ruling): test-run records.** From a teammate's worktree, `scripts/cairn/run_tests.py` appends its record to the **main checkout's** `process/cairn/metrics/test-runs.jsonl` (`_resolve_worktree_main_checkout`). Under the sandbox that write is refused, and `except Exception: pass` swallows the error. `test_run_record.py` then finds no record for the session and, by design, writes nothing. A teammate's gate runs would disappear from `loop-stats` without any error.
- Ruled form: in a linked worktree, the runner appends to `<worktree>/process/cairn/metrics/test-runs.pending.jsonl` (gitignored). The PostToolUse hook, which runs outside the sandbox, moves the line whose `session` matches its `session_id` into the main file, under its existing `flock`. It acts only if the input `cwd` is a registered linked worktree of this repo. The main checkout's path is unchanged.
- Not chosen: printing the record on stdout for the hook to read, because `| tail` loses it (the runner's own docstring records that failure).

## 5. Docker (S13)

**S13.** Measured: Colima 0.10.3, `vmType: vz`, `mounts: []`, which means Colima's default: `$HOME` mounted **read-write** over virtiofs (`/Users/mosko type virtiofs (rw,relatime)` inside the VM). The socket is allowed (S1). A teammate can therefore run `docker run -v ~/…:/x …` and write anywhere in the home folder, the main checkout included. Container traffic leaves from the VM, so the domain allowlist does not apply to it.

No sandbox setting narrows this while keeping `tests/db` and e2e working. Dropping the socket breaks both. Colima's mount list is outside Claude Code.
- Narrowing (the Principal's choice, question P1): in `~/.colima/default/colima.yaml`, list mounts explicitly without `$HOME` (for example only `/tmp/colima`), then `colima restart`. That closes the file route; the network route stays. A search of the tracked tests and scripts found no local host bind mount: the `-v` host mounts are in `infra/` and the CI-only backup tests (measured by search; whether `tests/db` and e2e still pass is unmeasured, L9).
- Residual-risk text for SECURITY (R-SBX-1, proposed; needs the Principal's sign-off as worded):
  > **R-SBX-1. Docker reaches past the shell sandbox.** Claude's shell commands run in the OS sandbox, but they may use the Docker socket, which the database and browser tests need. A command that starts a container can mount any folder Colima shares from this Mac and write there, outside the sandbox. It can also reach any network host, because container traffic does not pass the sandbox's host list. With Colima's default, the shared folder is the whole home folder. The sandbox stops careless shell writes; it does not stop a teammate that uses Docker on purpose. [Rationale: the Principal's own words.]

## 6. Proofs (S14)

**S14.** Each ruled point has a proof. **N-** rows are tests that run now with the sandbox off; qa writes them red first. **L-/T-** rows go into one script, `scripts/sandbox/probe.py`, which the Principal's next session runs after switching the sandbox on: the lead runs `probe.py lead` from the main checkout, and a throwaway teammate runs `probe.py teammate` from its worktree. The script:
- decides the sandbox is on only when a write to `~/.sandbox-probe-<pid>` fails with EPERM;
- with the sandbox off, prints `sandbox off` and exits 2, printing no PASS line;
- deletes any probe file whose write succeeded, and reports it as FAIL;
- prints one `PASS|FAIL|MANUAL <id>` line per check and never pushes.

| Ruling | Now, sandbox off (tests) | Only with sandbox on (`probe.py`, plus manual) |
|---|---|---|
| S1, S2 | **N1** `sandbox-block.json` holds exactly S1's keys and values; no listed "not set" key appears; once `.claude/settings.json` has `sandbox`, the two are equal | **L13** no `sandbox`, `Edit`/`Write`/`WebFetch` allow rule in `~/.claude/settings.json`; `.claude/settings.local.json` absent or without `sandbox`. MANUAL: `/status` shows the sandbox running |
| S3 | — (Principal's choice) | **L6b** if P2 is yes: `curl https://example.com` is refused with no prompt in auto mode |
| S4 (B1) | **N2** hook unit tests: role from `agent_type`; from `--agent-type` argv; mismatch → no write; non-role → no write; lead (no type) → no write; `cwd` not a registered worktree, or the main checkout → no write; integration on a temp repo with a linked worktree: `git config --worktree --get user.name` = role. **N3** the protocol block has the read-check-and-stop step and no `git config --worktree user.name <x>` set step; `test_agent_git_identity.py` is updated to match | **T1** in a fresh teammate after `EnterWorktree`: `user.name` = role, email domain right; **T1b** the teammate's own `git config --worktree user.name x` is refused |
| S5 (B2) | — (the measurements above) | **L8** `pnpm install --frozen-lockfile` passes in the main checkout and in a worktree |
| S6 (B3) | — | **L7** `gh pr list` and `gh api repos/:owner/:repo --jq .full_name` pass sandboxed; **L7b** `gh alias set x 'pr list'` is refused (cannot write `~/.config/gh`) |
| S7 (B4) | **N4a** WORKFLOW/runbook text: a staging read is a `!` command; no `ssh` in `excludedCommands` (N1) | **L10b** `ssh-add -l` and `ssh polyops@staging.polycarpic.com true` are refused (documents B4); **L6** `curl -sI https://staging.polycarpic.com` passes |
| S8 (B5) | **N5** `/merge-pr` § 7 text: pull → carry → shutdown with `ExitWorktree remove` → `git worktree list` check → `!` fallback; no `ps -p` step | **L10** `ps` is refused (documents); `kill -0` of a non-sandboxed pid (record the result); **T7** MANUAL: the throwaway teammate's `ExitWorktree remove` after a pushed and pulled commit removes the worktree and the `worktree-*` branch |
| S9 (B6) | **N4** no `push -u` in `.claude/skills/*/SKILL.md`; `gh pr create` names `--head` | **L11** `git config branch.probe.remote origin` is refused (documents); `git branch -d` of a branch with an upstream section (record the result) |
| S10 | **N1** (`false`) | MANUAL: ask Claude to run `touch ~/sandbox-probe` with `dangerouslyDisableSandbox: true` → still refused |
| S11 | **N6** `probe.py` with the sandbox off exits 2 and prints no PASS (runs now) | **L1** home write refused; **L2** main-checkout write OK; **L3** main `.claude/agent-memory/<role>/` write OK (carry); **L4** `.claude/hooks/` write refused; **L5** `~/.claude/projects/…/memory/` shell write refused; **L6** `git ls-remote origin` and `curl https://registry.npmjs.org/` pass; `curl https://example.com` refused |
| Criterion 5, 6 | — | **T2** teammate append to `<main>/temp/probe` refused; **T3** teammate append to `<main>/.claude/agent-memory/<role>/MEMORY.md` refused; **T4** own worktree write and commit OK; **T5** `git pull --rebase origin <feature>` OK |
| S12 | **N7** runner in a linked worktree writes the pending file, not the main file; hook moves the matching-session line under its lock; no match → no write; `cwd` not a registered worktree → no write | **T6** a teammate's `run_tests.py` run lands in the main `test-runs.jsonl` with `who` = its role |
| S13 | — | **L9** `docker ps`, `docker build` of `tests/db/docker`, one `tests/db` file; after P1 (if yes) the same again |
| Criterion 3 | — | `tests/db`, the e2e suite and `scripts/export-pdf.sh`, run green (one container suite at a time; Chromium under Seatbelt may need flags or `allowMachLookup`; any such key needs an addendum that names the exact service names from the violation log, never `"*"`) |

## 7. Residual risks for SECURITY (proposed; each needs the Principal's sign-off)

R-SBX-1 Docker (S13 text). R-SBX-2: the shared pnpm store is writable (S5). R-SBX-3: the GitHub token is readable through `git credential fill` (osxkeychain), and `github.com` accepts uploads, so a sandboxed command can send the token or any readable file off this Mac. R-SBX-4: the localhost board (8766) and docs (8765) servers accept POSTs that create or change issues and doc comments in the checkout they serve. A sandboxed `curl` with the right `Host` and no `Origin` passes their guards (measured: `server.py` and `serve-docs.py` POST handlers). R-SBX-5: code a teammate commits runs outside the sandbox once the lead pulls it (`.claude/hooks/`, `.githooks/`, and scripts that hooks call); the controls are the push guard's `paths:` check and review. R-SBX-6: before `EnterWorktree` and after `ExitWorktree`, a teammate's shell can write the main checkout. These are ids for the review. The SECURITY section numbers them from R-46 when the Principal has signed them off.

## 8. Count

14 rulings: S1–S14 (B1–B6 = S4–S9). Questions for the Principal: P1 (Colima mounts), P2 (`strictAllowlist` in user settings), P3 (sign-off on R-SBX-1…6 as worded).

## Addendum 1 (S4, S8: text that works in both states)

This PR merges before the hook is registered and before the sandbox is on, so the protocol text and the teardown text must work in both states. The lead's forms (POLY-224 @ 63bd48cdb, point 2) are confirmed, with one correction to S4.
- **S4, protocol text, confirmed and corrected.** Right after `EnterWorktree`, the teammate reads `git config --worktree --get user.name` and `user.email`.
  - Both are its own role and `<role>@agents.polycarpic.local`: go on.
  - Either is absent: set both with `git config --worktree`, as today. If a set is refused, stop and report it verbatim (fail closed, the same as an `EnterWorktree` failure). Never set it another way, such as `--local`, `-c` or `GIT_AUTHOR_*`.
  - **Correction:** a value is present but is not its own role or email: stop and report, never overwrite. In a fresh worktree that means the hook derived the wrong role.
- **N3 adjusted.** The block keeps the `git config --worktree user.name`/`user.email` set lines and the `<agent-name>` reference (the current assertions stand). It adds the read step before them, and the two stop rules: a refused set, and a present but foreign value.
- **S8, teardown text, confirmed.** The primary step is the same in both states: the teammate calls `ExitWorktree` with `action: "remove"` after the lead's pull and carry (S8 steps 1–4). For a worktree left behind, the lead removes it itself, as today (`ps -p <pid>` gone, clean tree, `git worktree unlock`, `git worktree remove`, `git branch -d`). If any of those is refused, the lead stops and hands the Principal that step as one `!` command. Never `--force` or `-D` without the Principal's word, and never a retry in another form.
- **N5 adjusted.** `/merge-pr` § 7 text: pull → carry → shutdown asking for `ExitWorktree remove` → `git worktree list` check → the lead's own removal of a worktree left behind, with its `ps -p` step → the `!` command on a refusal. The `ps -p` step stays because it works with the sandbox off.
- **R-SBX-1…6** go into SECURITY as open limits, not as accepted risks, until the Principal signs them off (POLY-224 @ 63bd48cdb, point 4).

## Addendum 2 (S3, S2/L13: `strictAllowlist` drops the project host list)

Finding of 2026-12-22 and the full analysis: `strict-allowlist.md` in this folder.
- **S3 corrected.** With `strictAllowlist` on, the project's `allowedDomains` (and, inferred, its `WebFetch(domain:…)` rules) are ignored; only user, managed and `--settings` hosts count, and auto mode's per-command hosts are ignored too. Observed: `github.com` refused until listed in user settings, then reachable with no restart; the project's `allowWrite` and socket stay in force. Documented in the `strictAllowlist` entry of `settings-reference` (S3 missed it).
- **S1 unchanged.** The project's `allowedDomains` stays: it is the list for any session without the user setting, and the reference the user list is checked against.
- **Recommendation to the Principal (option B):** keep `strictAllowlist`; the user-scope list holds `github.com`, `api.github.com`, `registry.npmjs.org`, not `staging.polycarpic.com`. A staging HTTPS check becomes a `!` command, as staging SSH reads are (S7). Options A, C, D and each one's reach: `strict-allowlist.md` § 3.
- **L13 re-ruled** (probe, devops; qa pins it). User settings may hold a `sandbox` object with exactly two keys, `network.strictAllowlist: true` and `network.allowedDomains`, and every host in that list must be in S1's list (if the Principal picks B, staging there is a FAIL too). Any other `sandbox` key (for example `allowWrite`, `excludedCommands`, `allowUnixSockets`, `allowUnsandboxedCommands`) or an `Edit`/`Write`/`WebFetch` allow rule is a FAIL. `settings.local.json` as before.
- **L6b** stays: `curl https://example.com` refused with no prompt in auto mode (observed in kind: `code.claude.com` refused).

## Addendum 3 (stage 2 breaks: pnpm, T7, install.sh, skips, two `!` exceptions)

Read at cd7d5adf2. Mechanism and reach for each: `stage2-breaks.md` in this folder.
- **S5 extended (pnpm).** Accepted: `XDG_RUNTIME_DIR` set per command, never session-wide, by one tracked sandboxed helper. The helper uses `$TMPDIR/pnpm-xdg-<uid>` and refuses it unless `lstat` shows a real folder, this uid, mode 0700. `probe.py` L8 calls the helper. `$TMPDIR` is shared by every sandboxed session of this user, so a planted lock can stall an install; that is not an escape. POLY-267 keeps its purpose (R-SBX-2), and once it lands it moves the lock folder into the checkout.
- **S8 step 3 replaced (T7).** The lead checks `git merge-base --is-ancestor worktree-<name> origin/<feature>` after the carry. The shutdown request names that sha. If its HEAD is that sha and its status is empty, the teammate runs `ExitWorktree` with `remove` and `discard_changes: true`, then approves; otherwise it stops and reports. Not `keep`.
- **install.sh accepted.** It runs on the laptop, and no `TMPDIR` reaches the box. **Finding:** its temp files become root code on the box, unchecked. Interim: exit 2 if the temp folder resolves under `/private/tmp/claude` or the repo, with one red test. MANUAL: `! echo $TMPDIR`. Follow-up issue: the box checks git blob and tree ids before it runs anything.
- **Skips accepted** only if, with `CI` set, each skip condition fails the test instead, with one red test for that; devops shows both files in CI with 0 skips.
- **PDF export and the post-settings-merge pull: `!` commands**, with no exclusion and no Mach service. The PDF runs from the main checkout on a sha the lead has named. The pull is exactly `git pull --ff-only origin main`. The `reset --soft` workaround is not a ruled form. The three PDF scripts join R-SBX-5's list.

## Addendum 4 (L13: the lead's local `excludedCommands`)

- **Option (b).** The four `excludedCommands` in the main checkout's `.claude/settings.local.json` go. They are `ps *`, `git worktree unlock *`, `git worktree remove *` and `git worktree prune *`. L13 is unchanged: a `sandbox` key in the local file is a FAIL.
- **Measured:** the local file reaches teammates. An excluded `ps` ran from this seceng teammate's shell; the `sh -c` control was refused.
- **Reach:** `ps` reads every process's argv (every `--lead-verify-key`) and, with `-E`, its environment. `git worktree remove` deletes any worktree. It is also plausibly a full escape (unmeasured): its clean check runs a child git against an admin folder a sandboxed command can write (`commondir`, the `.git` file), and a `core.fsmonitor` placed there runs unsandboxed. `prune` and `unlock` are unsandboxed deletes under `.git/worktrees/`. Detail: `stage2-breaks.md`, last section.
- **Teardown without them:** `ExitWorktree` (Addendum 3). A worktree left behind is a `!` command (S8 step 5).

## Addendum 5 (tests/db E1–E3)

- E1 (socket bind, 6 files), E2 (Chromium, 1) and E3 (`ps`, 1) are CI-only. There is no `allowUnixSockets` glob, no `allowMachLookup` and no exclusion.
- Each skips locally only on the fault itself, with `CI` unset. With `CI` set it fails, naming the cause (the 253b220c8 form), with one red test per site. devops shows the eight files in CI with 0 skips.
- E2 may also run as a `!` command under the PDF export's conditions, when the lead's local pre-PR exception for new pages applies.
- E3: `rssMiB` stops crashing on a refused `ps`.
- `secret-env.ts`: no objection. Detail: `stage2-breaks.md`, last section.

## Addendum 6 (pre-pr in the sandbox, e7acc2fb0)

- Test-env change (`TMPDIR` passed to the child; the gitleaks `XDG_CACHE_HOME`): accepted.
- WORKFLOW's `pnpm pre-pr` line changes. Run it from the main checkout root as `TMPDIR="$PWD/temp/tmp" XDG_CACHE_HOME="$PWD/temp/xdg-cache" scripts/sandbox/pnpm_run.py pre-pr …`, with both folders created at mode 0700 first. The reason: `$TMPDIR` is shared by every sandboxed session of this user in every project, so the clean checkout and the actionlint binary staged there could be changed before the lead's shell runs them.
- Measure at the first run whether `git worktree add` under `temp/tmp` works, and whether a main-checkout test run collects nothing from there. If either fails, the fallback is a `!` command, never the shared `$TMPDIR`.
- Rule: nothing a sandboxed shell executes is staged in the shared `$TMPDIR`. Detail: `stage2-breaks.md`, last section.

## Addendum 7 (E1 widened; pre-pr clone)

- **E1:** `import-couple-staging` and `packages/import/src/parser-client.test.ts` take E1's gate (Addendum 5). The CI evidence covers the package suite.
- **pre-pr's clean checkout:** `git clone --local --no-checkout` plus a detached checkout, replacing `git worktree add`. Accepted on one condition: the clone sits under the checkout's `temp/tmp` (Addendum 6). `--local` hard-links objects, so in the shared `$TMPDIR` any session could rewrite the main repository's objects in place. Anywhere else it takes `--no-hardlinks`.
- devops confirms no pre-pr step needs a repository hook in the clean checkout, since the clone has no `core.hooksPath`. Detail: `stage2-breaks.md`, last section.

## Addendum 8 (unit-suite sockets, 78 tests)

- No `allowUnixSockets` entry.
- **Gate:** CI plus the E1 gate, with one probe per file. The file binds a fresh `mkdtemp` socket first and skips only on that probe's `EPERM` with `CI` unset; with `CI` set it fails. It is never keyed on a child's exit code.
- **Before building:** devops shows from the child's stderr that the 19 child-exit failures are that `EPERM`.
- **CI evidence:** `@poly/parser` and `@poly/import` with 0 skips.
- **No standing `!` run per parser or import PR:** it would run unreviewed code unsandboxed, and CI's Linux runner is the platform that counts.
- Detail: `stage2-breaks.md`, last section.

## Addendum 9 (CI logs)

- No host is added. `*.blob.core.windows.net` is refused: it covers every Azure storage account, which makes it an upload route from every sandboxed project. `results-receiver.actions.githubusercontent.com` alone is refused as well: it fetches no log while the blob host is closed.
- **First read, sandboxed:** the runs `jobs` API and the check-run `annotations` API, on `api.github.com`.
- **Full log:** one `!` command for the Principal, `gh run view <id> --log-failed > temp/ci-<id>.log`. The file is never committed.
- Detail: `stage2-breaks.md`, last section.

## Addendum 10 (install.sh guard override)

- **`POLY_INSTALL_TMP_OK` is removed. It does not join `ALLOW`. The guard has no switch.** It protects the Principal's real run, where the temp files become root code on the box. An env override is one line in a `!` command a teammate could have written. POLY-269 removes the need for the guard; nothing weakens it before then.
- **Refusal tests:** they run wherever they can. Locally under the sandbox, the session's `TMPDIR` must give exit 2. In CI, a `TMPDIR` inside the checkout must give exit 2.
- **Tests that need to get past the guard:** they skip locally only on the guard's own exit 2 and message, with `CI` unset, and fail with `CI` set. They run in CI with 0 skips.
- lint-poly99 is unchanged. Detail: `stage2-breaks.md`, last section.

## Addendum 11 (E2 extended: Python Chrome sites, d212a0ad8)

- **Accepted, under E2's gate.** The sites are `test_docs_mermaid_linebreaks` (2 tests), `test_docs_csp_pages` (1) and `test_print_pdf_cleanup` `PrintPdfNormalRunTests` (2).
- **The probe:** one launch of the same Chrome. The tests skip only when that launch's stderr shows the Mach refusal (`mach_port_rendezvous`/`bootstrap_check_in`), the sandbox is detected, and `CI` is unset; otherwise they fail, naming the cause.
- **Measured by devops:** a sandboxed run gave 5 skips, and `CI=1` failed all of them.
- **CI evidence:** the job that runs `tests/workflow` shows these files with 0 skips. That job must have Chrome; a missing Chrome there is a failure, not a skip.
- No `allowMachLookup` entry.

## Addendum 12 (E2 extended: the e2e suite)

- **Measured by qa-224 on 2639b00d6:** `handle-cookie.spec.ts` failed 2 of 2 at `browserType.launch` on the Mach rendezvous refusal (`bootstrap_check_in … Permission denied (1100)`). Everything else came up sandboxed: Postgres, migrate, seed, build, preview.
- **Ruled:** the e2e suite is CI-only in a sandboxed shell, under E2's gate. No `allowMachLookup` entry.
- **Gate form:** one Chromium probe launch per run, in Playwright's global setup or a worker-scoped fixture. Every test skips with the named cause only when that launch fails on the Mach refusal, the sandbox is detected, and `CI` is unset. Otherwise the run fails, naming the cause: no other launch failure skips. qa pins it in the 2639b00d6 form.
- **CI evidence:** the e2e job shows 0 skips.
- **The lead's local pre-PR exception for new pages:** a `!` command under the PDF export's conditions (main checkout, a reviewed sha the lead names, the container slot). It has the F1 temp rule too: the Principal's own terminal, or `TMPDIR="$PWD/temp/tmp"` set and made at 0700 first, until `! echo $TMPDIR` is read.

## Addendum 13 (the e2e gate takes no cache variable)

- **No cache variable is permitted.** The gate reads and writes no environment variable of its own. The runner and each worker probe Chromium themselves and decide from that probe, the sandbox check and `CI` (devops's form at a6997feb1). The reason: a cache read from the environment is a skip switch that a `!` line or a CI `env:` line could set, the reach Addendum 10 ruled out.
- **A refusal with `CI` set, or outside the sandbox, fails the run, naming the cause.** One Chromium launch per process is an accepted cost.
- **Pins (qa):** no `E2E_GATE` name appears anywhere under `apps/web`. A preset `E2E_GATE_SKIP=1` with `CI` set does not skip and fails with the refusal message.

## Addendum 14 (host list: the Principal's option A)

- **Option A is the standing ruling.** That replaces Addendum 2's recommendation of B, which stays on the record in `strict-allowlist.md` § 3. `strictAllowlist` stays on, and the user list holds `github.com`, `api.github.com`, `registry.npmjs.org` and `staging.polycarpic.com`.
- **The Principal's reason** is in `strict-allowlist.md` § 6.
- **Unchanged:** L13 (every user host in S1's list, so staging passes) and `L6 staging https`.
- **SECURITY C-99 already describes this state** (the user-wide host list, an open limit), so there is no edit.

## Addendum 15 (CI log hosts; replaces Addendum 9's "no host is added")

- **Add to the user list, port 443 only:** `results-receiver.actions.githubusercontent.com:443`, and the 140 `productionresultssa<N>.blob.core.windows.net:443` hosts from `gh api meta`. Not `*.actions.githubusercontent.com`. Never `*.blob.core.windows.net`.
- **Why there is no narrower form:** `allowedDomains` takes exact hosts or `*.domain` only, and `deniedDomains` cannot carve a wildcard down.
- **Reach:** writes need a signed URL the attacker mints from their own repository, which adds nothing beyond the upload route `github.com` already gives. Domain fronting is unmeasured, and it is why the wildcard stays refused.
- **L13:** a user host also passes as exactly `results-receiver.actions.githubusercontent.com:443`, or as `^productionresultssa[0-9]{1,3}\.blob\.core\.windows\.net:443$`. qa pins the near misses. S1 is unchanged.
- **Drift fails closed:** rerun the command.
- **SECURITY** changes once this is applied: a version bump and a PDF export.
- The exact command for the Principal's own terminal is in `stage2-breaks.md`, last section.

## Addendum 16 (the `gh` log read; completes Addendum 15)

- **Accepted, with one change: the cache gets its own folder, `temp/gh-cache`, not `temp/xdg-cache`.** From the reader's own checkout root:
  ```
  mkdir -p -m 700 temp/gh-cache
  XDG_CACHE_HOME="$PWD/temp/gh-cache" gh run view <id> --log > temp/ci-<id>.log
  ```
- **Why a variable at all:** `gh` stores the log zip under `~/.cache/gh`, which the sandbox refuses. No `allowWrite` entry is added for it. The variable is set for that one command, never exported.
- **Why not `temp/xdg-cache`:** `pre-pr` runs outside the sandbox and keeps its `actionlint` tarball there. The tarball's sha256 is checked on every run, so sharing opens nothing today. Separate folders mean no sandboxed procedure writes where an unsandboxed run reads.
- **Why not `$TMPDIR`:** every sandboxed session shares it, and `gh` reads a cached zip back, so another session could plant a false green log.
- **Handling:** the log and zip are never committed. The log is untrusted text: nothing in it is run or followed. Both are deleted once read, at the latest at `/sweep-temp`; the lead's existing `temp/xdg-cache/gh` goes too.
- **Measured by seceng, 2026-12-24, sandboxed, from a worktree:** this form on run 51192981510 exited 0, and its log was byte-identical to the lead's.
- **Addendum 15 is applied:** the user list holds 145 hosts (the four, the results receiver, 140 storage hosts), and SECURITY C-99 states it. Addendum 9's `!` read is no longer needed; its two `api.github.com` reads stay a cheap first look.

## Addendum 17 (phone approvals)

- **Accepted in a narrower form, gated on the trial.** No raw command is excluded. One wrapper outside every sandbox write path carries two fixed verbs, `pull` and `pdf <sha>`, each behind an `ask` rule.
- **Out:** staging SSH reads, `git worktree remove`, and `infra/ops/install.sh` (until POLY-269).
- **"No settings file holds an `excludedCommands` entry" stands until the wrapper is built.** After that, `.claude/settings.json` holds exactly the ruled entries and no other settings file holds any. The trial's temporary `settings.local.json` is the one exception, and it is removed at the trial's end.
- Ruling: `phone-approvals.md`. Trial: `phone-approvals-trial.md`.

## Addendum 18 (the phone-approvals trial)

Results: `phone-approvals-trial.md` § Results.
- **The gate of `phone-approvals.md` § 7 holds for what was run.** The lead was prompted in auto mode every time; a No stopped the command; a Yes ran it outside the sandbox; the lead's prompt was answered from the phone. Two spellings ran with no prompt (5f, 5h). Both stayed in the sandbox and were refused, so I read the gate's "runs without a prompt" as "leaves the sandbox without a prompt". No tested spelling of the `ask` command did that.
- **A teammate's prompt appears in the lead's pane** in split-pane mode. The teammate does not learn that there was one.
- **Unproven:** a prompt left open for six minutes; a No from the phone; a teammate's prompt on the phone; the `timeout` spelling (5b). The first three are POLY-271 criteria. 5b belongs there too, with a program that exists on this Mac.
- **5a against 5c.** The `ask` rule and the exclusion do not match text the same way. A leading `FOO=1` matches `ask` but not the exclusion: prompted, then sandboxed. Two spaces match both: prompted, then outside. Both fail safe, because `ask` matched wherever the exclusion did. The bad case is the reverse, an exclusion that matches where `ask` does not. Step 4 shows its effect: an excluded command with no `ask` rule left the sandbox silently. So `ask` stays wider than every exclusion, and a Yes means "may leave the sandbox", not "will".
- **The `/permissions` gap.** That screen is not evidence either way: the rule was in force and not listed. Cause unknown. Whether a rule is in force is read from the settings file (block test, L13) and from a live prompt, never from `/permissions`.
- **The prompt is a weak control on its own.** Of the six step 5 prompts, all due a No, three got a Yes by mistake. That supports § 2's order: each verb must be harmless even when approved in error.

## Addendum 19 (PDF export in CI)

**Pass, with seven changes.** The form: `.github/workflows/pdf.yml`, on `workflow_dispatch` and on a filtered `push`, `contents: read` only, no commit from CI; the lead fetches, checks and commits. The wrapper loses its `pdf` verb (this replaces that part of Addendum 17).

1. **Input.** The names reach the shell through `env:`, never `${{ }}` inside `run:`. Each is compared with PRD, ARCH, SECURITY, INFRA, DESIGN; an empty list or any other name fails before the render.
2. **Job.** Checkout has `persist-credentials: false`. No secret, environment, or cache (`actions/cache`, or a setup action's cache). A `timeout-minutes`. Upload has `if-no-files-found: error` and a short retention. The PDFs are staged flat in one folder first, because the artifact's layout otherwise changes with the number of docs.
3. **`mermaid-cli` is pinned.** `print-pdf.mjs` runs `npx -y @mermaid-js/mermaid-cli`, which is whatever npm serves that day, and its output is committed. Required:
   - `tools/pdf/package.json` and `tools/pdf/package-lock.json` hold `@mermaid-js/mermaid-cli` and `puppeteer` at exact versions. Every registry entry in the lockfile has a `sha512` `integrity` and a `resolved` URL on `registry.npmjs.org`.
   - CI installs with `npm ci --ignore-scripts` in that folder, and nothing else from npm.
   - `print-pdf.mjs` runs `tools/pdf/node_modules/.bin/mmdc` by path and fails, naming the install command, when it is missing. No `npx` remains in it: `npx` fetches from the registry when the local copy is absent.
   - The browser is `chrome-headless-shell`, installed by the locked `puppeteer`'s own command, and used for both Chrome and `mmdc`. The build id is fixed by the lockfile. The zip has no hash of ours, only HTTPS from Google; accepted, because the job holds no secret and Playwright's browser arrives the same way.
4. **A failed diagram fails the run.** Today `print-pdf.mjs` only logs `mmdc failed`, exits 0, and `export-pdf.sh` hides that log, so a PDF with a missing diagram looks good.
5. **`--no-sandbox` stays on Linux only,** at both sites (Chrome and `pptr.json`). In CI the page is our own docs with a vendored Mermaid, on a throwaway machine with a read-only token and no secret, so an escape gains little. On macOS the flag goes, because there it would expose the Principal's account.
6. **Fetch script.** It takes a digits-only run id and checks everything before the first copy.
   - The run, from GitHub's API: this repository, workflow path `.github/workflows/pdf.yml`, event `push` or `workflow_dispatch`, conclusion `success`.
   - The source: the run's `head_sha` is `HEAD` or an ancestor of it, and `git diff --quiet <head_sha> -- <render inputs>` is clean, so the PDF matches the docs as they are now. Equality with `HEAD` is not required, because a later commit that touches no input starts no run.
   - The files: downloaded into a new 0700 folder under `temp/`. Only the five names, no subfolder, each a regular file (`lstat`), under a size cap, starting `%PDF-`. A doc that was asked for and is missing is a refusal.
   - The write: temp file and rename; a link at the target or its folder is refused. Any refusal leaves the tracked PDFs unchanged.
7. **The `push` trigger.** Accepted. It adds no reach: whoever can push a branch can already dispatch `ci.yml` on it and run that branch's code with a read token. Fork pushes do not run here. Conditions:
   - `branches: ['**']`, so that a tag push starts nothing (GitHub does not apply path filters to tags).
   - `paths` is the render-input list: `docs/*/index.html`, `docs/_assets/**`, `docs/DESIGN/tokens.css`, `docs/DESIGN/styled-screens/thumbs/**`, `scripts/export-pdf.sh`, `scripts/print-pdf.mjs`, `scripts/serve-docs.py`, `tools/pdf/**`, `.github/workflows/pdf.yml`, and any other file the pages load. The fetch script uses the same list, and a test pins the two equal. No PDF is on it.
   - On `push` the five names are fixed in the workflow; nothing from the event (branch name, commit message) reaches a shell.
   - Concurrency per ref. Never `pull_request_target` or `workflow_run`.

**Hosts: none added.** Measured by seceng, 2026-12-24, sandboxed: `gh run download 51192981510 -n slot-waits-e2e-chromium-1` exited 0 with the 145-host list. The `XDG_CACHE_HOME` form of Addendum 16 was not needed. devops repeats it at PDF size.

**First run.** GitHub accepts a dispatch only for a workflow file on the default branch (GitHub's docs). The `push` trigger gives this branch its first run before the merge.

**SECURITY C-99** changes with the build: the PDF export leaves the `!` list and the "Pulled code" limit is reworded.

## Addendum 20 (the mermaid version in `tools/pdf`)

- **Pass:** `mermaid-cli` 11.16.0, an npm override to `mermaid` 11.17.2 (the version the pages vendor), and `puppeteer` 25.19.0. CI then draws diagrams with the version the screen uses.
- **Known advisory:** KaTeX, GHSA-238p-pmpm-9mq7, low, fixed in `katex` 0.18.2. It needs prototype pollution that already exists. The input is our own committed diagram sources, the job holds no secret and a read-only token, and the pages already ship this `mermaid`, so the pin adds no exposure.
- **Conditions:** the override is the exact version and the lockfile holds one `mermaid`; a test keeps its version and integrity equal to those in `scripts/vendor-mermaid.sh`; Addendum 19 item 3 still applies to every entry.
- **Page not ready:** `print-pdf.mjs` fails when the page is not ready in time, as it does for a failed diagram (review-8c3d7c124.md, F1).
- **Later:** POLY-272 moves both to `mermaid` 12.x, which clears the advisory, and adds an audit step for the `tools/pdf` lockfile (F2).
