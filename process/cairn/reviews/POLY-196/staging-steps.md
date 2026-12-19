# POLY-196 on staging: the steps after the merge

Written by devops-196. Every command is complete. Only the merge commit and `<previous>` are left for you to fill in; they are written in angle brackets.
"Run by you" means you type it. "The lead reads" means the lead reads the box (with your go-ahead) and tells you the result.
**Nothing below has been run on a real box.** The deploy tool's behaviour is shown only by CI's fake-Docker tests and by `deploy-real` on a CI runner; the real attestation check, the install of the new policy and the recovery have never run on this staging box. Where a command's output below is a prediction, it says so.

## Before you start (step 0, run by you, on the laptop)

Use two terminals. Every `box$` command below runs in the first, inside the ssh session; every `laptop$` command runs in the second.

```
laptop$ ssh-add -t 1h ~/.ssh/polycarpic_ed25519
laptop$ ssh-add -l
laptop$ ssh -i ~/.ssh/polycarpic_ed25519 polyops@staging.polycarpic.com
```
`-t 1h` loads the key into the agent for one hour only; do not add it to the Keychain (no `--apple-use-keychain`). `ssh-add -l` must list the key (an `ED25519` line ending in its file name); if it prints `The agent has no identities`, the first command did not run. The third command opens the box session; expect a shell prompt as `polyops`. Redo the first command if the hour runs out.
This matches INFRA §3.3 (a non-root sudo user `polyops`, one ed25519 key per laptop, no root login, no password) and the examples in §7.1 and §7.2, which spell the key as `ssh -i ~/.ssh/polycarpic_ed25519 polyops@<host>`; I kept the `-i` so the right key is offered even when the agent holds several. The host name `staging.polycarpic.com` is the one you gave; INFRA §3.3 names no host.

## Why there is a refusal first

The box judges every release against its installed guard policy, which comes from `infra/ops`, never from the release. The new release has a `parser` service and the installed policy does not name it, so the first poll refuses it. Nothing is stopped or changed: the old release keeps running. You then install the new policy and the next poll deploys.

## Can the policy be installed before the merge?

- `install.sh --commit <sha>` accepts only a commit that is an ancestor of `origin/main` (`infra/ops/install.sh`, exit 2 before any ssh). So **from a branch commit, no: only from a main commit**, after the merge.
- Without `--commit` the script ships `HEAD` of the checkout you stand in, so installing from a checkout of the branch would work. I do not recommend it: the box would run policy and tool code that is not on main, and `provision-check` and the review lines assume main.
- Nothing is lost by waiting. The refusal changes nothing on the box. Do step 1 (the directories) before the merge; it is safe at any time.

## Steps

**1. Run by you, on the staging box, before the merge: make the parser's socket directories.** Docker would otherwise create a missing bind source as root, and the parser (uid 10108) could not make its socket. Both are idempotent.

```
box$ sudo install -d -m 2750 -o 10108 -g 10102 /srv/polycarpic/parser-staging
box$ sudo install -d -m 2750 -o 10008 -g 10002 /srv/polycarpic/parser-prod
box$ stat -c '%a %u:%g' /srv/polycarpic/parser-staging /srv/polycarpic/parser-prod
```
Expect `2750 10108:10102` and `2750 10008:10002`. (`provision.sh --stage host` creates the same directories on a rerun; you do not need to rerun it for this.)

**2. After the merge, run by you: wait for the `build` run on main to pass** (GitHub Actions, workflow `build`). The poll cannot see the release before it does.

**3. Run by you, on the box, to see the refusal** (the poll runs about every six minutes; it is the expected outcome):

```
box$ sudo polycarpic-ops status
```
Prediction (not seen): `deploy staging` is RED `stopped: guard-service`, followed by the review commands the tool prints for you; `app staging` stays OK on the old digest. Do not run the install command yet if the printed review lines do not each end in a `review:` line when you run them (INFRA §4.4).

**4. Run by you, on the laptop: fetch and take the merge commit.**

