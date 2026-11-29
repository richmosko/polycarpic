# POLY-170 gate 1 ruling: cap on concurrent scrypt runs (architect-170)

**Status: DRAFT.** Not final until seceng-170's conditions (`seceng-conditions.md`) and devops-170's notes (`devops-notes.md`) are on origin and folded in below by number.

Read from the code at 98811962: BetterAuth 1.7.18 (`dist/context/create-context.mjs`, `context/helpers.mjs`, `api/routes/sign-in.mjs`, `sign-up.mjs`), better-call 1.4.5 (`error.mjs`, `to-response.mjs`), pg 8.23.1 (`lib/defaults.js`).

## R1. The seam: `emailAndPassword.password.{hash, verify}` in `authOptions`
- **Measured (read):** the library builds `ctx.password.hash/verify` from `options.emailAndPassword.password.{hash,verify}`, else its own `hashPassword`/`verifyPassword` (create-context.mjs:183-184). Every scrypt call in the installed library goes through `ctx.context.password.*`: sign-in's two timing hashes and its verify (sign-in.mjs:320, 327, 331), sign-up's duplicate-address hash and its real hash (sign-up.mjs:200, 214), reset, change-password, and `checkPassword` (two-factor enable/disable, backup codes). Ours: `reauth.ts:143` and `anchor.ts:63` call `ctx.context.password.verify`. Nothing else in `packages/` or `apps/` calls scrypt, `hashPassword` or `verifyPassword`.
- **Ruled:** set `emailAndPassword.password = { hash, verify }`, each the library's own function (`better-auth/crypto`) run inside the limiter. Not a wrapper of `ctx.password` in a plugin: the option is the base every plugin's `init` sees, so it holds whatever the plugin order.
- **Composition with POLY-168:** `commonPasswordCheck.init` captures `ctx.password.hash`, which is now the limited hash, and wraps it. The order per call is: length and list check → take a slot → scrypt. A listed or short password is refused with no slot and no scrypt. A plugin added later that wraps `ctx.password` also wraps outside the limiter.
- The timing hashes are limited like any other run and refused the same way, so a 503 depends only on load, never on whether the address has an account.

## R2. The limiter: `packages/auth/src/hash-limit.ts`, with `hash-limit.test.ts` that runs alone
- Named constants: `HASH_CAP = 2`, `HASH_QUEUE = 4`, `HASH_WAIT_MS = 2000`.
- `createHashLimiter({ cap, queue, waitMs })` returns `{ run<T>(fn: () => Promise<T>): Promise<T>, active(), waiting() }`. FIFO. A call when `waiting() === queue` is refused at once, with no run. A waiter not started within `waitMs` leaves the queue and is refused. The slot is released in `finally`, so a throwing scrypt (a malformed stored hash) frees it. No timer stays alive once the queue is empty.
- One limiter per process, made at module load and used by `authOptions`. `AuthInput.hashLimiter?` lets a test pass its own; `main.ts` passes none.
- **The queue is 4, not seceng's estimate of 32.** On sign-in and sign-up the hash runs inside our transaction, which holds a connection from the auth pool. That pool has no `max` set, so pg's default of 10 applies (defaults.js:42), and pg's own wait for a connection has no bound. With a queue of 32, 2 runs and 8 waiters would hold all 10 connections, the queue would never fill and no 503 would be sent, and every other auth route would stall behind them. With cap 2 + queue 4, at most 6 connections wait on scrypt and 4 stay free. Every request beyond that gets a quick 503 and gives its connection back. This also limits pg's queue.
- `packages/db/src/startup.ts`: `configureAuthPool` sets `max: AUTH_POOL_MAX` (exported, `= 10`), which is the value in force now, written down. A test asserts `HASH_CAP + HASH_QUEUE <= AUTH_POOL_MAX - 4`.
- No state is shared across processes. **Confirmed:** the auth container runs one Node process (`command: ["auth"]`; no `cluster` or `worker_threads` in `apps/auth` or `packages/auth`). So the cap is per container. `UV_THREADPOOL_SIZE` is not set or relied on: 2 is under libuv's 4.
- Throughput at cap 2 is (unmeasured). devops-170 measures it with the memory.

