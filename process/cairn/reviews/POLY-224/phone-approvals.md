# POLY-224: phone approvals, design ruling (seceng, 2026-12-24)

Tags: **(docs)** = stated in Claude Code's docs, read 2026-12-24; **(code)** = read in this repository; **(unmeasured)** = neither. An unmeasured claim gates nothing until `phone-approvals-trial.md` has run. Nothing here is built, and no settings file changes for it before the trial passes.

## 1. Ruling

The design is accepted in a narrower form. **No raw command leaves the sandbox. One small wrapper does, with fixed verbs, and every use has an `ask` rule.**

| Candidate | Ruling | Why |
|---|---|---|
| `git pull --ff-only origin main` | **In, as `outside pull`** | The raw text is unsafe (§ 2). Fixed inside the wrapper, it only moves the main checkout to GitHub's `main` |
| PDF export | **In, as `outside pdf <40-hex sha>`** | It runs only export scripts that are identical to `main`'s, from a fresh clone. The CI alternative is in § 6 |
| Staging SSH reads | **Out for now** | The key opens a login with password-free sudo, and its passphrase is typed at the Mac. From a phone the read fails unless that key stays loaded for hours, which is worse. Re-rule with a separate key that the box limits to one fixed status command |
| `git worktree remove` | **Out** | It needs a free argument, and git runs a child `git status` against folders a sandboxed command can write, so it is a likely escape (`stage2-breaks.md`, L13). The prompt would not show it. A leftover worktree does no harm and waits for the Mac |
| `infra/ops/install.sh` | **Out until POLY-269** | It puts root code on the box from a laptop temp folder with no content check. A phone prompt shows a command, not the code. Re-rule when the box checks content |

`allowUnsandboxedCommands` stays `false`, and `Bash(dangerouslyDisableSandbox:true)` gets no rule. The three commands ruled out stay own-terminal or `!` steps.

This replaces "no settings file holds an `excludedCommands` entry" with: **`.claude/settings.json` holds exactly the entries of § 4, and no other settings file holds any.** C-99 changes when it is built, not before.

## 2. Why no raw command

- **A pattern matches text, not a file or a folder (docs).** A teammate's working folder is its own worktree. There, `scripts/export-pdf.sh` is a script the teammate wrote, and `git pull` reads a `.git` file the teammate can rewrite to point at a config of its choice. The prompt shows the same words as an honest use.
- **The main checkout is writable by the lead's sandboxed shell.** `core.hooksPath` is `.githooks` (code), so a `post-merge` file placed there would run on a raw unsandboxed pull. An edit to `export-pdf.sh` would run on the next export.
- **`ask` is not a boundary (docs).** It matches the text Claude writes. A leading `VAR=x` and `timeout` are seen through; `bash -c '…'` or another path to the same program is not. When `ask` misses, auto mode's classifier decides alone.

So the prompt is the second control. The first is that each verb is harmless even if the prompt is missed.

## 3. The wrapper

One file, `/Users/mosko/.local/libexec/polycarpic/outside`, installed by the Principal from a reviewed sha. That folder is outside every sandbox write path. Its source is `scripts/sandbox/outside.py`. Requirements:

1. Starts with `#!/usr/bin/python3 -I`. It builds its environment from a fixed list (`HOME`, a fixed `PATH`, and a private 0700 temp folder outside `/private/tmp/claude*` and the repository) and passes nothing else on. It accepts exactly `pull`, or `pdf` and one `[0-9a-f]{40}`; anything else exits 2 before any other process starts.
2. **`pull`:** works on the main checkout by a fixed absolute path, never the caller's folder. It sets `GIT_DIR`, `GIT_COMMON_DIR` and `GIT_WORK_TREE`, and passes `-c core.hooksPath=/dev/null -c core.fsmonitor=false`. It refuses unless the branch is `main` and the tree is clean. It fast-forwards only, from the written-out GitHub URL.
3. **`pdf`:** makes a fresh clone from GitHub in the private temp folder and never reads the local repository's objects or refs. It refuses unless `scripts/export-pdf.sh`, `scripts/print-pdf.mjs` and `scripts/serve-docs.py` at the sha are the same blobs as on GitHub's `main`. It uses a free port and never reuses a running docs server, and a fixed Chrome path. It copies back only `docs/<DOC>/<DOC>.pdf`, following no link.
4. **`print-pdf.mjs` starts Chrome with `--no-sandbox` (code).** Outside our sandbox that leaves the page's scripts, a CDN's included, with no sandbox at all. The flag goes on macOS before `pdf` is used.
5. It prints the sha it acted on. Its tests plant a `post-merge` hook, an `fsmonitor` config, a caller's folder with a false `.git`, a changed export script, a linked output file and a bad argument, and each one is refused or has no effect.

## 4. The settings lines (for the Principal, after the trial and the build)

```json
"permissions": {
  "ask":  ["Bash(/Users/mosko/.local/libexec/polycarpic/outside *)"],
  "deny": ["Edit(~/.local/libexec/polycarpic/**)"]
},
"sandbox": {
  "excludedCommands": [
    "/Users/mosko/.local/libexec/polycarpic/outside pull",
    "/Users/mosko/.local/libexec/polycarpic/outside pdf *"
  ]
}
```

These join the keys already there. `ask` is wider than the exclusions, so no excluded form lacks a rule. `deny` keeps Claude's file tools off the wrapper. The block test and probe L13 pin `excludedCommands`, the `ask` rule and the `deny` rule exactly, and fail on an `excludedCommands` entry in the user or local file. The existing copy of the block, `sandbox-block.json`, changes in the same commit.

## 5. How the parts behave

- **Compound commands:** an exclusion applies only when the entries cover every command in the call. A `cd`, a redirection, a subshell or a substitution keeps it sandboxed. `ask` fires if any part matches **(docs)**.
- **`ask` against `allow` and the classifier:** the order is deny, ask, allow, and a more specific allow rule does not win. In auto mode a content rule such as this one goes to a prompt. A hook's "allow" does not skip it **(docs)**. "Yes, and don't ask again" therefore should not remove the prompt; the trial checks it.
- **Exception, mods:** without managed settings, an installed mod that answers `tool.check` can skip an `ask` prompt **(docs)**. No mod with that handler may be installed while this list is in use.
- **Teammates:** a teammate inherits the settings. The docs say its prompts appear in the lead session, without separating split panes from in-process mode. This project uses split panes, so whether the prompt reaches the lead, and so the phone, is **(unmeasured)**. Whatever the answer, no teammate needs a verb: the lead asks, and a teammate's prompt for one is answered No.
- **Another agent's message cannot answer a prompt (docs).**
- **The phone:** permission prompts stay open until answered **(docs)**, and the `claude` process must keep running on the Mac.
- **New reach:** whoever holds the Principal's claude.ai sign-in can approve these verbs. That person can already drive the session, and the verbs give them nothing more than § 3 allows. It is a new open limit for C-99 and needs the Principal's sign-off.

## 6. For the Principal

**PDF export could move to CI instead**, with the lead downloading the result. Then nothing leaves the sandbox for it, it needs no approval from the phone, and the wrapper keeps one verb. I recommend this if a CI job is acceptable; the build of `pdf` waits for that answer.

## 7. Gate

Build only if the trial shows all of: the `ask` command prompts for the lead in auto mode; No stops it; Yes runs it outside the sandbox; no spelling in step 5 runs without a prompt; and the lead's prompt can be answered from the phone. If any spelling runs unprompted, the design comes back here before a build. The ninth criterion also asks for a teammate's result: if its prompt appears only in its pane, that is recorded as the result and the criterion's wording goes to the Principal.
