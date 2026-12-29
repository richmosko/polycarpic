---
id: POLY-298
title: Staging poll handed an old build
status: done
milestone: POLY-D
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/309
created: 2026-12-28
updated: 2026-12-28
---

On 2026-12-27 at 10:35Z the staging box's deploy poll was handed the 25 December build of `1fe0070` (run 51813387848, never rerun) as the latest green `main` build, and refused it: `deploy staging stopped: not-newer`, status RED. The refusal was right; the question is why an old run was offered as newest. The next healthy deploy cleared it (2026-12-28 05:53Z, `5944323`).

Not known: whether the list the poll reads is ordered by a time that a late-finishing job can move, or whether GitHub returned it out of order once.

**Effort:** S to find, unknown to fix. Reading the box needs the Principal's `ssh-add` and go-ahead.

## Acceptance criteria
- [x] The cause is found and written here: which call returned run 51813387848 as newest, and why. — the comment of 2026-12-29 below: the call is named; the why is GitHub's, and its records no longer show it
- [x] Either the poll is fixed with a test that feeds it that answer, or the case is recorded as an outside fault the `not-newer` refusal already handles, with the status going back to green by itself. — recorded as an outside fault: docs/INFRA/index.html §5 Failure handling; tests/infra/ops/test_deploy_candidate.py: test_t4_a_rerun_of_an_old_run_is_refused_as_not_newer feeds the poll that answer; the box log shows the alert cleared by the next healthy deploy

## Comments

### @team-lead — 2026-12-28

Finding, 2026-12-29 (work-issue; box read with the Principal's ssh-add, read-only).

**The call.** `staging_candidate` in `infra/ops/lib/release.py` asks GitHub for `actions/workflows/build.yml/runs?branch=main&status=success&per_page=1` and takes the first run. It keeps nothing between polls and `gh api` is called with no cache.

**What the box logged.** `deploy.log`: `06:22:04Z healthy` on a87cf5e (digest 6a00ed6a), then `10:35:22Z not-newer sha256:abd0544d…` (the digest of 1fe0070, which this box ran on 2026-12-25), then nothing until `2026-12-28T05:51Z candidate` 5944323. The journal shows the polls at 10:25, 10:30 and 10:40 ended clean in two to three seconds; only the 10:35 poll refused.

**What GitHub shows now.** No workflow run of any kind was created between 09:30Z and 11:00Z that day. Run 51813387848 has one attempt and was last updated 2026-12-25T16:24Z. Seventeen successful main builds sit between it and the refusal, each a single attempt. Nothing in the records moved.

**Conclusion.** For one poll GitHub's list put a two-day-old run first; five minutes either side it answered correctly. Why is GitHub's and its records no longer show it; githubstatus.com for that hour was not read. The poll did what it is built to do: nothing was pulled, the refusal raised the alert, and the next healthy deploy cleared it. The status read RED for 19 hours only because no build was merged in that time.

**Decision (default, the Principal can reverse it).** No code change. Recorded as an outside fault in INFRA. One event in roughly ten thousand polls does not earn new code on the path that refuses a replayed build. If it recurs: ask the list a second time before refusing, which leaves a real replay refused and alerted.

Risk forecast: low (INFRA and tracker files). Estimate: 30 minutes, $6.

### @team-lead — 2026-12-28

PR opened: https://github.com/richmosko/polycarpic/pull/309. Closes when it merges.