## R3. What a refused request receives
- The limiter throws `new APIError('SERVICE_UNAVAILABLE', { code: 'AUTH_BUSY', message: 'AUTH_BUSY' }, { 'retry-after': '2' })` from inside `hash` or `verify`. better-call turns it into the Response: 503, JSON `{code, message}`, plus the error's headers (to-response.mjs:127-131). The route test asserts the header end to end (unmeasured until then).
- After that, `handler.ts` changes nothing. `inTransaction` rolls back on a status of 400 or more (`COMMITS_REFUSAL` keeps only 4xx). `withoutCookies` drops any Set-Cookie. `handleAuthRequest` adds `no-store`. One log line per refusal, `auth.hash_busy` with `{ route, reason: 'queue_full' | 'wait_expired' }`, and nothing derived from the password.
- **The web pages key on the code, not the status:** the client-IP refusal is also a 503, with no code. Every page that posts a password maps `code === 'AUTH_BUSY'` to one line in `apps/web/src/lib/auth/messages.ts`, worded by ux-designer (POLY-170c, DESIGN 5.15). The pages: sign-in, sign-up, `sign-in/reset`, and `lib/second-step/ConfirmItsYou.svelte` (send-code and reauth). The page keeps what was typed and makes no automatic retry.

## R4. Proof (seams the tests go through)
1. **Unit, `hash-limit.test.ts`:** with stub runs, N=20 calls never have more than `cap` active. Over cap+queue the call is refused without running. Waiting past the limit is refused. A throw frees the slot. Shown red with `cap: Infinity`.
2. **Route, `tests/db/auth-hash-busy.test.ts`** (needs a DB_AREAS entry), through `handleAuthRequest` on a real `authOptions` with an injected limiter whose cap and queue are held by blocking runs. `/sign-in/email` (known and unknown address) and `/sign-up/email` answer 503 `AUTH_BUSY` with `retry-after`, no Set-Cookie and no row written. A listed password on sign-up answers 400 `PASSWORD_TOO_COMMON` with the limiter full. Red without the option set.
3. **Burst:** devops-170 and qa-170 own the harness. It goes through the auth container's public port, under the compose `mem_limit`, using distinct `X-Forwarded-For` addresses so the 5-a-minute limit does not cap the burst first. Predicate: no OOM kill (`memory.events oom_kill` stays at 0 and the restart count does not change), every answer is 401 or 503 `AUTH_BUSY`, and the peak leaves at least 32 MiB spare. Shown red on an image built from `main`.
4. **Pages:** `apps/web/src/auth-busy.test.ts`: each page in R3 shows the busy line for 503 `AUTH_BUSY`.

## R5. Paths
- **Build (POLY-170e):** `packages/auth/src/hash-limit.ts` (new), `packages/auth/src/options.ts`, `packages/auth/src/index.ts`, `packages/db/src/startup.ts`, `apps/web/src/lib/auth/messages.ts`, `apps/web/src/routes/sign-in/+page.svelte`, `apps/web/src/routes/sign-up/+page.svelte`, `apps/web/src/routes/sign-in/reset/+page.svelte`, `apps/web/src/lib/second-step/ConfirmItsYou.svelte`.
- **Tests (POLY-170d):** `packages/auth/src/hash-limit.test.ts`, `tests/db/auth-hash-busy.test.ts`, `infra/ci/changes.mjs` (DB_AREAS), `apps/web/src/auth-busy.test.ts`, `tests/infra/deploy-real/**` (burst, with devops).
- **Infra (POLY-170f):** `infra/compose/staging.yml`, `infra/compose/prod.yml`, the CI check and the alert (paths from `devops-notes.md`), `docs/INFRA/**`.
- **Docs:** `docs/SECURITY/**` (POLY-170b), `docs/DESIGN/**` (POLY-170c), `docs/ARCH/**` (POLY-170a: one sentence in the `packages/auth` row giving the cap and how it is coupled to the auth pool size).

## Folded conditions
- seceng-170: _pending._
- devops-170: _pending._
