# POLY-170 — seceng conditions (H1…H22)

Read from the tree: `packages/auth/src/` and BetterAuth 1.7.18 as installed (`better-auth/dist`, `@better-auth/utils/dist/password.node.mjs`). Every number below marked *(estimate)* or *(unmeasured)* is not a measurement and cannot gate a build until devops-170 or backend measures it.

Facts the conditions rest on:
- scrypt is `node:crypto.scrypt` (N=16384, r=16, p=1): about 32 MiB per run, allocated by OpenSSL outside the V8 heap, run on the libuv pool (4 threads by default).
- Every library and own call reaches it through `ctx.context.password.hash` / `.verify`, which `create-context.mjs` builds from `options.emailAndPassword.password.{hash,verify}` or the library defaults. Our common-password plugin wraps `hash` on top of that.
- `/sign-in/email` runs inside one database transaction (`SIGN_IN_TX`, `handler.ts`). The scrypt call happens after the user lookup, so **a sign-in waiting for a hash slot holds a pool connection**. `packages/db/src/pool.ts` passes `max` only when configured; node-postgres defaults to 10 connections and an unbounded wait for one (`connectionTimeoutMillis: 0`) *(read from defaults, confirm in the build)*.
- The address is real: Caddy sets `X-Forwarded-For` to the TCP peer and drops the other headers; the zone has no AAAA record, so clients are IPv4 only today.

## A. Which paths run scrypt (all must pass the cap)

| Path | Call | Reachable by |
|---|---|---|
| `/sign-in/email`, unknown email or no credential | `hash` (timing dummy), sign-in.mjs 320, 327 | anyone |
| `/sign-in/email`, known email | `verify`, sign-in.mjs 331 | anyone |
| `/sign-up/email` | `hash`, sign-up.mjs 214 (200 only with the generic-duplicate option, which is off) | holder of a valid invitation (the before-hook refuses first) |
| `/reset-password` | `hash`, password.mjs 160, before the token is consumed | holder of a live reset token |
| `/change-password` | `hash` then `verify`: **two runs per request**, update-user.mjs 168–169 | a session; not in the 5-a-minute list |
| `/two-factor/enable`, `/two-factor/disable`, `/two-factor/generate-backup-codes` | `checkPassword` / `validatePassword`, utils/password.mjs 52, 63, 66 | a session (+ step-up where routed so) |
| `/second-step/reauth` (ours) | `verify`, reauth.ts 143 | a session |
| the email anchor (ours) | `verify`, anchor.ts 63 | a session |
| `/delete-user`, `/set-password`, `/verify-password`, admin / email-otp / phone / username plugins | — | blocked or not loaded; stay in the scan |

