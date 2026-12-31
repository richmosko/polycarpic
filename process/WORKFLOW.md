# Workflow

> The "how" of running this project. Phases, artifacts, gates.

## Phase model

Every project moves through four phases. **Implement and Validate are nested loops at three scales**, from innermost to outermost: **feature → milestone → major line**. The same mechanics repeat at each scale; only the size of the deliverable changes.

```mermaid
flowchart LR
  R[Research] --> P[Plan]
  P --> I[Implement]
  I --> V[Validate]
  V -->|feature passed,<br/>next feature| I
  V -->|milestone complete,<br/>plan next milestone| P
  V -->|findings invalidate PRD| R
  V -->|project complete| done([Ship / Wind-down])
```

| Phase | Done with | Output artifact | Gate to next phase |
|---|---|---|---|
| **Research** | `/generate-prd`, `/generate-designdoc` | `docs/PRD/index.html` (v1) | PRD covers Problem, Goals, Users, Stories, Non-Goals; user approves |
| **Plan** | `/generate-archdoc`, `/generate-secdoc` | `docs/ARCH/index.html` + `docs/SECURITY/index.html` | ARCH covers stack, components, data flow, CI/CD; SECURITY covers threat model + controls |
| **Implement and Validate** | `/work-issue`, one issue at a time | A merged pull request per issue | Criteria ticked with their proof; CI green; review sized to risk; the merge gate followed |

A phase gate is a **human decision**, not an automated check. The lead summarizes gate evidence; the user approves the transition. Approval gets logged in [`DECISIONS.md`](DECISIONS.md).

## Project configuration

One session does the work, by the `work-issue` skill and the domain skills under `.claude/skills/`. The role files in `.claude/agents/` are backup only and are not spawned in this loop; `mcp-broker` is the one agent file in use. The app is a full-stack SvelteKit app over layer packages (`docs/project_kickoff.md` § 2.10).

**Delivery autonomy:** `stop-at-merge`, set 2026-09-23: a pull request the risk script calls `high` waits for the Principal's word, and a `low` one merges on the merge gate's answer (`process/DECISIONS.md`, 2026-12-25).

## Phase-by-phase

### Research

**Goal:** Decide *what* we're building and *for whom*.

- **Activities:**
  - The user is interviewed through the `/generate-prd` skill; user stories, success metrics and non-goals are drafted from it
  - Flows and the first styled screens are drawn in `docs/DESIGN/` via `/generate-designdoc`, once stories are stable (one fidelity tier, no separate wireframe pass); the design system (`tokens.css`/`screen.css`) matures through Plan and Implement
  - Regulatory and high-level security considerations are flagged for SECURITY
- **Artifact:** `docs/PRD/index.html` (+ `docs/DESIGN/` flows & styled screens, late-phase)
- **Gate:** User approves PRD v1.

### Plan

**Goal:** Decide *how* we'll build, deploy, and secure it.

