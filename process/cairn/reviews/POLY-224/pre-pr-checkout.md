# POLY-224 stage 2: pre-pr clean checkout without writing under `.git` (devops, POLY-224e). Proposal, not built.

Break (measured by the lead on e7acc2fb0): the full `pnpm pre-pr` fails at `git worktree add` (`could not create directory of .git/worktrees/checkout`, exit 2); the sandbox keeps `.git/worktrees` read-only.

**Today** (`infra/ci/pre-pr.mjs`, scratch under `$TMPDIR`): `git worktree add --detach <scratch>/checkout HEAD`. The checkout is HEAD's tracked files only, detached, history shared with the repo; cleanup is `worktree remove` + `rm`.

**Proposed:** `git clone --local --no-checkout <repo> <scratch>/checkout`; `git -C checkout checkout --detach <head>`; `git -C checkout fetch <repo> refs/remotes/origin/main:refs/remotes/origin/main` (so `origin/main` resolves as in CI). `--local` hardlinks objects (copies on another filesystem) and only reads the source repo. Cleanup is `rm -rf` alone. `mergeBase` and the change keys stay computed from the source repo.

**What the steps read from git in the checkout:** gitleaks `git --log-opts BASE..HEAD` (full history); `cairn-changes.sh` (`merge-base --is-ancestor BASE HEAD`, `diff BASE HEAD`); ruling-archive tests (blobs by sha). A full clone holds all of it. CI checks out with `fetch-depth: 0`, so this is nearer CI than the worktree.

**Clean-checkout property kept:** committed HEAD only, tracked files only, detached, no working-tree state. Difference: a clone has its own `.git`, and clone copies no hooks, so none run on checkout.

**Unmeasured:** hardlink across `$TMPDIR` and the repo volume; time of a full local clone; `pre-pr-record.json` is written under the repo's absolute git dir (writable for the lead's `.git`, own admin folder for a teammate), confirmed in the run. `tests/ci/pre-pr*.test.ts` pin the worktree form in places and change with it. Test to add: no `.git/worktrees` entry is created, and BASE..HEAD history is present in the checkout.
