---
name: work-issue
description: Use when asked to work, start, drive or pick up a cairn issue (POLY-n) in one session with no teammates, or on /work-issue. Takes one issue from plan to a merged pull request - plan on the issue, red tests, green, proof and review sized to risk, PR, merge by the risk rule, capture.
---

# work-issue

One issue, one session, one branch, one pull request. No teammate is spawned. A second context is used for three things only: the review of a change the risk script does not call low, a wide search, and reading long output such as a CI log.

Rules this skill rests on: `process/DECISIONS.md`, 2026-12-25, POLY-276.

## Input

`$ARGUMENTS`: a cairn issue id. With none, list `scripts/cairn/cairn ls --status todo` (then `backlog`) and ask which.

## 1. Start

1. `python3 scripts/cairn/check_lead_not_in_worktree.py` and `git status --porcelain`. Stop on a linked worktree or a dirty tree.
2. `scripts/cairn/cairn show <ID>`. Read the body, the criteria and `blocked_by`. An open blocker stops the run.
3. Check the issue's premise against the tree: grep for the mechanism it names before planning on it.
4. Branch from a fresh `main`: `feature/<id-lowercase>-<slug>`, 50 characters at most.
5. `scripts/cairn/cairn set <ID> status=in-progress assignee=team-lead`, and set `## Active Feature` in `process/STATE.md`.

## 2. Plan, on the issue

Write the plan as one issue comment (`scripts/cairn/cairn comment <ID> --author team-lead --body -`):

- the criteria restated, each with the test that will prove it;
- the files you expect to touch;
- **the expected risk**, from `python3 -I .claude/skills/work-issue/scripts/risk.py --paths <those files>` (a forecast; step 4 takes the real answer from git);
- decisions taken, each with its default and one line of why. A decision that changes a criterion amends the criterion in place on the issue: a correction that lives only in a comment is not read by whoever builds from the criteria;
- an estimate in minutes and dollars.

Commit the start and the plan together and push (`git push origin HEAD`, never `-u`).

**Stop and ask the Principal only for:** a one-way door (schema shape, the auth model, money semantics, an outside provider), a rule SECURITY states that the issue would reverse, a new or wider risk, or a scope that has grown past the criteria. Otherwise pick the default, record it in the plan, and go on.

## 3. Red, green, proof

Load the `testing` skill and follow its loop: red tests committed alone, then the code, then a planted fault for every guard the change adds or moves.

Load a domain skill, with the Skill tool, when its description fits the files. Where none exists yet, read the matching agent file's domain sections (`.claude/agents/<role>.md`), and note the gap for step 8.

A hook holds this step for file edits (`.claude/hooks/skill_guard.py`, map in `.claude/hooks/skill_paths.json`): an Edit or Write to a mapped path is refused until each skill mapped to it was loaded with the Skill tool in this session, and the refusal names the skill. Load it and edit again; do not make the change from the shell to get past it. The hook does not see a write made from the shell, an edit by a subagent of a session that loaded the skill, or a skill loaded before the context was summarized: for those the sentence above is the rule. A new skill gets a line in the map, or the map's test fails.

Commit by pathspec, in few commits. Push when a step is whole, not after every edit: each push to an open PR restarts about 14 minutes of CI.

Before the review, push and run `python3 -I .claude/skills/work-issue/scripts/db_gate.py --dispatch` in the background (it waits for CI): for a change under `packages/` or `tests/db/` it passes only when every `db` shard is green on the pushed head. A `refused` answer is fixed before step 4; exit 2 is a refusal too. Run it again after any later commit that touches those folders.

## 4. Risk, from the script

Run it on the committed branch and read the answer. Do not judge the diff yourself:

```
python3 -I .claude/skills/work-issue/scripts/risk.py
```

| First line | What it means | What you do |
|---|---|---|
| `low` | every path is on the short list that needs no second look (docs other than SECURITY, tracker files, styles, images) | read your own diff against the criteria; go to step 5 |
| `reviewed` | some path is on neither list | load `risk-review` and follow "If you are the author": a fresh reviewer reads the pushed sha |
| `high` | some path is on the high-risk list | the same review, and the Principal's word at step 6 |

- Anything else is high: exit 2, a traceback, no first line, or an answer you disagree with. The lists change by a pull request to `risk.py`, which is itself high, never by an exception.
- `--paths` is for the plan in step 2. A merge never rests on it.
- Fix every blocking finding or take it to the Principal. Record the review in `process/cairn/reviews/<ID>/review.md`: each finding and what became of it, and the `## Reviewed shas` block the merge gate reads (`risk-review`, step 4).
- Take the answer again after the last code commit. A change that turns high late gets the review late, from a fresh reviewer on Fable reading from the base (`risk-review`, step 3).

