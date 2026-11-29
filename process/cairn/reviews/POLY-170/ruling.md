# POLY-170 gate 1 ruling: cap on concurrent scrypt runs (architect-170)

**Status: DRAFT.** Not final until seceng-170's conditions (`seceng-conditions.md`) are on origin and folded in below by number. devops-170's notes (`devops-notes.md` @ 6a04749c) are folded in: F1 in R2, the questions in §6 in R5.

Read from the code at 98811962: BetterAuth 1.7.18 (`dist/context/create-context.mjs`, `context/helpers.mjs`, `api/routes/sign-in.mjs`, `sign-up.mjs`, `plugins/two-factor/index.mjs`), better-call 1.4.5 (`error.mjs`, `to-response.mjs`), pg 8.23.1 (`lib/defaults.js`), `packages/db/src/context.ts`, `pool.ts`, `startup.ts`.

## R1. Memory seam: `emailAndPassword.password.{hash, verify}` in `authOptions`
- **Read:** the library builds `ctx.password.hash/verify` from `options.emailAndPassword.password.{hash,verify}`, else its own functions (create-context.mjs:183-184). Every scrypt call in the installed library goes through `ctx.context.password.*`: sign-in's two timing hashes and its verify (sign-in.mjs:320, 327, 331), sign-up's duplicate-address hash and its real hash (sign-up.mjs:200, 214), reset, change-password, and `validatePassword`/`checkPassword` (two-factor). Ours: `reauth.ts:143` and `anchor.ts:63` call `ctx.context.password.verify`. Nothing else in `packages/` or `apps/` calls scrypt.
- **Ruled:** `emailAndPassword.password = { hash, verify }`, each the library's own function (`better-auth/crypto`) run through the limiter's `run`. It is not a plugin wrapper, so it holds whatever the plugin order.
- **With POLY-168:** `commonPasswordCheck.init` wraps the limited `ctx.password.hash`. Per call: length and list check → run slot → scrypt. A short or listed password takes no run slot and runs no scrypt. (It does hold an admission ticket, from R2.)
- The timing hashes are limited and refused like any other run: a 503 depends on load, never on whether the address has an account.

## R2. Admission comes before the transaction (devops F1)
- **F1 confirmed:** `withSignInTx` (context.ts:235) and `withContextFreeTx` take an `authPool` client before BetterAuth runs and hold it through scrypt. The pool sets no `max` (pg default 10, defaults.js:42) and no `connectionTimeoutMillis`. A limiter at the hash alone would back requests up at the pool, never send its 503, and hold open transactions.
- **Ruled: two steps, one limiter.**
  1. **Ticket, in `handler.ts`:** for a route marked `hashes: true` in `AUTH_ROUTES` (`route-policy.ts`), `handleAuthRequestInner` takes a ticket after the route match and the client-IP check, before `getSession` and before any transaction. At most `HASH_CAP + HASH_QUEUE` tickets exist at once. With none free, the route answers 503 `AUTH_BUSY` (R3) at once: no wait, no pool client, no transaction. The ticket is released in `finally` once the Response is built. It travels to the hash in an `AsyncLocalStorage`.
  2. **Run slot, at the hash (R1):** a run with a ticket waits FIFO for one of `HASH_CAP` slots, for at most `HASH_WAIT_MS`, then gets 503. A run with no ticket (a route not marked) must take a ticket on the spot, or it is refused. Either way it logs `auth.hash_unadmitted {route}`, so memory stays bounded even on a route the marks missed.
- **Marked `hashes: true`:** `/sign-in/email`, `/sign-up/email`, `/reset-password`, `/change-password`, `/second-step/send-code`, `/second-step/reauth`, `/two-factor/enable`, `/two-factor/disable`, `/two-factor/generate-backup-codes`. These are the routed paths whose handler can reach `ctx.context.password`. The route test proves the list complete (R4.2).
- **Pool:** `configureAuthPool` sets `max: AUTH_POOL_MAX` (exported from `packages/db/src/startup.ts`, `= 10`, the value in force now). Password routes hold at most `HASH_CAP + HASH_QUEUE` clients, so the pool never waits on them. No `connectionTimeoutMillis`: the pool's wait for other routes was there before this loop, and a timeout would turn their stall into a 500. That is out of scope.
- One Node process per auth container (`command: ["auth"]`; no `cluster` or `worker_threads`), so the limiter is in-process state and nothing is shared between processes. `UV_THREADPOOL_SIZE` is not set or relied on.

