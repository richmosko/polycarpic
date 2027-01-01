# The tracker's guards with one writer

What each guard does in a loop run by this skill: one author, in the main checkout, on `feature/<id>-<slug>`, with no sub-issue. None is switched off; each still judges a roster agent as before. The push, commit and comment rows are held by `scripts/cairn/tests/test_poly281_single_session_guards.py`; the worktree identity row by `tests/workflow/test_poly224_worktree_identity_hook.py` (`test_lead_has_no_agent_type`, `test_cwd_is_the_main_checkout`).

| Guard | Where | With one writer |
|---|---|---|
| Push: worktree branches | `.githooks/pre-push` | Refuses a push to `worktree-*`. Never met here. |
| Push: identity | `cairn hook-pre-push` | Refuses when `user.name` is set in the repository's own config. The session commits under the global identity, so it passes. |
| Push: fast-forward | `cairn hook-pre-push` | Refuses a push that is not a fast-forward of origin's branch. Applies as it always did. |
| Push: paths | `cairn hook-pre-push` → `guard-push` | Judges an author who is the `assignee` of an issue on the branch. The session's git name is no assignee, so nothing is judged. The first push of a branch prints `no remote-tracking ref`; that is a warning. |
| Push: stray file under `process/` | `guard-push` | Runs only for a judged author, so not for the session. Unchecked here: read your own `git status` before a commit. |
| Commit: comments by two authors | `.githooks/pre-commit` → `cairn guard-commit` | Refuses one commit that adds comments by two `--author` names to one issue file. Always comment as `team-lead`, and it passes. |
| `cairn comment` | the CLI | Refuses while another author's comment is uncommitted in the file. One author: never fires. |
| Worktree identity | `.claude/hooks/worktree_identity.py` | Not wired in settings since team mode went off (POLY-319). No agent in this loop enters a worktree. |
| Lead not in a worktree | `scripts/cairn/check_lead_not_in_worktree.py` | Step 1 runs it. Applies as it always did. |
| `cairn check` | the CLI | Requires no sub-issue, assignee, `paths:`, stage or estimate. Warns on a comment over 40 lines or an issue file over 24 KB. Holds a paragraph of `process/TRACKER.md` or `process/WORKFLOW.md` to 8 sentences and fails on the phrases `say why`, `state both`, `not just` and `worth noting` (`scripts/cairn/cairnlib/guards.py`). |
| `cairn close` | the CLI | Closes a sub-issue with an estimate. Not used here: the closing commit is `cairn set <ID> status=done`. |
| Message cap | `.claude/hooks/message_cap.py` | Blocks a message over 8 lines or 1,200 characters, a message to a reviewer included. |
| Full test run | `scripts/cairn/run_tests.py` | Refuses a full run with no gate named, in any session. `pnpm pre-pr` names its gate. |
