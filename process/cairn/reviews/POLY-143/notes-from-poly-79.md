---
kind: finding
issue: POLY-143
author: team-lead
hold-until: 2026-12-17
hold-reason: place on POLY-143's branch at its start (issue comment or a linked review file)
---

# Notes for POLY-143 from the POLY-79 loop (merged 2026-12-03, PR #191, b8229a33)

POLY-143.md is at its 24 KB cap: move its review logs to `process/cairn/reviews/POLY-143/` before adding these.

1. **Close figures are wrong per sub-issue.** `cairn close` recorded 79f $1.87 / 8m, 79i $1.31 / 13m, 79e $3.81 / 23m, while 79b, 79c and 79d each show about two hours and $11–22. Sub-issue total $68.57; `loop-stats` gives $120.08 for the loop. Time and tokens look filed by window, not by who did the work. Cause already on POLY-143 (receiver resolves the issue once per flush from the main checkout's branch).
2. **Two dashboard gates skip on every CI run:** svelte-check and the dashboard build reproducibility check (no `node_modules` in the cairn job).
3. **Cross-file checks were caught only by CI three times:** fixtures shipping `worktree_root.py` without `cairnlib/`; the Mermaid test's Chrome launch; `test_cairn_test_boundary.py` flagging a new test file. Local narrowed runs do not cover a guard that lives in another test folder.
4. **Push races:** parallel teammate pushes gave non-fast-forward and "cannot lock ref"; the loop ended on one released pusher at a time. Pre-push hook run time not measured.
5. **`loop-stats` suite-time per runner misleads** when recent `main` runs skipped jobs by path filter (`ci:e2e` +465 s, `ci:db` +16 s were not growth). `full_suite_runs` counted 52 (CI-ingested and narrowed runs included).
6. **The worktree guard refuses any command naming `.github`,** so a worktree teammate cannot run `check-pins` or `check-run-expr` at the gate; CI's guard job was the evidence.
7. **`gh pr checks --watch` / `gh run watch` exit early right after a push or dispatch.**
8. Known limits recorded, not built: test-run guard does not read heredoc or `bash -c` bodies; `cairn comment --author` mismatch refusal; one-line also-held assignee check; entities-access duplicate `app-sidebar` ids (DESIGN).

Not for POLY-143 by the Principal's decision (2026-12-03): the worktree agent-memory limit stays as written on POLY-79.
