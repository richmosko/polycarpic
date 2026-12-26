# POLY-275: `/doctor` context baseline, taken 2026-12-26 (before the POLY-280 pilot)

Taken on `main` at `843a36216`, Claude Code 2.1.358 (native install, latest on its channel). Token figures are estimates: characters / 4.

## Loaded at the start of every lead session

| Component | Characters | Est. tokens |
|---|---|---|
| `CLAUDE.md` | 12,399 | 3,100 |
| `.claude/roles/team-lead.md` (printed by the SessionStart hook) | 15,086 | 3,770 |
| `process/STATE.md` (printed by the SessionStart hook) | 3,138 | 780 |
| Lead memory index `MEMORY.md` | 7,324 | 1,830 |
| Listing of 11 project agents and 24 project skills (names and descriptions) | 15,447 | 3,860 |
| Listing of about 30 skills from four plugin bundles never used here | about 9,000 | 2,250 |
| **Total** | **about 62,400** | **about 15,600** |

Loaded per teammate at spawn: its agent file, 12,765 to 19,830 characters (3,200 to 5,000 est. tokens) each.

No `~/.claude/CLAUDE.md`, no `CLAUDE.local.md`, no `.claude/rules/`, no nested `CLAUDE.md`. MCP tools are deferred (names only in context).

## Use in the scan window (50 sessions, 2026-12-20 to 2026-12-26)

- Tool calls: Bash 5,886; SendMessage 1,577; Read 374; Agent 150; Write 131; Edit 131; Skill 50; EnterWorktree 47.
- Skills run: finish-feature 14, start-feature 13, merge-pr 8, start-doc-update 4, finish-doc-update 4, sweep-temp 2, sweep-memory 2, cairn 1, serve 4 (typed).
- Project skills with no run in the window: drive, export-doc, generate-archdoc, generate-designdoc, generate-prd, generate-secdoc, open-doc, refine-doc, serve-docs, setup-claude-deploy-key, setup-tracker, spin-off-component.
- Plugin bundles with no use since install: engineering, product-management, productivity, enterprise-search.
- Hooks: SessionStart median 14 to 79 ms, worst 379 ms, no timeouts. PreToolUse and PostToolUse hooks leave no timing record.
- Denials: SendMessage refused by the message-cap hook 24 times; no read-only command denied often enough to pre-approve.

## Health

One install, on PATH, config agrees. All settings files parse. Every agent and skill definition has valid frontmatter, no name collisions. Default permission mode is auto. Background auto-update is off by the user's setting; the version is current.