## 5. Pull request

1. Tick each criterion with its proof: `- [x] <text, unchanged> — <file>: <test name>`. A criterion that cannot be met yet stays `- [ ]` with ` — deferred to <ID>` and a comment saying why.
2. Docs: A pull request edits a design doc only when it changes a boundary, an invariant, a control or an accepted risk, or when the doc would otherwise state something false after the merge. Such an edit bumps the doc's minor version and its Last updated date in the same commit. No PDF is rendered or committed for a pull request (DECISIONS 2026-12-28, POLY-286).
3. `pnpm pre-pr` on the committed head, then `git push origin HEAD`. A change under `scripts/cairn/dashboard/` has three more checks first: `references/closing.md`.
4. `gh pr create --head <branch>` with the body from `assets/pr-body.md`.
5. **The closing commit, before the CI run that counts:** `scripts/cairn/cairn set <ID> status=done pr=<url>`, a comment with the PR link, and `## Active Feature` in STATE set to `_None. <ID> (<title>) merged <date> via PR [#n](<url>) — <doc versions>; follow-ups on <IDs>._` with one `- **Next:**` line. `scripts/cairn/cairn check` must print `ok`. Commit, push.
6. Wait for the checks on that head: `python3 -I .claude/skills/work-issue/scripts/ci_wait.py <n>`, in the background. It waits for the run on the pushed head and answers `green`, `red` or `refused`. A red run: read every failing step before naming a cause, fix, push. The same test red twice is a class of fault, not bad luck.

## 6. Merge

Run the gate in the pull request's own checkout, and act on its first line in the same turn:

```
python3 -I .claude/skills/work-issue/scripts/merge_gate.py <n>
```

It reads the facts live: the pull request is open and `CLEAN`, this checkout is its pushed head, every check is green, the origin copy of the issue reads `status: done`, `process/STATE.md` changed only in its Active Feature block, `risk.py` ran on that head, and for a change that is not low `review.md` records a read that still counts for each reviewer.

| First line | What you do |
|---|---|
| `merge` | `gh pr merge <n> --merge --delete-branch --match-head-commit <the head the gate printed>`, then tell the Principal in one message: what merged, the sha, minutes and cost, and the reviewer's findings where one read. |
| `ask` | The risk is high. Ask the Principal, in a closing paragraph of its own that names the pull request. Give each reviewer's result, the general one and the security one where one read, what was not checked, and anything that has to happen on the box. Merge only on their word. Push nothing between their yes and the merge: run the gate again after the yes, and merge only if it still prints `ask` for the head you asked about, with the same `--match-head-commit`. |
| `refused` | Nothing merges. Each line after the first is a fact that does not hold: fix it, wait for green, run the gate again. A reviewer whose read is older than a change that is not low reads again first. |

- Anything else is `refused`: exit 1 or 2, a traceback, or no first line. The gate never merges and no flag turns `ask` into `merge`.
- Merging `main` into the branch after a read makes that read older than everything the merge brought in: unless all of it is low, the reviewer reads again.
- You do not rule a refusal out yourself. A fact the gate reads wrongly is a pull request to `merge_gate.py`.

Always a merge commit, never a squash. `BEHIND` means `main` moved: merge `main` into the branch and wait for one more run.

## 7. After the merge

1. `git checkout main`, `git pull --ff-only origin main`.
2. Watch the push `build` run on the merge sha to its end before saying anything about staging: `gh run list --branch main --event push`.
3. If the change touched `infra/ops/` or `infra/deploy/`, the box needs `infra/ops/install.sh`: say so, and run it only with the Principal's go-ahead and `ssh-add`.
4. `bash .claude/skills/work-issue/scripts/metrics_sync.sh <the merged branch>` pushes this machine's timings and token records to the `metrics` branch. A `refused` answer is fixed now: until it runs, the records exist on this machine only.
5. If the change touched the receiver's engine (`scripts/cairn/otel_receiver.py`, `scripts/cairn/backfill_tokens.py`, `scripts/cairn/cairn.py`, `scripts/cairn/worktree_root.py`, `scripts/cairn/cairnlib/`), restart it: `references/closing.md`.
6. A milestone's last issue, a release, or a pull request that is parked: `references/closing.md`.

## 8. Capture

Before the session ends, for each mistake you had to correct and each rule you found the hard way:

- **First time:** add one line to the Gotchas of the skill that should have prevented it. No such skill: note it on the issue as a gap.
- **Second time** (the line is already there and was missed again): it becomes a script or a CI check before this issue closes. If no check can catch it, mark the line `(prose only)`.

