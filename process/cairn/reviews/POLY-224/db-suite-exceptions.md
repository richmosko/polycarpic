# POLY-224 stage 2: tests/db under the sandbox, proposed exceptions (devops, POLY-224e)

Source: the lead's whole-suite run at 5a7cecec4 (13 files red of 285), read from its log; two files re-run alone (measured, below). Each item: mechanism, what the exception leaves open, proposed form. seceng-224 rules.

## E1. Unix socket bind (6 files). Proposed exception: CI only.
Files: chart-provider-ingest, import-first-range, import-poll, import-schedule-due, import-writer, per-entity-lock. (measured, log) `listen EPERM ... /tmp/claude-501/poly196-*/parser.sock`: `allowUnixSockets` lists only Docker's socket.
Not chosen: a glob entry in the Principal's settings (unmeasured that the key takes globs; it would let any sandboxed command bind a socket under the shared `$TMPDIR`), and a TCP parser (the files test the socket's permission model).
Leaves open: a teammate cannot run these six locally; CI (Linux, no sandbox) runs them.

## E2. Chromium (1 file). Proposed exception: CI only, or a `!` command from the main checkout.
web-server-start S3. (measured, log) `MachPortRendezvousServer ... Permission denied`: the sandbox refuses the Mach registration; the same cause as the PDF export.

## E3. `ps` (1 file). Proposed exception: CI only.
web-server-limits S7. (measured, log) `rssMiB` runs `ps -o` through `spawnSync`; `ps` is refused, stdout is undefined, `.trim` throws. No other RSS source on macOS.

## Built, no exception: cause 2 (proxy variables, 3 files)
The sandbox injects CLOUDSDK_PROXY_PASSWORD and GIT_CONFIG_KEY_n; `check.ts` rejects them in staging and production. `tests/db/helpers/secret-env.ts` drops every name the check would reject (not `_FILE`, not the allow-list) before the harness sets its own; `check.ts` is unchanged. Test: `tests/ci/db-harness-secret-env.test.ts`.

## Not reproduced: locked-routes, feed-opening-bound
(measured) Both files green in the sandbox on 253b220c8 (11 tests, one run, pnpm_run.py). locked-routes first failed only for want of `apps/web/build/handler.js` (built it in the worktree; `pnpm --filter @poly/web build` works sandboxed). The whole-suite 500 and the 403 `step_up_required` are unexplained and not reproduced alone; if they recur in a whole-suite run, the log's server error is the next read.