## R3. Constants and the refusal
- **One file, `packages/auth/src/hash-limit.ts`:** `HASH_CAP = 2`, `HASH_QUEUE = 4` (6 tickets), `HASH_WAIT_MS = 2000`, `HASH_RETRY_AFTER_S = 2`. `createHashLimiter({ cap, queue, waitMs })` returns `{ admit(), run(fn), active(), waiting(), tickets() }`. This is the red-proof seam: an overlay of this one file with the cap raised gives the no-cap image. A test asserts `HASH_CAP + HASH_QUEUE <= AUTH_POOL_MAX - 4`.
- **The queue is 4, not the security review's estimate of 32:** 32 exceeds the pool (R2). (unmeasured: throughput at cap 2; devops measures it.)
- **503 answer, the same from both steps:** body `{"code":"AUTH_BUSY","message":"AUTH_BUSY"}`; headers `content-type: application/json`, `retry-after: 2`, `cache-control: no-store` (handleAuthRequest), and no Set-Cookie. Step 1 builds the Response itself. Step 2 throws `APIError('SERVICE_UNAVAILABLE', body, { 'retry-after': '2' })`, which better-call renders with its headers (to-response.mjs:127-131), and `inTransaction` rolls back (status of 400 or more). One log line per refusal: `auth.hash_busy {route, reason: 'no_ticket'|'wait_expired'}`, with nothing derived from the password.
- **Pages:** the client-IP 503 carries no code, so pages key on `code === 'AUTH_BUSY'`. One line in `apps/web/src/lib/auth/messages.ts` (ux-designer, POLY-170c). It is shown on sign-in, sign-up, `sign-in/reset`, `lib/second-step/ConfirmItsYou.svelte` (send-code, reauth), and the settings forms for two-factor enable/disable and backup codes. The page keeps what was typed and makes no automatic retry.

## R4. Proof (seams the tests go through)
1. **Unit, `packages/auth/src/hash-limit.test.ts`:** with stub runs, never more than `cap` active, never more than `cap+queue` tickets. With no ticket free, `admit` refuses at once. A wait past the limit is refused. A throwing run frees its slot. An unadmitted run takes a ticket or is refused. Red with `cap: Infinity`.
2. **Route, `tests/db/auth-hash-busy.test.ts`** (with a DB_AREAS entry in `infra/ci/changes.mjs`), through `handleAuthRequest` with an injected limiter (`AuthInput.hashLimiter`):
   - With every ticket held: each marked route answers the R3 503, writes no row and opens no transaction (the pool's `totalCount` does not change).
   - With tickets free and run slots held: the wait expires, then 503 and rollback.
   - A listed password on sign-up still answers 400 `PASSWORD_TOO_COMMON`.
   - Completeness: every marked route is driven to its hash with a free limiter and logs no `auth.hash_unadmitted`.
3. **Burst, `tests/infra/deploy-real/1-z-auth-memory.test.ts`**, devops-170 and qa-170, as in devops §1 to §3. The driver runs from `web` to `http://auth:3000`, with the healthcheck overlapping each burst. Load: 3 rounds of 60 at once, against 6 tickets. The asserts are devops §2's, at the staging limit and again at prod's (R5).
4. **Pages, `apps/web/src/auth-busy.test.ts`:** each page in R3 shows the line for 503 `AUTH_BUSY`.

## R5. Answers to devops §6
- **Order:** the uncapped amd64 baseline (levels 1 to 4, limit raised to 1g, devops §1) runs on this branch before backend's change merges into it. Then backend lands, then the capped measurement at 192m and 256m. The limit rule: the smallest multiple of 32 MiB that is at least the 15-sample maximum at cap 2 (healthcheck overlapping) plus the margin. It goes in as addendum 1, with the run URLs.
- **Prod in the same run:** yes, by `docker update` to `prod.yml`'s value.
- **`deploy` CI filter:** agreed. Add `packages/auth/`, `apps/auth/src/`, `packages/db/src/startup.ts` and `pnpm-lock.yaml`, with cases in `tests/ci/changes.test.ts`.
- **Red proof:** a one-time no-cap run, recorded with its numbers, plus the load asserts (≥ 1 503, peak ≥ idle + 50 MiB) as the standing check, unless seceng's conditions require a permanent one.
- **Margin, rollback gap (§5 options), alert channel (§4):** _slots for seceng-170 and the team-lead._

## R6. Paths
- **Build (POLY-170e):** `packages/auth/src/hash-limit.ts` (new), `options.ts`, `handler.ts`, `route-policy.ts`, `index.ts` (all `packages/auth/src/`), `packages/db/src/startup.ts`, `apps/web/src/lib/auth/messages.ts`, `apps/web/src/routes/sign-in/+page.svelte`, `sign-up/+page.svelte`, `sign-in/reset/+page.svelte`, `apps/web/src/lib/second-step/ConfirmItsYou.svelte`, and the settings two-factor form(s), which backend names at build start.
- **Tests (POLY-170d):** `packages/auth/src/hash-limit.test.ts`, `packages/auth/src/route-policy-shape.test.ts` (the new flag), `tests/db/auth-hash-busy.test.ts`, `apps/web/src/auth-busy.test.ts`, `tests/infra/deploy-real/1-z-auth-memory.test.ts` (with devops).
- **Infra (POLY-170f):** `infra/ci/changes.mjs`, `tests/ci/changes.test.ts`, `infra/compose/staging.yml`, `infra/compose/prod.yml`, `infra/deploy/compose-allow.json`, `tests/infra/baseline.ts`, the alert files (`infra/ops/**`, `infra/provision.sh`, `tests/infra/ops/**`), `docs/INFRA/**`.
- **Docs:** `docs/SECURITY/**` (POLY-170b), `docs/DESIGN/**` (POLY-170c), `docs/ARCH/**` (POLY-170a: one sentence in the `packages/auth` row giving the admission ticket, the cap, and the rule tying them to the auth pool size).

## Folded conditions
- devops-170 @ 6a04749c: F1 → R2. F2 (healthcheck inside the limit) → R4.3, R5. §1 to §3 → R4.3, R5. §6 → R5.
- seceng-170: _pending._
