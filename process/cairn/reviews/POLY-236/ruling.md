# POLY-236 ruling: one report per turn, fewer interruptions, a helper

The lead, 2026-12-16, on the Principal's approval of the same day ("approve, build all three changes in POLY-236"). It replaces the 500-character closing rule of 2026-12-14. Measurements are in the issue.

## 1. One report per turn (every file in `.claude/agents/`)

These three bullets open each Reporting section. They replace the "NEVER write more than 500 characters" bullet and the "One message per turn" bullet.

> - **Your closing text IS your report to the lead.** When your turn ends, its last text reaches the lead whole, as an idle notification. Write the report there and send the lead no `SendMessage` with the same news, before or after. At most 8 lines and 1,200 characters, sha first: what landed, paths changed, what is broken or was not run, and one bubble-up only if it changes a decision. A turn that ends only to wait closes with one line naming what you wait for.
> - **`SendMessage` to the lead is for news that cannot wait for the end of your turn**: a failing check, a security finding, or a refused command, while you go on working. If you cannot go on, end the turn with the question as your closing text. One exception: at shutdown, send the memory line as a message, because an approved shutdown ends your process.
> - **Settle it with the teammate who owns it.** Questions about names, seams, paths, counts and test data go to that teammate by `SendMessage`, and the lead does not get a copy. The lead hears three things: done, blocked, or a decision that belongs to the lead or the Principal. Never settle between yourselves a change of scope, a crossed ruling, an accepted risk, or a permission: those go to the lead.

Every other line in those files that says the opposite changes with them. Known: "plain-text output reaches no one and is not a fallback", "Address reports to the `teammate_id`", "Your communication primitive is `SendMessage`", and "deliver by `SendMessage`" wherever the reader is the lead. A report to another teammate still goes by `SendMessage`. Asking for the container slot and saying "clear" still go by `SendMessage` when the turn goes on.

The same change is made in `.claude/roles/team-lead.md` (the spawn-brief bullet, "An idle notification is not a report", the idle-without-report ladder) and `process/WORKFLOW.md` (gates text, rule A1, async mechanics). The spawn-brief bullet quotes the first bullet above. New text for the lead's idle bullet:

> - **An idle notification is the report.** Read it as one. A direct message is something that could not wait. If a teammate sends both with the same news, remind it once; on the second time, tell the Principal.

## 2. The helper (`.claude/agents/loop-helper.md`, model `sonnet`, effort `medium`)

One per loop or milestone, spawned at the start. It does the lead's routine reading and record keeping and answers in one line where one line is enough.

It does:
- watch a CI run, a build or a release to its end, and report the result, the minutes, and for a red job the failing test and the first error line;
- read long logs, transcripts and diffs, and answer the question asked about them;
- prepare tracker text in its own worktree: criteria ticks with the proving test the lead or qa names, issue comments marked as written for the lead, STATE lines, the PR body, follow-up issues;
- list what a teardown must keep: worktree state, `temp/` files, unplaced memories.

It never: merges, opens or closes a PR, pushes to `main`, pushes a tag, approves or rules on anything, accepts a risk, reaches staging or any server, uses a key, edits settings, hooks or another agent's memory, removes a worktree or a branch, or speaks for the Principal. It ticks no criterion on its own judgement.

The push guard matches commits by author to a sub-issue, so the lead files one sub-issue for the helper at loop start, with paths `process/**`.

## 3. The lead's own steps (`.claude/roles/team-lead.md`, a short section "Your context is the budget")

> - Each step re-reads your whole conversation, on the most expensive model. Fewer steps matter more than shorter ones: one command that answers the whole question, and no look at a result that changes nothing.
> - Routine reading goes to `loop-helper`: CI watching, long logs, tracker text, teardown lists. Keep for yourself the merge, staging reads, the Principal's decisions, and the final check against the tree.
> - ux-designer checks screenshots. Open one yourself only when the Principal needs your view of it.
> - A notice with nothing new gets no tool call and no status line to the Principal.

## 4. Measuring it (`scripts/cairn/loop_stats.py`)

- `msgs_to_lead` reads 0 on POLY-212, where hundreds arrived. Find out why and fix it, or count direct messages from the lead's own transcript, as `lead_inbound` does.
- Add `lead_steps` (the lead's requests in the window) and `idle_only_steps` (the requests that answer a delivery made only of idle notices).
- `idle_dup_of_direct` stays as it is.

## 5. Tests

`tests/workflow/`: one test that every agent file (the new one included) opens its Reporting section with the three bullets, word for word from one constant, and one that no tracked file under `.claude/`, nor WORKFLOW, nor CLAUDE.md still holds the old rule: the 500-character closing cap, "reaches no one", "is not a report" about idle notices. Each is shown red before the text changes. `loop_stats` gets tests for the two new counts and for the fix. `message_cap.py` does not change.

## 6. Not in this loop

No hook on a teammate's closing text. 7 of 360 closing texts on 16 December were over 500 characters, so length is not the fault being fixed. If duplicates go on in the next loop, the next step is a hook that refuses a routine report sent as a direct message.
