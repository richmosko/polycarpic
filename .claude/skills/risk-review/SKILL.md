---
name: risk-review
description: Use when reviewing a diff or pull request that touches auth, sessions or MFA, tenancy or row-level security, ledger posting or money, secrets, imports or parsers, migrations or database roles, or box operations and CI; and when work-issue's risk script answers high. Holds one checklist per surface and the brief for a fresh-context reviewer.
---

# risk-review

A review is useful when the reader has not seen the author's reasoning. So the review is done by a second context, briefed from `assets/reviewer-brief.md`.

## When it runs

`python3 -I .claude/skills/work-issue/scripts/risk.py` prints `low`, `reviewed` or `high`, then one line per path that is not low, with its surface. A review runs for `reviewed` and for `high`. Each surface has a checklist:

| Surface | Read |
|---|---|
| auth | `references/auth.md` |
| tenancy | `references/tenancy.md` |
| ledger | `references/ledger.md` |
| secrets | `references/secrets.md` |
| imports | `references/imports.md` |
| migrations | `references/migrations.md` |
| box | `references/box.md` |
| tests | the checklist of the surface the test proves; a test weakened, narrowed or deleted is the finding to look for |
| gate | `references/box.md`, and read the change as a change to the review rules themselves |
| unlisted | the path is on neither list: choose the nearest checklists from what the code does, and say which you chose |
| unreadable | stop: the paths could not be read; treat the change as touching everything |

Read only the checklists the change names.

## If you are the author

1. Commit and push the work. The reviewer reads a sha, never a working tree.
2. Start one reviewer in a fresh context: the `Plan` agent type, which has no edit tools. Give it `assets/reviewer-brief.md` with the blanks filled: the base and head sha, the issue's acceptance criteria, the surfaces. Give it nothing else: no summary of the approach, no list of what you checked, no statement that tests pass. When the risk script answered `high`, start it with `model: "fable"`, whatever model the session runs on; for a `reviewed` change, name no model, so it keeps the session's model. Leave `CLAUDE_CODE_SUBAGENT_MODEL` unset in a session that reviews a `high` change: set, it overrides the model named at the spawn.
   When the answer is `high` and names the auth, tenancy, ledger, migrations, secrets or imports surface, or lists a path under `docs/SECURITY/`, start a second reviewer in the same message: the same agent type, on Fable whatever model the session or an earlier reviewer ran on, given only `.claude/skills/security-read/assets/security-brief.md` with its blanks filled. It reads the change against SECURITY, not against the checklists here. Neither reviewer is shown the other's answer.
3. Every finding that says a guard has no test of its own is planted before you answer it: a survivor means the reviewer is right. Every `blocking` finding is fixed or goes to the Principal. You do not rule a blocking finding out yourself. A fix is a new sha, and every reviewer that read the change reads the range from the sha it last read, whichever of them raised the finding. A read counts at the merge question only when its sha is the head, or `python3 -I .claude/skills/work-issue/scripts/risk.py --base <that sha>` prints `low`. **A change that turns `high` after a reviewer read it as `reviewed` gets a fresh reviewer on Fable, which reads the range from the branch's base.** The model is fixed at the spawn, so the earlier reviewer does not review the high path, and its read does not count for it.
4. Record the findings and what became of each in `process/cairn/reviews/<ID>/review.md`. When two reviewers read, record each under its own heading with the sha it read; a blocking finding of either is fixed or goes to the Principal. The newest sha each reviewer read goes in one block, in exactly this form, which `.claude/skills/work-issue/scripts/merge_gate.py` reads; leave out the security line when no security reviewer read:

   ```
   ## Reviewed shas

   - general: `<sha>`
   - security: `<sha>`
   - blocking open: none
   ```

   A sha is 9 to 40 hex characters. Write `- blocking open: none` only when every blocking finding is fixed; while one is open, leave the line out and the gate refuses. Update the block after each new read.

## If you are the reviewer

1. Read the range you were given with `git diff <base>...<head>` and `git log <base>..<head>`. Name every sha in your answer. Change nothing.
2. For each surface, answer every question in its checklist from the diff. "Not touched" is an answer; silence is not.
3. For each guard the change adds or moves, find the test that fails without it, and judge from the test's own code whether it fails when that one guard alone is removed. You run nothing and plant nothing: name the guard and the missing isolation, and the author plants it (`.claude/skills/testing/scripts/plant_fault.py`).
4. Answer in this shape, findings first:

```
Reviewed <base>..<head> (<n> commits). Surfaces: <list>.
BLOCKING  <file>:<line>  <what is wrong>  <how it fails: input or state, then the wrong result>
NOTE      <file>:<line>  <what could be better; does not stop the merge>
Checked and found sound: <one line per checklist question that held, with the test that proves it>
Not checked: <what you could not verify and why>
```

A finding with no failure scenario is a note. Say plainly when you found nothing.

## Rules for both

- A risk the Principal has accepted (an `R-` entry in SECURITY) is not widened by a review. A new risk is a question for the Principal.
- "The test went red" is not enough. Check that it failed on the guard in question and not in setup or on a neighbouring assertion.
- A test covers what its selector selects. A list that replaced a glob, a path filter, or a classifier keyed on a statement's first word can drop a file from every check.
- Check that a test isolates each failure it claims. One test that fails every call at once proves none of them alone.
- Read the latest state, not the first: the latest grant or revoke, the latest body of a replaced function.

## Gotchas

- A role with no policy reads zero rows under forced row-level security, without an error. A backfill "succeeds" on nothing.
- A postcondition that reads through the same filtered join as the change passes as 0 = 0.
- A CHECK constraint passes on NULL, and `x IN (...)` admits NULL.
- A deferred constraint can be fired early, over zero rows, by `SET CONSTRAINTS ... IMMEDIATE`.
- A row filter in an UPDATE policy's USING clause skips rows silently and takes locks. It belongs in WITH CHECK.
- A lock-then-read guard must read again, under the lock, every column it tests.
- A "nothing was logged" test is blind unless it also asserts that nothing was counted as dropped.
- A marker based on transaction ids ("no write since") fails open after a dump and restore.
- A replaced function is compared with its latest earlier body, branch by branch. Builders copy an older one.
- A new control, threat or risk id is checked free before it is used: grep `docs/SECURITY/index.html` for the id. (POLY-305: C-99 was already taken.)
- A script that copies from a folder someone else can write checks every folder above the file for a symlink, and compares reserved names casefolded: this Mac's disk treats `memory.md` and `MEMORY.md` as one file (POLY-254: both got an outside file into shared memory with exit 0).