```
laptop$ git fetch origin
laptop$ git rev-parse origin/main
```
The 40-hex answer is `<merge commit>` if nothing else has merged since; otherwise use the merge commit of the POLY-196 pull request (`gh pr view <number> --json mergeCommit --jq .mergeCommit.oid`).

**5. Run by you, on the laptop: install the new bundle** (`polyops` is the box's operator user, INFRA §3.3; the key is the one you registered):

```
laptop$ infra/ops/install.sh polyops@staging.polycarpic.com --ssh-key ~/.ssh/polycarpic_ed25519 --commit <merge commit>
```
Expect `installed polycarpic-ops git-<12 hex>`. The refusal lifts at the next poll.

**6. Run by you, on the box, to see the deploy (repeat until both lines say OK, at most about ten minutes):**

```
box$ sudo polycarpic-ops status
```
Expect `app staging` OK with a new digest, and `deploy staging` OK. (Prediction: the line list shows no `parser` line of its own; the parser is part of `app`, which is RED if any of the five containers is down or on another image.) To run the deploy without waiting for the timer: `box$ sudo polycarpic-ops deploy staging`.

**7. The lead reads, with your go-ahead, to confirm the parser's own health:**

```
box$ sudo docker compose -p polycarpic-staging ps parser
box$ sudo docker inspect -f '{{.HostConfig.NetworkMode}} {{.HostConfig.ReadonlyRootfs}} {{.HostConfig.PidsLimit}} {{.HostConfig.IpcMode}} {{.State.Health.Status}} {{.HostConfig.Memory}}' polycarpic-staging-parser-1
box$ sudo docker stats --no-stream polycarpic-staging-parser-1
box$ sudo ls -ld /srv/polycarpic/parser-staging; sudo ls -l /srv/polycarpic/parser-staging
box$ sudo polycarpic-ops provision-check
```
Expect: `healthy`; `none true 32 none healthy 167772160`; a memory figure well under 160 MiB (record it in `memory.md`: it is the first reading on the box); the directory `drwxr-s--- 10108 10102`, holding `parser.sock` as a socket (`srw-rw----`) and nothing else; `provision-check` all PASS, including H7 (parser dirs), H28 (ptrace) and H3 (seccomp). Predictions, not seen.

**8. If the new release ends unhealthy** (`deploy staging` RED `rollback-unhealthy` or `rolled-back`), this is §8.15:

First read the state (the lead reads): `box$ sudo polycarpic-ops status`. If it says `rolled-back`, the old release is already running again and the failed digest is quarantined: nothing more to do except fix and ship a new release. The old release has no `parser`, so `app staging` stays RED on the stopped parser until a release with one is healthy. If it says `rollback-unhealthy`, web, auth, worker and parser are stopped; recover with the previous bundle:

```
laptop$ git fetch origin
laptop$ infra/ops/install.sh polyops@staging.polycarpic.com --ssh-key ~/.ssh/polycarpic_ed25519 --commit <previous>
box$ sudo polycarpic-ops deploy staging
box$ sudo polycarpic-ops status
```
`<previous>` is the main commit before the POLY-196 merge (`git log --oneline origin/main` on the laptop; write it down before step 2). Expect `app staging` OK on the old digest; `deploy staging` can stay RED `interrupted` until a later release deploys healthy. A migration in the failed release (0066) is not undone. If this does not bring the old release up, stop and change nothing else.

A note on step 8: CI's `deploy-real` rolls staging back between two releases that both carry a parser (same tree), and shows the parser healthy on the first release's digest afterwards. The case in this runbook, a rollback to a release with no parser at all, has only the unit test (`test_deploy_flow`); on the box expect the parser left stopped.

## Not run on a real box

- Steps 3, 5, 6, 7 and 8's outputs: every output above is a prediction from the code and the CI tests.
- The `guard-service` refusal text and the review lines (CI shows them with a fake GitHub only).
- The first-ever staging use of the real attestation check (POLY-104's note in INFRA §4.4): if this is the first release since it landed, step 6 may refuse for that reason, with its own named refusal; read it before acting.
- The §8.15 recovery (INFRA says so itself).
- A rollback to a release without a parser: a unit test shows the health wait handles it (`test_deploy_flow`), no box has run it.
