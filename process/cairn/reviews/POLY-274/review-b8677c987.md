# seceng review: b8677c987 (with 2c963f503 and bcfd9bc2b)

Range c9dbee580..b8677c987. **Not a pass yet: 8 of the ruling's 14 items are closed, 6 are open.** All six are wording; no control was weakened in code. `install.sh`, the hooks, the skip gates and the CI workflows are unchanged since the loop started.

| Sha | Verdict |
|---|---|
| 2c963f503, bcfd9bc2b (qa-274) | Pass. The removed tests pinned the sandbox block, the probe, the pnpm helper and the `!` commands, nothing else. The no-`-u`, `--head`, teardown-order and `--force`/`-D` pins remain. The WORKFLOW scan carries its own bad and good samples. |
| b8677c987 (devops-274) | Fixes F1 to F4 below. |

## Items (ruling § 3)

- **Closed (8):** 1, 2, 3, 7, 10, 12, 13, 14.
- **Open (6):** 4, 5, 6, 8, 9, 11.

| Finding | Item | What is wrong | Fix |
|---|---|---|---|
| F1 | 6 | `/merge-pr` § 7 step 2 calls the reviewed copy "the only route to the shared folder". A teammate's shell can write there, so unreviewed memory could pass as reviewed. | Drop the clause. Before the carry, the lead reads `git status --porcelain` in the main checkout; an unexplained change, agent memory included, is unreviewed. |
| F2 | 5 | WORKFLOW says a teammate's shell can write anywhere, never that it must not. | State the rule: only its own worktree and the scratch folders; nothing blocks a breach. |
| F3 | 5 | "A container reaches only what Colima shares with it" is false for the network. | Files: only what Colima shares. Network: any host. |
| F4 | 8, 9, 4 | `pdf.yml:1` gives the sandbox as the reason; `install.sh:32,36` says "sandbox temp area". `GUARD_TEXT` (`test_install_tmp_guard.py`) and `GUARD_REFUSAL` (`test_install.py`) pin the message. | Words only; the `case` patterns stay unchanged. The message and both pins land together. |

## Ruling on the code comments (item 11)

They mislead, so they change. Comments only, no code.

1. `.claude/hooks/worktree_identity.py:3-4`, **must fix.** It says `config.worktree` is protected from a teammate. It is not, so a reader would take the identity as proof. Say: the hook sets it so that no teammate has to; a shell can change it afterwards.
2. `.claude/hooks/test_run_record.py:259`, **must fix.** "Runs outside the sandbox" is the only reason given for refusing links, so the guard now looks obsolete. It is not. Say: the hook writes into the main checkout from a path a teammate controls, so it follows no link.
3. `.claude/hooks/test_run_record.py:285-288` and `scripts/cairn/run_tests.py:515-518`, **must fix.** "Cannot write the main checkout" is false. Say: a teammate's run does not write the main checkout; the hook moves the lines.
4. The same phrase in `test_poly224_pending_test_runs.py` and `test_poly224_worktree_identity_hook.py`: optional. The assertions hold in either state.

## Runs

- `test_poly224_skill_text`, `test_cairn_test_boundary`, `test_poly224_worktree_identity_hook`: green. `tests/infra/ops/test_install*.py`: 49 run, green, 1 skip.
- `test_poly274_sandbox_off`: 1 red of 6, the `sandbox` block in `.claude/settings.json`. Expected until the Principal's commit.
- Not run: `tests/ci/anchor.test.ts` (read only; its list equals `anchor.mjs`), and the full suite.

The closing verdict waits for the final tip.
