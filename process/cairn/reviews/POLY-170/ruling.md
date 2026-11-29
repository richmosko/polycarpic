# POLY-170 gate 1 ruling: cap on concurrent scrypt runs (architect-170)

**Status: FINAL (gate 1).** Folded in:
- seceng-170: H1–H25 (`seceng-conditions.md` @ 153274fa; §J numbers the §I rulings as H23–H25)
- devops-170 (`devops-notes.md` @ 6a04749c)
- ux-170 (`ux-copy-handoff.md` @ 27135b6e)

The alert itself is the Principal's decision (R7). The team-lead adds it as a one-line addendum, and no build or test here depends on it.

Read from the code at 98811962: BetterAuth 1.7.18 (`dist/context/create-context.mjs`, `context/helpers.mjs`, `api/routes/sign-in.mjs`, `sign-up.mjs`, `password.mjs`, `plugins/two-factor/index.mjs`), better-call 1.4.5 (`error.mjs`, `to-response.mjs`), pg 8.23.1 (`lib/defaults.js`), `packages/db/src/context.ts`, `pool.ts`, `startup.ts`.

## R1. The memory seam (H1, H12)
- **Read:** the library builds `ctx.password.hash/verify` from `options.emailAndPassword.password.{hash,verify}`, else its own functions (create-context.mjs:183-184). Every scrypt call reaches it through `ctx.context.password.*` (seceng's table A). That includes sign-in's two timing hashes and its verify (sign-in.mjs:320, 327, 331), and change-password's two runs (update-user.mjs:168-169). Ours: `reauth.ts:143`, `anchor.ts:63`.
- **Ruled:** `emailAndPassword.password = { hash, verify }` from `hash-limit.ts`. These are the library's own `hashPassword`/`verifyPassword` (`better-auth/crypto`, same format), each run through the limiter. `hash-limit.ts` is the only own file that imports them (H2b).
- **With POLY-168:** `commonPasswordCheck.init` wraps the limited `ctx.password.hash`. Per call: length check → list check → run slot → scrypt. A short or listed password takes no run slot and does not wait (H12). It does hold its request's ticket from R2.
- The timing hashes are limited and refused like every other run: one slot each for unknown email, no credential and known email (H13).

## R2. Admission before the transaction (devops F1, H7 form (a), H15)
- **Confirmed:** `withSignInTx` (context.ts:235) and `withContextFreeTx` take an `authPool` client before BetterAuth runs and hold it through scrypt. The pool has no `max` (pg default 10, defaults.js:42) and no acquire timeout.
- **Step 1, ticket, in `handler.ts`:** for a route marked `hashes: true` in `AUTH_ROUTES` (`route-policy.ts`), `handleAuthRequestInner` takes a ticket after the route match and the client-IP check. That is before `getSession` and before any transaction.
  - At most `HASH_CAP + HASH_QUEUE` tickets in all.
  - At most `HASH_PER_ADDRESS` tickets per client address (H15). The key is the one the rate limiter uses: the single resolved `x-forwarded-for` address, IPv6 by /64 as `ipAddress.ipv6Subnet`. With no resolved address (only where `requireClientIp` is false), the key is one shared bucket.
  - With no ticket free, the answer is the R3 503 at once: no wait, no pool client, no handler.
  - The ticket is released in `finally` once the Response is built, and carried to the hash in an `AsyncLocalStorage`.
- **Step 2, run slot, at the hash:** a run with a ticket waits FIFO for one of `HASH_CAP` slots, for at most `HASH_WAIT_MS`, then gets the R3 503. Runs inside one ticket go one after another (change-password's two runs).
  - A run with no ticket (a route the marks missed) takes a ticket on the spot, under the key `unadmitted`, or is refused. Either way it logs `auth.hash_unadmitted {route}`, so the memory bound holds whatever the marks say.
- **Disconnect and expiry (H11):** `apps/auth/src/http.ts` gives each `Request` an `AbortSignal` that fires on the socket's `close` before the response is sent. If it fires while waiting, the waiter leaves the queue and gives back its place. An expired waiter is removed and never runs later. The ticket is freed by the request's `finally`.
- **Marked `hashes: true`:** `/sign-in/email`, `/sign-up/email`, `/reset-password`, `/change-password`, `/second-step/send-code`, `/second-step/reauth`, `/two-factor/enable`, `/two-factor/disable`, `/two-factor/generate-backup-codes`.
- **Pool:** `configureAuthPool` sets `max: AUTH_POOL_MAX`, exported from `packages/db/src/startup.ts` as `10` (the value in force now). Password routes hold at most 6 clients, so 4 stay free for session reads and `/ok`. No acquire timeout is added; the wait on other routes was there before this loop.
- One Node process per auth container (`command: ["auth"]`; no `cluster` or `worker_threads`), so the limiter is in-process state and nothing is shared between processes. `UV_THREADPOOL_SIZE` is not set or relied on, and the cap of 2 is under libuv's 4 (H4: no startup check).

## R3. Constants, the refusal, the pages (H6, H8, H9, H10, H22)
- **One file, `packages/auth/src/hash-limit.ts`:** `HASH_CAP = 2`, `HASH_QUEUE = 4`, `HASH_PER_ADDRESS = 2`, `HASH_WAIT_MS = 2000`, `HASH_RETRY_AFTER_S = 2`, and `busyResponse()`. It is the red-proof seam: an overlay of this file with the cap raised makes the no-cap image. A test asserts `HASH_CAP + HASH_QUEUE <= AUTH_POOL_MAX - 4`.
  - The queue of 4 is accepted by seceng (§H, H6). D = 2 s, under Caddy's and the client's timeouts.
  - Whether Q ≤ D × runs per second holds is (unmeasured); devops measures runs per second at cap 2, and addendum 1 changes Q only if it fails.
- **The 503, byte-equal from both steps (H8, H9):** `busyResponse()` is the only builder.
  - Status 503. Body `{"code":"AUTH_BUSY","message":"AUTH_BUSY"}`. Headers `content-type: application/json`, `retry-after: 2` (fixed), `cache-control: no-store`. No `set-cookie`.
  - Step 1 returns it.
  - Step 2 throws `APIError('SERVICE_UNAVAILABLE', …, { 'x-poly-busy': '1' })`. `inTransaction` rolls back (status ≥ 400 and not kept). `handleAuthRequest` then replaces any Response carrying `x-poly-busy` with `busyResponse()`. This works whether or not the route ran in a transaction, and the internal header never leaves the process.
  - The decision reads only limiter state.
- **Writes nothing (H10):**
  - Step 1 runs no handler.
  - Step 2: reset hashes before `consumeVerificationValue` (password.mjs:160-162). It runs outside a transaction, so the library's order alone keeps the token. Sign-up hashes before `createUser` (sign-up.mjs:214), where `userCreateBefore` claims the invitation, and rolls back. The reauth and anchor verifies come before the challenge is spent, and roll back on a 5xx. Sign-in rolls back in `SIGN_IN_TX`.
  - The tests are in R4.2.
- **Log (H22):** one aggregate line a minute while refusals occur: `auth.busy {queue_full, deadline, per_address, peak_waiting}`. No address, email, body or header, and nothing derived from the password. Per-refusal lines are not used. Container logs are size-bounded (`infra/provision.sh` daemon config, `max-size 10m`, `max-file 5`, checked by `provision-check.sh`), but a flood of per-refusal lines would push older auth lines out early. The email at more than 20 in 10 minutes is in R7.
- **Pages: the code first, never the status alone.** `AUTH_BUSY` is used by no other answer. The client-IP 503 has no code, and send-code's `mailer_unavailable` means mail is not set up. The first branch on every surface is `status === 503 && code === 'AUTH_BUSY'` → `SERVER_BUSY` (`apps/web/src/lib/auth/messages.ts`, DESIGN 5.15 `#server-busy`), with placement as in ux's hand-off.
  - `routes/sign-in/+page.svelte`: `/sign-in/email`
  - `routes/sign-up/+page.svelte`: `/sign-up/email`
  - `routes/sign-in/reset/+page.svelte`: `/reset-password`
  - `lib/second-step/ConfirmItsYou.svelte`: reauth, send-code
  - `lib/second-step/SecondStepSetup.svelte`: send-code, enable, generate-backup-codes
  - `lib/second-step/PanelAction.svelte`: disable

  No page retries on its own.

## R4. Proof
1. **Unit, `packages/auth/src/hash-limit.test.ts`** (runs alone), with stub runs:
   - never more than `cap` active, `cap+queue` tickets, or `perAddress` tickets per key;
   - `admit` with no ticket free refuses at once;
   - a wait past the limit is refused, and the expired waiter never runs (H11);
   - an abort while waiting frees the place (H11);
   - a throwing run frees its slot (H5);
   - an unadmitted run takes a ticket or is refused.

   Red with `cap: Infinity`.
2. **Route, `tests/db/auth-hash-busy.test.ts`** (with a DB_AREAS entry in `infra/ci/changes.mjs`), through `handleAuthRequest` with `AuthInput.hashLimiter` injected:
   - **H3:** the inner hash and verify are a slow stand-in that records peak concurrency. 12 requests in parallel on each table-A row see at most 2 runs: sign-in known, unknown and OAuth-only; sign-up with an invitation; reset with a live token; change-password; two-factor disable; reauth; anchor. Red with the cap removed.
   - **Every ticket held:** each marked route answers the 503 with no pool client taken (`totalCount` unchanged). A third request from one address is refused `per_address` while other addresses are admitted (H15).
   - **H7:** cap + Q + `AUTH_POOL_MAX` parallel sign-ins. None waits past D, and `/ok` and a session read answer throughout.
   - **H9:** a byte-compare of step 1's Response, step 2's (rewritten) Response, and step 2's for a known and an unknown email.
   - **H10, after a busy answer:**
     - sign-up: the invitation is still live and the same invitation then signs up;
     - reset: the token is still live and then resets;
     - reauth: no wrong attempt is counted and the challenge is then accepted;
     - sign-in: no `app.sign_in_record` row and nothing counted toward the sign-in-failure alert.
   - **H12:** with every slot held, a listed password on `/change-password` and `/sign-up/email` answers its 400 at once.
   - **Completeness:** each marked route, driven to its hash, logs no `auth.hash_unadmitted`.
3. **Static scan, H2:** extend POLY-168's scan (`common-password.test.ts`, `common-password-sites.json`).
   - (a) Every `password.hash(`, `password.verify(`, `checkPassword(` and `validatePassword(` site in the `better-auth` and `@better-auth/passkey` dist is listed and classified; an unlisted site fails.
   - (b) No source in `packages/**`, `apps/**`, `scripts/**` or `bin/**` (tests excluded) imports `scrypt`/`scryptSync`, or `hashPassword`/`verifyPassword` from `better-auth/crypto` or `@better-auth/utils/password`, except `hash-limit.ts`.
   - (c) A red case for each form.
4. **Burst, `tests/infra/deploy-real/1-z-auth-memory.test.ts`** (devops-170, qa-170; devops §1 to §3, H17 to H20):
   - The driver runs from `web` to `http://auth:3000`, with distinct addresses and the healthcheck overlapping (F2). At least 10 rounds of at least 50, known and unknown mixed.
   - It reads `mem_limit` from the compose files and runs at staging's and at prod's limit.
   - Asserts: no OOM kill and the restart count unchanged; peak ≤ limit − 32 MiB; every answer is 200, 401 or the R3 503 (no other 5xx, no reset connection); at least one 503 and one 401; a correct sign-in answers 200 afterwards.
   - The no-cap red is a one-time recorded run, by the overlay of `hash-limit.ts` (H20). The standing reds are R4.1 and R4.2.
5. **Pages, `apps/web/src/auth-busy.test.ts`:**
   - Each surface in R3 shows `SERVER_BUSY` for 503 `AUTH_BUSY`.
   - send-code with `AUTH_BUSY` shows busy, not no-mail; with `mailer_unavailable` it shows no-mail.
   - A 503 with no code shows no busy line.
   - The typed-value and `aria` pins are from ux's "Tests should pin".

## R5. Measurement (devops §6, H17 to H19)
- **Order:** the uncapped amd64 baseline (levels 1 to 4, limit raised to 1g) runs on this branch before backend's change merges into it. Then backend's change lands, then the capped measurement at 192m and 256m, with settled `anon` reported per round (H19).
- **If `anon` climbs across rounds:** a glibc tunable is set in compose and the run repeats. The limit is never raised to absorb it.
- **Margin (F2, H18):** `mem_limit − max(memory.peak) ≥ 32 MiB`, where the maximum is over the 15 samples, with the healthcheck overlapping and swap 0 (`memory.swap.max` asserted 0), at 192m and at prod's value. The whole cgroup counts, including any operator `docker exec`.
- **Limit rule:** if the margin holds at 192m and at prod's value, no limit changes (rollout option (a), R7). Otherwise the limit is the smallest multiple of 32 MiB at or above that maximum plus 32 MiB. Prod is checked in the same run. It goes in as addendum 1, with run URLs and the runs per second for R3's Q check.
- **`deploy` CI filter:** agreed. Add `packages/auth/`, `apps/auth/src/`, `packages/db/src/startup.ts` and `pnpm-lock.yaml`, with cases in `tests/ci/changes.test.ts`.

## R6. Paths
- **Build (POLY-170e):**
  - `packages/auth/src/`: `hash-limit.ts` (new), `options.ts`, `handler.ts`, `route-policy.ts`, `index.ts`
  - `apps/auth/src/http.ts`
  - `packages/db/src/startup.ts`
  - `apps/web/src/lib/auth/`: `messages.ts`, `auth.css`
  - `apps/web/src/routes/`: `sign-in/+page.svelte`, `sign-up/+page.svelte`, `sign-in/reset/+page.svelte`
  - `apps/web/src/lib/second-step/`: `ConfirmItsYou.svelte`, `SecondStepSetup.svelte`, `PanelAction.svelte`
- **Tests (POLY-170d):**
  - `packages/auth/src/`: `hash-limit.test.ts`, `common-password.test.ts`, `common-password-sites.json`, `route-policy-shape.test.ts`
  - `tests/db/auth-hash-busy.test.ts`
  - `apps/web/src/auth-busy.test.ts`
  - `tests/infra/deploy-real/1-z-auth-memory.test.ts` (with devops)
- **Infra (POLY-170f):**
  - `infra/ci/changes.mjs`, `tests/ci/changes.test.ts`
  - `infra/compose/staging.yml`, `infra/compose/prod.yml`, `infra/deploy/compose-allow.json`, `tests/infra/baseline.ts`
  - the status line: `infra/ops/status/02_app.py` or `infra/ops/status/10_auth_restarts.py`, plus `tests/infra/ops/**`
  - `docs/INFRA/**` (the limits and the measurement; §6.5, saying the alert is not in force until it is built; the R7 recovery step if (b) applies)
- **Docs:**
  - `docs/SECURITY/**` (POLY-170b: T-106, C-91, R-36, §9, and the H16 residual in Open Risks)
  - `docs/DESIGN/**` (POLY-170c)
  - `docs/ARCH/**` (architect, landing with the gate-4 verdict so it describes what was built: one sentence in the `packages/auth` row giving the admission ticket, the cap, the per-address share, and the rule tying them to the auth pool size)

## R7. Rollout, status line, alert
- **`mem_limit` rollout (devops §5, H24):**
  - (a) If R5's margin holds at 192m, no limit changes, and no install is needed.
  - Otherwise (b): one staging deploy with the operator present. A recovery step is written into the INFRA runbook before it runs: re-run `infra/ops/install.sh <target> --commit <previous merge sha>`, which restores the old pin so the old release deploys again. That step is shown to work on staging, or named in the runbook as untested.
  - (c), a pin that accepts two values, is refused (it weakens the guard).
  - Prod has no `current` yet, so the first change has no gap there. The later-prod-change gap is a follow-up for the team-lead to file.
- **Status line, in this loop whichever way the alert goes (H23 condition 2):** `polycarpic-ops status` shows RED for auth when its `RestartCount`, or its cgroup `memory.events oom_kill`, is above zero since the container started.
  - It is read-only, needs no secret and sends nothing.
  - A new container from a deploy starts at zero, so it is not a failure.
  - A failed docker or cgroup read shows RED, never OK.
  - Built by devops-170 in `infra/ops/status/02_app.py` (or a new `10_auth_restarts.py` beside it), with fake-input and clean-input tests in `tests/infra/ops/`.
  - It is not an alert: it shows only when someone runs `status`.
- **The alert (H21, H22's email, devops §4): the Principal decides.**
  - seceng's H23 recommends deferring both alerts (the restart/OOM alert and the busy-refusal email) to POLY-103. Neither is a condition of merging. The deferral holds on three conditions:
    1. the R4.4 burst check is in CI, with its one recorded no-cap red run;
    2. the status line above;
    3. the POLY-103 alert slice blocks the first prod deploy (the team-lead files that edge).
  - Until then, INFRA §6.5, SECURITY §9 and R-36 say both alerts are not in force.
  - Channel when built: a Healthchecks ping on a host-only URL, where silence also alerts. Not Resend from root.
  - The residual is as written in H23, for the team-lead to relay.
  - R-36's approver stays "The Principal (to confirm)" until the team-lead records the answer (H25).
  - Nothing in R1 to R6, or in the status line, depends on this decision. If the Principal chooses "build now", its paths go in by the team-lead's addendum.
  - The decision: the Principal, 2026-11-29: both alerts are deferred to POLY-103 on H23's conditions (DECISIONS "2026-11-29 — Auth alerts deferred to POLY-103").
- **No-cap red:** one recorded run (R4.4); not a standing job.

## Folded conditions
- **seceng-170 @ 418b5601, H23–H25 @ 153274fa:**
  - §I: R2 accepted → R2; F2 margin → R5; red run one-time → R4.4, R7; the H22 reason → R3.
  - H23 (alert deferral, three conditions) → R7; H24 (rollout) → R7; H25 (R-36 approver) → R7.
  - H1 → R1; H2 → R4.3; H3 → R4.2; H4 → R2.
  - H5 → R4.1; H6 → R3; H7 → R2, R4.2; H8 and H9 → R3, R4.2.
  - H10 → R3, R4.2; H11 → R2, R4.1; H12 → R1, R4.2; H13 and H14 → R1 (accepted, no control); H15 → R2, R4.2.
  - H16 → SECURITY (R6).
  - H17 to H20 → R4.4, R5.
  - H21 and H22's email → R7 (the Principal decides); H22's log line → R3.
- **devops-170 @ 6a04749c:**
  - F1 → R2.
  - F2 → R4.4.
  - §1 to §3 → R4.4, R5.
  - §4 and §5 → R7.
  - §6 → R5.
- **ux-170 @ 27135b6e:**
  - the six surfaces and the code-first rule → R3;
  - token and invitation left unspent → R3, R4.2;
  - the pins → R4.5.

## A1. Log schema for `auth.busy` (seceng-170, `security-review.md` @ 1c8f0dc3)
- `packages/config/log.schema.json` is a closed allowlist, so R3's `auth.busy` fields have to be added to it. Four fields: `queue_full`, `deadline`, `per_address`, `peak_waiting`, each an integer from 0 to 1000000.
- `additionalProperties` stays `false`. Only the `auth.busy` line writes these fields.
- `packages/config/src/log.test.ts` (qa-170) pins the key list with the four fields.
- Paths:
  - Build (POLY-170e): `packages/config/log.schema.json`.
  - Tests (POLY-170d): `packages/config/src/log.test.ts`.

## A2. The measured limit (R5; seceng-170, `security-review.md` @ e7e38070 and a001a9d2)
This is the last addendum. It is the "addendum 1" that R5 and seceng's entries mention. The figures, the run URLs and which samples were double are in `baseline-amd64.md` and devops-170's capped table.
- **The maximum:** the capped amd64 peak is **197.2 MiB**, with both healthcheck processes overlapping (devops's own and Docker's). Both count toward H18's maximum: the kernel charges the whole cgroup.
- **The limits:**
  - Staging's auth `mem_limit` becomes **256m**, by R5's rule: 58.8 MiB spare.
  - Prod's stays at 256m.
  - The limit stays 256m unless a recorded sample exceeds 224 MiB. CI enforces 32 MiB spare on every run.
  - Rollout is R7 option (b).
- **The "really hashed" assert (it replaces R4.4's "peak ≥ idle + 50 MiB"):** `75 ≤ memory.peak − idle ≤ 112` MiB, read at the end of round 6. The margin is still read on the final peak.
  - The burst test asserts that its own healthcheck overlapped in rounds 1–6, and that Docker's check had not started before the round-6 read. If it had, the test fails; it is never skipped.
  - The comparison is one exported pure function. The burst test calls it, and a unit test in `tests/infra` checks it: about 58 fails low, the 2-in-flight rises pass, about 121 fails high, and the edges are 74.9, 75, 112 and 112.1.
  - There are no cap-1 or cap-3 CI runs. The one recorded no-cap run includes a round at 256m that shows the band failing high, read at round 6.
- **Run 46317239385 is not valid for H18:** no Docker healthcheck was seen in it. It neither sets the limit nor argues for a lower one.
- **The run-1 death at 192m (round 10 of run 46316008044):** recorded as unexplained and counted as an OOM kill. If `memory.events` or the exit code later shows a cause other than memory, it is a separate defect and blocks the gate until explained (seceng).
- Paths:
  - Already in R6: `infra/compose/staging.yml`, `infra/deploy/compose-allow.json`, `tests/infra/baseline.ts`, `tests/infra/deploy-real/1-z-auth-memory.test.ts`.
  - New: the band function and its unit test, a module and its test file under `tests/infra/`. Its owner names the files at build start.
