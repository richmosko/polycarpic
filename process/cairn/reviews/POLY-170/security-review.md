# POLY-170 — seceng review of the gate-1 ruling (`ruling.md` @ 296bb285)

**Verdict: approved.** H1–H25 are all folded in (the ruling's fold table checks out item by item). No defect; nothing blocks qa-170 or backend-170.

Checked against the code, beyond the fold table:
- **The anchor row in H3 is `/second-step/send-code`** (`anchor.ts:50`), which is marked `hashes: true`. Its verify runs before the mail cap and the challenge (`anchor.ts:62–72`), so a busy answer spends neither the per-address mail count nor a challenge. The no-mailer 503 (`mailer_unavailable`) comes before the verify. Under load, step 1 can answer `AUTH_BUSY` first, and the code-first page rule in R3 handles both.
- **`x-poly-busy` never leaves the process:** H9's byte-compare against step 1's Response, which has no such header, proves it. No further test is needed.

Notes, accepted, with no change to the ruling:
- **N1.** A step-2 busy answer has already used one of the caller's BetterAuth rate-limit counts. That count is in memory and is not rolled back. So an honest user who gets 5 busy answers in a minute gets a 429 for the rest of that minute. A step-1 refusal comes before BetterAuth and uses no count. Nothing is stored and nothing is revealed. H10 ("writes nothing") means persisted state, and that is how I read it at build review.
- **N2.** Ticket admission comes before the rate limit, so a request over the limit holds a ticket briefly before its 429. The per-address share (2) bounds this, and the hold lasts a few milliseconds. Accepted.
- **N3.** The auth pool's other routes still wait for a connection with no deadline (R2). That was already true, and C-91 does not rely on it. It is not in this loop.

At build review I check the items in conditions §G, with R4.1–R4.5 as the test list, and that `docs/SECURITY/index.html` (T-106, C-91, R-36, §9) matches what was built.

**Log fields (`packages/config/log.schema.json`): approved.** Four keys are added: `queue_full`, `deadline`, `per_address` and `peak_waiting`. Each is `{"type": "integer", "minimum": 0, "maximum": 1000000}`, never a string or a number. `additionalProperties` stays false. Only the `auth.busy` line writes them, and nothing derived from an address, path, email or password goes in.

## Build review (backend-170 @ ed46a067; qa-170's tests through f25065c3; ruling 296bb285 + A1)

**Verdict: approved for the code and the tests it carries.** No blocking defect. devops-170's part (burst test, limits, status line, INFRA) is not reviewed yet. I review it when it lands, and the C-91/§9 text is checked against it then.

What I checked on purpose:
- **Admission:** `handler.ts` takes the ticket after the route match, the client-IP 503 and the callback check, before `dispatch`. So it comes before `getSession` and before any `with*Tx`. A refusal returns `busyResponse()` with no handler run. The ticket is released in `finally`.
- **Per-address key:** `addressKey` is `getIPFromHeader(x-forwarded-for, { ipv6Subnet })`. For our options (no `trustedProxies`, headers `['x-forwarded-for']`, subnet 64) that is exactly what C-04's `getIP` computes. With no address, the key is `unresolved`, one shared bucket (only in development, where getIP would say 127.0.0.1). `unadmitted` has its own bucket of 2. Neither name can equal an address.
- **busyResponse:** one builder. Step 2 throws an `APIError` carrying `x-poly-busy`, and `handleAuthRequest` replaces that Response before `heldRedirect`, so the header cannot leave the process. The H9 test byte-compares step 1, step 2, and known vs unknown email.
- **Abort (`http.ts`):** `res.once('close')` aborts only when `!writableFinished`. The signal goes on the Request. The limiter listens only while waiting, so a running hash is never cut, and an aborted request starts nothing, even with a slot free.
- **Route marks:** the 9 routes match R2 exactly. The spread forms (`{ ...anchor, hashes: true }`, `stepUp({ hashes: true })`) keep each class. H2(a) ties every reachable library site to a marked route, and the H3 rows equal the marked set.
- **Log schema:** the four integers are 0..1000000, and `additionalProperties` stays false, as A1 says.
- **No test-only knob:** the limiter's options are constructor arguments only. Production gets `processHashLimiter` with the constants: `main.ts` passes no `hashLimiter`, and nothing reads the environment. `AuthInput.hashLimiter` is reachable only from code.
- **Limiter logic:** slots are counted synchronously. A late timer cannot start an expired waiter (`freeSlot` checks `until`). `release` is idempotent. A ticket's runs go one after another. An unadmitted run is still under cap, queue and its own share of 2.

Notes, none blocking:
- **B1. The key equals C-04's only for today's options.** `addressKey` reads `x-forwarded-for` directly and ignores `ipAddressHeaders` and `trustedProxies`. Ask: one assertion in `route-policy-shape.test.ts` or `options.test.ts` that `advanced.ipAddress` is exactly `{ ipAddressHeaders: ['x-forwarded-for'], ipv6Subnet: 64 }` with no `trustedProxies`, so a change there fails until `addressKey` follows it. qa can add it at the gate. Proceeding on this unless the file says otherwise.
- **B2.** `auth.hash_unadmitted`'s `route` is dropped by the schema for a template with `:` (pattern). The event name still lands, and no route with `:` hashes today. Accepted.
- **B3.** A count above 1000000 in one minute would be dropped from the line. It is unreachable under C-04, and the event still lands. Accepted.

**Reds for qa-170 to show at the gate** (each a one-line fault, run, red, revert; record the command and the failing test name):
1. R4.1: `cap: Infinity`, and separately `perAddress: Infinity` → `hash-limit.test.ts` H5 and H15 red.
2. H3: overlay `HASH_CAP = 100` → every row of `auth-hash-busy` H3 red.
3. Step 1 moved inside `dispatch` (after `getSession`) → the "no pool client taken" test red.
4. H9: delete the `BUSY_HEADER` rewrite in `handleAuthRequest` → byte-compare red.
5. H10: make `busyError` status 200 (no rollback) → the sign-up invitation and sign-in record tests red.
6. H11: drop `signal` from `toRequest` → the listener disconnect test red.
7. H12: in `options.ts`, put the limiter outside the common-password check (wrap the plugin's hash) → the H12 test red.
8. Marks: remove `hashes: true` from `/two-factor/disable` → the H2(a) scan and the "rows are exactly the marked routes" test red.
9. H2(b): add `import { scrypt } from 'node:crypto'` to a non-test source → scan red.
10. Log: a fifth key on the `auth.busy` line → `log.test.ts` red (or the key counted in `dropped`).

**Burst "really hashed" assertion (devops-170's test @ 7ec3199e): replace "peak ≥ idle + 50 MiB" with a band: `75 ≤ memory.peak − idle ≤ 112` MiB, in the same container, with the healthcheck shown to overlap in that round.**
- Derivation (`baseline-amd64.md`, with the healthcheck): one hash in flight rises about 58 over idle, two rise about 89–95, and each extra hash adds about 32.
- The band's ends are the midpoints. 75 lies between one and two hashes, so a cap that fell to 1, or a burst that never overlapped, fails. 112 lies between two and three, so a cap of 3 fails. That catch matters at prod's 256 MiB, where three hashes would still leave about 44 MiB spare and pass the margin assert.
- The bounds hold only with the healthcheck overlapping (without it, two hashes rise only about 71–75), so the round asserts that overlap first.
- If the capped 15-sample run shifts these figures, devops re-derives both ends by the same midpoint rule and records them with the run URLs in ruling addendum 1.

**Band reds without extra CI runs: accepted, on three conditions.**
1. The burst test calls the same exported pure function that the unit test checks. There is no second copy of the comparison.
2. The unit test, in `tests/infra`, uses the measured rises: about 58 (1 in flight) fails low, the 2-in-flight figures pass, and about 121 (3 in flight) fails high. Each edge is also tested at exactly 75, 112, 74.9 and 112.1.
3. The one recorded no-cap CI run includes a round at 256m, where it is not killed for memory, and records the **band assertion itself** failing high, with its rise. An OOM kill at 192m alone does not count for this, because it fails a different assert.

Real cap-1 and cap-3 runs are not required. That the real measurements reach the function is shown by the capped run passing inside the band together with condition 3.

**H18 maximum with two healthcheck processes at once: it counts.** The kernel charges everything in the cgroup. Docker's own check and one more process inside the container (an operator `docker exec`, or a deploy tool's probe) are a real state, so the margin must hold there.
- **Staging's limit follows the R5 rule from the 192.5 sample:** 192.5 + 32 → **256m**. It is a change from 192m and takes rollout option (b).
- **Run 46317239385 is not valid for H18:** none of Docker's own checks was seen, so F2's overlap is not shown. Its samples do not set the limit, and they do not argue for a lower one.
- **The 192m container that died in round 10 of run 46316008044 counts as an OOM kill until `memory.events` or the exit code shows otherwise.** Addendum 1 records which it was. If the cause is something other than memory, it is a separate defect and blocks the gate until it is explained.

**Run 46318242111: two rulings.**
1. **H18 samples: accepted as complete.** The 15 samples per limit each had devops's healthcheck in every round. The 6 samples that also had Docker's own check show that double state, and its maximum of 197.2 leaves 58.8 spare at 256m. The limit stays 256m unless a recorded sample exceeds 224, and CI enforces the 32 MiB spare on every run. Addendum 1 lists which samples were double.
2. **Band at round 6: accepted, on three conditions.** The 75..112 band applies to `memory.peak − idle` read at the end of round 6, which is the single-healthcheck state the band was derived for. The margin stays on the final peak.
   - The test asserts that its own healthcheck overlapped in rounds 1–6.
   - The test asserts that Docker's own check had not started by then (no health log entry before that read). If it had, the round-6 read is invalid and the test fails. Skipping it is not allowed.
   - The unit test from the earlier entry keeps the same edges, and the no-cap run's high-end red is read at round 6 too.

## Build review, devops-170's part (gate head 5fc05161)

**Verdict: approved.** No blocking defect. H17–H25 and the later entries are met:
- **Burst test** (`1-z-auth-memory.test.ts`) does all of these:
  - reads both limits from the compose files, and checks the deployed container runs at staging's limit;
  - pins swap to 0 and refuses a sample whose `memory.max` or `memory.swap.max` was not applied;
  - runs 12 rounds of 50 from distinct addresses, sent from `web`;
  - asserts no kill, restart or `oom_kill`, 32 MiB spare at the final peak, answers only 401 or the busy 503 (both seen), a passing healthcheck every round, and a 200 sign-in afterwards;
  - reads the band at round 6 after asserting the state (`roundsWithOwnCheck 6, dockerChecks 0`). A wrong state fails; nothing is skipped.
- **Band** (`band.ts` + `tests/infra/auth-memory-band.test.ts`): one function, which the burst test imports. The edges 74.9, 75, 112 and 112.1, a 58 rise, the 2-in-flight rises and a 121 rise are tested, and a NaN rise fails.
- **No-cap record** (run 46319952650): at 256m, unkilled, the band failed high at round 6 (162.2 / 160.2), with a valid state read. The no-busy and spare asserts also failed. That meets my condition 3. A 192m no-cap run is not required. The dmesg capture is unproven, which is acceptable: it is diagnostic, not an assert.
- **Measurement** (`capped-amd64.md`): the 197.2 maximum, double healthcheck counted. 256m leaves 58.8 spare. H19 is answered: anon levels off, and no allocator setting is needed. The C1 death at 192m stays counted as an OOM kill, as ruled. Its cause is not recorded, and no sample at 256m died or counted an `oom_kill`, so it does not block.
- **Limit and pin:** staging `mem_limit: 256m` and the guard pin `268435456` move together. Prod is unchanged.
- **Status line** (`02_app.py`): RED on any `RestartCount`, on `oom_kill` in the running cgroup, and on either one unread. The cgroup path is matched strictly and `..` is refused. It is a screen, not an alert, and INFRA says so.
- **INFRA:** §2.2 has the limits, the measurement and the check. §6.5 now says most of the section is not in force and that nothing alerts on an auth kill. §8.15 is the option (b) runbook: write down `<previous>` before the merge; be present; the no-rollback gap is stated; the recovery is marked untested, with a stop-and-ask. It warns against running it on prod without a decision.
- **B1** is pinned in `route-policy-shape.test.ts`.
- **SECURITY:** I updated C-91 in this commit to state the built values: 6 places, 2 per address, pool 10, 2 s, 256 MB with two healthchecks counted, the band, the status line, status POLY-M1. T-106, R-36 and §9 already match.

**Still open, not blocking:** the read of auth's peak on the staging box after the deploy (INFRA). The lead tracks it to the operator step of §8.15.
