# POLY-320 review

Risk: `high` (gate, box; the change also edits `docs/SECURITY/`). Two reviewers on Fable (Plan agents), two reads each. Neither ran a test or planted anything. Read 1 found two blocking faults, the same two from both reviewers; read 2 found none.

## General reviewer

| Read | Range | Result |
|---|---|---|
| 1 | `708078816a2c..bdbc2ea11318` | 2 blocking, 6 notes |
| 2 | `bdbc2ea11318..3d8bbe62d980` | nothing blocking, 2 notes |

## Security reviewer

| Read | Range | Result |
|---|---|---|
| 1 | `708078816a2c..bdbc2ea11318` | 2 blocking, 4 notes |
| 2 | `bdbc2ea11318..3d8bbe62d980` | nothing blocking, no new note |

| Finding | What became of it |
|---|---|
| BLOCKING (both): `infra/ci/pre-pr.mjs` read `imageRan`, whose declaration went with the record block; any run with the image steps ended in a ReferenceError after the steps | Reproduced (6 red cases). `results` and `imageRan` restored as at the base |
| BLOCKING (both): `tests/ci/pre-pr-record.test.ts` was deleted whole, and about 20 of its cases were the only tests of pre-pr's image step (clean checkout, no secret, push or login, an inherited `EXPECTED_ROUTES` dropped, a pushing step refused, never a bare green) | The cases are in `tests/ci/pre-pr-image.test.ts`, with two new cases for the closing line and three plants |
| Three test files still built the real metrics folder themselves, in a spelling the scan did not read | Those three and a fourth the wider scan found use the helper; the scan reads three spellings |
| `helpers.py` swallows an ImportError of `worktree_root` | Left: the linked-worktree test goes red on it |
| `ci_wait.py`: a gh answer missing a field was a traceback with the `red` exit code; no test with gh absent | Both answer `refused`, each with a test and a plant |
| `ci_wait.py` lists runs with no `--workflow`; a second workflow on `pull_request` would be watched as one | Recorded on POLY-322. `merge_gate.py` reads the checks itself |
| A doubled blank line in `pre-pr.mjs` | Removed |
| Security: the Principal's "A" is on the issue only; no R-n row records that `guard-push` judges nothing in the single-session loop | Put to the Principal at the merge question |
| Security: the docs say 2027-01-02 and the machine says 2027-01-01 | Ledger dates are UTC |
| Read 2: the scan's two newer spellings have no plant of their own | Recorded on POLY-322 |
| Read 2: the new catch in `ci_wait.py` also turns the script's own TypeError into `refused` | Left: it fails closed |

Plants: 16 of 16 caught on `f164fde6c` (`plants.json`, `plants-output.txt`); `3d8bbe62d980` adds only the output file.

Not checked by either reviewer: any test or plant run; gh's real JSON shapes against a live run.

## Reviewed shas

- general: `3d8bbe62d980`
- security: `3d8bbe62d980`
- blocking open: none
