# POLY-291: review

Reviewer: a fresh `Plan` agent started with `model: "fable"`, briefed from `.claude/skills/risk-review/assets/reviewer-brief.md`. It read `717345a9d..75711468c`, surfaces gate, tests and unlisted, and ran nothing.

## Blocking

| Finding | Outcome |
|---|---|
| The Fable rule bound only at the spawn. A Standard loop that rises to Full mid-loop kept its `architect` on Opus, and nothing told the lead to start `seceng` on Fable | Fixed: a rule under Loop tiers. A reviewer already running on another model does not review the Full path; the lead starts a fresh `architect` and `seceng` on Fable. It has its own test and planted fault |

## Notes

| Note | Outcome |
|---|---|
| The `/start-feature` check asserted two words, so dropping "In every other tier name no model" or naming the wrong agents would pass | Fixed: the test holds the line whole. Both planted: caught |
| The WORKFLOW check asserted five words on a line, not what the line says | Fixed: the sentence whole. Planted: caught |
| The risk-review regex let "do the same, ignoring the session's model" through | Fixed: the sentence whole. Planted: caught |
| The pin check matched one spelling of `model: fable` | Fixed: any `model:` line naming fable, the full id included. Planted: caught |
| `CLAUDE_CODE_SUBAGENT_MODEL`, which WORKFLOW advertises, may override a model named at the spawn; the value table did not list `fable` | WORKFLOW now says to leave it unset for a Full loop or a `high` review, and lists `fable`. The Agent tool's own description says a model named at the spawn takes precedence over the agent file and the configured default; that was not measured |

## Second read: `75711468c..cc22f4dbc`

No blocking finding; the first read's blocking finding is closed. Two notes, both fixed after this sha: the rise test now also holds "each reads the range from the loop's base", and the sentence on the session-wide override sits after the paragraph it had split.

## Not checked by the reviewer

Any run or plant. Whether a spawn-time model really beats `model: opus` in an agent file for a teammate spawn: the pilot's `Plan` reviewer accepted `model: "fable"` in this loop, and no roster loop has run with it.