Record the loop on the pull request, after the merge and the metrics sync: `scripts/cairn/cairn loop-stats <ID> | gh pr comment <n> --body-file -`, with one line above it for minutes to an open PR, CI runs, and how many times the Principal was asked something. `main` is protected, so a record written to the issue file after the merge has no branch to ride. Its caps are soft (15 commits, 4 full-suite runs): a row over its cap gets a one-line reason in the record.

Small follow-ups from finished issues are grouped by area into one issue, at the highest risk among them, never filed one each.

## What always needs the Principal

A risk acceptance. Anything on the box (ssh, `install.sh`, a sweep). `--no-verify` on a commit or a push, each time. A settings file change, handed over as one command. A merge of a pull request the script calls high. A forced or destructive git action.

## The tracker's guards

What each push, commit and tracker guard does with one writer, and the one check that does not run for the session's own commits: `references/guards.md`.

## Gotchas

- Read the tree in the turn you report it: a sha, a count or a status from earlier in the session is a different claim from true now.
- A push to a branch with no pull request starts no CI. `gh workflow run ci.yml --ref <branch>` starts a full run and pins the tip at that moment.
- The closing commit goes in before the last CI run. A commit pushed after the Principal's yes restarts every check.
- Ledger dates run UTC: take the date for STATE and DECISIONS from `date -u`.
- A design doc states what is, never what changed or when. Put history in the issue.
- A doc PDF is made only when the Principal asks (`/export-doc`): rendered by CI, fetched with `scripts/pdf-fetch.sh <run-id> <DOC>...`, never rendered on this Mac, never committed.
- A replace that runs to the next heading can delete the rest of a section. Print how many lines a replace removes before writing STATE.md. (enforced at the merge question, for lines outside the Active Feature block: `merge_gate.py`; POLY-301 made the slip a second time)
- An `rm` on a path built from bare variables (`rm -f $O/$f.png`) is stopped by the harness. Write each variable as `"${O:?}"`, or use a literal path. (POLY-301)
- zsh does not split an unquoted variable into words, and a `grep` that finds nothing ends an `&&` chain: run checks as separate commands.
- In the main checkout, a vitest path filter also sweeps `.claude/worktrees/`: add `--exclude '.claude/**'`.
- `gh pr checks --watch` started just after a push exits at once with "no checks reported": never hand-type it. (enforced: `ci_wait.py`, POLY-320)
- `cairn new` leaves an empty criteria line in the new file. Remove it when writing the body.
- Run `pnpm pre-pr` before the review, not after it: a guard under `tests/layers` can refuse a design the reviewer has already passed.
- Issues grouped on one branch share its worst risk and its slowest decision. Group only issues that touch the same files.
- `pnpm pre-pr && git push origin HEAD`, never `;`: a push chained with `;` goes out on a red check. (POLY-295)
- The one push on a red `pnpm pre-pr`: on this Mac it cannot exit 0 for a change under `.github/` (the Compose pin, and the local shellcheck's SC2337 through actionlint). Run it alone, read that only those two steps failed and that every lint finding is SC2337 in a script the branch did not change, then push as a separate command and say so in the pull request. (POLY-295)
- A decision of the Principal is recorded on the issue when it is given, before the DECISIONS entry is written. (POLY-286: the entry said approved while the tree held no record.)
- A change that removes an artifact a rule describes: grep the design docs for sentences that describe it. (POLY-286: SECURITY still said the PDF is committed.)
- A sub-issue filed with `--parent` gets a lettered id (`POLY-282a`), which the merge gate cannot read from a branch name. File a plain issue and name the parent in its body. (POLY-299)
- A reviewer stays alive after its last read: send it a shutdown request once the pull request it read has merged, and check the agent list before the session ends. (POLY-292: five finished reviewers were still running, found by the Principal.)
- A commit by a folder pathspec leaves a new file in that folder untracked and exits 0; naming the new file itself is refused. `git add` each new file, and read `git status --porcelain` as empty before the push. (POLY-284: both reproduced in a scratch repository.)
- A fix to a bug in an inline expression: grep for that expression's shape elsewhere before calling it done. A collapse into a helper is checked by the old shape having no hits, not by the helper existing. (WORKFLOW, moved by POLY-318)
- A change that tightens what a check accepts (a new lint, a narrower list of values): grep the texts that write those values (`.claude/skills/`, `process/WORKFLOW.md`) for values the new check refuses. (WORKFLOW, moved by POLY-318)
- Doc text about a measurement is written after the measurement lands. (WORKFLOW, moved by POLY-318)
- Before deleting a test file, list its cases: those not about the thing removed move to a file that stays. And read the last lines of `pnpm pre-pr`, not only its failed-steps line. (POLY-320: 20 image-step cases went with the record's, and a `ReferenceError` after the steps went unseen through two runs.)