- **Activities:**
  - `ARCH` (system context, components, data flow, tech stack, deployment topology) via `/generate-archdoc`
  - `SECURITY` via `/generate-secdoc` (threat model, trust boundaries, controls, compliance, incident response)
  - CI/CD topology, environments, and a test strategy (unit, integration, E2E split)
  - The roadmap is broken into **milestones (`process/cairn/milestones/`) → features (cairn issues)**
  - **The GA milestone** of the major line is designated (the one that tags `N.0.0`), and each development milestone file gets its `target_tag` (see [Versioning scheme](#versioning-scheme))
- **Artifacts:** `docs/ARCH/index.html`, `docs/SECURITY/index.html`, populated `process/cairn/` (milestones + issues), updated `STATE.md`
- **Gate:** ARCH + SECURITY approved; tracker issues populated for the first milestone.

### Implement and Validate

**Goal:** Build the smallest shippable slice. Repeat.

One session works one cairn issue to a merged pull request, by the `work-issue` skill (`.claude/skills/work-issue/SKILL.md`). The skill is the procedure; this section states only what the project has decided about it.

- **Test first.** Red tests are committed alone, then the code, then a planted fault for every guard the change adds or moves (`testing` skill).
- **CI is the gate.** The whole suite runs in CI on the pull request; the last run on the head sha is the only run that must be green. Locally a session runs the files its change touches and `pnpm pre-pr`. One exception, once before the pull request: a change that adds a migration runs every `tests/db` file, and a change that adds or changes pages runs the browser suite.
- **Review is sized to risk, by a script.** `risk.py` reads the changed paths and answers `low`, `reviewed` or `high`. Anything not low is read by a fresh, read-only reviewer on the pushed sha; a `high` change touching auth, tenancy, the ledger, migrations, secrets or imports gets a second reader for security (`risk-review`, `security-read`).
- **The merge follows the gate script.** `merge_gate.py` answers `merge`, `ask` or `refused`. A `high` change merges only on the Principal's word, and nothing merges red (`process/DECISIONS.md`, 2026-12-25).
- **Risk acceptances are the Principal's**, whatever the risk answer.
- **After the merge** the push build on `main` is watched to its end, and staging is read back when the change has to be seen running (`verify` skill).
- **Gate (per issue):** every criterion ticked with its proof, the pull request green, the review recorded, the merge gate's answer followed.

## The Principal

The Principal is the user: they set the vision, make the phase-gate and merge decisions this document reserves for them, accept or refuse every risk, and own final approval. They often work asynchronously; `process/STATE.md` is what they and a fresh session orient from.

## MCP Broker

Remote MCP servers (Google Drive, Gmail, Calendar, Spotify) return payloads far larger than the fact needed, and in the main session that context is paid for on every later step. `mcp-broker` (`.claude/agents/mcp-broker.md`) is a context firewall: the main session starts it as a subagent with the question, the raw JSON lands in its context, and only the fact and the IDs needed to act come back.

- **Delegate** any read whose payload dwarfs the answer (`search_files`, `read_file_content`, `search_threads`, `list_events`), phrased as an intent, and ad-hoc writes (`save_comment`, `create_event`), for which it returns the resulting ID or URL.
- **Do not delegate** the tracker (cairn is local files: read them, or use `scripts/cairn/cairn ls`/`show`), Figma or the browser tools (interactive, nothing to distill), or a one-off tiny read.

## No shell sandbox

No shell sandbox confines the session or a subagent. A shell can write wherever the user can: the main checkout, the home folder, hooks and settings. It is off because it made too many routine steps into commands that had to be typed by hand, which cannot be done from a phone. What stands in its place, and what that leaves open, is SECURITY C-99.

Steps that wait for the Principal:

- **Settings.** A change to `.claude/settings.json` is his commit.
- **SSH to staging or the box.** He loads the key with `ssh-add` and gives the go-ahead; the lead then runs the command.
- **Merges.** A merge needs his word.
- **`infra/ops/install.sh`.** It uses the box key, so it runs only on his go-ahead, like any other SSH to the box. The box checks what it receives before it runs or unpacks anything (SECURITY C-99).

**Push.** `git push origin HEAD` and `gh pr create --head <branch>`, never `push -u`: it writes the shared `.git/config`. `git commit --no-verify` and `git push --no-verify` need the Principal's word each time.

**Docker limit.** A container sees only the files Colima shares with it, and can reach any network host. Colima's shared folders exclude the home folder on this machine (only `/tmp/colima` is shared), so a container cannot write under it; nothing checks that list, so re-read the Colima config after reinstalling it.

## The `temp/` buffer

A subagent returns **conclusions, not evidence**: a short report, never raw file contents, command output or transcripts. A finding that needs evidence goes to a file, `temp/<YYYY-MM-DD>-<topic>.md`, with the path in the report. CI logs and shots saved by the session go there too.

`temp/` is a **buffer, not storage**. It is gitignored, so nothing in it survives on its own; the session places or discards each file. The lifecycle is deliberately minimal:

| State | Representation |
|---|---|
| Pending | file exists: a finding awaiting a decision |
| Held | `hold-until: YYYY-MM-DD` frontmatter (dated, one-line reason) |
| Placed / discarded | **file deleted** — placement into a tracked artifact, or discard with a stated rationale, *is* deletion |

There is no manifest and no status field — a second source of truth would drift from the directory listing. The filename's date prefix makes age visible in a bare `ls`.

**Experiment code is never committed** (the Principal, 2026-11-30; POLY-172). A spike, a prototype, a throwaway harness or a check script written to answer a design question stays out of git entirely. It lives in the main checkout's `temp/spikes/<ID>/` (gitignored). Only the written record is tracked: `process/cairn/reviews/<ID>/spike.md`, plus the decision in `process/DECISIONS.md` and the owning doc. `/sweep-temp` places the findings there and then discards the code. A spike has no PR of its own; its record rides the issue or doc update that uses it. No top-level directory is created for throwaway work, and CI refuses a tracked `spikes/` or `prototype/` directory (the `guard` job). Removing a tracked directory does not remove it from history, and `main`'s history is rewritten only on the Principal's explicit decision.

**Findings vs deliverables.** The default `temp/` payload is a *finding*: evidence behind a conclusion, which may be summarised at placement. A file carrying **commit-ready text meant to land verbatim** (a doc section, a config block) is a *deliverable*, and declares itself with `kind: deliverable` and `target: <path>` in its frontmatter. A deliverable lands verbatim at its target, and the landed text is diffed against the temp file before the file is deleted, never in the same action.

**Hygiene machinery (visibility, never auto-deletion):**

- **`/sweep-temp`** — the interactive walk: inventory, per-file place / discard / hold decisions, placements landed through the normal branch flow. A session-close step in the team-lead role file. `/sweep-temp status` gives the read-only inventory.
- **SessionStart hook** — whenever `temp/` is non-empty, every session opens with the pending count and how many files are past the **14-day staleness threshold**. Past the threshold (or past an expired hold), `/sweep-temp` recommends discard by default — but deletion only ever happens inside a sweep decision. A stale unplaced finding gets louder each session, never quieter.

## Artifact map

```
.
├── CLAUDE.md                    auto-loaded session context
├── WORKFLOW.md                  this file
├── STATE.md                live state + decision ledger
├── docs/
│   ├── PRD/index.html           product requirements (Research)
│   ├── ARCH/index.html          architecture (Plan)
│   ├── SECURITY/index.html      security (Plan, consult'd throughout)
│   ├── DESIGN/                  design system & UX (cross-phase)
│   │   ├── index.html             entry: principles, flows, screen gallery
│   │   ├── design-system-spec.md  written spec
│   │   ├── tokens.css             design tokens
│   │   ├── screen.css             component/screen styles
│   │   ├── brand/  flows/  styled-screens/
│   └── _assets/                 shared CSS + mermaid loader
├── process/cairn/               the tracker's data — majors, milestones, issues, archive
│                                (config.yml committed; see TRACKER.md)
├── scripts/cairn/               the tracker's engine — CLI, board server, board UI
├── .claude/
│   ├── settings.json            hooks, env, permissions
│   ├── agents/                  backup role files (not spawned) and mcp-broker
│   └── skills/                  workflow + doc-gen skills
└── src/, app/, lib/, etc.   source code layout decided during Plan, recorded in ARCH
```

### Doc-subdirectory convention

Each top-level HTML doc lives in its own `docs/<DOC>/` directory with `index.html` as the entry point. This forward-plans for growth — when a doc accumulates supporting assets (mockup images, component diagrams, threat-model graphics, sub-pages) they sit alongside the index without crowding `docs/_assets/` (which stays reserved for template-shared CSS + JS).

**Adding assets to a doc:**

```
docs/PRD/
  index.html
  images/
    onboarding-mockup-01.png
    onboarding-mockup-02.png
  prd-v0.5.archive.html   ← optional: stash a frozen prior version
```

Reference these with relative paths from `index.html`: `<img src="images/onboarding-mockup-01.png">`. Don't dump per-doc assets into `docs/_assets/`.

**Splitting a doc into multiple files** (only when growth warrants — flat single-file is fine until then):

```
docs/PRD/
  index.html              ← keep as the entry / TOC
  01-overview.html        ← linked from index.html
  02-user-stories.html
  …
```

The `index.html` filename stays stable across the split, so external references (CLAUDE.md, README, skills) don't need updating.

### Test-root convention

One root, **`tests/`** (plural), for every cross-cutting test suite — one subdirectory per concern: `tests/workflow/` (the template's Python convention tests, discovered by `scripts/cairn/run_tests.py` as `test_*.py`), `tests/layers/` (the layer-lint harness and fixtures, Vitest), and so on. Per-package unit tests stay beside their code (`packages/*/src/*.test.ts`). There is no `test/` (singular): POLY-82 created one because its issue text said `test/layers/**`, and the team followed the wording; it was consolidated 2026-11-10. **Issue authors:** when a criterion or `paths:` entry names a test location, name it under `tests/<concern>/`.

### Doc header: version, status, last updated

Every top-level HTML doc (PRD, ARCH, SECURITY, INFRA, DESIGN) carries three hand-maintained header fields. Nothing reads them and no skill bumps them, so the rule is the only thing keeping them honest (ruled 2026-09-27, PRD v1 interview):

- **Version is the document's own number, unrelated to product releases or milestones.** `1.0` is the version the phase gate approves (the Research milestone's definition of done says "PRD v1 approved", and the header should say the same). Before the gate the doc is `1.0` with Status `Draft — pending <phase> gate`; the gate-approval doc update flips Status to `Approved <YYYY-MM-DD>` and changes nothing else, so the approval is a one-line diff.
- **When a doc is edited.** A pull request edits a design doc only when it changes a boundary, an invariant, a control or an accepted risk, or when the doc would otherwise state something false after the merge. Test names, file pointers and implementation detail stay in the code and the issue. A doc that states something false is fixed in the pull request that makes it false, SECURITY first.
- **Each such edit bumps the minor** (`1.1`, `1.2`, …), in the same commit. Typo fixes, link repairs, and late-filled stubs (the Design section filling in late) do not bump. A rewrite driven by a new initiative or a re-planned architecture is a major bump (`2.0`).
- **PDFs.** Doc PDFs are rendered on request and never committed. `docs/*/*.pdf` is ignored by git. `/export-doc` renders one in CI, for the branch head or an ancestor of it, when the Principal asks to read or share a doc; the HTML is the document.
- **Last updated is the date of the last merged substantive edit**, set by whoever makes the edit, in the same commit. It is the field most likely to go stale; until `/finish-doc-update` checks it against the branch diff, the lead's read of the PR is the check.

The same three fields mean the same thing on all five docs; a doc that has not reached its gate is `Draft`, whatever its version number.

## Doc review loop (`comments.md` sidecar)

Each HTML doc (`PRD`, `ARCH`, `SECURITY`, `DESIGN`) supports an optional sidecar `docs/<DOC>/comments.md` for in-process review notes. It's a feedback loop with Claude: write per-section comments in the file, then run `/refine-doc` to have the lead address them.

### Format

```markdown
# PRD Comments

Working notes for review of `docs/PRD/index.html`.

---

## §goals

Need more counter-metrics — what does failure look like at 30 days?

## §non-goals

Should "internationalization" be deferred to v2, or called out explicitly?
```

Each `## §<section-id>` anchor matches an `<section id="...">` in the corresponding HTML doc. Section IDs already exist on every section in the template (`overview`, `goals`, `non-goals`, etc.) — no markup changes needed.

### Workflow

```
1. Open docs/<DOC>/index.html in browser (Chrome via /open-doc).
2. Read; jot per-section feedback into docs/<DOC>/comments.md.
3. /start-doc-update <doc>-address-review-comments    # branch
4. /refine-doc <DOC>                                  # lead addresses comments
5. Review the diff to docs/<DOC>/index.html.
6. /finish-doc-update                                 # open the PR; merged on the Principal's word
```

`/refine-doc` walks the sidecar in file order, addresses each comment in the matching HTML section, and **removes the addressed comments** from `comments.md` as it goes. Comments that need Principal clarification stay in place with a `> [refine-doc deferred YYYY-MM-DD]: <reason>` annotation — answer the question, re-run the skill.

### Gitignored, by design

`docs/*/comments.md` is gitignored at the template level. Comments are working notes, not permanent record:

- The **resolution** is the doc change itself (committed via PR).
- If a comment leads to a decision worth preserving long-term, log it in [`DECISIONS.md`](DECISIONS.md) before running `/refine-doc` — once addressed, the sidecar entry is gone.
- Keeps PR history clean (no review-noise commits).
- Each downstream project can opt into committing comments by un-ignoring the pattern in their own `.gitignore`, if they want a shared review trail.

### When to use

- **PRD review** during Research — primary use case. Walk through `docs/PRD/index.html` in the browser, jot feedback by section, refine.
- **ARCH / SECURITY review** during Plan — same loop, different doc.
- **Periodic refreshes** mid-project — when a milestone closes, take a pass at whether the PRD assumptions still hold; same loop.

### Inline-authoring mode (`scripts/serve-docs.sh` or `/serve-docs`)

Hand-editing `comments.md` works for any editor, anywhere. For a friendlier review experience, the template ships a local server + JS widget that lets you author comments inline while reading the doc in a browser.

**Two ways to start it:**

```
/serve-docs PRD              # preferred — server runs as background under
                             # the Claude session; cleaned up on /exit;
                             # opens the browser to PRD
                             # (omit the doc arg to just start the server)
```

```bash
./scripts/serve-docs.sh      # direct invocation — runs in your terminal
                             # with live request logs; useful for debugging
                             # the server itself
```

Both run the same server (Python stdlib only) at `http://localhost:8765` and serve `docs/`. The `/serve-docs` skill probes for an already-running instance before launching, so it's safe to invoke repeatedly. Browse to `http://localhost:8765/PRD/` (or `ARCH/`, `SECURITY/`, `DESIGN/`) — the widget activates:

- **A small status badge** in the bottom-right shows `connected (N comments)` or `offline`.
- **Hover any section heading** to reveal a `+ Comment` button.
- **Click `+ Comment`** to open an inline panel under the heading: any existing comments for the section are listed (read-only), and a textarea + Save button let you add a new one.
- **Cmd/Ctrl+Enter** saves; **Esc** cancels.
- **Save POSTs to the server**, which appends a `## §<section-id>` block to `docs/<DOC>/comments.md` on disk. The widget refreshes inline.

Sections that already have comments show a `💬 N` count badge next to the heading. Click the badge to open the panel showing existing comments.

**Format compatibility:** the widget and `/refine-doc` use the **same** `comments.md` format. You can mix authoring methods freely — write some comments via the widget, others by hand-editing the file. Both feed `/refine-doc` identically.

**Graceful degradation:** if you open the HTML doc directly from disk (`file://`), or via a non-localhost host, the widget recognizes it can't reach a local server and shows the status badge as offline with a hint. The doc remains fully readable; only comment authoring is disabled. Hand-editing `comments.md` still works.

**Lifecycle:** the server runs in the foreground — Cmd+C (Ctrl+C) to stop. Override the port with `DOCS_PORT=8080 ./scripts/serve-docs.sh` if 8765 collides.

**Security shape:** the server binds to `127.0.0.1` only (no LAN exposure), accepts only its two API endpoints (`GET /api/comments`, `POST /api/comments`), and writes only to `docs/<DOC>/comments.md` after validating `doc` against a whitelist (`PRD`, `ARCH`, `SECURITY`, `DESIGN`) and `section` against the `[a-z][a-z0-9-]*` pattern. No auth needed.

### Pass status

- **Pass 1** (shipped) — convention + `/refine-doc` skill. Hand-edit `comments.md`, run the skill.
- **Pass 2** (shipped) — inline widget + local server (`scripts/serve-docs.sh`). Same format on disk; nicer authoring UX.
- **Pass 2 QoL** (shipped) — `/serve-docs` skill that backgrounds the server under the Claude session, so reviewing doesn't require juggling a separate terminal.
- **Pass 3** (not planned) — would handle inline edit/delete of existing comments via the widget, comment threading, or multi-user attribution. Defer until single-user usage surfaces a real need.

## Version control & the tracker

- **Git is non-negotiable.** Commit at every meaningful step. Push when a step is whole.
- **Branches:** `feature/<issue-id>-<kebab-slug>` for an issue (use `/work-issue`); `phase/<phase>-<slug>` for non-feature doc updates during Research/Plan or meta edits anytime (use `/start-doc-update`).
- **No direct pushes to `main`.** All changes, doc-only updates on `phase/...` branches included, merge by pull request, always with a merge commit (the only method the repo settings allow). An issue's pull request merges by `work-issue` step 6: the merge gate script answers, and a `high` change waits for the Principal's word. A doc-only pull request merges on the Principal's word, or by them in GitHub's UI.
- **Enforce at GitHub-level.** Skills and docs are advisory — the **hard enforcement layer** is GitHub branch protection on `main` (Settings → Branches → Add rule → require pull request before merging). Enable this at first-run; without it, the workflow's "no direct pushes" rule is bypassable.
- **SSH-key setup once per repo.** Run `/setup-claude-deploy-key` on first bootstrap — it generates a passphrase-less Ed25519 key (`~/.ssh/id_ed25519_claude_<repo>`), helps you register it as a GitHub deploy key with write access, and pins the repo's git to use it via `core.sshCommand`. This eliminates `Permission denied (publickey)` failures that occur when Claude Code can't unlock your main passphrase-protected SSH key from its non-TTY bash.
- **Commits** include the cairn issue ID when applicable: `feat(PT-14): add login flow`.
- **PRs** reference the cairn issue in the body (`Tracker: PT-14 — process/cairn/issues/PT-14.md`). The `done` flip is the branch's final commit, before the CI run the merge rests on, and nothing is pushed between the Principal's yes and the merge.
- **The tracker is cairn** — files in git under `process/cairn/`, per-repo, no accounts, no caps, no MCP (full spec: [`TRACKER.md`](TRACKER.md)). Set up via `/setup-tracker` on first session; view via `/cairn` (the board at `localhost:8766`). The session reads and writes the issue files directly, or via the `scripts/cairn/cairn` CLI for the two operations plain edits can't do safely (race-free ID allocation, frontmatter-only rewrites) and for context-economical listing.

### Estimation

Effort is estimated in **dollars** (`estimate.cost_usd`/`actual.cost_usd`,
priced at close time from `scripts/cairn/prices.json` — POLY-34 revises this
from the raw token sum, which a model swap or a caching change could move by
an order of magnitude with no change in work) and **gate cycles** (bloat —
one red→green pass or one review round); raw tokens and wall-clock are
recorded but secondary, and human minutes never appear (kickoff § 2.12; full
design: [`scripts/cairn/docs/estimation.md`](../scripts/cairn/docs/estimation.md)).
Schema: [`TRACKER.md` → Effort estimation](TRACKER.md#effort-estimation-poly-3).

- **Before the work:** the plan comment on the issue carries an estimate in minutes and dollars (`work-issue` step 2). `cairn estimate <ID>` seeds a guess from closed reference classes.
- **After the merge:** `cairn loop-stats <ID>` reads the actuals from the OTel receiver and the commit log, and the record is posted on the pull request (`work-issue` step 8). Its caps are soft (15 commits, 4 full-suite runs); a row over its cap gets a one-line reason in the record.
- **Sub-issues and `cairn close`** (one estimate and one measured window per stage) remain in the tool and are described in the design note; the one-session loop does not use them.

### Metrics branch

`process/cairn/metrics/` (hook-recorded test runs, backfilled/otel token usage) is a **nested git worktree of an orphan `metrics` branch, never merged into `main` or any feature/phase branch** (team-lead ruling, `process/cairn/issues/POLY-4.md` @ 5495132) — these files are append-only, cross-session ledgers that would otherwise dirty every branch's working tree on every test run or receiver flush, with no meaningful diff to review. The branch carries its own `.gitattributes` (`*.jsonl merge=union`, so concurrent appends from different sessions merge rather than conflict) and its own `.gitignore` for the otel receiver's runtime scratch (pidfile, `.lock`, `.sessions/`, its log). Bootstrap is idempotent and automatic in the **main checkout only** (a no-op in any linked worktree — every session's writes already reach the main checkout's copy): `scripts/cairn/ensure_metrics_worktree.py` runs as a SessionStart hook step, mounting the worktree (a local `refs/remotes/origin/metrics` if one exists, regardless of whether that run's own fetch succeeded; a fresh orphan only when `git ls-remote` positively confirms origin has no `metrics` ref at all — an unreachable/unauthenticated origin is never guessed to mean "absent") the first time the checkout needs it. A pre-existing non-worktree directory there is swapped aside and restored afterward: the otel receiver's runtime scratch is moved straight back, while a `*.jsonl` the checkout already provides is merged line-by-line rather than dropped, since the freshly-mounted branch is never a superset of a local copy that kept accumulating hook appends since the last push. `test_run_record.py` commits its own `test-runs.jsonl` append inside that nested worktree after every run; `metrics_sync.sh` (`work-issue` step 7) commits any outstanding `token-usage.jsonl` changes too, pulls (`--no-rebase`, so the union driver resolves concurrent appends), then pushes `metrics` to origin — no hook ever pushes.

| Our concept | cairn artifact | Version digit |
|---|---|---|
| **Major version line** (`V1`, `V2`, …) | `majors/<id>.md` — one per major; concurrent; owner, health, target ship; `status: done` when the line is EOL'd. **`V<N>` names the line by the version it culminates in**, so a `V1` line shipping `0.x` is pre-GA, not mislabelled ([TRACKER.md → Major file](TRACKER.md#major-file)). | **MAJOR** (`x`) |
| **Milestone** | `milestones/<id>.md` (development milestones **named by target version**, `kind: product`, carry `target_tag` + `ga`; definition milestones use letter ids, `kind: process`) | **MINOR** (`y`), or **PATCH** for a patch milestone — the digit its `target_tag` moves |
| **Feature** | `issues/<ID>.md` (one issue = one PR) | — (identity via issue ID + release notes) |
| **Hotfix** | `issues/<ID>.md` on the milestone it patches, or a **patch milestone** grouping a batch of them (own `target_tag`) | **PATCH** (`z`) |
| **Sub-issue** | `issues/<ID>.md` with `parent:` | — |

### Versioning scheme

Releases follow **strict [semver](https://semver.org)** — `MAJOR.MINOR.PATCH` — with each digit bound to a workflow layer:

| Digit | Bound to | Bumps when |
|---|---|---|
| **MAJOR** (`x`) | Major line (`majors/<id>.md`) | A breaking change ships. A new major **opens a new major file**. |
| **MINOR** (`y`) | Milestone | A **development milestone** completes (a backward-compatible feature batch). |
| **PATCH** (`z`) | Hotfix / patch milestone | A backward-compatible fix ships against an already-released milestone — as hotfix issues on it, or grouped as a standalone patch milestone with its own `target_tag`. |

**A feature is not a version digit.** Features land continuously inside a milestone; their identity is the **issue ID + PR**, and they're enumerated in the milestone's GitHub Release notes. Keeping `z` for hotfixes preserves semver's compatibility signal — `v1.3.2` tells a consumer it's a safe patch over `v1.3.0`, which it couldn't if `z` counted features.

**MINOR is not the milestone ordinal.** `MINOR` restarts at `0` for each major and counts *product releases within that major*. The `M<n>` label (M0, M1, M2…) is an unversioned development-milestone ordinal — it carries no version information, so it always runs ahead of `MINOR`. To kill the ambiguity, **name development milestones that tag by their target version** (`1.0`, `1.1`, `2.0`) — **milestone ↔ `target_tag` is 1:1**: a feature milestone moves MINOR, a patch milestone moves PATCH. Definition milestones use letter ids and descriptive names (`A` — Bootstrap & Research, `B` — Plan).

**One milestone per release (Model A).** The run-up to any release — `N.0.0` above all — is a *single* milestone, internally subdivided via the [subdivision mechanism](#definition-milestones-vs-development-milestones) when it's large. Pre-release checkpoints inside it are cut as semver pre-release tags (`N.0.0-alpha.1`, `-beta.1`, `-rc.1`), which sort *before* `N.0.0`. This keeps **milestone ↔ `target_tag` 1:1**: no two milestones claim one tag, and a single release's run-up is never split across milestones. (A post-release patch milestone is a separate release with its own tag — not a split.)

**GA is designated at planning time, never inferred.** During Plan (`B`), **at most one** milestone is flagged per major line as **GA** — `ga: true` in its milestone file, the one that tags `N.0.0` — and records target versions in each file's `target_tag`. Designation may be **deferred**: a major with no GA milestone yet is legal and lints clean (`cairn check` enforces *at most* one, never *at least* one), because committing to which release is `N.0.0` before the shape of the product is known is a guess, not a plan. Don't assume "first product milestone = `N.0.0`."

**The `0.y.z` → `1.0.0` transition.** The founding Initiative starts at MAJOR `0`, semver's reserved "no compatibility promise" zone, so its pre-GA milestones get **real minor numbers** — `0.1.0`, `0.2.0`, `0.3.0`. Cutting `1.0.0` is the human act of *declaring the line stable*; you create a milestone literally named `1.0` and the MINOR counter resets there. Later majors (`V2`+) have no reserved zone, so their pre-GA run-up uses **pre-release identifiers** (`2.0.0-rc.1`) or stays untagged while `V1.x` keeps shipping to users.

**Parallel major maintenance (`V1.x` + `V2.x`).** When breaking work starts, create `majors/<PREFIX>-V2.md` (prefixed, per [TRACKER.md → Milestone ids](TRACKER.md#milestone-ids--definition-vs-development)); now two majors are `in-progress`. `main` tracks the **highest active major**; each prior major gets a long-lived **`release/N.x` branch**. Tags are cut from the matching branch (`v1.4.2` from `release/1.x`, `v2.1.0` from `main`); the flat tag namespace disambiguates automatically. A `V1` bugfix is an issue on a `V1` milestone (PATCH bump only); a `V2` feature is an issue on a `V2` milestone. `majors/V1.md` moves to `status: done` when you EOL the `1.x` line.

Worked example — the two majors side by side:

```
Major V1                               Major V2 (opens later, runs concurrently)
─────────────                          ──────────────
Bootstrap & Research  → (untagged)     V2 Research / Plan   → (untagged)
Plan                  → (untagged)     2.0 (GA-designated)  → v2.0.0
0.1 (MVP)             → v0.1.0           ├─ checkpoint       → v2.0.0-beta.1
0.2                   → v0.2.0         2.1                  → v2.1.0
1.0 (GA-designated)   → v1.0.0
1.1                   → v1.1.0
  └─ hotfix           → v1.1.1  ◄─── still shipping from release/1.x
```

### Definition milestones vs. development milestones

Milestones come in two flavors. **Definition milestones** (`A` — Bootstrap & Research, `B` — Plan) track the Research and Plan phases themselves as first-class milestone files (`kind: process`), seeded automatically by `/setup-tracker`; they use letter ids (the letters `M` and `V` are both reserved — `M<n>` always means development, `V<n>` a major line) with descriptive names and **do not tag releases**. **Development milestones** (`kind: product`) are the actual scope chunks of the product, **named by the tag they cut** (`1.0`, `1.1`, `1.1.2` — milestone ↔ `target_tag` is 1:1) — or by an `M<n>` ordinal when they won't tag a release — and are populated during `B`, when the [GA](#versioning-scheme) one is also flagged.

The point of giving Research and Plan their own milestones is that those phases are often as complex as a development milestone — drafting a PRD or designing an architecture generates a real backlog of sub-tasks (interview a stakeholder, sketch a flow, decide a stack). Treating them as milestones means that work is **trackable as issues** with the same visibility as product work, and a fresh session sees the board populated from Day 0 instead of waiting until Plan completes.

**Subdivide if complexity warrants.** If Research turns out to be heavy, split `A` into `Aa — PRD draft`, `Ab — PRD review & refinement`. Same for `B` if Architecture vs Security warrant separate tracks. Each subdivision is its own milestone file. `/setup-tracker` seeds two as the floor, not a cap.

- **Attribution is the `assignee` field.** An issue worked by the session carries `assignee: team-lead` (or `@handle` for a human); comments carry their author natively (`### @team-lead — <date>`). The Linear-era `agent:<role>` labels are retired.
- **No cap, no overflow tier.** cairn has no issue limit and no forced archiving, so the Linear-era overflow machinery — the backlog promotion queue and its skills, is retired. A scoped item is simply an issue with `status: backlog`; `cairn archive --done-before <date>` is occasional hygiene so a years-old project's board stays readable — issues remain in git and greppable forever.

## Shared / reusable components

Sometimes a chunk of a project is substantial enough — and reusable enough — to deserve its own repo. For a solo developer the driver is almost always **reuse**: a component used by more than one project, or one that needs its own release clock, or one you've **already built elsewhere** and want to pull in. All three reduce to the same model.

### The model: a reusable component is its own template instance

A graduated component is, structurally, its own project. So it gets the full treatment: **its own repo (cloned from this template), its own tracker** (`/setup-tracker` — cairn is per-repo, so this is free), its own PRD-lite + ARCH scoped to the component, and its own issues. It's released on its **own cadence** via semver git tags. Parent projects consume it as a **dependency pinned to a tag**, and record the relationship as an ARCH integration point + a [`DECISIONS.md`](DECISIONS.md) entry on both sides.

This reuses machinery you already have: the [tracker model](#version-control--the-tracker), the [release-tagging process](#release-process), and the template bootstrap itself. The component is just another repo with its own board.

### Graduation rubric — when to split

Split a component into its own repo when **any** of these hold:

- **Reuse** — it's (or will be) consumed by **≥2 projects**.
- **Independent release cadence** — it ships on a different clock than its host.
- **Access / boundary** — it needs separate visibility, licensing, or (future) collaborators.
- **It's already a separate product** — borrowing an existing repo is this case by definition.

**Do not split** when the only driver is **size or context management.** A big-but-cohesive project is better served by monorepo workspaces (pnpm/Nx/Turborepo, Cargo workspaces, Go multi-module) or git worktrees for parallel work — all of which avoid the cross-repo coordination tax. Splitting a non-reused component buys you overhead and no isolation benefit.

### Release mechanism for solo dev — git tags, no registry

You don't need to operate a package registry. Every major ecosystem consumes git tags directly, so **semver tags are your release mechanism**:

| Ecosystem | Pin a tagged version |
|---|---|
| Go | `go get github.com/you/lib@v1.2.0` (native; no registry by design) |
| npm / pnpm | `"lib": "github:you/lib#v1.2.0"` |
| Python | `uv add "lib @ git+https://github.com/you/lib@v1.2.0"` |
| Cargo | `lib = { git = "https://github.com/you/lib", tag = "v1.2.0" }` |
| Containers | push to GHCR (free), pin by tag |

The component's release flow is the same [Release process](#release-process) the template already defines — cut `vX.Y.Z`, draft GitHub Release notes. **Honor semver**: a breaking change ripples to every consumer, so bump the major and note migration in the release.

### Spin off (extract a component → its own repo)

Use **`/spin-off-component`**. It mechanizes the fiddly, error-prone part: extract the component out of the monorepo **with its history** (`git subtree split` by default; `git filter-repo` when files moved across the path over time), create a new repo from the template, import the extracted history under `src/`, cut `v0.1.0`, and record the linkage in both repos. It then hands off the **parent-side refactor** — swapping the in-tree code for the pinned dependency — to a normal `/work-issue` issue, so the swap is test-covered. See the skill for the full procedure and caveats.

### Borrow (pull an existing repo in as a dependency)

No skill — it's light enough to do by hand:

1. **Pick the mechanism.** Default to a **pinned git-tag dependency** (per the table above). Reach for a git **submodule** only if you need the source co-located, or **subtree** if you'll routinely push changes back upstream.
2. **Pin to a tag**, never a moving branch — reproducible builds.
3. **Record it** — add an ARCH *Integration Points* entry ("consumes `lib@v1.2.0`") and a `DECISIONS.md` entry (what, why, version).
4. **Cross-link if it's yours.** If the borrowed repo is another of your template instances, note the linkage in both repos' `DECISIONS.md` (cairn is per-repo — there is no cross-repo board to link in). If it's third-party, note the upstream source + license instead.

**cairn's test boundary is spin-off-clean.** `scripts/cairn/tests/` holds only tests whose subject is
code under `scripts/cairn/`; this repo's own convention tests (STATE.md shape, agent-definition
blocks, workflow-doc scanners, non-cairn hooks) live in `tests/workflow/`, which `run_tests.py`
picks up as a second root only when it exists — so `/spin-off-component` can extract
`scripts/cairn/` with its suite intact.

## Importing existing artifacts

When a project comes with pre-existing PRD or ARCH documents (or similar), the `/generate-prd` and `/generate-archdoc` skills support an **import mode**: pass the source path as the skill's argument and the doc-gen flow analyzes the legacy content, maps it to the template's framework, and runs the interview **only for the gaps**.

### Why "import" rather than "replace"

Existing artifacts encode decisions, stakeholder context, and constraints that took real work to gather. Importing preserves that signal. Throwing away the legacy doc and running a greenfield interview discards it.

### Source formats supported

- `.md` / `.markdown` / `.txt` — read directly
- `.html` / `.htm` — read; HTML tags stripped for analysis
- `.pdf` — Read tool with `pages` parameter (max 20 pages per request)
- Google Docs / Drive files — `mcp__claude_ai_Google_Drive__download_file_content`
- Other formats — convert to one of the above first

### Classification rubric — PRD content

| Existing content type | Maps to | Action |
|---|---|---|
| Problem statement, motivation | PRD §1 Overview | port directly |
| Goals (qualitative) | PRD §2 Goals | port + push to quantify in interview |
| Goals (with metrics) | PRD §2 Goals | port as-is |
| User personas / audience | PRD §1 + §4 | port |
| Feature list (high-level) | PRD §4 User Stories | **decompose** into "As a X..." form |
| Feature list (detailed) | tracker backlog issues (`cairn new … --status backlog`) | port out of PRD entirely |
| Implementation plan / "how it works" | ARCH | **flag as misplaced; relocate** |
| Tech stack choices | ARCH | **flag as misplaced; relocate** |
| Roadmap / timeline (coarse) | milestone files (`process/cairn/milestones/`) | port + restructure |
| Roadmap / timeline (per-feature) | tracker issues | port as backlog |
| Risks / open questions | PRD §10 | port directly |
| Background / history | PRD §11 Appendix | archive |
| Out-of-scope items | PRD §3 Non-Goals | port (uncommon in legacy PRDs — a win when found) |
| Decided architectural choices | `DECISIONS.md` + ARCH §8 | extract with rationale |

### Classification rubric — ARCH content

| Existing content type | Maps to | Action |
|---|---|---|
| System overview / context | ARCH §1 System Context | port + add Mermaid diagram |
| Component breakdown / module list | ARCH §2 Components | port + add diagram |
| Data model / schema | ARCH §2 + §3 Data Flow | port |
| API spec / contracts | ARCH §2 + §3 | port; preserve detail |
| Tech stack choices | ARCH §4 Tech Stack & Rationale | port + push to add rationale if missing |
| Deployment topology | ARCH §5 Deployment Topology | port + diagram |
| CI/CD pipeline | ARCH §6 CI/CD Pipeline | port |
| Integration points | ARCH §7 Integration Points | port |
| Non-functional requirements | PRD §6 Non-Functional Requirements | **flag as misplaced; relocate** |
| Security architecture / threat model | SECURITY | **flag as misplaced; relocate** |
| Trade-offs / alternatives | ARCH §8 Trade-offs | port (often missing — a win when found) |
| Open questions | ARCH §9 Open Questions | port |
| Roadmap / timeline | milestone files (`process/cairn/milestones/`) | **flag as misplaced; relocate** |
| Acceptance criteria / feature specs | PRD §5 + tracker issues | **flag as misplaced; relocate** |
| Background / context / history | ARCH appendix or archive | port to appendix |

### What gets archived

Original source documents are moved to `docs/archive/<YYYY-MM-DD>__<original-filename>` and referenced from the new doc's Appendix. Stored under git for an audit trail.

### Limits and honest caveats

- **80/20 automation.** The rubric handles ~80% of content classification; the remaining ~20% needs human judgment. The skill surfaces ambiguous cases for confirmation.
- **Lossy refactoring is possible.** Some legacy content is valuable *because* it's prescriptive. The user can override the rubric per section before the refactor commits.
- **Multi-file imports.** If a project's PRD is spread across multiple files or Google Docs, run import in stages — start with the most authoritative source, layer others in.
- **AGILE pushback is welcome.** If the user disagrees with a proposed refactor (e.g. wants to preserve a waterfall roadmap), record the deviation in `DECISIONS.md`; the framework bends.

## Versioning external artifacts

The repo + git tags are the canonical record of *what shipped*. Artifacts accessed via MCP — Figma designs, Google Docs/Sheets, etc. — live outside git and have their own version history. The current APIs don't support programmatic tagging in any usable way:

| Platform | Read versions | Create / name versions via API |
|---|---|---|
| **Figma REST API** | `GET /v1/files/:key/versions` | **Not supported** — UI only |
| **Google Drive API** | `revisions.list`, `revisions.get` | Limited — `keepForever:true` works for binary files only; Docs/Sheets editor files have no API for naming revisions (UI naming works on free accounts) |
| **cairn** | Full git history per issue file, automatic (`git log --follow`) | Implicit — no action needed |

So revision tagging is **manual at milestone or release boundaries**:

- **Figma** (Pro+ tiers): file menu → Save to version history → add a label (e.g. `v0.1.0 MVP designs`). *Free tier doesn't retain named versions; rely on auto-save for short-term recovery only.*
- **Google Docs / Sheets** (all tiers including free): File → Version history → "Name current version" → label it (e.g. `v0.1.0`).
- **Record the label** in the `DECISIONS.md` entry for that release so future-you can resolve "what Figma state corresponds to v0.1.0?" without guessing.

The intent is **recovery in case something goes wrong** — not perfect cross-system reproducibility. Native auto-save history covers most damage; named versions at release boundaries cover the rest. Revisit this convention if/when MCPs expose programmatic revision-tagging.

## Decision logging

Every non-trivial decision (stack pick, architecture pivot, scope cut, deferred feature, security exception) gets a one-paragraph entry in [`DECISIONS.md`](DECISIONS.md) (sibling of this file under `process/`) with:
- Date (absolute, e.g. `2026-05-20`)
- Decision (one sentence)
- Why (one or two sentences)
- Alternatives considered
- Who approved
- Supersedes (if it overturns a prior decision)

The log is **consolidated, not append-only** (Principal's rule, 2026-09-22): a decision that supersedes an earlier one replaces that entry with the condensed new guideline and names what it replaced in `Supersedes:`. Version history is the audit trail; stacked reversals are the failure mode this avoids.

`DECISIONS.md` is **not auto-loaded** into session context (unlike `STATE.md`). Pull it in explicitly when you need to recall historical context — e.g. "why did we pick Postgres?" This split keeps the live-state ledger lean and lets the decision log scale as the project ages without bloating every session.

### What goes where — log-shape conventions

Don't accumulate per-PR narrative inside this file or `WORKFLOW.md`. Each log shape has a home:

| Question being answered | Where it lives | Why |
|---|---|---|
| **"Why did we choose X?"** (architectural decision, ADR) | [`DECISIONS.md`](DECISIONS.md) | Evergreen reference; survives long after the decision was made |
| **"When did X happen?"** (per-PR / per-session execution narrative) | Git commit messages + the issue file's `pr:` field and comment log (`process/cairn/issues/`) | Git log is comprehensive and free; the board gives at-a-glance scanning. **This includes session history — `STATE.md` keeps none** |
| **"Where are we right now?"** (current state, active feature, phase) | [`STATE.md`](STATE.md) | Live, mutable, auto-loaded — a dashboard, never a log |
| **"What changed in vX.Y.Z?"** (per-release notes for end-users) | **GitHub Releases** (see [Release process](#release-process) below) | Auto-drafted from PRs; published with its own URL/RSS/API; no extra file to maintain |

The template intentionally **does not ship a `CHANGELOG.md`**. Git log + GitHub Releases cover the same need with no upkeep cost. If a downstream project wants an in-repo file (e.g. for editor-local grepping), add one — but it's not a default.

**The design docs follow the same rule.** `docs/{PRD,ARCH,SECURITY,INFRA,DESIGN}/index.html` describe the system as it is now. A doc's header holds Owner, a one-phrase Status, Version and Last updated; it holds no per-version history. A doc has no changelog section and no "changes to re-fold" list. Body text states a rule in the present tense, without who ruled it, when, or which version it came from. A cross-reference names a control, section or open-question id without a version number, and an issue id appears only where work is still to be done. The record of what changed lives in git, the PR, the issue comment and `process/DECISIONS.md` (user rule, 2026-11-11).

## Release process

Releases are **human decisions**, never automatic, and a release is never tagged unasked.

**When to cut a release.** When the most recent merge completes a milestone's "Definition of done" (the milestone file's body, `process/cairn/milestones/<name>.md`). Definition milestones (`A` — Bootstrap & Research, `B` — Plan) don't get tagged releases — they're internal phase gates. Development milestones tag on completion, and **the version comes from the milestone's name + its `target_tag` field** per the [Versioning scheme](#versioning-scheme): a milestone named `1.1` completing tags `v1.1.0`; the [GA](#versioning-scheme)-designated milestone of a major line tags `vN.0.0`; a hotfix against a shipped milestone bumps PATCH (`v1.1.1`). Pre-release checkpoints inside a not-yet-GA milestone are cut as `-alpha/-beta/-rc` tags, and `V1.x` maintenance releases are tagged from the `release/1.x` branch while `main` carries the newest major.

**The flow at milestone close:**

1. When a merge completes a milestone, the session asks: "Tag this as a release? (recommended: vX.Y.Z)"
2. Confirm the semver number.
3. Tag locally and push: `git tag -a vX.Y.Z -m "Release vX.Y.Z — <milestone name>"` → `git push origin vX.Y.Z`.
4. **Draft GitHub Release notes** from the auto-generated PR list:
   ```bash
   gh release create vX.Y.Z --generate-notes --draft --title "vX.Y.Z — <milestone name>"
   ```
   The `--generate-notes` flag auto-populates from PR titles merged since the previous tag. The `--draft` flag holds it unpublished so you can curate for end-user framing (turn engineering subject lines into user-facing prose) before publishing.
5. Edit the draft at `https://github.com/<owner>/<repo>/releases` — re-group by user impact, soften jargon, add migration notes if applicable.
6. **Publish** when curated. The release is then immutable, has its own URL, RSS feed, and API endpoint — no extra file in the repo to maintain.
7. **Replace** the single data row in `STATE.md` → Releases with this release — never append. The section holds exactly one row (the latest tag); older releases live at [GitHub Releases](https://github.com/<owner>/<repo>/releases), never in this file (ruled 2026-09-02, PT-75). Hard limit: the whole markdown row — outer pipes, link URL, everything — is **≤ 200 characters**, machine-checked by `tests/workflow/test_state_releases_bound.py`. Fixed row template:
   ```
   | vX.Y.Z | YYYY-MM-DD | <major-line> | <milestone-id> (<short milestone name>) — [release](https://github.com/<owner>/<repo>/releases/tag/vX.Y.Z) | <branch> | Draft|Published |
   ```

**Why GitHub Releases instead of `CHANGELOG.md`:** publishing happens once per release (low overhead), the auto-draft from PR titles is a real time-saver, and the artifact lives where downstream users naturally look (the repo's Releases page). If a project later wants both surfaces, they can add `CHANGELOG.md` and sync it manually — but it's not a default.

## Deployment topology

The [Release process](#release-process) defines *when a version is cut*; this section defines *where each branch/tag deploys*. They're deliberately separate: the template's default keeps `main` continuously integrated while **production advances only at release cadence** — so you get trunk-based development's small, continuously-reviewed PRs **and** milestone-atomic production deploys, without a long-lived integration branch.

**The rule of thumb:** `main` churning per-feature is only a problem if `main` deploys straight to production. So **don't point production at `main`.** Point it at the release **tags** the [Release process](#release-process) already cuts.

### Default: trunk-based, prod ≠ main

| Environment | Deploy trigger | Cadence | Purpose |
|---|---|---|---|
| **Preview / ephemeral** | every PR (or push to `feature/*`) | per-feature | Each feature gets a live URL so you review the *real thing*, beyond green tests. Vercel / Netlify / Cloudflare Pages / Render / Amplify provision these automatically per PR. |
| **Staging** | push to `main` | per-feature (continuous) | `main` is continuously integrated and auto-deployed to staging. Churn here is the *integration signal*, not a hazard — staging ≠ prod, so nothing user-facing is at risk. |
| **Production** | git **tag** `v*` (or a `production` branch you fast-forward at milestone close) | per-milestone / release | Prod moves **only** when a `MINOR`/`PATCH` tag is cut — exactly the milestone cadence, with **zero** extra branch topology. |

This is the mapping to reach for when asked "where do I point the deploy webhook?" — **preview → PRs, staging → `main`, production → tags.**

Platform specifics (all consume git tags directly — no registry needed):
- **Vercel / Netlify / Cloudflare Pages:** set production to a designated branch and gate it on tags via a GitHub Action, or point production at the tag and let every other branch/PR auto-get a preview URL.
- **Render / Railway / Fly:** prod service deploys on tag push (GitHub Action → deploy hook); staging service tracks `main`.
- **Roll-your-own GitHub Actions** (cleanest, platform-agnostic): `on: push: branches: [main]` → staging job; `on: push: tags: ['v*']` → prod job.

### "Every issue must not break `main`" is a CI gate, not a branch

The guarantee that a feature can't break `main` comes from **branch protection → required status checks**, *not* from where PRs target. The feature PR runs the full test suite and GitHub **refuses the merge if it's red**; combined with the [test-first](#implement-and-validate) rule, `main` stays green by construction. So make **Require status checks to pass** a *mandatory* box in the `main` protection rule (the first-run checklist lists it as optional "only if you have CI" — once you have CI, it isn't optional). This is the actual enforcement layer; no branch topology substitutes for it.

The one thing CI can't catch is a feature that's individually green but **incomplete as a user-facing capability**. That's what **feature flags / shipping the code dark** are for — not a branch. Merging releasable-but-unreleased code to `main` behind a flag is the trunk-based norm and is healthier than a long-lived divergent branch that drifts and conflicts.

### Multi-major deploys

Production for each active major deploys from **its own tags**: `v2.1.0` from `main` (highest active major), `v1.4.2` from the `release/1.x` branch (see [Parallel major maintenance](#versioning-scheme)). If both majors are live for users, run a production environment per major, each triggered by its matching tag namespace. Staging still tracks `main` (the newest major); a `release/N.x` branch can get its own staging environment if a maintenance line needs pre-prod validation.

### Opt-in alternative: milestone-integration branch

If a milestone must stay **coherent and off `main` until complete** — a risky migration, an atomic cutover, or work that can't be safely flagged dark — a per-milestone integration branch (`milestone/N.y`) is a legitimate opt-in: features merge into it, and a single PR lands it on `main` at the milestone boundary. Treat it as a **per-milestone exception, logged in [`DECISIONS.md`](DECISIONS.md)** — not the default — because it costs the template's 1:1 *issue = PR* invariant, replaces N small reviewable PRs with one big-bang diff (worst-case for review quality), and accumulates drift against `main`. It also needs its own required status checks, or it becomes an unprotected de-facto trunk. Reach for it only when feature flags genuinely can't isolate the risk.
