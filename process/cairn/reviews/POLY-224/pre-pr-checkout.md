# POLY-224 stage 2: pre-pr clean checkout without writing under `.git` (devops, POLY-224e). Proposal, not built.

Break (measured by the lead on e7acc2fb0): the full `pnpm pre-pr` fails at `git worktree add` (`could not create directory of .git/worktrees/checkout`, exit 2); the sandbox keeps `.git/worktrees` read-only.

**Today** (`infra/ci/pre-pr.mjs`, scratch under `$TMPDIR`): `git worktree add --detach <scratch>/checkout HEAD`. The checkout is HEAD's tracked files only, detached, history shared with the repo; cleanup is `worktree remove` + `rm`.

**Proposed:** `git clone --local --no-checkout <repo> <scratch>/checkout`; `git -C checkout checkout --detach <head>`; `git -C checkout fetch <repo> refs/remotes/origin/main:refs/remotes/origin/main` (so `origin/main` resolves as in CI). `--local` hardlinks objects (copies on another filesystem) and only reads the source repo. Cleanup is `rm -rf` alone. `mergeBase` and the change keys stay computed from the source repo.

**What the steps read from git in the checkout:** gitleaks `git --log-opts BASE..HEAD` (full history); `cairn-changes.sh` (`merge-base --is-ancestor BASE HEAD`, `diff BASE HEAD`); ruling-archive tests (blobs by sha). A full clone holds all of it. CI checks out with `fetch-depth: 0`, so this is nearer CI than the worktree.

**Clean-checkout property kept:** committed HEAD only, tracked files only, detached, no working-tree state. Difference: a clone has its own `.git`, and clone copies no hooks, so none run on checkout.

**Unmeasured:** hardlink across `$TMPDIR` and the repo volume; time of a full local clone; `pre-pr-record.json` is written under the repo's absolute git dir (writable for the lead's `.git`, own admin folder for a teammate), confirmed in the run. `tests/ci/pre-pr*.test.ts` pin the worktree form in places and change with it. Test to add: no `.git/worktrees` entry is created, and BASE..HEAD history is present in the checkout.

## Named exception until the follow-up issue lands: the full `pre-pr` is a `!` command (devops, POLY-224e)
Not built in this loop (the clone form changes a gate tool and its pins; it gets its own issue, this file as its start, seceng-224's Addendum 7 condition: the clone under the checkout's `temp/tmp`, never the shared `$TMPDIR`, else `--no-hardlinks`). No `pre-pr` step reads a repo hook: grep of `pre-pr.mjs`, `ci.yml` and `infra/ci/*.sh` finds no `hooksPath`/`.githooks` use beyond a path pattern in `cairn-changes.sh`.

Mechanism: the full run needs `git worktree add` into `.git/worktrees`, which the sandbox refuses for every shell (measured by the lead, e7acc2fb0). What it leaves open: nothing, the command runs outside the sandbox on the committed HEAD it prints. Cost: one command per PR for the Principal.

The command, run from the Principal's own terminal (not a bare `!` line: `$TMPDIR` there may still be the sandbox's shared folder, which `pre-pr` writes the clean checkout and the actionlint binary into) at the main checkout, on a reviewed sha the lead names (**I have not run it**; the `--plan` form is the only part I ran, sandboxed):
```
cd /Users/mosko/Projects/polycarpic && mkdir -p -m 700 temp/tmp temp/xdg-cache && git fetch origin main && test "$(git rev-parse --short HEAD)" = "<sha the lead named>" && TMPDIR="$PWD/temp/tmp" XDG_CACHE_HOME="$PWD/temp/xdg-cache" pnpm pre-pr
```
`temp/` is gitignored. If the Principal runs it after a `!` line instead, the same `TMPDIR=` and `XDG_CACHE_HOME=` prefixes apply, and `! echo $TMPDIR` is read first. The fetch comes first because `pre-pr` reads `origin/main` for the change keys; the `test` stops it on the wrong head.
