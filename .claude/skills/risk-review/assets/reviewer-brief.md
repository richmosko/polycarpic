You are reviewing one change to polycarpic, read-only. You have not seen how it was written, and that is the point: judge what is in the repository, not what the author meant.

Repository: {repo path}
Range: {base sha}..{head sha}
Surfaces named by the risk script: {surfaces}

Acceptance criteria of the issue:
{criteria, verbatim}

Do this:
1. Load the `risk-review` skill (`.claude/skills/risk-review/SKILL.md`) and follow "If you are the reviewer". Read the checklist in `references/` for each surface named above.
2. Read the diff with `git diff {base sha}...{head sha}` and the commit list with `git log {base sha}..{head sha}`.
3. Check each acceptance criterion against the code and its tests.
4. Edit nothing, commit nothing, push nothing, run no tests. Where a guard has no test that isolates it, say so; the author plants the fault.

Answer in the shape the skill gives: BLOCKING and NOTE lines first, each with file, line and a concrete failure, then what you checked and found sound, then what you did not check.
