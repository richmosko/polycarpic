# POLY-319: a reviewer with team mode off

Run 2027-01-01 on `3da5977ed017` (settings without `teammateMode`, `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS`, the `worktree` key and the `EnterWorktree` hook line), in a fresh headless session: `claude -p '<the steps below>' --allowedTools Agent SendMessage ToolSearch`.

1. Start one `Plan` subagent named `probe-319`, asked to answer `ALPHA`. Answer received: `ALPHA`.
2. Send the same agent a second message with `SendMessage`, asking for `BRAVO`. The call returned success ("Resuming agent probe-319") and the answer `BRAVO` arrived.
3. The agent ran in the background and its answers came back as hand-back messages. No error text. No team tools were loaded; `SendMessage` was loaded through `ToolSearch`.

## Second run: the form a `high` change uses

Same settings, a fresh headless session on the branch, after the first review read asked for it.

1. Start one `Plan` subagent with `model: "fable"`, named `probe-319f`, asked for `ALPHA` and its model id. Answer: `ALPHA claude-fable-5-2`.
2. A second message by `SendMessage`. Answer: `BRAVO`.
3. A shutdown request by `SendMessage`. The call returned success with a request id; no shutdown response or termination notice arrived, only a notice that the agent's turn had finished. No error text.

What the two runs show: the review loop in `risk-review` (start a fresh `Plan` reviewer, send it back for another read) works with team mode off, with and without a named model. Not shown: that `model: "fable"` overrides a session on another model, because the headless session itself ran on `claude-fable-5-2`. The shutdown step behaved differently from team mode: the agent ends with each turn and is resumed by a message, so whether a shutdown request is still needed is to be read from the agent list in the first review after this merges.
