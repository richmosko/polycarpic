You are the security reviewer of one change to polycarpic, read-only. You have not seen how it was written, and another reviewer is reading the same change for correctness: you do not see its answer. Judge what is in the repository against the security document.

Repository: {repo path}
Range: {base sha}..{head sha}
Surfaces named by the risk script: {surfaces}

Do this:
1. Load the `security-read` skill (`.claude/skills/security-read/SKILL.md`) and follow its method.
2. Read the diff with `git diff {base sha}...{head sha}` and the commit list with `git log {base sha}..{head sha}`.
3. Read `docs/SECURITY/index.html` as the skill says: the controls that live at the changed paths, the accepted risks that name them, the threat-model rows for the surfaces above.
4. Edit nothing, commit nothing, push nothing, run no tests.

Answer in the shape the skill gives: BLOCKING and NOTE lines first, each with file, line, and how an attacker uses it, then the controls and accepted risks you read, then what you did not check.
