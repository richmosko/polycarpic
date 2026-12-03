# POLY-79 — security read of the draft ruling

Author: seceng. Base: d3cfc471. Three reads of the architect's draft ruling, each against the draft text named by its sha256:

| Part | Questions | Draft sha256 |
|---|---|---|
| 1 | §0, Q2, Q3, Q4 | ca804b4a01c79df4dbb1a9022f0edc47dad0fca0730b4f5868a05fd0c8ee8ff6 |
| 2 | Q5, Q6 | ca804b4a01c79df4dbb1a9022f0edc47dad0fca0730b4f5868a05fd0c8ee8ff6 |
| 3 | Q2 option: the pre-push hook | b947b3016169e6a2683f62f17f85e153956c31d66dd26cfefa2224769008d21d |

## Part 1 — §0, Q2, Q3, Q4

Read against the code at d3cfc471: `scripts/cairn/cairnlib/guards.py`, `.githooks/pre-commit`, `.github/workflows/ci.yml`, plus `estimate.py`/`flow.py` for Q4.

### §0 — Agree. One addition.

- Confirmed: `.githooks/` holds only `pre-commit`, which execs `cairn guard-commit`; `--no-verify` skips it. No workflow under `.github/` names `guard-push` or `guard-commit` (grep, zero hits). The `cairn` job runs `cairn check`; the `guard` job runs pins, run-expr, experiments, bidi, gitleaks.
- Confirmed: both `_files_touched_by_author` and `_files_added_by_author` match `%an` exactly. A commit made under any other name is never attributed to the assignee.
- **SECURITY does not rely on either guard.** No mention of `guard-push`, `guard-commit`, the pre-commit hook or `hooksPath` in `docs/SECURITY/index.html`. Nothing there needs to change.
- **Addition the draft misses:** `guard-push` reads `paths:`, `assignee:` and the sibling set from the **working tree it is auditing**. The assignee can edit their own issue file (TRACKER already puts it in `paths:`) to widen `paths:`, delete `paths:` (guard drops to warn-only, exit 0), or set `assignee: "@x"` (guard exits 0 as "human"). A hand-written sibling file with the same `parent`/`assignee` and `paths: ["**"]` widens the union to everything. So the guard is self-scoped by the party it audits. This is harmless for a careless actor and decisive for a hostile one. It matters for Q2's CI option (below).

### Q2 — Agree with keeping the per-commit rule and adding the merge check. Two conditions apply.

1. **The combined-diff check must also feed `_files_added_by_author`, not only the touched set.** That function is also `--no-merges`. A hand-off added inside a merge resolution escapes the POLY-80 principle-3 check today, by the same hole.
2. **Tests that must be shown red on the fault before the build is accepted:** (a) an evil merge by the assignee that adds an out-of-scope file neither parent had → `guard-push` exit 1; (b) the same with a new file under `process/` that is not a tracker record → refused as a leaked hand-off; (c) a conflicted merge of `main` whose resolution takes one side verbatim → passes. Assert the exit code and the path named in stderr, not just "fails".

**What CI would buy.** It makes the check impossible to *forget*: a careless agent that never runs `guard-push`, and the lead's own commits, get audited on every PR. It buys nothing against a hostile agent, for two reasons. The author name is forgeable, and the scope comes from the tree under audit (§0 addition). An agent can neuter the check in the same PR by editing its own issue file.

**Condition if the Principal takes the CI option:** CI must read `paths:`, `assignee:` and the sibling set from the **merge-base** version of `process/cairn/` (`git show <base>:<path>`), never from the PR head. Otherwise the CI check is as skippable as the local one. A new issue that does not exist at base then has no scope and is warn-only, so the build has to decide that case explicitly.

**Can attribution be made to hold? Not between agents on this machine.**
- The pusher's GitHub identity does not separate agents. Every agent and the lead push with the same deploy key, so GitHub sees one actor.
- Per-agent commit signing (SSH signing keys, a committed `allowed_signers` file, CI checking `%G?` = `G` and mapping key → agent) would need each agent's private key to be unreadable by the others. All agents run as the same OS user, so any agent can read every key and sign as anyone.
- The one split that *can* hold is Principal vs machine: a key that needs the Principal's presence (hardware key, or ssh-agent confirm) for the Principal's commits.
- None of this is worth building for POLY-79. The controls that hold against a hostile agent remain branch protection, the strict required check, gitleaks over every commit, and review.

### Q3 — MERGE_HEAD baseline: agree, with three conditions. Own-file and sibling allowance: agree.

Tried to break it:

- **Forged MERGE_HEAD.** Holds as the draft says. `git commit` makes the forged sha a real parent. The exempted headers are only those already present in an accepted parent. A teammate's uncommitted hunk is in no commit, so it stays counted.
- **"Pushed" is not verified — condition 1.** `git for-each-ref --contains <sha> refs/remotes/origin` checks **local** refs. Any actor can create `refs/remotes/origin/anything` with `git update-ref` or `git fetch . <sha>:refs/remotes/origin/x` without pushing, and refs are shared across all worktrees. A teammate's committed-but-unpushed commit can be made "pushed" in one command. That needs intent, not carelessness, and the same actor could use `--no-verify` anyway, so it gives a hostile actor nothing new. The ruling and TRACKER text must say "reachable from a remote-tracking ref", not "pushed". The guard must not be described as checking publication.
- **Parent pushed to a throwaway remote branch by the same actor.** To get a foreign comment into a pushed commit, the actor must first commit it, and that commit runs `guard-commit` (or uses `--no-verify`). A careless actor does not do this by accident. Nothing new for a hostile actor. Branch protection does not cover non-`main` branches, so the throwaway push is possible. It leaves a visible remote branch.
- **Stale remote-tracking ref.** A stale ref only points at a commit that was fetched from origin at some point. The only risk is a branch deleted on origin whose local ref survives. Its headers were published once. Acceptable.
- **Octopus.** Fine if every line of MERGE_HEAD is parsed and each is checked on its own. **Test (red on fault):** an octopus merge where one parent is unreachable from any remote-tracking ref, and the foreign header exists only in that parent → refused.
- **Condition 2 — read MERGE_HEAD via `git rev-parse --git-path MERGE_HEAD`, never `.git/MERGE_HEAD`.** In a linked worktree `.git` is a file, and MERGE_HEAD lives in `.git/worktrees/<name>/`. A literal path fails open to "no merge" in every teammate worktree. That fails closed here (refuse), so it is not a hole, but the fix would silently not work where teammates merge. **Test:** the conflicted-merge-of-main case run inside a **linked worktree**, not only the main checkout.
- **Condition 3 — scope.** The correction is keyed on MERGE_HEAD only. `CHERRY_PICK_HEAD`, `REVERT_HEAD` and `--squash` keep today's HEAD-only rule. Say so in the ruling, so nobody extends the exemption by analogy later without a review.
- **Existing limit, unchanged by this design:** the guard counts comment **headers** only. Editing the body of another author's existing comment is invisible to it. This is not introduced here, and I am not asking for it in POLY-79.
- **Tests that must be shown red on the fault:** (a) a foreign header that is in neither parent, typed into the conflict resolution → refused, assert the author named; (b) MERGE_HEAD forged to a local-only sha that carries a foreign header → refused; (c) the octopus case above; (d) the conflicted merge of `main` in a linked worktree → passes (the positive case).

**Own-issue-file and sibling allowance — agree.** It adds nothing a careless or hostile actor did not already have, because TRACKER puts the own file in `paths:` already. The real exposure is the §0 addition (self-scoping through that same file), which the allowance neither creates nor fixes. Keep the draft's exclusions: no parent file, no `archive/issues/<ID>.md`. **Test:** a commit by the assignee touching the **parent's** issue file still fails, as the positive case for the exclusion.

### Q4 — `status: done` refuses in a linked worktree; no done-flip exemption: agree, with conditions.

