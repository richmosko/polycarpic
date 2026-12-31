# Project Context

> This file is auto-loaded at the start of every Claude Code session. Keep it concise — link out, don't inline.

## What this project is

**polycarpic** — personal budgeting and wealth management that grows into a virtual Single Family Office: a genuine double-entry general ledger in PostgreSQL under row-level security, multi-entity (Person / Trust / Business / Household) with shared-access memberships, provider-agnostic transaction import, lot-based securities tracking, and a Monarch/Origin-grade SvelteKit dashboard. Self-hostable on one VPS; native iOS/macOS later. **The operative kickoff record is [`docs/project_kickoff.md`](docs/project_kickoff.md)** (vision, scope, and every architecture/workflow decision); the original brief is [`docs/project_manifesto.md`](docs/project_manifesto.md). The PRD at [`docs/PRD/index.html`](docs/PRD/index.html) absorbs both as it is written.

The project lives at [github.com/richmosko/polycarpic](https://github.com/richmosko/polycarpic). The workflow and artifact conventions are defined in [`process/WORKFLOW.md`](process/WORKFLOW.md). The current state of the work — phase, feature, decisions — lives in [`process/STATE.md`](process/STATE.md). **Read process/STATE.md before doing anything else.**

## Current state at a glance

- **Majors & roadmap:** the tracker's files — `process/cairn/majors/` and `process/cairn/milestones/` — viewed on the board (`/cairn`) or via `scripts/cairn/cairn ls`
- **Phase:** see `## Current Phase` in [`process/STATE.md`](process/STATE.md)
- **Active feature:** see `## Active Feature` in [`process/STATE.md`](process/STATE.md) (a feature = one cairn issue = one PR)
- **Tracker binding:** `process/cairn/config.yml` — ID prefix + board port (run `/setup-tracker` if missing); full spec in [`process/TRACKER.md`](process/TRACKER.md)

## Artifacts

| Doc | Location | Skill that writes it |
|---|---|---|
| Product Requirements | [`docs/PRD/index.html`](docs/PRD/index.html) | `generate-prd` |
| Architecture & Infrastructure | [`docs/ARCH/index.html`](docs/ARCH/index.html) | `generate-archdoc` |
| Security & Compliance | [`docs/SECURITY/index.html`](docs/SECURITY/index.html) | `generate-secdoc` |
| Infrastructure & Operations | [`docs/INFRA/index.html`](docs/INFRA/index.html) | `infra` |
| Design System & UX | [`docs/DESIGN/index.html`](docs/DESIGN/index.html) | `generate-designdoc`, `design` |
| Workflow definition | [`process/WORKFLOW.md`](process/WORKFLOW.md) | team-lead (the main session) |
| Tracker spec (cairn) | [`process/TRACKER.md`](process/TRACKER.md) | team-lead |
| Tracker data: majors, milestones, issues | [`process/cairn/`](process/cairn/) | team-lead |
| Live state ledger | [`process/STATE.md`](process/STATE.md) | team-lead |
| Decision log | [`process/DECISIONS.md`](process/DECISIONS.md) | team-lead |

Open any HTML doc with `/open-doc docs/PRD/index.html` (or just double-click it).

`/serve` starts the docs server (8765) and the cairn board (8766) together; the docs index at `http://localhost:8765/` links to every doc and to the board. `/serve-docs` and `/cairn` still start each one alone.

## How the work is done

**One session works one issue at a time, by the `work-issue` skill**: plan on the issue, red tests, green, proof and review sized to risk, pull request, merge by the risk rule (`process/DECISIONS.md`, 2026-12-25). The main session is **team-lead**; its directives live in [`.claude/roles/team-lead.md`](.claude/roles/team-lead.md), printed at session start by a SessionStart hook.

The rules for each kind of file live in the skills under [`.claude/skills/`](.claude/skills/) (`backend`, `frontend`, `design`, `architecture`, `infra`, `testing`, `risk-review`, `security-read`, `verify`). A skill is loaded with the Skill tool before the files it covers are edited.

A second context is used for three things only: the review of a change that is not low risk (a fresh read-only reviewer), a wide search, and reading long output. The role files in [`.claude/agents/`](.claude/agents/) are backup only: each names one skill, and the loop does not spawn them. **`mcp-broker`** is the exception in use: it absorbs the large payloads of remote MCP servers (Drive, Gmail, Calendar) and returns the distilled facts. The tracker is local files, never MCP.

## Session management

The conversation context isn't infinite. Use these heuristics so we don't lose continuity at the wrong moment:

- **End of an issue** (merged): run `/compact`, update `process/STATE.md`.
- **Session close**: run `/sweep-temp`, then `/sweep-memory`. `temp/` is gitignored; an unplaced finding does not survive cleanup.
- **Phase transition** (Research→Plan, Plan→Implement, back to Research): start a fresh session. The phase artifacts (PRD, ARCH, SECURITY) are the hand-off.
- **Long gap** (hours or days): start fresh; CLAUDE.md and `process/STATE.md` re-orient the new session. A subagent does not survive it.
- **Mid-issue, context over 70%**: `/compact` rather than a fresh start.

When in doubt about where we left off, **read process/STATE.md first** — it's the ledger.

### Resume runbook (fresh session, "let's continue")

On any variant of "continue" or "what's next", before tactical work:

1. **Read the full `process/STATE.md`**: Active Feature and Current Phase. The roadmap is in the tracker (`scripts/cairn/cairn ls`); history is in the git log and issue comments.
2. **Inspect git state**: `git status`, `git rev-parse --abbrev-ref HEAD`, `git log --oneline -10`.
3. **Match branch to context:**
   - `feature/*`: an issue was in flight. `scripts/cairn/cairn show <ID>`, `git diff --stat main...HEAD`, and re-derive what is left from its criteria and plan comment.
   - `phase/*`: a doc update was in flight. Diff against `main`.
   - `main`, clean tree: between issues. Decide from STATE and `scripts/cairn/cairn ls --status todo`.
4. **Check open PRs**: `gh pr list --state open`.
5. **Read `process/WORKFLOW.md` only if needed.**
6. **Say the pickup point in one or two sentences and wait for confirmation** before heavy work. If state is ambiguous (dirty tree on `main`, branch and STATE disagree), say so and ask.

What a past session ruled out mid-issue is in no artifact: ask the user if it matters.

## Project facts

Tracker prefix `POLY`, major `POLY-V1`; token telemetry on (port 4318). `main` is protected: a pull request is required, admins included, no force-push, and the `cairn` status check must pass (`.github/workflows/ci.yml`, strict mode).

## Working principles

- **TDD by default**: the failing test, then the code, then green. The `testing` skill holds the loop and the planted-fault proof.
- **One issue, one branch, one PR**: `/work-issue <ID>` for anything tied to a cairn issue; `/start-doc-update` + `/finish-doc-update` for a doc edit with no issue. **No direct pushes to `main`.**
- **Review sized to risk**: a script reads the changed paths; a change that is not low gets a fresh reviewer, and a high one merges only on the Principal's word.
- **Decisions go in the ledger**: any non-trivial call (stack choice, architectural pivot, scope cut) gets an entry in [`process/DECISIONS.md`](process/DECISIONS.md).
- **Modular, atomic components with self-contained tests**: prefer a new module over growing a large file; every module carries a test file that runs alone. Silent semantic conflicts are caught only by tests.
- **Skills over repetition**: if a process happens twice, extract it into `.claude/skills/`.
- **Skill badge**: Whenever you invoke a skill, start your first response with `[Active Skill: <skill-name>]`.
- **Reusable components**: when a substantial component is reused across projects, needs its own release clock, or already lives elsewhere, treat it as its own template instance — spin it off with `/spin-off-component`, or borrow it as a pinned dependency. Don't split for size alone. See [`process/WORKFLOW.md`](process/WORKFLOW.md) → Shared / reusable components.
