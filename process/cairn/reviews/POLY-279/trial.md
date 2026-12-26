# POLY-279: the review skill and the plant script, tried on POLY-269

POLY-269's build commit `332fb9966` held a gap that the roster's first security review passed and that qa's plants found later: no test failed `git show` and `git archive` one call at a time, so two status checks in `infra/ops/install.sh` had no test of their own. `7e85a76dd` closed it. The trial asks whether the new pieces find the same gap without being told.

## The plant script

`plants.json` in this folder holds the two faults. Run on each commit with `.claude/skills/testing/scripts/plant_fault.py --plants`:

| Commit | `git_to`: status ignored | `git_hash`: status ignored | Exit |
|---|---|---|---|
| `332fb9966` (before the fix, in a detached scratch copy) | SURVIVED | SURVIVED | 1 |
| `2041aa708` (`main`, after `7e85a76dd`) | CAUGHT | CAUGHT | 0 |

## The reviewer

One `Plan` agent (no edit tools), briefed from `assets/reviewer-brief.md` with the range `966c1497c..332fb9966`, the three criteria and the surface `box`. It was told not to read later commits, the verdict or the issue's comments. It ran nothing.

It returned no blocking finding and six notes. The first is the gap: "The git-status check inside `git_hash` has no test that fails without it", with the reason (the test double fails every call, so `git_to` exits first) and the fix ("a fake git that fails only its second call of a verb"). It rated it a note because the box would still refuse.

Two of its notes had not been raised before and are filed as POLY-287:
- the hash tool's exit status is discarded, so a tool that prints 64 hex characters and exits non-zero is accepted;
- a signalled `install_box.py` reaches the operator as 256-N where the direct run gave 128+N.

One note (SECURITY naming the wrong test file) matches what seceng fixed in `ff832197b`.

## What the trial changed

- The `Plan` agent cannot create a scratch copy, so the reviewer does not plant. The skill now has the reviewer name the guard and the missing isolation, and the author plant it. A survivor means the reviewer is right.
- A reviewer calls a gap a note when the system still fails closed. The author plants every "no test of its own" finding whatever its label.

## Limits

One trial, on a change whose gap was known to the person writing the brief. The brief named the rulings file, which states the claims the reviewer then checked.