- **Agree there should be no done-flip exemption.** Any teammate can make a status-only commit, so the exemption is a hole in an attribution guard, and the history would still be false.
- **Condition 1 — refuse in the shared write path, not only `cairn set`.** `status: done` is also written by `cairn close` (`estimate.py:533`) and through `flow.py:459`, and the board server's `POST /api/issue` may reach the same path (not verified). Put the refusal where the frontmatter write happens, or in each of those entry points, with one test per entry point.
- **Condition 2 — test the location of the data dir, not the cwd.** `--data-dir` exists. Two failure cases:
  - The lead in the main checkout runs `cairn set --data-dir <worktree>/process/cairn …` and then commits with `git -C <worktree>`. The cwd check passes, and the commit is made under the teammate's name: the exact a771961 failure.
  - The reverse case (a worktree cwd with the main checkout's data dir) writes to the main checkout, which is harmless for identity.
  - So run `--git-dir` vs `--git-common-dir` with `cwd=data_dir`.
- **Stronger option, same cost class:** in `guard-commit`, refuse a commit in a linked worktree whose staged diff changes `status:` to `done` in any issue file. That catches a hand-edit committed with `git -C`, which no cairn-side refusal can see. It is skippable like every hook, so it guards against slips only. I recommend it over the skill-text `-c` identity, which the draft rightly calls redundant.
- **Tests that must be shown red on the fault:** `cairn set status=done` and `cairn close` in a linked worktree → non-zero, file unchanged; the `--data-dir`-into-a-worktree case → non-zero; the main checkout → passes.

### Not verified

- Whether the board server's `POST /api/issue` can set `status: done`, and whether `flow.py:459` is reachable from an entry point other than `cairn set`.
- That `git log --cc --name-only` lists a file added only in a merge. That is git's documented behaviour; I did not run it.
- That `git cherry-pick --continue` runs `pre-commit`. This only matters for Q3 condition 3's wording.
- The draft's claim that clean merges run `pre-merge-commit` and not `pre-commit` matches git's hook documentation. I did not measure it.
- I did not review Q1, Q5 or Q6 here; Q5 and Q6 are in Part 2.

## Part 2 — Q5, Q6

Read against the code at d3cfc471: `.claude/hooks/_test_run_shared.py`, `.claude/hooks/test_run_guard.py`, `docs/_assets/mermaid-init.js`, `scripts/serve-docs.py`, `scripts/cairn/cairnlib/server.py`. The draft's sha256 was re-taken after re-reading and is unchanged from the §0–Q4 read.

### Q5 — allow-list of `discover` start dirs: agree, with two conditions

This hook limits test-run cost. It is not a security control. A hostile teammate can still run the cairn suite through a wrapper script, a symlink or `bash -c`. So the test is whether a careless command can reach the cairn suite by accident. Read against `_test_run_shared.py` at d3cfc471.

- **Condition 1: check every runner invocation on the line, not only the first.** `find_runner_invocation` returns the **first** match, and `is_full_suite_run` judges only that one. Today that is safe, because any `discover` refuses. With an allow-list, `python3 -m unittest discover -s tests/infra/ops && cd scripts/cairn && python3 -m unittest discover -s tests` passes on the first invocation, and the second (the cairn suite) is never looked at. **Test that must be shown red on the fault:** that chained line → refused.
- **Condition 2: exactly one start dir.** argparse keeps the **last** `-s`. `discover -s tests/infra/ops -s tests` from `scripts/cairn` would pass a first-match parser and run the cairn suite. A positional start dir together with `-s` is the same problem; I did not check which one unittest uses. Refuse any command that gives more than one start dir, in any mix of forms. **Test (red on fault):** both the two-`-s` shape and the positional-plus-`-s` shape → refused.
- Agree with the draft's rules for `..`, absolute paths and exact match after normalising. `$VAR`, globs and `-s=x` give tokens that match no entry, so they are refused: the hook fails closed. The `run_tests.py` backstop is not affected. A symlinked `tests/infra/ops` is deliberate evasion, as the draft says.

### Q6 — CDN Mermaid: confirmed. The bigger problem is that the docs server takes any cross-site POST.

**Confirmed from the code.**
- `docs/_assets/mermaid-init.js` builds a module that imports `https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs`. That is a floating major version with no integrity check, set to `securityLevel: "loose"`. It is the only third-party URL anywhere in `docs/`.
- `scripts/serve-docs.py` serves `docs/` on `127.0.0.1:8765` and sends no Content-Security-Policy. `POST /api/comments` appends `## §<section>\n\n<body>` to `docs/<DOC>/comments.md`, for PRD, ARCH, SECURITY or DESIGN.
- The comment files are **not tracked** (`.gitignore:75`). The draft left this open.

**What a hostile Mermaid release, or a compromised jsdelivr, could reach.** Its script runs as same-origin code on every doc page.
- It can read everything under `docs/`, the SECURITY threat model included, and send it anywhere. No CSP limits where scripts can connect.
- It can write any text into a `comments.md`. `/refine-doc` hands that file to an agent as instructions to apply to the doc. So a hostile comment is a **prompt injection into an agent that has write access to the repo**. Review of the resulting doc PR is the only control after that.
- It cannot leave `docs/`: the `doc` whitelist and the section-id pattern hold, and nothing in the docs server writes code.

**Finding beyond the draft: the CDN is not needed for this attack.**
- `do_POST` checks no `Origin`, no `Host` and no `Content-Type`. It runs `json.loads` on any body.
- Any website open in the Principal's browser while `/serve` runs can send a no-preflight `fetch("http://127.0.0.1:8765/api/comments", {method:"POST", mode:"no-cors", body:'{"doc":"SECURITY",…}'})`. That reaches the same prompt-injection path.
- The cairn board (`server.py` `do_POST` → `/api/issue`, `/api/issue/<id>`, `/api/record/<id>`) parses bodies the same way. I saw no Origin or Host check, though I did not read the full handler. So a web page could create or change tracker issues, which agents then read as assignments.
- No Host check also leaves both servers open to DNS rebinding, which lets a site **read** the docs and the board as well.
- Chrome's newer local-network-access prompt may block some of this. I did not verify that, and other browsers do not have it.

**Weighing the two fixes.**
- **Pinned, vendored bundle (draft's A): agree,** on one condition: `vendor-mermaid.sh` checks the download against a committed sha256, taken from npm's published `dist.integrity` for that exact version, before writing the file. A bump is then a reviewed diff with a provable source. This removes the third-party fetch, for `file://` viewing too.
- **CSP `script-src 'self'` on the docs server:** take it as well, but not instead of vendoring. On its own it just breaks rendering while the CDN import exists. Add `connect-src 'self'` so a bad script cannot send data out. It covers served pages only, not `file://`. It is about 5 lines plus one test.
- **The fix that closes the larger hole:**
  - Both local servers refuse a POST whose `Origin` is present and is not their own loopback origin, or whose `Host` is not `127.0.0.1:<port>` or `localhost:<port>`.
  - They require `Content-Type: application/json`, which forces a CORS preflight that neither server answers.
  - That is about 10 lines per server. Tests that must be shown red: a POST with a foreign `Origin` → 403; a `text/plain` body → 415; a foreign `Host` → 421; the same-origin POST still → 200.
  - My recommendation: do this in POLY-79 for the docs server, and file the board server's fix as its own issue unless its `paths:` are already in this loop.
- `securityLevel: "loose"` lets diagram source attach click handlers. Our diagram sources are our own docs, so this is low risk. Switch to `"strict"` unless a doc uses `click` (not checked).

### Not verified

- Q5: whether unittest prefers the positional start dir or `-s` when both are given; condition 2 refuses both, so it does not matter.
- Q6: no cross-site POST was actually sent; this is from reading the handler code. Not checked: whether Chrome's local-network-access prompt blocks it, the board server's full request path for an Origin/Host check elsewhere, whether any doc uses Mermaid `click`.

## Part 3 — the `pre-push` hook option (Q2)

Verdict: **agree with building it, with conditions 1–4 below.** Condition 1 is not optional. Without it, the hook checks almost nothing on today's loops.

What the hook can and cannot do: it stops a careless push that went ahead despite a refusal, which is the POLY-150 case. It does nothing against an actor who uses `--no-verify`, forges the author name, or forges a remote-tracking ref. The draft says the same.

### 1. Pusher and author names do not match assignees today — blocking

The assignee field in the tracker holds **role names**: `seceng`, `qa-engineer`, `architect` and so on. Every assignee value in `process/cairn/issues/` is a role name or `null`. Commits on the current suffixed loops carry **suffixed** author names: `qa-100`, `qa-engineer-150`, `seceng-97`, `architect-149` (`git log --since=2026-11-15 --format=%an`). My own worktree identity is `seceng-79`, set as the lead's brief told me.

`guard-push` matches `%an == assignee` **exactly**. So the commits of a suffixed teammate are never attributed to anyone, and `guard-push` passes them **today**, whether run by hand or from a hook. The draft's step 2 selects issues by `pusher == assignee`. For a suffixed pusher it finds none, and the push passes. The hook as drafted would be a no-op for every suffixed teammate, which is how this project runs parallel loops.

**Condition 1: one name rule, enforced at the identity check and used for matching.**
- **Option (a):** the git identity is the role name exactly, as the worktree protocol text says (`name:` field). The suffix lives only in the teammate's mailbox name.
- **Option (b):** an author `X` matches assignee `A` iff `X == A`, or `X` is `A-<digits>[<letter>]`. `qa-100` and `qa-160` match no role under that rule, so they are refused at the identity step.
- Either way, the identity check (step 5) refuses a worktree `user.name` that is not a role in `.claude/agents/*.md` (or a role plus a suffix, under (b)). That also catches a typo, which today passes silently.
- The choice is the lead's. Option (b) keeps per-loop authorship in the log. Option (a) is simpler.
- **Red-on-fault test:** a commit by `seceng-79` (or `qa-100`) touching a file outside `paths:` → refused. Today this passes, so the test is red against the current code by construction.

### 2. Select by the commits' authors, not by the pusher's name

Step 2 keys issue selection on `git config user.name` at push time. Two failures follow:
- The lead pushing a teammate's commits (from the main checkout as `richmosko`) checks nothing.
- A teammate whose identity is wrong (unset and caught, or set and wrong under condition 1) checks nothing.

**Condition 2:** collect the distinct `%an` values in `base..<pushed sha>`. For each one that matches a family issue's assignee under condition 1, judge that issue. The lead and Principal pass-through then follows from the data: `richmosko` commits match no issue. That needs no special case, and the lead's push of a teammate's work gets audited too. Cost: about the same as the drafted selection.

**Fail closed for an agent author with no issue in the family.** A commit whose author email is `*@agents.polycarpic.local` but whose name matches no family issue is refused: "you hold no issue on feature/<id>". It covers a teammate pushing onto another loop's branch in parallel loops, and an issue assigned under a different name. Today both pass unchecked.

This is a judgment call: some loops may have agents commit with no sub-issue (a reviewer's note, say). If so, make it a loud warning instead, and say which in the ruling.

### 3. Scope from `refs/remotes/origin/<branch>`: fix the stale-ref and first-push cases

- **Stale ref, fail-open.** The lead files a sub-issue, or widens a sub-issue's `paths:`, and pushes. The teammate has not fetched since. In the teammate's remote-tracking copy, the issue is either missing (so nothing is checked: fail open) or has its old `paths:` (a false refusal).
  - **Condition 3a:** an issue that exists in the working tree with a matching assignee but is absent from the remote copy → refuse with "run `git fetch origin <branch>` and push again".
  - The stronger option: the hook runs `git fetch origin <branch>` itself before reading scope. Pre-push already needs the network. That removes staleness, though not forgeability.
- **First push.** The first push of a `feature/*` branch is the lead's `chore: feature started` from the main checkout, so a teammate never makes it.
  - **Condition 3b:** in a linked worktree, a missing remote-tracking ref → refuse. Do not fall back to the working tree.
  - The working-tree fallback with a warning stays for the main checkout only. That removes the one place where self-scoping returns.

### 4. Identity check and hooks-path

- **Detect a linked worktree with `git rev-parse --git-dir` ≠ `--git-common-dir`,** not a `.claude/worktrees/` path match. A worktree made elsewhere is still a worktree.
- **Shared-config identity.** A careless `git config user.name seceng-79` without `--worktree` writes the **shared** `.git/config`. From then on, the lead's main-checkout commits carry the agent's name. That is the a771961 failure in reverse, and the draft's check, which looks only at `--worktree` scope, does not see it.
  - **Condition 4a:** the hook refuses when `git config --local user.name` (the shared repo config) is set at all. Today it is unset; I measured it. The SessionStart hook could warn on the same thing.
  - **Red-on-fault test:** a local-scope `user.name` set → refused.
- **Shim resolves `cairn.py` from `--show-toplevel`: agree.** A teammate editing their own worktree's copy gains nothing over `--no-verify`. Two edges:
  - **A branch older than the merge.** Its `cairn.py` has no `hook-pre-push` subcommand, so argparse exits 2 and **every** push from it is refused, `phase/*` included. That fails closed but blocks work.
    - **Condition 4b:** the shim filters out non-`refs/heads/feature/` remote refs itself before calling cairn, and passes those through.
    - For a feature push on an old branch, the refusal message names the cause: "merge main". It is transitional.
    - **Test:** a `phase/*` push from a tree without the subcommand → passes.
  - **A tree with `cairn.py` deleted.** The shim exits 0, so a branch that deletes `scripts/cairn/cairn.py` disables its own guard. For a `feature/*` push from a linked worktree, refuse instead. It is cheap and closes a careless fail-open.
- **`core.hooksPath` value.** I measured the absolute path in the shared `.git/config`, which agrees with the draft. Agree that with the shim fix no `.claude/settings.json` edit is needed.

### 5. Other attempts to break it

- **Remote-ref filter.** A push to `refs/heads/Feature/…`, `fix/…` or any name outside `feature/` is skipped. That is harmless for the merge path (the PR comes from the one `feature/*` branch, and `check_feature_branch_invariant.py` catches extra branches at finish), so it is acceptable.
  - `worktree-*` refusal: `git push origin HEAD` with `push.default=current` from a `worktree-*` branch yields remote ref `refs/heads/worktree-*` and is refused. Good.
  - **Test (red on fault):** `git push origin HEAD` from a `worktree-x` branch → refused.
- **Force-push.** Branch protection covers `main` only. A teammate's `git push --force origin HEAD:feature/…` can wipe others' commits from the feature branch, and the protocol forbids it, but nothing checks it.
  - **Stronger option, about 5 lines:** refuse when the remote sha is not all zeros and is not an ancestor of the local sha (`git merge-base --is-ancestor`).
  - **Test:** a non-fast-forward push to `feature/*` → refused.
  - I recommend adding it. It is the same hook, the same stdin line and the same failure class.
- **Judging the pushed sha (`--head`): agree.** The range must be `merge-base(origin/main, <sha>)..<sha>`, not mixed with HEAD anywhere. **Test:** pushing a sha other than HEAD, where HEAD is clean and the pushed sha has a stray → refused.
- **Multiple refs in one push.** Each line is judged, and one refusal cancels the push. Agree.
- **`--no-verify`.** It stays visible only in the transcript. Git records nothing. That is acceptable for a carelessness guard.
- **Not unioning the parent's `paths:` into a sub-issue's: agree.** The union would widen every sub-issue to the whole loop's scope.

### Red-on-fault tests (must be shown failing before the fix, then green)

1. A suffixed author (`seceng-79`) touching a stray file → refused (condition 1; red today by construction).
2. The lead (`richmosko`) pushing a teammate's stray commit → refused (condition 2).
3. An agent-email author with no family issue → refused, or warned if the lead picks warn (condition 2).
4. Issue present locally, absent from the stale remote-tracking copy → refused (condition 3a).
5. Linked worktree, no remote-tracking ref → refused (condition 3b).
6. Shared local-scope `user.name` set → refused (condition 4a).
7. A `worktree-*` remote ref, including through `push.default=current` → refused.
8. Widened `paths:` in the working tree only → judged on the remote copy → refused.
9. Non-fast-forward to `feature/*` → refused (if the stronger option is taken).
10. A pushed sha other than HEAD carrying a stray → refused.

Positive cases: a clean push passes; a `phase/*` push from a tree without the subcommand passes; a tag push and a delete pass. Every refusal test asserts the exit code and the path or name in stderr.

### Not verified

- That git runs `pre-push` with the cwd at the worktree root, and that `--show-toplevel` inside the hook names the pushing worktree. That is documented git behaviour; I did not run it.
- That `git pull --rebase origin <branch>` updates `refs/remotes/origin/<branch>`. Opportunistic remote-tracking updates are documented since git 1.8.4; I did not run it here.
- Whether any loop has an agent commit with no sub-issue. That decides refuse versus warn in condition 2.
- Why suffixed identities were adopted, and whether `cairn close` cost attribution depends on them. POLY-79.md:73 suggests it does; that bears on choosing option (a) or (b) in condition 1.

## Build review: 79e stage 1

Reviewed at bc7b0cb7, the Host, Origin and Content-Type checks in `scripts/serve-docs.py` and `scripts/cairn/cairnlib/server.py`. qa's tests are at b215b075 and c2e582de. **Verdict: accepted.** Part 2's request-check condition is met on both servers. Three non-blocking test additions are listed below.

**Code read.**
- Both servers bind `127.0.0.1`.
- The Host check is an exact match against `127.0.0.1:<bound port>` or `localhost:<bound port>`. It runs on every GET and POST, and on docs HEAD. A missing Host is refused.
- POST refuses any `Origin` that is present and is not exactly `http://` plus one of those two names (403). It then refuses any media type other than `application/json` (415), compared case-insensitively with parameters stripped.
- Refusals set `close_connection` before any body is read.
- No other verb is handled. PUT, DELETE, PATCH and OPTIONS get 501, so a cross-site JSON preflight fails.
- The board handler is `BaseHTTPRequestHandler`, so HEAD is 501 there too.

**Live requests.** Each server was started from the seceng worktree at bc7b0cb7, docs on 18765 and the board on 18766, and both were stopped afterwards: SIGTERM, no listener left. Results were the same on both servers unless noted.

| Request | Result |
|---|---|
| POST, foreign `Origin` | 403 |
| POST, `Origin: null` | 403 |
| POST, `Origin` of the other local server's port | 403 |
| POST, `Origin: HTTP://127.0.0.1:<port>` (upper-case scheme) | 403 |
| POST, `Origin: http://localhost.:<port>` (trailing dot, docs) | 403 |
| POST, `text/plain` body; `application/x-www-form-urlencoded` (docs) | 415 |
| POST, foreign `Host` | 421 |
| POST, rebinding-style `Host: rebind.evil.example:<port>` | 421 |
| POST, `Host: localhost.:<port>` (docs) | 421 |
| GET with a rebinding Host: docs `/`, `/SECURITY/`, `/api/comments`; board `/`, `/api/board`, `/api/events` (SSE), `/dashboard/` | 421 |
| HEAD with a rebinding Host | docs 421, board 501 |
| HTTP/1.0 GET with no Host (docs) | 421 |
| PUT, DELETE, PATCH, OPTIONS preflight | 501, no `Access-Control-*` header (checked on docs) |
| Same-origin JSON POST, `127.0.0.1` and `localhost` forms, and `Application/JSON; charset=utf-8` | docs 200 (comment written); board reaches the handler (404 for a missing id, by design, so no tracker file was created) |

The docs probes wrote comments to the worktree's `docs/SECURITY/comments.md`, which is gitignored. That file held only probe text and was deleted.

**Checked and judged not a hole.** With two `Host` or two `Origin` headers, the first one decides: own-value-first gives 200. A browser cannot send a duplicate of either header, so only a local process can send one, and a local process needs no browser to reach these servers.

**qa's tests.** Run from their own directories: board 11 OK, docs 11 OK. They cover the cases above except:
- docs HEAD with a foreign Host, which is new code in this build;
- a rebinding-style Host with the right port and an attacker name;
- a trailing-dot `Origin`.

Add all three. They are not blocking, since live requests showed all three correct at this sha.

**Still open from Part 2, not in this stage.**
- The pinned, vendored Mermaid bundle checked against a committed sha256.
- CSP `script-src 'self'; connect-src 'self'` on the docs server.
- `securityLevel: "strict"`.

**Not verified.** No real browser sent these requests; curl forged the headers. The browser-side block of a cross-site JSON POST follows from the 501 on OPTIONS. It was not observed in a browser.

## Build review: 79h

Reviewed at a7a5c359 (`feat(POLY-79h): exporter leaves no profile, test-run guard allow-list, role-name rule in WORKFLOW`), read from the shared object store before its rebase onto origin. Scope: `.claude/hooks/_test_run_shared.py`, `.claude/hooks/test_run_guard.py` and `scripts/print-pdf.mjs`. **Verdict: accepted.** Part 2's Q5 conditions are met. Two follow-ups are named below; neither blocks.

**Q5 conditions, checked by running the build's `is_unsanctioned_full_run` on each shape.**

| Shape | Result |
|---|---|
| `discover -s tests/infra/ops -t tests/infra/ops`; `discover ./tests/infra/operator/` | pass (sanctioned) |
| `cd scripts/cairn && … discover -s tests` | refused |
| Sanctioned run `&&` the cairn suite; the same with `;` glued, no spaces; sanctioned `&&` `run_tests.py` | refused (every chained invocation judged) |
| Two `-s`; positional plus `-s`; `--start-directory=` twice | refused (exactly one start dir) |
| `..` segment; absolute path; `tests//infra/ops` | refused |
| `(cd scripts/cairn && … discover -s tests)` | refused |

**Follow-up 1: a newline is not a chain break.** This existed before the build and is not introduced by it: d3cfc471's `is_full_suite_run` passes the same two shapes.
- `shlex` turns a newline into plain whitespace. So a multi-line Bash command, the normal shape of an agent's tool call, is one segment, and only its first runner invocation is judged.
- `python3 -m unittest test_foo` on line 1, then `cd scripts/cairn` and `python3 -m unittest discover -s tests` on lines 2–3: this **passes**. The dotted target exempts the whole segment.
- The same happens when line 1 carries `-p`. A narrowing flag anywhere in the segment exempts it.
- Both are accidental shapes, and both run the full cairn suite with no gate. `run_tests.py`'s backstop does not cover `unittest discover`.
- Fix: split the command on unquoted newlines (outside heredoc bodies) before tokenising, and treat each line as its own segment.
- **Test, red on the fault:** each of the two shapes above → refused.
- I recommend adding this to 79h or to the umbrella's next item. It does not block this build.

**Follow-up 2: a short-option cluster.** `discover -s tests/infra/ops -vstests` passes. argparse reads `-vstests` as `-v -s tests`, keeps the last start dir, and so runs `tests`. This needs a deliberately crafted token, not a slip, so it does not block. Cheap fix: treat any single-dash cluster that contains `s` as naming a start dir, so it is refused as a second dir.

**`scripts/print-pdf.mjs`.**
- The profile dir moves from a predictable `/tmp/print-pdf-<pid>-<time>` to `mkdtempSync(join(tmpdir(), "print-pdf-"))`. That is a random name with mode 0700, under the per-user `$TMPDIR` on macOS. This removes the predictable-path pre-creation and symlink risk the old name carried.
- Cleanup waits for Chrome to exit: SIGTERM, SIGKILL after 3 s, give up after 6 s. Then it removes the dir with retries, and runs on SIGTERM and SIGINT as well. Agree.
- An uncaught exception outside the `try`, or the 6 s give-up, can still leave a profile behind. It sits in a private dir and is harmless.
- `--remote-debugging-port=0` is unchanged from before. It is a random loopback port for the run's duration, which any local process can drive. Acceptable for a local tool.

**Not verified.**
- qa's `test_test_run_guard_discover.py` and `test_print_pdf_cleanup.py` were not run here. The build is not on this worktree's branch yet.
- That the rebased commit on origin carries the same diff. Checked afterwards: `git patch-id --stable` gives 7f58bc90… for both a7a5c359 and the rebased 284e7e0f, so this review applies to 284e7e0f unchanged.
- No real hook invocation through `settings.json` was made. The probes called the parser function directly.

## Build review: 79f

Reviewed at 694b12b4 (implementation-lead): `scripts/cairn/cairnlib/guards.py`, `.githooks/pre-commit`, `scripts/cairn/worktree_root.py`, and the `--head` flag in `cli.py`.

**Verdict: accepted.** Every Part 1 condition that applies to this build is met. One non-blocking false refusal and one missing test are named below.

### Part 1 conditions

| Condition | Result |
|---|---|
| Q2.1: the merge combined diff feeds the added-file check as well as the touched set | Met. `_merge_commit_paths` returns both sets: touched = what `--cc` lists; added = a listed path that no parent has. A hand-off added inside a merge is refused as a leaked hand-off. |
| Q2.2: red-on-fault tests for an evil merge, a leaked hand-off in a merge, and a verbatim conflict resolution | Present in `test_guard_push_poly79.py`, with an assertion on the named path. I also checked git's behaviour directly in a throwaway repo: `git log --merges --cc --name-only` lists the added file for a merge that adds one, and nothing for a clean merge. |
| Q2: the message splits net-diff strays from reverted strays | Met. Two headed lists, the second "touched, then reverted -- still in history". |
| Q3.1: describe a parent as "reachable from a remote-tracking ref", never "pushed" | Met in the docstring and in `for-each-ref --contains <sha> refs/remotes/origin`. A forged MERGE_HEAD to an unreachable sha falls back to the HEAD-only rule and is refused (tested). |
| Q3.2: MERGE_HEAD read via `git rev-parse --git-path` | Met. A relative result is resolved against the worktree root. The merge-of-main case is tested in a linked worktree. |
| Q3.3: MERGE_HEAD only, no CHERRY_PICK_HEAD or squash | Met. Nothing else is read. |
| Q3 octopus: each parent judged separately | Met. One unreachable parent's headers stay counted (tested both ways). |
| Q3: own-issue file and same-assignee sibling files allowed; parent's file and `archive/issues/` not | Met and tested, including a different-assignee sibling, which is refused. |
| Q4 (the stronger option the Principal chose): guard-commit refuses a done-flip committed in a linked worktree | Met, through the shared `is_linked_worktree`, which tests `--git-dir` ≠ `--git-common-dir`. The hook runs in the worktree that `git -C <worktree> commit` names, so the a771961 shape is refused whichever tool edited the file. A non-done status change passes; the main checkout passes. |
| `--head` | Met. It resolves to a commit or exits 2, and the range is `merge-base(base, sha)..sha` in every git call. Tested both ways: a stray only at the named sha, and a stray only at HEAD. |

The `cairn set` / `cairn close` refusal and the data-dir test (Part 1, Q4 conditions 1–2) are not in this build. If 79g carries them, I review them there.

### Shim fallback and exit 0 — acceptable for pre-commit

- The shim runs `<toplevel>/scripts/cairn/cairn.py`. If that file is missing, it runs the copy beside the shim (the main checkout's, under the absolute `hooksPath`). If both are missing, it exits 0.
- The fallback is better than the old behaviour. A worktree whose branch deleted or lacks `cairn.py` is still judged by the main checkout's `guard-commit`, run against the worktree's own index, because the hook's cwd is the worktree.
- Exit 0 happens only when no `cairn.py` exists in either place, which means a checkout with no tracker at all. In that case there is nothing to guard.
- Running the branch's own `cairn.py` means code under change runs in the hook. The agent already runs that code as the same OS user, and can use `--no-verify`, so this grants nothing new.
- **Do not copy the exit-0 fallback to `pre-push` for `feature/*` pushes.** There, a missing `cairn.py` in a linked worktree must refuse (Part 3, section 4).

### qa's question: a single foreign comment in a merge resolution passes — accepted limit, not a gap in this build

- The rule has always been "more than one added author refuses", outside merges too. One foreign uncommitted hunk on its own passes a normal commit today. The merge baseline makes merges behave like ordinary commits. It does not open anything new.
- The guard cannot tell "my comment" from "someone else's" by header alone. Comment header names do not equal git names for the lead: the header says `team-lead`, git says `richmosko`.
- **Follow-up, not this loop:** the git name is now the role name exactly (Part 3, rule (a)). So for a linked worktree, guard-commit could refuse any added header whose author is not the committing `user.name`. That turns "more than one" into "anyone but me" for teammates, with the lead's main checkout exempt. It is about 10 lines and 2 tests. I recommend filing it on the umbrella.

### Non-blocking false refusal

- In `cmd_guard_commit`, the rename branch (`status R`) and the cross-referenced-`A` branch come **before** the merge branch.
- Suppose a merge of `main` brings in an archive move (`issues/X.md` → `archive/issues/X.md`) and also stages `X`'s file. That entry is diffed against `HEAD:<src>`, not against the accepted parents. `main`'s new comments on `X` then count as added, and the merge is refused.
- This fails closed: a careless agent is stopped wrongly, and nothing gets through.
- Fix: when `parents` is non-empty, use `_merge_added_authors(root, dst, parents)` for the R and A-rename entries too. `<parent>:<dst>` already holds the archived file, as the draft's Q3 item 4 intended.
- The ruling's test list had "archive rename from main". I find no such test in `test_guard_commit_merge.py`. qa should add it red, and the build should fix it in this loop or note it as a known false refusal.

### Tests run here

- `test_guard_commit_merge` 11 OK.
- `test_guard_push_poly79` plus `test_guard_push` 39 OK.
- Each was run from `scripts/cairn/tests` at 694b12b4.

### Not verified

- The rename-in-merge false refusal is from reading the branch order. I did not reproduce it.
- That `git rev-parse --show-toplevel` inside a real pre-commit invocation names the worktree under every git env the hook receives. qa's `test_linked_worktree_hook_runs_that_worktrees_cairn` covers the common case.

## Build review: 79g

Reviewed at 01c7a917 (implementation-lead): `records.py` (`apply_patch`), `store.py`, `estimate.py` (`cmd_close`), `server.py`, `cli.py` and `lint.py`. **Verdict: accepted.** Part 1's Q4 conditions 1 and 2 are met. No blocking finding.

**Q4 condition 1: the refusal sits in the shared write path.** Every frontmatter write goes through `apply_patch`, which now raises when `patch["status"] == "done"` and the record's directory is in a linked worktree. I traced the callers:
- `cairn set` (`cli.py:263`);
- `cairn close` (`estimate.py:596`), which also has its own data-dir check before anything else;
- the board's issue POST and record POST (`server.py:662`, `:759`).

The only other `write_record` caller in the CLI is the checklist-tick byte write, which cannot change `status:`.

**Correction to Part 1:** `flow.py:459` is a read-side burn-chart count over git history, not a write path. Listing it as one was my mistake.

`cairn new` and the board's create both go through `allocate_and_create_issue`, which refuses for a linked-worktree data dir. So creating an issue with `status: done` is refused too.

**Q4 condition 2: judged on the data dir, not the cwd.** `apply_patch` tests `path.parent`; `cmd_close` and allocation test `data_dir`. Checked live at 01c7a917, with no tracker write left behind:

| Attempt | Result |
|---|---|
| `cairn set POLY-79d status=done` in the seceng worktree | exit 1, refused, file unchanged |
| `cairn new "probe"` in the seceng worktree | exit 1, allocation refused |
| `cairn new "probe" --priority high` | exit 1, invalid priority (P0–P3) |
| cwd outside any git repo, `--data-dir <seceng worktree>/process/cairn set POLY-79d status=done` | exit 1, refused |
| Same cwd, `--data-dir … close POLY-79d` | exit 2, refused by the new data-dir check |
| Board from the seceng worktree on 18766: `POST /api/issue/POLY-79d` `{"seen":null,"patch":{"status":"done"}}` | 403 `refused`, file unchanged |
| The same with a `comment` in the payload | 403, and no comment appended: the refusal returns before the comment write |
| Board `POST /api/issue` `{"title":"probe","status":"done"}` | 409 `allocation_failed`, no file |
| Board patch to `in-progress` (positive case) | 200 |

The board was stopped afterwards (SIGTERM, no listener left). `git status` was clean after every probe.

The cwd-outside-git case stands in for "the lead in the main checkout with `--data-dir` into a worktree". qa's `test_set_status_done_with_the_worktree_data_dir_from_the_main_checkout_is_refused` and `test_close_with_the_worktree_data_dir_from_the_main_checkout_is_refused` cover that exact shape.

**The board's done path (left unverified in Part 1): now closed.** Both POST routes refuse with 403 in a linked worktree and pass in the main checkout (qa tests both ways).

**Layering.** These are cairn-side refusals. A hand-edit of `status: done` committed in a linked worktree is caught by guard-commit's done-flip check (79f). `--no-verify` remains the only way past both, as it is for every hook.

**Other items.**
- A stem in both `issues/` and `archive/issues/` is a `cairn check` **error**, as ruled.
- The cross-branch duplicate check is a **warning** only. It reads local `refs/remotes/origin/*` with `ls-tree`, never raises, and has a 15 s timeout per call. That is right for a warning, and it cannot fail a required check.
- Priority is checked at creation against P0–P3.
- **Cosmetic:** the board answers 409 for an allocation refusal but 403 for a done refusal. Both are refusals, so 403 for both would be more consistent. Not blocking.

**Tests run here.** `test_tracker_write_path` 23 OK, run from `scripts/cairn/tests` at 01c7a917. Not run: `test_estimation`, whose 6 failures at this sha the lead attributes to qa's fixture data (an archived PT-9 that the tests recreate). I did not check that attribution. When the fixed fixtures land, read `test_estimation` green against this build before the verdict.

## Build review: 79h newline fix

Reviewed at e39dab6c (devops-engineer), against qa's tests in c699aafc.

**How the probes were run.** I called the build's `is_unsanctioned_full_run` directly, from a script that read the command strings from a file. The live hook judges the text of a Bash command line. My probe command contained the very strings under test, so the hook refused it, rightly. Feeding the strings to the parser from a file runs no test suite and does not get around the hook. The lead confirmed this method is acceptable.

**Verdict: both 79h follow-ups are closed.**
- **Fixed in this loop (lead's call):** the comment gap and the backslash-newline false refusal. qa writes them red, devops fixes.
- **Recorded as a known limit, not built:** heredoc and `-c` bodies fed to a shell.

| Shape | Result |
|---|---|
| Follow-up 1: dotted target on line 1, then `cd scripts/cairn` and the cairn `discover` on later lines | refused (closed) |
| Follow-up 1: `-p` on line 1, the same later lines | refused (closed) |
| Follow-up 2: `discover -s tests/infra/ops -vstests` | refused (closed) |
| Sanctioned run on line 2 of a multi-line command | pass |
| Newline inside double quotes | one command (pass) |
| Unquoted apostrophe in plain text on a line before the cairn run | refused |
| Backslash-newline continuation inside a sanctioned `discover` | **refused**. A false refusal: shlex keeps the escaped newline as a token, which counts as a second start dir. This fails closed, CI's commands are single-line, so it does not block. |

**Gap: an apostrophe in a `#` comment reopens follow-up 1.**
- `<dotted run>  # don't care`, then the cairn `discover` on lines 2–3: this **passes**.
- The scanner has no notion of comments. So the `'` in `don't` opens a quote that never closes. Every later newline counts as quoted, shlex fails on the unbalanced quote, and the whitespace fallback yields one segment, which the first (dotted) invocation exempts.
- An English contraction in a comment is an ordinary accidental shape.
- Fix:
  - treat `#` at the start of a word, outside quotes, as a comment to end of line;
  - when quotes are unbalanced at the end, re-split with **every** newline as a break, so the result fails closed.
- **Test, red on the fault:** the comment shape above → refused.

**Known limit, not built (lead's call): heredoc and `-c` bodies fed to a shell.** Stripping does hide a real invocation, and this was already true before the build: d3cfc471's `tokenize` stripped heredoc bodies the same way.
- `bash <<'EOF'` or `sh -s <<EOF` whose body runs the cairn `discover` **passes**. So does `bash -c "cd scripts/cairn && … discover -s tests"`.
- `cat > x <<EOF` is data, and stripping it is right.
- **Correction to the stated reason:** `run_tests.py`'s runner-side backstop covers a wrapped `run_tests.py` run. It does **not** cover a wrapped `python3 -m unittest discover -s tests` run from `scripts/cairn`, because that run never enters `run_tests.py`. So for the `discover` shape, nothing catches the heredoc or `-c` form.
- I accept the limit anyway:
  - this is a cost guard, not a security control;
  - feeding a run to a shell is a wrapper, which the draft's Q5 already counts as evasion;
  - the shape is uncommon.
- If it is ever built, the fix is to judge the body or `-c` string as commands when the command word is a shell. The tests would be: `bash <<'EOF'` with the cairn run → refused; `cat <<EOF` with the same body → pass.

These guards control cost; they are not security controls. A wrapper script still evades them, as the draft's Q5 said.

**Tests run here:** `test_test_run_guard_discover` 31 OK, run from `scripts/cairn/tests` at the branch tip, which contains e39dab6c and c699aafc.

## Build review: 79f fixes

Reviewed f3f0a513 (guards.py) and ed9824eb (board 403), both by implementation-lead, against qa's tests in dfa01128. **Verdict: accepted.** One non-blocking hardening is recommended below.

### What the two commits do

- **F3, the archive rename in a merge:** fixed. When there are accepted merge parents, every staged tracker file is now judged by the merge comparison first, renames included. The rename's HEAD source joins the baseline. Tested both ways: an archive move from `main` carrying two authors' comments passes, and a foreign header typed into the same merge is refused.
- **F4, a done-flip brought in by a merge:** a `done` already present in an accepted parent is not counted as a flip. A done-flip typed into the merge, for an issue not done in any parent, is still refused. Both are tested. Forging that parent needs a forged remote-tracking ref, which is the known Q3 limit and nothing new.
- **Foreign-header rule:** in a linked worktree, guard-commit refuses any added header whose author is not the committer's `git config user.name`. The main checkout keeps the "more than one author" rule.
  - An unset `user.name` gives an empty committer name, so every header is refused. That fails closed.
  - The lead committing in a teammate's worktree with `git -C` has the teammate's name, so the lead's own header is refused. That pushes the lead back to the main checkout, as intended.
- **Board allocation refusal:** now 403 `refused` through a `LinkedWorktreeError` subclass. Other allocation errors keep 409.

### Can a teammate switch off the foreign-header rule by renaming itself? Yes. What holds when it does

`git config --worktree user.name architect`, then committing an `### @architect` comment, passes guard-commit. Nothing in the hook can tell a renamed teammate from the real architect: both are a valid role name in a linked worktree. What still holds:

1. **The forgery is written into history.** The commit's author becomes `architect`. Anyone reading `git log` on the PR sees an architect commit coming from that teammate's worktree branch. Review is where it gets caught.
2. **guard-push attributes the commit to the impersonated role.** The commit is judged against **architect's** `paths:`, not the teammate's. So the rename moves the teammate out of its own scope check. That is the same exposure as §0's forgeable `%an`, not a new one. The pre-push hook accepts it, because `architect` is a valid role under rule (a).
3. **No server-side control sees agent identity.** Every agent pushes with one deploy key, as Part 1 Q2 says. Branch protection, the required checks, gitleaks and review do not depend on the name.

So the rule stops the careless case: a teammate's pathspec commit sweeping up someone else's uncommitted comment, and the lead committing in a teammate's worktree. It does not stop a deliberate rename, and nothing local can. That is the same boundary every guard in this loop has.

### Non-blocking hardening (recommended, small)

- **Read the name git will actually record.**
  - The check reads `git config user.name`. The commit's author can differ: `GIT_AUTHOR_NAME` in the environment, or `git commit --author`.
  - With config `architect` and `GIT_AUTHOR_NAME=seceng`, an architect header passes, and the commit is recorded under `seceng`. That hides the impersonation from point 1 above.
  - Fix: take the name from `git var GIT_AUTHOR_IDENT`, which applies the environment and config the way the commit does. If git exposes `--author` to the hook, refuse when it differs from config. I have not verified whether it does.
  - About 3 lines and 1 test.
- **Catch the author mismatch at write time.** `cairn comment --author` is free text. A teammate that writes `--author seceng-79` while its git name is `seceng` gets its own comment refused at commit. That fails closed, but the refusal comes late. In a linked worktree, `cairn comment` could refuse an `--author` that differs from `user.name`. About 5 lines.

### Tests run here

`test_guard_commit_merge` plus `test_tracker_write_path`: 43 OK, run from `scripts/cairn/tests` at the branch tip, which contains f3f0a513, ed9824eb and dfa01128.

### Not verified

- Whether git passes an `--author` override to the pre-commit hook's environment.
- That the renaming scenario passes. It follows from the code (`committer` is read from config, and any role name is accepted). I did not run it.

## Build review: 79i

Reviewed the pre-push hook at f78a5b25 (implementation-lead): `.githooks/pre-push` and `scripts/cairn/cairnlib/hooks_push.py`. Also the GIT_AUTHOR_IDENT hardening at cca21205 and the helper move at 9557b2e2.

**Verdict: accepted.** Part 3's conditions 1–4 and the force-push refusal are met, and all ten red-on-fault cases have tests. qa's `test_hook_pre_push` ran 29 OK here.

### Part 3 conditions

| Condition | Result |
|---|---|
| 1: one name rule (rule (a)), enforced at the identity check | Met. In a linked worktree, the worktree-scope `user.name` must equal a stem in `.claude/agents/`. A suffixed name, a non-role name, and an unset name are each refused. Authors are matched to assignees by exact name. |
| 2: select by the commits' authors, not the pusher; refuse an agent author with no family issue | Met. Every distinct `%an`/`%ae` in `merge-base(origin/main, sha)..sha` is judged against the issue that author holds in the branch's family. An `@agents.polycarpic.local` author holding no issue there is refused. The lead's `richmosko` commits select nothing, and the lead pushing a teammate's stray commit is refused. |
| 3a: an issue in the working tree but missing from the remote copy → refuse | Met. The message says to fetch. |
| 3b: linked worktree with no remote-tracking ref → refuse; working-tree fallback only in the main checkout | Met. Scope (`config.yml` plus every family issue) is copied out of `refs/remotes/origin/<branch>` into a temp dir and judged from there. A `paths:` widened only in the working tree is therefore refused. |
| 4a: a shared-config `user.name` → refuse | Met, in every checkout. |
| 4b: the shim filters out non-`feature/*` refs before calling cairn; a feature push from a linked worktree with no `cairn.py`, or a cairn without the subcommand, refuses | Met. The main checkout exits 0 in both cases. |
| Force-push | Met. A remote sha that is not an ancestor of the pushed sha is refused, and so is a remote sha whose object is missing locally. |
| Linked-worktree detection | `--git-dir` vs `--git-common-dir`, both resolved with `pwd -P` in the shim, and the shared `is_linked_worktree` in the body. Not a path match. |
| A Python exception in the hook body | The shim passes on the non-zero exit, so the push is refused: it fails closed. |

**GIT_AUTHOR_IDENT (cca21205).** guard-commit now takes the committer name from `git var GIT_AUTHOR_IDENT`. That is the name the commit records, and it honours `GIT_AUTHOR_NAME`. So the config-versus-environment split I raised in "79f fixes" is closed. An unset identity yields an empty name, which refuses every header: it fails closed.

### Live run in the seceng worktree

I drove the real `.githooks/pre-push`, feeding git's stdin lines by hand. Nothing was pushed, and no ref, config or file was left changed: `git status` was clean afterwards.

| Input | Result |
|---|---|
| Fast-forward `feature/poly-79-…` line (bcfc8071 → e2a8d6d2), seceng identity | rc 0 |
| Non-fast-forward: local f78a5b25 over remote e2a8d6d2 | rc 1, "not a fast-forward … never force-push" |
| Remote ref `refs/heads/worktree-seceng-79` | rc 1, refused by the shim before cairn runs |
| `phase/probe` | rc 0, passed without calling cairn |
| `feature/poly-999-nobody`, no remote-tracking ref, linked worktree | rc 1, "scope is never read from your working tree here" |
| **`scripts/cairn/cairn.py` moved aside, feature push line** | **rc 1, "cairn.py is missing in this linked worktree -- merge main". It fails closed.** The file was restored at once. |

I did not run the shared-config `user.name` case live, because setting it would change the lead's checkout. qa's `test_a_local_scope_user_name_is_refused` covers it.

### What the hook still does not stop

1. **`git push --no-verify`**, or `-c core.hooksPath=/dev/null`. The hook is skipped entirely.
2. **A forged author.** A teammate can set its git name to another role, or commit with a forged `--author` or environment. The commit is then judged against that role's `paths:`. A non-agent email (for example the Principal's) is never judged at all.
3. **A forged remote-tracking ref.** `git update-ref refs/remotes/origin/<branch> <sha>` makes any committed scope the "published" scope. The hook never fetches, so it cannot tell.
4. **Editing the worktree's own `cairn.py`.** The body runs from the branch under work, so a teammate can rewrite it. The shim lives in the lead's checkout, but it executes the worktree's cairn.
5. **Pushes outside `refs/heads/feature/`.** `phase/*`, `fix/x`, `Feature/…` and any other name pass unchecked. Finish-time `check_feature_branch_invariant.py` catches an extra branch on origin; it does not audit its contents.
6. **The lead's own commits, and human-assigned issues.** Neither is ever audited by name, as before.
7. **A push from any other path.** The GitHub web UI, `gh api`, or another clone without the hooks.
8. **Stale scope that is narrower or wider at origin than at the last fetch.** The hook judges the last-fetched copy. A narrower origin gives a false pass until the next fetch; a wider origin gives a false refusal.

Against all eight, the controls that hold are server-side: branch protection on `main`, the required `cairn` check, gitleaks over every commit, and review of the PR diff. The hook makes the careless path, a push that ignores a refusal (POLY-150), impossible without a deliberate `--no-verify`. It does not make the hostile path any harder.

### Not verified

- That git exposes a `git commit --author` override to the pre-commit hook's `git var`. If it does not, guard-commit judges against the configured name for that one form.
- The forged remote-tracking ref case. It was not run, because it would write a ref into the shared store; it is reasoned from the code.

**Pre-push hook in use.** The push of this review (6eee3fcb) ran the hook (`GIT_TRACE` shows `run_command: .githooks/pre-push origin …`) and passed.

`core.hooksPath` in the shared `.git/config` is now the **relative** `.githooks`, so each worktree runs its own branch's shim. A worktree whose branch predates the hook has no `pre-push` file and pushes unchecked. The absolute value did not have this fail-open. It goes away once every branch carries the hook after the merge.

## Build review: 79h comment and backslash fixes, skip reasons

Reviewed 53b48249 (`.claude/hooks/_test_run_shared.py`) and bb07ced5 (`scripts/cairn/run_tests.py`), both by devops-engineer. **Verdict: accepted.** The two gaps ruled into this loop in "79h newline fix" are closed.

**53b48249.** One scanner pass now:
- drops a `#` comment that starts a word (after whitespace, `;`, `|`, `&` or `(`), up to the newline, so an apostrophe inside it opens no quote;
- joins an unquoted backslash-newline as a line continuation;
- when quotes do not balance at the end, re-scans with every newline ending any open quote, so the result fails closed.

I probed the build's `is_unsanctioned_full_run` with 15 shapes. As before, the command strings were read from a file, because the live hook matches them on the command line. All 15 gave the expected result.
- **Refused:**
  - the apostrophe-in-comment shape, and the same with a comment-only first line;
  - `;# it's fine` before the cairn run;
  - a stray apostrophe in an `echo` line before the cairn run;
  - `a#b`: a mid-word `#` is not a comment;
  - the earlier dotted, `-p` and `-vstests` shapes, and the plain cairn run.
- **Passed:**
  - a sanctioned run split with backslash-newline (the false refusal is gone);
  - a sanctioned run with a trailing `# don't worry`;
  - a quoted newline;
  - a quoted `#`;
  - the `'don'\''t'` idiom.

The `#` rule matches the shell's own: a comment starts only at the start of a word. So dropping it cannot hide text the shell would run. The fallback can falsely refuse a command whose quotes really are unbalanced; that fails closed and needs no change.

**bb07ced5.**
- Child runs gain `-v`, and `SKIP <file>: <test>: <reason>` lines are printed before the summary. The counts are still parsed from the same summary lines.
- The new output is test names and skip reasons that test authors wrote, so it adds nothing sensitive to CI logs.
- It makes a skip that hides a check, such as the Mermaid line-break test on CI, visible. That is the point of it.

**Unchanged:** heredoc and `-c` bodies fed to a shell remain the known limit recorded in "79h newline fix".

**Tests run here:** `test_test_run_guard_discover` plus `test_run_tests_skip_report`, 42 OK, run from `scripts/cairn/tests` at the branch tip.

## `core.hooksPath`: what the value is, and what follows

**Measured.**
- `git config --show-origin --show-scope --get-all core.hooksPath` gives one value, `local file:/Users/mosko/Projects/polycarpic/.git/config .githooks`. It is **relative**.
- `.git/config` was last modified at 20:34:28 local.
- The same command in this session, before that time (Part 3, §4), returned the **absolute** `/Users/mosko/Projects/polycarpic/.githooks`. The architect's draft measured the same absolute value.
- So both readings were right when they were taken: the value **changes**. The SessionStart command (`.claude/settings.json:69`) writes the relative `.githooks` at every session start. Whatever wrote the absolute value earlier (the draft found no in-repo writer) may write it again.
- Treat the value as unstable. Both hooks have to be right under either value.

**Did the acceptance of 79f or 79i rest on the absolute value? No for the guards themselves. One refusal path from 79i only exists under the absolute value.**
- **79f (pre-commit).** The shim runs `<toplevel>/scripts/cairn/cairn.py`, so it behaves the same under either value. Under the relative value, its "fall back to the copy beside the shim" is the worktree's own copy, so a branch that deleted `cairn.py` gets no commit guard. That is a fail-open, but a narrow one, and it fails closed nowhere it did before.
- **79i (pre-push).** Every check I ran live ran in my own worktree, which carries the shim. That result holds under either value. What depends on the value is condition 4b's "branch older than the hook":
  - Under the **absolute** value, that branch runs the main checkout's shim, which refuses a `feature/*` push from a linked worktree ("merge main").
  - Under the **relative** value, that branch has **no `pre-push` file**, so git runs nothing and the push goes through **unchecked**.

  The live "cairn.py missing → refused" result covers a branch that has the shim but not the body. It does not cover a branch with no shim.
- That fail-open is transitional. It lasts until the merge to `main`, after which every new branch carries both hooks. Until then it covers any worktree on a branch cut before the hook landed. Today that means parallel loops' branches, not this one.

**What a teammate gains by editing its own `.githooks` copy, beyond `--no-verify`: the same power, but quieter.**
- Both skip the check entirely.
- `--no-verify` has to be typed on every push, and it shows in the transcript every time.
- An edited shim keeps working, push after push, with nothing on the command line. It shows only as a dirty file in the worktree, or as a diff in the PR if it gets committed.
- Under the **absolute** value, the shim sits in the main checkout, outside the teammate's worktree, where the worktree isolation refuses the teammate's writes.
- That isolation does not cover the hook **body**: under either value the shim runs the worktree's own `cairn.py`, which the teammate can edit. So the absolute value moves only the shim out of reach, not the logic.

**Recommendation on an absolute path: no change now.** I do not recommend taking an absolute path to the Principal at this point.
- **For** it: the hook is present for every worktree whatever its branch's age, which closes the transitional fail-open; and the shim sits outside the teammate's writable area.
- **Against** it:
  - The fail-open ends by itself at the merge.
  - Against a careless actor, the relative value already works on every branch cut after the merge.
  - Against a hostile actor, the absolute value buys nothing while the body runs from the worktree, which 79f's design deliberately chose.
  - The change is a `.claude/settings.json` edit, plus `--replace-all` to stop the value flapping. That is a Principal decision whose benefit is mostly transitional.
- **What I do recommend, at no settings cost:** state in TRACKER "Path ownership", or in the worktree protocol, that a teammate on a branch cut before POLY-79's merge runs `git merge origin/main` (or is re-spawned) before its first push, because its branch has no pre-push hook.
- **If the Principal wants the value stable anyway,** the choice to put to them is the SessionStart line writing one value with `--replace-all`. Either value works with both shims.

**A recorded case for the hook.** Pushing 77a750b5, seceng ran guard-push and the push as parallel calls. guard-push never started (wrong cwd, exit 127), and the push went out anyway: the POLY-150 shape, the one the pre-push hook exists for.

Checked afterwards: 77a750b5 touches only `security-read.md`, and `guard-push POLY-79d` exits 0. Seceng now runs the guard and the push as separate sequential commands.

## Build review: 79e stage 2 (vendored Mermaid, strict mode, CSP)

Reviewed 32dc13e5 (devops-engineer):
- `scripts/vendor-mermaid.sh`;
- `docs/_assets/vendor/mermaid.min.js`, Mermaid 11.17.2;
- `docs/_assets/mermaid-init.js`;
- the CSP header in `scripts/serve-docs.py`;
- `.gitignore`.

**Verdict: accepted for the supply-chain fix, with one condition on the CSP.**
- The CSP blocks the inline scripts in 15 DESIGN styled-screen pages when they are served. I measured this.
- That is a functional break, not a hole. It must be fixed before the merge, by moving those scripts to files. Do not fix it with `'unsafe-inline'`.
- Three cheap CSP additions are recommended below.

### Part 2's Q6 conditions

| Condition | Result |
|---|---|
| Pinned, vendored bundle, checked against npm's published integrity before writing | **Met.** `npm view`-equivalent check: `registry.npmjs.org/mermaid/11.17.2` publishes `dist.integrity` `sha512-V6K3C8EB…BBg==`, the same value pinned in the script. I re-ran `./scripts/vendor-mermaid.sh` and it exited 0. The bundle's sha256 is `581ed7d7…0eb8` both before and after the run, at 3,572,661 B: **byte-identical** to the committed file, and `git status` stayed clean. |
| A wrong integrity fails and writes nothing | **Met.** With `MERMAID_INTEGRITY=sha512-AAAA` the script exits 1 ("integrity mismatch … nothing written"), and the bundle's sha256 is unchanged. The check runs on the tarball before extraction, and only `package/dist/mermaid.min.js` is extracted, into a `mktemp -d` that is removed on exit. |
| No CDN reference left | **Met.** No `jsdelivr`, `unpkg`, `cdnjs`, `esm.sh`, external `<script src>`, external `<link href>`, CSS `@import`, web-font host or `import … from "https:` remains in `docs/` (outside the bundle itself) or in `scripts/print-pdf.mjs`. The external URLs left in `docs/` are plain `<a>` links in prose. Every doc page's scripts are `../_assets/{toc,comments,mermaid-init}.js`, and the loader injects `../_assets/vendor/mermaid.min.js`. |
| `securityLevel: "strict"` | **Met**, with `htmlLabels: false`. |
| CSP `script-src 'self'; connect-src 'self'` | **Present on every docs response.** Mermaid renders under it: `test_docs_mermaid_linebreaks` ran **without skipping** against `serve-docs.py` and passed, so the UMD bundle needs no `'unsafe-eval'`. |

### Condition: the CSP breaks the styled screens' inline scripts

15 files under `docs/DESIGN/styled-screens/` carry an inline `<script>` that switches the shown state from the URL hash. With `script-src 'self'` and no hash or nonce, the browser blocks it when the page is served. I measured it with headless Chrome, `sign-in-second-step.html#wrong`:
- served from the docs server on spare port 18765: **no** `auth-state` element gets `is-shown`, so the script did not run;
- the same file over `file://`, with no CSP: `data-state="wrong"` gets `is-shown`.

The server was stopped afterwards, and the probe's Chrome profile was removed.

**Fix:** move the state switcher into one shared `docs/_assets/styled-screens.js`, loaded with `<script defer src>`. Do **not** add `'unsafe-inline'`, which would undo `script-src`'s protection against injected inline script. A per-page `'sha256-…'` hash list also works, but it breaks on every edit.

**Test, red on the fault:** a headless render of one styled screen at a non-default hash, through `serve-docs.py`, shows that state.

### Is the CSP enough? Recommended additions

The header sets only `script-src` and `connect-src`. There is no `default-src`, so images, fonts, frames, objects, forms and the base URL are unrestricted. Script injection and script-driven exfiltration are covered. Three cheap additions close what is left:
- `object-src 'none'`: no plugin content.
- `base-uri 'none'`: an injected `<base href>` cannot re-point relative URLs. Scripts are already pinned by `script-src`, but links and images are not.
- `frame-ancestors 'none'`: another site cannot frame the docs pages. A framed page's comment form posts same-origin, so the 79e stage 1 Origin check would not stop a clickjacked Save.

I do **not** recommend `default-src 'self'` as a blanket rule. It would fall back onto `style-src`, and Mermaid's SVG output and the docs' `style="…"` attributes need inline styles, so it would need `style-src 'self' 'unsafe-inline'` alongside. If it is wanted anyway, the full set is:

`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`

It would be verified by the same line-break render test plus the styled-screen test. The gain over the three additions is `img-src`/`font-src`, which block CSS-based exfiltration (below).

### What an injected diagram can still do under strict

A diagram's source lives in a committed doc, so injecting one needs a merged PR, and review is the first control.
- Under `strict`, labels are HTML-encoded and `click` callbacks and links are disabled. `securityLevel` is one of Mermaid's secure keys, which an `%%{init: …}%%` directive cannot override.
- **What is left:**
  - misleading content: any shapes and text the diagram draws;
  - a render-time denial of service: a huge diagram;
  - CSS through directive-set theme values. With no `img-src` or `font-src` limit, injected CSS can still make the browser fetch an external URL. That is a beacon that the page was viewed, and a weak attribute-selector leak.
- `default-src 'self'` (or `img-src 'self' data:; font-src 'self'`) closes the CSS fetch.
- No script runs: script-src blocks inline and foreign script, and the comment sidecar renders with `textContent` (`comments.js:135`).

### Not verified

- That Mermaid 11.17.2's secure-key list includes `securityLevel`. This is from Mermaid's documented behaviour; I did not read the bundle.
- Which of the 15 styled screens other than `sign-in-second-step.html` lose behaviour that matters. All 15 carry an inline `<script>`; I tested one.
- The proposed `default-src` set has not been rendered.

## Build review: 79i hook fixes (F6, filing rule, parent exclusion)

Reviewed bee3eb8a (F6: the union of an author's issues), c8c44303 (the filing rule, plus a format check on `also_held` paths) and 5001680c (parent excluded), all by implementation-lead, against qa's b39493eb. **Verdict: accepted.** qa's `test_hook_pre_push` ran 42 OK here.

### The union and the parent

- **The union never takes in another author's paths.** Issues are grouped by assignee name. The hook passes `also_held` only from the pushing commit-author's own group, and qa tests that another author's sibling is not in the union.
- **The parent is excluded once the author holds any sub-issue.** 5001680c keeps only the author's ids that have a `parent`, and falls back to the parent only when the parent is all they hold.
- **An issue without `paths:` does not drop the check to warn-only.** The primary issue is the first one with `paths:`. An `also_held` issue with no `paths:` adds nothing. Since c8c44303, a malformed `also_held` `paths:` exits 2, as a sibling's already does, so it is never silently skipped.
- **Plain `cairn guard-push <ID>` by hand** never receives `also_held`, which is not a CLI option. It unions same-parent, same-assignee siblings only, and the parent is not a sibling.
- Defense in depth, not blocking: `cmd_guard_push` trusts that `also_held` belongs to the same assignee. One line checking `other_fm["assignee"] == assignee` would keep a future caller from widening the scope.

**Hand checks.** I ran a throwaway script in the seceng worktree's `temp/`, reusing qa's `PushRepo` harness: real pushes to a bare origin through the real shim and engine. The script was deleted afterwards. Setup: devops-engineer holds the parent `PT-79` (`docs/**`, `lib/**`) and the sub-issues `PT-79e` (`src/**`) and `PT-79h` (`scripts/**`).
- E. Hook: devops commits `lib/guards.py`, a parent-only path → **refused**, path named.
- F. Hook: devops commits inside `src/**` and `scripts/**` → passes.
- G. **By hand**, `cairn guard-push PT-79e` over the same `lib/guards.py` commit → **refused**, path named.
- H. By hand, `cairn guard-push PT-79` (the parent alone) → passes on the parent's scope.

### The filing rule, judged as a rule

**Rule:** an issue present in the working tree but absent from origin's copy counts as a *filing*, not as stale scope, only when all of these hold:
- the push comes from the main checkout;
- a commit **in the pushed range** adds the file;
- that commit's author email is not an agent's;
- (the builder's addition) **no** commit in the range is an agent's.

**What it gives up: nothing that the staleness check protected.**
- That check exists so an agent's commits are never judged against a scope copy that lacks the agent's issue.
- Under the rule, the range has no agent commit to judge. The lead's own commits were never judged by name.
- So the exemption only lets through the lead's routine "file a sub-issue and push" flow, which was a false refusal before.
- **I would not have loosened it differently, and the builder's stricter "no agent commit anywhere in the range" is the right form.** Without it, a lead push that also carries a teammate's commits would judge those commits against a scope missing the new issue.

**Hand-checked, including the case qa could not write red:**
- A. Main checkout, the new issue file **left uncommitted** (no commit in the range adds it), alongside a lead commit → **refused** with `git fetch origin`.
- B. Main checkout, the filing commit made **after** the pushed sha (pushing `<earlier sha>:feature/…`), so the adding commit is outside the range → **refused** with `git fetch origin`.
- C. Main checkout, the lead's filing commit plus a qa-engineer commit in the same range → **refused** (mixed range).
- D. A linked worktree whose filing commit carries a forged non-agent author (`richmosko`) → **refused**. The exemption is main-checkout-only, so forging the email gains nothing from a worktree.

**What the rule still trusts:**
- The main-checkout test (`--git-dir` = `--git-common-dir`). A teammate's tooling is confined to its worktree.
- The local remote-tracking ref used for `tracking..sha`. A stale ref widens the range, which can only add agent commits and so refuse: it fails closed. A forged ref is the known Q3 limit.

### Not verified

- E–H and A–D ran in throwaway repos built by qa's harness, not against this repository's real tracker.
- I did not run E and G against bee3eb8a (before 5001680c) to see them red. qa's b39493eb corrected test covers the fault direction.

## Build review: 79e CSP fix

Reviewed devops-engineer's 26e0dd94 (scripts and the 92 `onclick` handlers moved into `docs/DESIGN/styled-screens/js/`) and eb04a21b (the CSP header). I read both from the shared object store before they were pushed, and exported them with `git archive` into a throwaway folder in the seceng worktree. Both shas are now on origin unchanged, so the review applies to them as they stand. **Verdict: accepted.** The stage 2 condition is met, and all three header additions plus `img-src`/`font-src` are in.

**Header as served** (`curl -sI` against the exported `serve-docs.py` on spare port 18765, on both an HTML page and the Mermaid bundle):

`script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; img-src 'self' data:; font-src 'self'`

There is no `'unsafe-inline'` or `'unsafe-eval'` anywhere in `serve-docs.py` or `docs/`; the only mention is SECURITY's own C-07 prose. `style-src` is unset, as ruled.

**Static scan of `docs/` at eb04a21b:**
- no inline `<script>` block;
- no inline `on…=` handler attribute;
- no `javascript:` URL.

Every script is same-origin: `../_assets/{toc,comments,mermaid-init}.js` and `js/*.js`. In the moved scripts, `location.hash` and `location.search` feed only equality tests, `getElementById`, a fixed regex, and fixed `textContent` strings. There is no `innerHTML`, `eval`, `new Function` or string timer, so there is no DOM-XSS sink.

**Nothing beyond the moved behaviour.** I set every line added under `js/` against every line removed from the styled-screen HTML in 26e0dd94, whitespace-normalised. The only lines not taken from the removed inline code are `sidebar.js`'s one delegated `click` listener and its comment. It adds `collapsed` on `.sidebar-collapse` and removes it on `.sidebar-expand`, on `#app-sidebar`. That is the same class change the removed `onclick` attributes made. No new network call, storage access or DOM write was added.

**Live render.** Headless Chrome with console logging rendered every page under `DESIGN/styled-screens/` plus ARCH, the DESIGN index, tokens, SECURITY and `docs/index.html`, each at five hashes (none, `#wrong`, `#backup`, `#locked`, `#invitation-open`), once served and once over `file://`. That is 145 served renders.
- **Zero CSP violations** in every served render.
- The detector works: a probe page with one inline `<script>` logged exactly one violation.
- **Every styled screen at every hash gave the same DOM served as over `file://`.** The state switching survives the move.
- The five doc pages differ only by the "+ Comment" buttons, which appear when the comments API answers, so only when served. The Mermaid `<svg>` counts are equal on both (ARCH 18, DESIGN 15, SECURITY 1).

The server was stopped (no listener left), and the export, outputs and Chrome profile were deleted.

**Not verified:**
- Clicks through the 92 moved handlers. devops-79 reports that the clicks match. My renders compare the DOM at load and on hash change, not after clicks.

**Tests run here** (after pulling eb04a21b): `test_docs_csp_pages` plus `test_docs_server_request_checks`, 20 OK, run from `tests/workflow` with `DOCS_PORT=18765`, with no server left listening.


## Gate sign-off at dcbf7a8f

Written by reading only, during the gate's quiet period. I ran no tests, servers or browsers for this section. **Verdict: security signs off POLY-79 at dcbf7a8f.**

### Builds accepted, and at which sha

| Sub-issue | Build | Accepted at |
|---|---|---|
| 79e | Host, Origin and Content-Type checks on both local servers | bc7b0cb7 |
| 79h | Test-run guard allow-list, exporter profile, role-name rule | a7a5c359 (rebased 284e7e0f, same patch-id) |
| 79h | Newline as a chain break | e39dab6c |
| 79h | `#` comments, backslash-newline, skip reasons | 53b48249, bb07ced5 |
| 79f | guard-push merges and `--head`, guard-commit merge baseline and done-flip | 694b12b4 |
| 79f | Merge comparison first, foreign header in a linked worktree; board 403 | f3f0a513, ed9824eb |
| 79f | Foreign-header check reads GIT_AUTHOR_IDENT | cca21205 |
| 79g | Allocation and done-flip refused in a linked worktree, judged on the data dir | 01c7a917 |
| 79i | Pre-push hook; linked-worktree helper move | f78a5b25, 9557b2e2 |
| 79i | Union of an author's issues; filing rule; parent excluded | bee3eb8a, c8c44303, 5001680c |
| 79e | Vendored Mermaid 11.17.2, strict mode, CSP | 32dc13e5 |
| 79e | Styled-screen scripts moved to `js/`, CSP completed | 26e0dd94, eb04a21b |
| 79e | `form-action 'self'` | 45891391 (diff read; agreed before the build) |

### The docs header at the tip

`scripts/serve-docs.py` at dcbf7a8f sends these eight directives on every response:

`script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; img-src 'self' data:; font-src 'self'; form-action 'self'`

- No `'unsafe-inline'` or `'unsafe-eval'`.
- No `default-src` and no `style-src`, by ruling: the styled screens need inline styles.
- `form-action 'self'` breaks nothing: no page under `docs/` has a `<form>`, and comments post through `fetch` (`connect-src`). 45891391 changes only that string. I did not render it; qa's f4d0fa07 asserts it.

### Known limits carried forward

- **The pre-push hook's eight items** (in "Build review: 79i → What the hook still does not stop"):
  - `--no-verify` or a nulled `core.hooksPath`;
  - a forged author;
  - a forged remote-tracking ref;
  - the worktree's own `cairn.py` edited;
  - pushes outside `refs/heads/feature/`;
  - the lead's commits and human-assigned issues, never audited by name;
  - pushes from any other path (web UI, `gh api`, another clone);
  - scope stale since the last fetch.

  Against all eight, the controls that hold are server-side: branch protection on `main`, the required `cairn` check, gitleaks over every commit, and PR review.
- **The test-run guard does not judge a heredoc or `-c` body fed to a shell.** `bash <<EOF … EOF` and `bash -c '…'` carrying a full discover pass through. It is a carelessness guard; the limit was ruled known.
- **`core.hooksPath` is relative (`.githooks`) until the merge.** A teammate on a branch cut before POLY-79 merges has no pre-push hook in its tree, so its pushes go unchecked until it merges `main` or is re-spawned. This ends by itself at the merge.
- **Mermaid's `strict` claims rest on Mermaid's documentation.** That covers labels HTML-encoded, `click` and links disabled, and `securityLevel` not overridable by an `%%{init}%%` directive. I verified the pin, the integrity and that no CDN is used, but did not test the library's own sanitiser. The CSP is the backstop: no inline or foreign script runs, and nothing leaves the origin.
- Non-blocking items noted and not built in this loop: a one-line check in `cmd_guard_push` that `also_held` shares the assignee; `cairn comment --author` as an option.

### Changed after my last acceptance

- **Read for this sign-off, not tested:**
  - **b72cbe80** writes `mermaid.min.js.sha256` beside the bundle and un-ignores it. It is an integrity record only and adds no load path.
  - **45891391** is the one-directive header change above.
- **Not looked at:**
  - qa's test-only commits 244f29c6, f4d0fa07 and 65cb8881;
  - the architect's ARCH and TRACKER doc commits (5fd56708, 86719c3a, 3d97eb77, 30176292);
  - the lead's issue-file chore dcbf7a8f.

  None of these touches code that a security control runs.
- **65cb8881, read for this sign-off.** Every repo `test_hook_pre_push.py` writes into is under `helpers.make_empty_tmp_dir` (a `mkdtemp`). Its tracker data is a copy of `scripts/cairn/tests/fixtures/process/cairn`, and every `write_issue`, `write_text`, commit and push goes to that copy, its clone or its bare origin.
- Of the real root it only reads `.githooks/pre-push` (`REAL_SHIM`, copied), the engine sources (`copy_engine`) and the fixtures. No path names the real `process/cairn/` ledgers, so the pass-through entry's stated reason holds.
