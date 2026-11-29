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

## H. Against the draft ruling (`ruling.md` as merged at 1f842245)

Met by the draft: H1 (R1), H5 (R4.1), H7 by form (a) (R2), H8 (R3), H12 (R1, R4.2), H17–H18 (R5, margin 32 MiB). H6: a queue of 4 is accepted; the pool argument holds. H4: "not set or relied on" is enough; no startup check needed.

Still to fold, by number:
- **H2.** The R4.2 completeness test drives routes; add the static scan as well: every `password.verify(`, `checkPassword(`, `validatePassword(` site joins the POLY-168 sites file, and no own source imports scrypt or the library's hash functions outside `hash-limit.ts`/`options.ts`. It catches a site no route test reaches.
- **H3.** R4.2 shows refusal on every marked route; also show peak ≤ 2 runs on each A-table row with free tickets, red with `cap: Infinity`.
- **H9.** The two refusal steps must give the same bytes: one test compares step 1's Response and step 2's rendered APIError (status, body, `retry-after`, `cache-control`, no `set-cookie`), and known vs unknown email at step 2.
- **H10.** Name the rows: invitation still live after a busy sign-up, reset token still live after a busy reset, no wrong attempt after a busy reauth, no `sign_in_record` row and no count toward the sign-in-failure alert after a busy sign-in.
- **H11.** A waiter whose client disconnects gives its ticket and place back; an expired waiter never runs later.
- **H15 (required, not in the draft).** At most 2 tickets per client address (the C-04 key). With 6 tickets, one address could otherwise take all of them in one burst across sign-in and sign-up. Reason `per_address`, same 503.
- **H20.** A one-time recorded no-cap red run is enough for the burst job; the permanent red lives in R4.1 and H3. The standing check reads `mem_limit` from the compose files.
- **H21–H22.** Alert on any `auth` restart or OOM kill (devops §4 slot). One `auth.hash_busy` line per refusal is acceptable if log rotation is size-bounded; otherwise aggregate per minute. The >20-in-10-minutes alert stands.

## I. Rulings on devops-notes (@ 6a04749c) and the revised draft (ruling.md @ 1a9d8d0e)

- **Form and bound: no crossing.** I accept the revised R2 as written: a ticket in `handler.ts` before the session lookup and the transaction, 6 tickets (cap 2 + queue 4), refused at once when none is free, then a wait of at most 2 s for a run slot. My estimate of 32 is withdrawn; a queue above the pool cannot be reached. H6 and H7 are met by R2 and R3. H15 still applies: at most 2 of the 6 tickets per client address.
- **F1.** Admission before the transaction, as R2 has it. Two things bound the wait: no ticket means an immediate 503, and a ticket waits at most 2 s for a slot. `HASH_CAP + HASH_QUEUE <= AUTH_POOL_MAX - 4` keeps 4 connections for session reads. Other routes still wait on the pool without a deadline. That was already true and is out of scope here; it is not a bound this control relies on.
- **F2. The margin applies to the maximum with the healthcheck running at the same time.** The kernel kills on the whole cgroup, so anything that runs inside the container counts: the healthcheck, and any operator `docker exec` (H20). Rule: `mem_limit − max(memory.peak)` over the 15 samples, healthcheck overlapping, swap 0, must be ≥ 32 MiB, at 192m and at prod's value.
- **§4 alert: this loop may defer it, on four conditions.** (1) The H20 burst check is in CI, with its one recorded no-cap red run. (2) This loop adds a `polycarpic-ops status` line that shows RED when auth's `RestartCount` or cgroup `oom_kill` has risen since the container started (cheap, no secret, nothing sent). (3) The auth-restart alert is a named slice of POLY-103 and blocks the first prod deploy. The lead files the blocking edge. (4) INFRA §6.5 and SECURITY §9 say the alert is not in force until then. Channel when built: a Healthchecks ping on a host-only URL, and silence also alerts. Not Resend from root: that gives the Resend key a second reader, and root mail code is a new path that sends. A one-minute timer is soon enough.
  - **Residual if deferred (for the Principal):** on staging, if sign-in crashes and restarts for a reason other than this attack (a memory leak, a heavier library version), nobody is told. You would notice only when you use staging or run the status check. Nothing leaks and nothing is changed; sign-in is briefly unavailable. Prod is covered, because it cannot be deployed before the alert exists.
  - **Residual if built now:** the code would be done, but it fires nowhere until you create a Healthchecks account and the operator installs it. The added cost is one more review round in this loop (estimate).
  - Recommendation: defer.
- **§5 options.** (a) if the measurement leaves 32 MiB at 192m, change no limit. Otherwise (b): one deploy on staging with the operator present, and a recovery step written into the runbook before it runs: re-run `install.sh` with the previous commit, which restores the old pin so the old release deploys again. The step must be shown to work on staging or named as untested. **(c) is refused:** a pin that accepts two values weakens the guard, which is a trust boundary, to save one supervised deploy. Prod has no `current` yet, so this first change has no gap there. Every later limit change on prod will meet the same gap; the lead files that as a follow-up (POLY-103 or INFRA).
- **No-cap red proof: not permanent.** One recorded run with the numbers (oom_kill ≥ 1 or the margin missed) is enough for the burst job. The permanent red is in R4.1 (`cap: Infinity`) and H3. The standing burst asserts stay: at least one 503, peak ≥ idle + 50 MiB, and the margin. Together they fail if the cap is raised, scrypt grows, or the limit drops.
- **H22 against ruling R3 (log).** The aggregate `auth.busy` line a minute is accepted, and SECURITY §9 now matches it. A correction to R3's reason: the Docker daemon config in `infra/provision.sh` (line 242, checked by `provision-check.sh`) does bound container logs by size, at `max-size 10m`, `max-file 5`. The aggregate line is still the better form, because a flood of per-refusal lines would push older auth lines out early.

## J. Addendum: the three rulings asked for, numbered (detail in §I)

- **H23. Alerts: this loop may defer both to POLY-103. Neither is a condition of merging.** The loop ships the cap, the per-address share, the limit and the CI check. R-36 and SECURITY §9 say both alerts are not in force until POLY-103. The deferral holds only on three conditions: the CI burst check, with its one no-cap red run; a `polycarpic-ops status` line that shows RED when auth's `RestartCount` or cgroup `oom_kill` has risen; and the POLY-103 alert slice blocking the first prod deploy (the lead files that edge). Channel when built: a Healthchecks ping. Resend from root is not accepted.
  - **Residual for the Principal:** until POLY-103, if staging's sign-in is crashed or kept busy, nobody is emailed; you find out only when you use it or run the status check. Nothing leaks or changes, and prod is not exposed, because it cannot ship before the alerts do.
- **H24. `mem_limit` rollout:** (a) if the measured peak, with the healthcheck running at the same time, leaves 32 MiB spare at 192m. Otherwise (b), once, on staging only, with the operator present. The recovery step (re-run `install.sh` with the previous commit) is written down before the deploy, and is either shown to work on staging or marked untested. **(c) is refused:** it weakens the guard, a trust boundary, to save one supervised deploy. Later prod limit changes have the same gap; the lead files a follow-up.
- **H25. R-36's approver** stays "The Principal (to confirm)" until the lead records the answer.