- **H1.** One cap module in `packages/auth` owns scrypt. It is installed as `emailAndPassword.password.{hash,verify}` in `authOptions`, wrapping the library's own `hashPassword` / `verifyPassword` (same output format), so every `ctx.context.password.*` call above passes through it. The common-password wrapper sits on top: length and list refusals happen **before** a slot is taken (H12).
- **H2.** Static proof that nothing escapes, extending the POLY-168 scan in `common-password.test.ts`: (a) every `password.hash(` **and** `password.verify(` / `checkPassword(` / `validatePassword(` site in `better-auth` and `@better-auth/passkey` dist is listed and classified in a sites file, an unlisted site fails; (b) no source in `packages/**`, `apps/**`, `scripts/**`, `bin/**` (tests excluded) imports `scrypt`/`scryptSync` from `node:crypto`/`crypto`, or `hashPassword`/`verifyPassword` from `better-auth/crypto` or `@better-auth/utils/password`, except the cap module; (c) the scanner is shown to see each form (its own red case, as in POLY-168).
- **H3.** Runtime proof: with the inner hash/verify replaced by a slow stand-in that records peak concurrency, N≥12 parallel requests through `auth.handler` on **each** reachable row of table A (sign-in known, sign-in unknown, sign-in OAuth-only, sign-up with invitation, reset with live token, change-password, two-factor disable, reauth, anchor) never see more than 2 runs at once. Shown red with the cap removed (lead's rule: security tests red on the fault).
- **H4.** `UV_THREADPOOL_SIZE` is not the control. The cap stays below the libuv pool size so at least 2 threads remain for DNS and file work; a test or startup check refuses cap ≥ pool size.

## B. The cap, the queue and the busy answer

- **H5.** At most **2** scrypt runs at once per process. The slot is released in `finally` (a thrown or rejected scrypt frees it); shown by a test whose inner throws.
- **H6.** Bounded wait in front of scrypt: at most **Q** waiting (estimate 32), each for at most **D** (estimate 2 s). Q is set from measurement: Q ≤ D × measured runs per second at cap 2 on amd64, so the queue never holds work that will miss its deadline anyway. D is below Caddy's and the web client's timeouts.
- **H7.** **The wait in front of the queue is bounded too.** Because a waiting sign-in holds a pool connection, the hash queue alone is not a bound: with 10 connections, the 11th sign-in waits in node-postgres's own unbounded queue, and every other auth request that needs a connection waits behind it. The ruling must pick one form and show it bounded: (a) an admission gate in `handler.ts` for the scrypt paths, taken **before** the transaction opens, with the same Q and D, or (b) a pool acquire timeout that answers the same 503, with the pool sized so that cap + Q waiters leave connections for session checks. A test with Q+cap+pool-size parallel sign-ins shows no request waits past D and `/api/auth/ok` and a session read still answer.
- **H8.** A request that is beyond Q, or has waited past D, gets **503**, `Retry-After: 2` (fixed, never computed from load), `Cache-Control: no-store`, no `Set-Cookie`, and one fixed body code (`auth_busy`). No scrypt runs for it.
- **H9.** The busy answer is identical for known and unknown emails, with and without a credential, and on every path: same status, headers and body bytes. The refusal decision reads only queue state. Test: byte-compare the busy response for a known and an unknown email.
- **H10.** The busy answer writes nothing and reveals nothing. 503 is ≥ 500, so `inTransaction` rolls back; tests show: a sign-up refused busy leaves its invitation live; a reset refused busy leaves its token live; a reauth refused busy counts no wrong attempt; a sign-in refused busy adds nothing to `app.sign_in_record` and does not count toward the "20 sign-in failures" alert.
- **H11.** A client that disconnects while waiting gives its place back (abort signal), and a timed-out waiter is removed from the queue, not left to run later. Test: after D, the queue length returns to 0 with no runs started for the expired waiters.

## C. Interaction with the list and with timing

- **H12.** On set paths, the order is: length check → common-password list → slot. A listed or short password is refused without waiting and without a slot. Test: with all slots held, a listed password on `/change-password` still answers its 400 at once.
- **H13.** Sign-in is unchanged in shape: unknown email, no credential and known email each take exactly one slot, so wait time cannot separate them. The wait reveals only how busy the service is; that is not an account fact. Accepted, no control.
- **H14.** Sign-up for an address that already has an account is refused by the library before it hashes, so under load it answers quickly while a new address waits. This needs a valid invitation for that address first, and that answer already differs today (POLY-168 A1.3). No new leak; no control.

## D. What an attacker can still do (bound and residual)

- **H15.** One address may hold at most **2** places (running + waiting) across all scrypt paths, keyed as the rate limiter keys (IPv4 address; /64 if IPv6 is ever served). Beyond that it gets the same 503. Cheap, in this loop. With 5 a minute per path, one address can no longer occupy the queue.
- **H16.** Residual, for the Principal (relay as written):
  > After this fix, nobody can crash sign-in by sending a few requests at once. Someone who controls many internet addresses (a few hundred, estimate) can still keep sign-in busy, so real users see "busy, try again in a moment" while it lasts. They learn nothing and change nothing, and it stops when they stop. The operator gets an email when it happens. Stopping it fully needs filtering in front of the server, which we do not have.
  The per-account limit (POLY-155) is about password guessing, not this: an unknown email has no account to limit. This residual goes in Open Risks.

## E. Memory, measurement and the CI check (for devops-170)

- **H17.** Measure on amd64, the real `auth` image and start command, with the database pool and the public listener, under each compose's `mem_limit` and swap setting as deployed (192m staging, 256m prod). Load: a burst of ≥ 50 parallel sign-ins (mixed known, unknown) for ≥ 10 rounds. Report cgroup `memory.peak`, `memory.events oom_kill`, and settled `anon` after each round.
- **H18.** Required margin: `mem_limit − memory.peak ≥ 32 MiB` at the cap, on both limits. A limit is chosen from the measurement, never raised blindly.
- **H19.** Watch allocator retention *(hypothesis, unmeasured)*: the image is glibc; a freed 32 MiB scrypt buffer may stay in a per-thread arena, so settled memory could grow toward 4 × 32 MiB over rounds even at cap 2. If settled `anon` rises across rounds, fix it with a glibc tunable (`MALLOC_ARENA_MAX` or a fixed `MALLOC_MMAP_THRESHOLD_`) set in compose, measured again; not by raising the limit.
- **H20.** The CI check (real-deploy job or an equivalent limited container) reads `mem_limit` from the compose files, not a copy, runs the H17 burst, and asserts: no OOM kill and restart count 0; peak ≤ limit − 32 MiB; every answer is 200, 401 or the H8 503, never another 5xx or a reset connection; a sign-in after the burst answers 200. It is shown red with the cap removed. An operator command that hashes inside the `auth` container (as the deploy-real helper did) counts against the same margin or does not run there.

## F. Logging and alerting

- **H21.** An OOM kill or any restart of `auth` emails the operator within 5 minutes *(provisional)*, carrying only container name, time, exit code and restart count. devops confirms whether the existing service-down alert sees a fast restart; if not, this loop adds one.
- **H22.** Busy refusals are logged as one aggregate line per minute while any occur (`auth.busy`: counts by reason `queue_full` / `deadline` / `per_address`, and the peak queue length). No email, address, body, header or path beyond the route template. More than 20 busy refusals in 10 minutes *(provisional)* emails the operator.

## G. What I check at build review

H1–H22 against the sha: the scan and its red case (H2), the per-path concurrency test and its red case (H3), the H7 form and its test, the byte-compare (H9), the rollback tests (H10), the order test (H12), the per-address share (H15), devops's measurement file (H17–H19), the CI check's red run (H20), the alerts (H21–H22), and that `docs/SECURITY/index.html` (T-106, C-91, R-36, §9) matches what was built.
