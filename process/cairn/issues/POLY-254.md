---
id: POLY-254
title: Teammate memory writes refused
status: done
milestone: POLY-D
parent: null
blocked_by: []
assignee: null
labels: [tooling]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/270
created: 2026-12-18
updated: 2026-12-20
---

## Problem

In POLY-253 (2026-12-18) three of four teammates (backend-lead, frontend-lead, qa-engineer) could not save a lesson: the Write tool refused the main checkout's `.claude/agent-memory/<role>/` from inside a worktree. The copy of that folder inside a worktree is gitignored, has no `MEMORY.md`, and is deleted with the worktree. Each teammate handed its text to the lead, who may not place it without the Principal's word (a write a teammate was denied). One teammate's shell `echo` reached the shared index before the Write was refused, so the shell and the Write tool disagree on the same path.

seceng wrote into its worktree copy and the lead copied the file at teardown; that route worked.

## Acceptance criteria

- [x] The cause is named: which setting or hook began refusing the shared memory path, and since when.
- [x] One supported route for a teammate to save a memory is chosen with the Principal and written into the worktree protocol in every `.claude/agents/*.md`.
- [x] The worktree protocol says a write the file tool refuses is never retried from the shell. The enforced half (the shell refused the shared memory path, as the Write tool is) is a criterion of POLY-224.
- [x] The teardown steps in `/merge-pr` match the chosen route.
- [x] A test or a recorded trial shows a teammate in a worktree saving a memory that survives teardown.

## Notes

Candidate routes: (a) teammates write in the worktree copy and the lead copies at teardown (works today, as seceng did); (b) allow the shared folder for teammates. Route (a) keeps the worktree boundary whole. Related: POLY-224 (shell-write gap), POLY-236.

## Comments

### @team-lead — 2026-12-20

Feature started. Branch: `feature/poly-254-teammate-memory-writes`.

### @team-lead — 2026-12-20

Plan (Standard tier, seceng the one reviewer; this stands in for the ruling). Confirmed by the Principal 2026-12-20.

Roster: implementation-lead (POLY-254b: cause, then the build), qa-engineer (POLY-254a: the test, then validate), seceng (POLY-254c: one review of one sha).

Decided:
1. Route (a). A teammate saves a memory in its own worktree's `.claude/agent-memory/<role>/`; the lead carries it to the main checkout at teardown, as `/merge-pr` describes. The main checkout's shared folder stays refused to teammates.
2. Criterion 3 was reworded (the Principal, 2026-12-20): this loop writes the rule that a refused write is never retried from the shell; refusing the shell itself is the sandbox's job and is now a criterion of POLY-224. No change to `.claude/settings.json` in this loop.
3. Criterion 1 comes first: the cause of the refusal is named with evidence before any edit.

Not decided here, the builder and qa settle it and seceng reviews the choice: the protocol block's wording; whether a worktree copy starts with an index file; how a teammate in a worktree reads the shared memories that already exist.

The test must show: a memory written in a worktree copy reaches the main folder and its index through the teardown steps, and a worktree's `MEMORY.md` is never copied over the main index.

### @team-lead — 2026-12-20

Lead decisions on seceng's review (`process/cairn/reviews/POLY-254/security-review.md` @ 7c288f986), taken under the Principal's POLY-D grant of 2026-12-20. No risk is accepted.

1. F1 to F4 are fixed in this loop, each with a test that is red on `1ab246ede`.
2. F5 is fixed, not accepted: a carry takes memory for one role only, the role of the worktree it is run on, and refuses any other role's folder. The test that treats a cross-role write as intended is changed to expect the refusal.
3. seceng's bubble-up is taken: before anything is written, the carry shows the lead every file and every index line it would add, and `/merge-pr` step 7.2 says the lead reads them first. The script changes nothing until the lead has seen that list.

Not decided: how the role is established and how the list is shown; the builder and qa settle it and seceng re-reads the fix sha.

### @team-lead — 2026-12-20

Lead decision on F6 and F7 of the security review (@ 7c288f986): both are fixed in this loop, neither is accepted. F7: the write refuses to replace a file that appeared in the main folder after the listing run, and says so; it gets a test.

### @team-lead — 2026-12-20

Lead decision on F8 and F9 of the re-review (security-review.md @ 8d049f79e): both are fixed in this loop, and as a class, not case by case. What the fix must achieve: a carried file's name and the text that reaches an index line are held to a stated allowlist of characters (a refusal names the file), so no further Unicode form, line break or control character needs its own rule; and every check still runs before the first write. Each of F8 and F9 gets a test red on 852e3cac6, plus one test that a character outside the allowlist is refused.

### @qa-engineer — 2026-12-20

qa validate: green on build bee068af3 with tests @ 6ad799c81 (`test_poly254_memory_carry.py`, 43 OK).

| # | Result | Proof |
|---|---|---|
| 1 | Met; harness version unmeasured | `process/cairn/reviews/POLY-254/cause.md` @ db0e0da0c: the harness's worktree isolation on Write/Edit, not a repo setting; repo side unchanged since db906a006; seceng reproduced it on its own (security-review.md Q4). |
| 2 | Met | Route (a) in the shared protocol block of every `.claude/agents/*.md`: `ProtocolNamesTheRouteTests`; the block is byte-identical across files (`test_agent_worktree_protocol_block.py` OK). |
| 3 | Met as wording (enforcement is POLY-224) | The block says "never retried from the shell": same test, its own pattern key. |
| 4 | Met | `/merge-pr` step 7.2: one role per run, a listing run first, then `--apply`, and the lead reads each carried file and line: `MergePrCallsTheCarryTests` (3). |
| 5 | Met | `TeardownTrialTests`: a real `git worktree add`, a memory saved in the worktree copy, carry, `git worktree remove`; the file and its one index line survive in main, and main's index keeps its prior bytes. |

Security findings: F1–F6 (@ 7c288f986) and F7–F9 (@ 8d049f79e, decisions @ f79fc35ff and 04b20dea0) each have a test that is red on the build before its fix. Planted-fault pass: 12 plants on 852e3cac6 and 4 on bee068af3, each guard removed alone. Every plant reddened its own test except one: the NFC key in name matching survives, because the ASCII-only name allowlist already refuses an NFD name (two guards cover it; the test goes red only if both go). Two earlier weak plants (F2 .md suffix, F3 casefold index name) were strengthened @ ea488c727.

No test: the main-side symlink checks, the bad-role refusal. A race at the write exits 1 but may leave earlier files copied in the same run (no index line written); the failure is reported, nothing is replaced.

The verdict stands subject to seceng's re-review of bee068af3. The full suite is left to CI.

### @team-lead — 2026-12-20

PR opened: https://github.com/richmosko/polycarpic/pull/270. Closes when it merges.
