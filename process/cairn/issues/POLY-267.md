---
id: POLY-267
title: pnpm store per checkout
status: cancelled
milestone: POLY-D
parent: null
blocked_by: []
assignee: devops-engineer
labels: []
priority: null
pr: null
created: 2026-12-20
updated: 2026-12-24
---

The sandbox allows writes to the shared pnpm store (`~/Library/pnpm`, `~/Library/Caches/pnpm`) because installs need it. A sandboxed command can rewrite cached package files and their index; another checkout installs them on its next `pnpm install`, and in the main checkout they run with the lead's wider write access (SECURITY C-99, the shared-store limit). The Principal chose on 2026-12-21 to close it.

seceng measured the form on 2026-12-20 (`process/cairn/reviews/POLY-224/ruling.md`, S5): `storeDir: .pnpm-store/v11` and `cacheDir: .pnpm-cache` in `pnpm-workspace.yaml` resolve to the workspace root from any package, and a fresh install wrote nothing under `~/Library`.

## Acceptance criteria
- [ ] The store and cache live inside each checkout and are gitignored; a fresh install in a worktree and in the main checkout writes nothing under `~/Library`.
- [ ] The runtime image does not carry the store (`COPY --from=build /app /app` copies the build stage whole); a test on the built image pins it.
- [ ] CI's pnpm cache follows the new path and install time in CI is measured before and after.
- [ ] The two `filesystem.allowWrite` entries leave `sandbox-block.json` and `.claude/settings.json` (the Principal's commit), and `probe.py` shows `pnpm install` passing without them.
- [ ] SECURITY C-99 drops the shared-store limit.

Tier: Standard; seceng reads the settings change and the image test.

## Comments

### @team-lead — 2026-12-24

Closed as not needed: the shell sandbox is switched off (DECISIONS 2026-12-25, POLY-274), and this issue existed only because of it. POLY-273's timing-test and `::stop-commands::` items are on POLY-266.
