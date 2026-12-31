# POLY-283 review

Risk: `high` (gate, box). One reviewer (Plan agent, Fable), three reads. It ran no tests and planted nothing.

## General reviewer

| Read | Range | Result |
|---|---|---|
| 1 | `b4cf76120c33..4de736762bf2` | 1 blocking, 9 notes |
| 2 | `4de736762bf2..149509521f3e` | blocking closed; 1 new note, 2 held |
| 3 | `149509521f3e..446b59591e6e` | nothing blocking, no note open |

| Finding | What became of it |
|---|---|
| BLOCKING: the thin `loop-helper` file pointed at `verify` (the staging read) with Bash and had lost its never-list and the test that pinned it | Fixed in `f61d0421b`: the list is back in the file, the file holds no Write or Edit, `test_the_helper_keeps_its_limits` pins it, three plants |
| "Names its skill and nothing else" not isolated: a permission mode, memory store or team tool in a head passed | Fixed: the head is held to five keys and an exact tools line; plants for a permission mode, a memory store and a hyphenated key |
| No plant for the folder set, the skill-call sentence, the thin test | Plants added for the sentences, the body and the broker; the folder set has no plant (the plant script replaces text, it cannot add a file) |
| `mcp-broker` pinned only as a file name; its worktree block still names deleted skills | The broker's name, servers and size are pinned; its text is left as the Principal asked and goes to POLY-318 |
| "The edit guard counts only that call" was wrong for a path that needs more than one skill | Reworded: the agent loads each skill the guard names; `seceng` and `loop-helper` hold no edit tool |
| The pin on the `extensions.worktreeConfig` settings line was deleted with its file | Kept in `tests/workflow/test_worktree_config_setting.py` |
| The retired-skill scan read `SKILL.md` only | It reads every text file under the skill folders, backticked names included |
| The risk table lost its case for a skill outside the gate skills | The case is `sweep-temp/SKILL.md` |
| A backfill re-run over old transcripts would split `implementation-lead` records | Not fixed here: a criterion on POLY-319 |
| A blank line left in `test_poly236_report_rule_text.py` | Removed |

Plants: 19 of 19 caught on `446b59591` (`plants.json`).

Not checked by the reviewer: the tests and plants themselves; the spawn test beyond its record (one of nine files); live settings hooks under a thin agent; whether `check_feature_branch_invariant.py` and `pre_pr_record.py` still have a caller; leftover agent-memory files (POLY-319).

## Reviewed shas

- general: `446b59591e6e`
- blocking open: none
