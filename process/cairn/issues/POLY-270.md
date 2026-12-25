---
id: POLY-270
title: pre-pr: clean checkout without a worktree
status: cancelled
milestone: POLY-D
parent: null
blocked_by: []
assignee: devops-engineer
labels: []
priority: P2
pr: null
created: 2026-12-22
updated: 2026-12-24
---

From POLY-224 stage 2. Under the shell sandbox `pnpm pre-pr` exits 2 at `git worktree add` (`.git/worktrees` is not writable), for the lead and for teammates; until this lands the full run is a `!` command for the Principal before every PR. Proposal: `process/cairn/reviews/POLY-224/pre-pr-checkout.md`; ruling: POLY-224 `ruling.md` Addendum 7.

## Acceptance criteria

- [ ] `pre-pr.mjs` makes its clean checkout with `git clone --local --no-checkout` under the checkout's `temp/tmp` (never the shared `$TMPDIR`; `--no-hardlinks` if it is ever placed elsewhere), detached at HEAD, with `origin/main` fetched.
- [ ] A test shows no `.git/worktrees` entry is created and `BASE..HEAD` history is present; the tests that pin the worktree form are moved to the new form.
- [ ] No step relies on a repository hook in the clean checkout (the clone has no `core.hooksPath`).
- [ ] The full run passes in the lead's sandboxed shell; its time is recorded against the worktree form's.
- [ ] WORKFLOW's sandbox section drops the `!` command.

## Comments

### @team-lead — 2026-12-24

Closed as not needed: the shell sandbox is switched off (DECISIONS 2026-12-25, POLY-274), and this issue existed only because of it. POLY-273's timing-test and `::stop-commands::` items are on POLY-266.
