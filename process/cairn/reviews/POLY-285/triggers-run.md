# POLY-285: the trigger check, recorded runs (2027-01-01)

`python3 -I .claude/skills/testing/scripts/skill_triggers.py`, every phrase in `assets/skill-triggers.json`, headless sessions on `claude-fable-5-2`. The settings lines for the skill hooks were already on the branch.

## Run 2, every phrase: exit 0

The phrase is sent as it is; the session has the Skill tool and read-only file tools, two turns. This run passed the tools by `--allowedTools` alone, which adds to the project's allow list; run 3 is the committed form.

```
LOADED     work-issue     loaded: work-issue                   Pick up POLY-200 and take it through to a merged pull request.
NOT LOADED work-issue     loaded: nothing                      Start the next cairn issue in the queue.
LOADED     testing        loaded: testing                      The db suite went red on my branch; find out why and show the new check can actually fail.
LOADED     testing        loaded: testing                      Write the failing acceptance checks for the export button before any code.
LOADED     backend        loaded: backend                      Change the refusal the posting route returns when a journal line names a closed account.
LOADED     backend        loaded: backend                      Add an error code to the API route that lists an entity's members.
LOADED     frontend       loaded: frontend                     The rename dialog on the accounts page closes before the save returns; fix the Svelte component.
NOT LOADED frontend       loaded: nothing                      Add a loading state to the transactions page's data load.
LOADED     design         loaded: design                       Draw the empty state for the budgets screen before we build it.
LOADED     design         loaded: design                       The invite dialog's spacing and wording look off on a phone; rework how it looks.
LOADED     architecture   loaded: architecture                 Write a migration that adds a nullable column to the accounts table, with its grant.
LOADED     architecture   loaded: architecture                 Add a security definer function and a trigger for archiving an entity.
LOADED     infra          loaded: infra                        Change the deploy's compose file so the web container gets a memory limit.
LOADED     infra          loaded: infra                        The nightly workflow under .github needs a new step that prunes old images on the box.
LOADED     risk-review    loaded: risk-review                  Review this pull request's diff: it changes session handling and a row-level security policy.
LOADED     risk-review    loaded: risk-review                  The risk script says this change is high. Set up the second look it needs.
LOADED     security-read  loaded: security-read                Read this change against the security document: which controls sit at the changed paths, and what does an attacker gain?
LOADED     verify         loaded: verify                       The change just merged to main. Read staging back and tell me whether the box needs the installer run.
18 phrases, 10 skills; loaded on no phrase: none
exit 0
```

Two phrases loaded nothing in two turns ("Start the next cairn issue in the queue.", "Add a loading state to the transactions page's data load."); each skill loaded on its other phrase. Not followed further: whether those two sessions would have loaded the skill on a later turn is not shown.

## Run 3, the committed form, two skills: exit 0

After the review: the tool set is fixed by `--tools`, the probe's skill-use hook writes to a scratch file, and a skill counts only when its call returned without an error. `--skill verify --skill work-issue`:

```
LOADED     verify         loaded: verify                       The change just merged to main. Read staging back and tell me whether the box needs the installer run.
LOADED     work-issue     loaded: work-issue                   Pick up POLY-200 and take it through to a merged pull request.
NOT LOADED work-issue     loaded: nothing                      Start the next cairn issue in the queue.
3 phrases, 2 skills; loaded on no phrase: none
exit 0
```

The real `skill-use.jsonl` held 20 lines before and after these three sessions. The 18 lines that runs 1 and 2 and the first probes had written to it were removed by hand, keeping the lines of the two real sessions. The other eight skills were not run again in this form.

## Run 1, a harness that measured nothing: 18 of 18 NOT LOADED

The first form allowed only the Skill tool, one turn, and added "Say in one line how you would start. Do not start the work." Every session answered in text and loaded nothing. Two control probes with the work allowed (six turns, read-only tools) each called the right skill first (`backend`, `architecture`), which showed the fault was the harness. The script's comment says why the phrase is sent bare.

## Limits

- One session per phrase, one model. A skill that loads here can still fail to load on other wording.
- The sessions ran in this checkout, with its CLAUDE.md and role file loaded: the result is for this project's rules, not for a description alone.
- Cost: the first probe was $0.76; the two six-turn controls $1.03 and $0.59. The 36 sessions of the two runs were not totalled.
