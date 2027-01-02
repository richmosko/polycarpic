# POLY-285 review

Risk: `high` (gate, box). One reviewer (Plan agent, Fable). It ran no tests and planted nothing.

## General reviewer

| Read | Range | Result |
|---|---|---|
| 1 | `8c8e8533db06..dc4746a21823` | 1 blocking, 8 notes, 6 guards with no plant |
| 2 | `dc4746a21823..21bf715e1362` | nothing blocking, 2 notes |
| 2, new head | `dc4746a21823..b00782988f68` | nothing blocking, 3 notes (one repeated), 1 guard with no plant |
| 3 | `21bf715e1362..c424d14c871e` | nothing blocking; the two open notes repeated |
| 3, final head | `b00782988f68..589f9c73de4f` | nothing blocking, no note |

| Finding | What became of it |
|---|---|
| BLOCKING: root `CLAUDE.md` is not in the `cairn` job's path filter, so a change to it alone skips the test that holds its budget | `CLAUDE\.md$` added to `infra/ci/cairn-changes.sh`; both pins updated; a test and a plant |
| The probe's `--allowedTools` adds to the project's allow list, which holds shell commands | The tool set is fixed by `--tools`; a test and two plants |
| A timeout or a missing binary ended in a traceback and exit 1 | Both give no result, exit 2; a test with a stand-in that hangs; two plants |
| `finished()` took any result line | The turn cap, or a success that is not marked an error; three refusals each with an assert; plants |
| A Skill call counted whether or not it succeeded | It counts only with a non-error result of the same id; four cases and the no-id case; plants |
| Probes wrote to the real skill-use log | The probe's hook writes to a scratch file; a stand-in test shows the log and the folder reach the session; the 18 lines already written were removed by hand |
| The wiring check passed `exit 0; python3 …` and `… || true` | Exact equality with the call; three bent commands each fail alone |
| The own-name check split on whitespace | A word-boundary pattern, with its own test and plant |
| The new test classes sat after `unittest.main()` | Moved |
| Guards with no plant (size floors, list checks, `finished()`, `main()`, `headless()`) | Each has a test and a plant; `main()` is tested for the unknown-name exit and `report()` for its lines |
| `triggers-run.md` predated the committed probe form | Run 3 recorded on the committed form |

Plants: 40 of 40 caught on `57fcbf8a9f93` (`plants.json`, `plants-output.txt`); `589f9c73de4f` adds only the output file.

Not checked by the reviewer: any test run; that a real turn-cap end carries `is_error` true (the author's recorded observation); `main()` past the unknown-name exit; the hand removal of 18 lines from this machine's `skill-use.jsonl`; whether `9f44af931` is the Principal's own commit. Eight of the ten skills were not run again in the committed probe form.

No security reader: the risk script names gate and box only.

## Reviewed shas

- general: `589f9c73de4f`
- blocking open: none
