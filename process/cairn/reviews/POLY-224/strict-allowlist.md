# POLY-224: `strictAllowlist` and the project host list (seceng, POLY-224f)

Base: `feature/poly-224-sandbox-stage-2` @ 7011a379e. Docs read 2026-12-22: `settings-reference` § `sandbox.network.strictAllowlist`, § `allowedDomains`, § `deniedDomains`; `sandbox-admin-config` § Limit how a repository can loosen Bash sandboxing; `sandbox-reference` § New hosts by permission mode.

## 1. The finding (2026-12-22, after the restart)

**Observed** (lead, POLY-224 comment of 2026-12-22; and this session):
- With `sandbox.network.strictAllowlist: true` in `~/.claude/settings.json`, no managed settings file, and the project block in `.claude/settings.json`: `gh` and `git ls-remote` were refused for `github.com` and `api.github.com` ("host is not on the allow list").
- The Principal added the four hosts to `~/.claude/settings.json`; both commands then worked in the same session, with no restart.
- This session's sandbox has the project's `allowWrite` entries (`~/Library/pnpm`, `~/Library/Caches/pnpm`) and the project's Colima socket in force (read from the session's sandbox configuration). So the project block is read; only its host list is dropped.
- A sandboxed `curl` to `code.claude.com` (not listed anywhere) was refused with no prompt in auto mode.

**Documented** (read 2026-12-22): the `strictAllowlist` entry says: "With this key on, Claude Code ignores a repository's allowlist entries and auto mode's per-command allowed domains." Ruling S3 read the scope line and missed this sentence. It is not the wider "repository loosening" mode of `sandbox-admin-config`, which needs managed settings and would also drop the project's `allowWrite` and socket (observed: it did not).

**Inferred, not measured:**
- `WebFetch(domain:…)` allow rules in the project file are dropped too ("a repository's allowlist entries").
- A host list passed with `--settings` counts as a non-repository source and applies under `strictAllowlist` (the entry lists `--settings` beside user and managed).
- `deniedDomains` from the project file still apply (the docs say deny lists merge from every source).

## 2. What the user-scope hosts give an attacker elsewhere

`~/.claude/settings.json` reaches every project on this Mac. The four hosts matter only in another project whose shell is **sandboxed**: in a project with the sandbox off, the shell already reaches every host. Whether any other project on this Mac turns the sandbox on is not read here (another project's files are outside this task) — the Principal knows.

For an attacker who controls a sandboxed shell in such a project (a malicious dependency, a poisoned README the agent follows):
- `github.com`, `api.github.com`: the biggest gain. The `gh`/git token is readable through the keychain (R-SBX-3), and with it the attacker can post any readable file as a public gist or to a repo, and push branches or open PRs on every repository the Principal's token reaches, polycarpic included (`main` is protected; a PR still needs a merge). This is the same reach polycarpic's own shell has; user scope spreads it to the other project.
- `registry.npmjs.org`: fetching packages (code to run inside the sandbox) and, if `~/.npmrc` holds a token, publishing. Low marginal gain: most JS projects need it anyway.
- `staging.polycarpic.com`: HTTPS to staging from this Mac's address. Staging sits behind an IP allowlist and Caddy basic auth (INFRA, ARCH §7.1), so if this address is allowlisted the attacker reaches the basic-auth prompt, and past it only with that password. No staging SSH credential is readable from the sandbox (`~/.ssh` hidden, agent blocked). Whether the basic-auth password or a staging session cookie is readable by a sandboxed command depends on where the Principal keeps them (unmeasured). Every unsandboxed process on this Mac already has this reach, so the marginal gain is small. The cost of removing it is also small, so least privilege decides: it is the one host only polycarpic needs.

## 3. Options for the Principal

| | Mechanism | Attacker's reach | Daily cost |
|---|---|---|---|
| **A. Keep `strictAllowlist`, user list = the four hosts** (today) | Only user and managed hosts count. Repo host lists and auto mode's per-command hosts are ignored. | Four hosts from every sandboxed project. A teammate commit that adds a host to `.claude/settings.json` does nothing. The classifier cannot approve a new host. | None. |
| **B. Keep `strictAllowlist`, user list = `github.com`, `api.github.com`, `registry.npmjs.org`** (recommended) | As A, staging removed. | As A, without staging. | A staging HTTPS check (`curl -sI https://staging.polycarpic.com`) becomes a `!` command, like the staging SSH reads already are. A few pastes per deploy. |
| **C. Drop `strictAllowlist`** | Project list applies (user scope back to no hosts). A host outside it, in auto mode: Claude names it in the command's `allowed_domains` and the classifier approves or blocks it with the command. | Polycarpic's four hosts plus **any host the classifier approves**: a judgment, not a list, and every teammate runs in auto mode. A committed host in `.claude/settings.json` widens every session after the lead pulls it. Other projects get nothing from this repo. | None; some prompts or refusals for unlisted hosts. |
| **D. `strictAllowlist` and the four hosts in a polycarpic-only `--settings` file** | A file outside every repo and every sandbox-writable folder, passed at launch (`claude --settings <file>`, an alias); the lead's `--settings` reaches split-pane teammates (agent-teams). User scope keeps nothing. | As A, inside polycarpic only. Other projects lose `strictAllowlist`. | An alias. **Fails open and silent**: a launch without the flag is option C with no warning. Unmeasured that `--settings` hosts apply under `strictAllowlist`. |

**Recommendation: B.** It keeps the property that matters most here — no host can be added by a commit or by the classifier — and takes away the one host other projects never need. A fails safe too, but gives staging to every project for no work saved that a `!` command does not cover. C trades a fixed list for a per-command judgment in auto mode, which is the kind of approval this issue exists to remove. D is narrower on paper but fails open on a forgotten flag; reconsider it only if a second polycarpic-only host is ever needed.

## 4. The project's `allowedDomains` block

**Keep it.** It has no effect while `strictAllowlist` is on, but it is the list that applies to any session without the user setting (another machine, a fresh account, option C), and it is the ruled list the user-scope hosts are checked against. C-99 states that it is inert under `strictAllowlist`. Under B it keeps `staging.polycarpic.com`: removing staging from the project list too would make the off-strict fallback refuse header checks that work today, for no gain.

## 5. Probe L13 is now wrong

L13 fails on any `sandbox` key in user settings, so it reads FAIL with P2 in place. Re-ruled in Addendum 2 (`ruling.md`).

## 6. The Principal's choice (2026-12-22): option A

The Principal chose **A**: keep `strictAllowlist`, and the user list stays at the four hosts, `staging.polycarpic.com` included. They were given § 2's mechanism and reach first. Their reason, as relayed by the lead: the lead's unattended staging HTTPS check after a deploy is a common flow, and B's gain is small against one paste per check. seceng's recommendation was B, as given in § 3, and stays on the record. Standing state: staging is reachable from every sandboxed project on this Mac. SECURITY C-99 already states this, and it stays an open limit until the P3 sign-off moves the limits to accepted risks with the Principal's own rationale. Probe L13 and `L6 staging https` are unchanged.
