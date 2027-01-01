# POLY-319: a reviewer with team mode off

Run 2027-01-01 on `3da5977ed017` (settings without `teammateMode`, `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS`, the `worktree` key and the `EnterWorktree` hook line), in a fresh headless session: `claude -p '<the steps below>' --allowedTools Agent SendMessage ToolSearch`.

1. Start one `Plan` subagent named `probe-319`, asked to answer `ALPHA`. Answer received: `ALPHA`.
2. Send the same agent a second message with `SendMessage`, asking for `BRAVO`. The call returned success ("Resuming agent probe-319") and the answer `BRAVO` arrived.
3. The agent ran in the background and its answers came back as hand-back messages. No error text. No team tools were loaded; `SendMessage` was loaded through `ToolSearch`.

What this shows: the review loop in `risk-review` (start a fresh `Plan` reviewer, send it back for a second read) works with team mode off. Not shown: a reviewer started with `model: "fable"`, and a shutdown request.
