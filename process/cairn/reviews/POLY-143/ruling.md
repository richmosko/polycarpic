---
kind: ruling
issue: POLY-143
author: architect
---

# POLY-143 ruling: CI and test-time follow-ups

Scope: `scope.md`. Measurements: `ci-closure.md` (devops), `timing-rank.md` (qa). Every figure below is from those two files, or is tagged `(unmeasured)`. An unmeasured figure is a target that the build measures and records in the PR. It does not gate the build.

Rule for every section: each rule names the test that proves it. That test must be **shown red on the fault** (the fault is planted in a scratch copy or a throwaway commit, the run goes red, the plant is reverted). The red run's command and its failing assertion go in the build-green record. A guard that has never been shown red does not count as a guard.

---

## 1. The pre-PR check

**What it is.** `infra/ci/pre-pr.mjs`, run as `pnpm pre-pr` (a root `package.json` script). It runs what CI's `lint` and `cairn` jobs run (the layer map is a `lint` step), on the committed `HEAD` in a clean checkout. It runs no containers, no browser and no database.

**Clean checkout.** `git worktree add --detach <os tmpdir>/polycarpic-pre-pr-<short sha> HEAD`, then `pnpm install --frozen-lockfile --prefer-offline` inside it (the pnpm store is shared, so this is fast). The checkout sits outside the repository, so vitest path filters in the main checkout never sweep it. It is removed on exit, whether the check passed or failed. Uncommitted changes are not checked, and the script says so in its first line when the tree is dirty. That is the point of the check: the layer-map failures on #175 and #176 were files that existed only in a working tree.

**Change keys.** `git diff --no-renames -z --name-only $(git merge-base origin/main HEAD) HEAD`, piped to `node infra/ci/changes.mjs` (the same classifier the `changes` job uses), gives the `needs.changes.outputs.*` values. The `cairn` job's own detector moves out of `ci.yml` into `infra/ci/cairn-changes.sh` (see D1). CI and the pre-PR check both call that script. The pre-PR check calls it with the anchor rule off: locally there is no "last green run", so the check never treats a push as ledger-only.

**Staying equal to `ci.yml`: the steps are derived, not listed.** The script parses `.github/workflows/ci.yml` with `yaml` (already a dev dependency), takes `jobs.lint.steps` and `jobs.cairn.steps` in order, and puts each step into exactly one of three classes:
- **run**: a `run:` step whose `if:` is true for the computed keys. It runs with the step's own `env:`, plus `CI=true` and `TURBO_SCM_BASE=<merge-base>`.
- **skip**: a step named in the script's `SKIP` table. Each entry is the exact step name plus a one-line reason (for example: Checkout, Set up Node/Python, Install pnpm, Locate/Cache pnpm store, Start clock, Record timing, Upload CI timing, Job report, Install the pinned Compose).
- **refuse**: anything else. That covers a `uses:` step that is not in `SKIP`, an `if:` the evaluator cannot read, or a `${{ }}` in `env:` that the script cannot resolve. A refusal exits 2 and names the step. A new CI step therefore either runs locally or makes the check fail loudly until someone classifies it. It never drops out silently.

The `if:` evaluator accepts only the grammar `ci.yml` uses today: `needs.changes.outputs.<key> == 'true'` and `steps.changes.outputs.run == '<v>'`, joined by `||`, plus `always()`. Anything else is refused.

**actionlint.** One pin file, `infra/ci/actionlint.json`, holds `{version, sha256: {linux_amd64, darwin_arm64}}`. The CI step and the pre-PR check both download from it and verify the sha. The pre-PR check replaces the CI step's `run:` body with its own download, keyed on the host platform. This is the one substitution, and it is named in `SKIP` with its reason. A missing or wrong sha fails the check; it does not skip it.

**Route count (D8).** The `!== 54` literal in `infra/ci/image.sh` goes. The expected count is computed at check time from the same source list the router serves (`AUTH_ROUTES`). Before this change, only the `image` job could catch a wrong count. Once the count is derived, the pin no longer exists.

**Cross-folder guard tests (D18).** The pre-PR check runs the full `run_tests.py` and the JS suite whenever `cairn-changes.sh` says `run=true`. CI does the same. Narrowing tests by touched path is not added to `run_tests.py`: the pre-PR check makes it unnecessary.

**The `guard` job's three node checks** run too, as plain commands in the script: the pins step's two commands as `ci.yml` writes them, `node infra/ci/check-experiments.mjs`, and `node infra/ci/check-bidi.mjs`. They are derived the same way from `jobs.guard.steps`, with gitleaks in `SKIP`. No hook under `.claude/hooks` changes for this. If a teammate's worktree guard refuses the command, the lead runs `pnpm pre-pr` from the main checkout.

**Compose on the host.** Both "Compose-policy lint" and "Infra lint fixtures" need the `docker compose` CLI (no daemon, no network); devops-143's reading.
- `compose-policy.mjs` runs `docker compose … config`.
- The fixtures compare committed renders and `--help` flags with the real CLI's output, so only the pinned version gives the result CI would repeat.

The pre-PR check therefore runs the step "The running Compose is the pinned one" (it is not in `SKIP`). A missing CLI, or a version other than `infra/deploy/compose-version`, fails the check and names the pin. It never skips. "Install the pinned Compose" stays in `SKIP`: the install is the operator's, done once.

**Left to CI on purpose:** gitleaks (it needs the PR range and its binary), `unit`, `db`, `e2e`, `image`, `provision`, `backup` and `deploy-real` (containers, browsers or a real host). The output ends by listing which of these CI will run for this diff, from the same keys.

**The cairn suite's tier.** CI runs `python3 scripts/cairn/run_tests.py` bare. Inside a Claude Code session, `run_tests.py` refuses an un-tiered full run. The pre-PR check does not get around that refusal by changing the environment.
- It declares the tier: a second `SUBSTITUTE` entry, for the cairn job's "Run cairn Python suite" step only, runs CI's command plus exactly ` --gate finish`, and nothing else is changed.
- `pnpm pre-pr` is the lead's command at the pre-PR gate (the WORKFLOW text), which comes at the finish stage. That run **is** the lead's finish-tier full run under PT-94 C9, recorded under the HEAD sha, not an extra one. `/finish-feature` does not run the cairn suite again on the same sha when `pre-pr` is green on it.
- Teammates do not run a full `pnpm pre-pr`. A builder of `pre-pr` checks it with `--plan`, the fixture tests, or `--jobs` limited to its own job; the full run is the lead's.
- Test P8: the plan marks that step `sub`, and its command equals the workflow's `run:` plus ` --gate finish`. Red: any other change to the command, or the substitution applied to the ledger-only step, which is already narrowed by `-p`.

**Every step runs.** In each group, a failed step does not stop the steps after it. The check runs every planned step, then reports every failure at the end, each with its log tail, and exits 1 if any failed. CI stops a job at its first failure. Here one pass should show everything that would need a fix, so a cascade (a later step failing because an earlier one did) is noise worth accepting.
- Test P9: a fixture plan with two failing steps in one job reports both, and the step between them still runs. Red: stop at the first failure.

**Time.** Two groups run at once, `lint` and `cairn`, each logging to a file in the temporary checkout that is printed when its group fails. Each step's seconds are printed. Budget: 6 min on the reference Mac when every key is on, 3 min typical `(unmeasured)`. The builder records three runs in the PR. The budget is not enforced by a test.

**Tests (tests/ci/pre-pr.test.ts), each shown red:**
- P1. With `--plan` and a set of keys, every `run:` step of `lint` and `cairn` is listed as run or skip. Red: delete a step's name from the derived list (a hard-coded list), or add a step to a fixture copy of ci.yml and see it missing.
- P2. A `SKIP` name that is not in ci.yml exits non-zero. Red: rename a step in the fixture.
- P3. Each of these fixture steps is refused with exit 2: one with `if: github.actor == 'x'`, one with an unknown `uses:`, and one whose `env:` or `run:` holds `${{ secrets.* }}` or `${{ github.token }}`. A secret is refused by name; it is never filled in from the local environment (seceng 7). Red: make the evaluator default to false, or fill the secret from `process.env`.
- P7. gitleaks: the step, its pin and `.gitleaksignore` do not change in this loop. In `SKIP`, the gitleaks step's reason reads "CI runs it over the PR range" (seceng 6). Test: P1's plan lists the gitleaks step as skip with that reason. Red: drop the entry or change the reason.
- P4. The checkout is clean: a fixture repository with an untracked file that a test imports fails under `pre-pr` and passes in the working tree. Red: run in place instead of in a worktree.
- P5. `infra/ci/actionlint.json`'s version equals the version the CI step uses, and the step reads the pin file. Red: change one of the two.
- P6 (D8). `image.sh` has no numeric literal compared with the route count. Red: put `54` back.

---

## 2. Sign-in waits and browser shards

The requirements are in `security-read.md` §1 (seceng). Production must not be able to turn the mechanism on. The shipped code does not change: the limiter stays at 5 calls a minute per address, in every leg.

**One mechanism: form A.** Minted sessions are not used. Of the 12 waiting tests, 5 have a sign-in as their subject, 3 do no sign-in at all (they wait on `/second-step/reauth/begin`), and only 4 use the sign-in as setup. So minted sessions would remove at most 4 waits, and form A is needed either way. Every test keeps its real sign-in through the UI. Form B is not ruled. If form A fails its conditions, the item returns to the lead.

**Form A: a per-test client address, in the Vite preview proxy only.**
- *Where it lives.* `apps/web/vite.config.ts` keeps today's `authProxy` for `server` (`vite dev`) unchanged. `preview` uses an e2e variant only when the variable `serve.ts` sets on the preview's environment is present (A3). The config loads the e2e code by a dynamic import of a module under `apps/web/tests/e2e/`, so neither `vite dev` nor `vite build` ever loads it. Nothing under `apps/web/src` changes.
  - The import is gated on the preview command, not on the variable alone. `vite.config.ts` uses the function form of `defineConfig` and loads the module only when `isPreview` is true **and** the variable is exactly `1`. A top-level `await import` on the variable alone does not stand. With the variable set it would load the module under `vite build` and `vite dev` too. In the release image that fails closed, because there is no `tests/` folder. But it breaks the rule that a build never loads e2e code, and F9's B build would then run with the module loaded.
    - Test F12 (a unit test of the config function): with the variable at `1`, calling it for `{command: 'build', isPreview: false}` and for `{command: 'serve', isPreview: false}` leaves the module unloaded (a load counter the module sets stays 0) and returns the plain `authProxy`. Positive case: `{command: 'serve', isPreview: true}` loads it and returns the variant. Red: the top-level import.
  - `vite.config.ts` names neither the header nor the address range. It holds only the variable's name and the dynamic import. The header name, the range check and the overwrite live in the module (seceng 1). The config ships as text in `/app`, so F10 would otherwise be red from the start.
  - The variable is `POLY_E2E_CLIENT_ADDRESS_HEADER`. Only the exact value `1` turns the variant on; any other value is off (seceng 5).
  - The variant uses the same `target` as `authProxy`, `http://127.0.0.1:<AUTH_PUBLIC_PORT>`, and adds no way to set the host (seceng 4).
- *What the variant does.* Inside `proxyReq` it reads `x-e2e-client-address`. If the value is one dotted-quad IPv4 address (no leading zeros) in 198.18.0.0/15, it becomes `x-forwarded-for`. Any other value, or no header, means the socket address, as today. The e2e header is always removed before forwarding. A browser-sent `x-forwarded-for` is always overwritten. (A1, A2.)
- *How a test gets its address.* `support.ts` exports a Playwright `test` with an automatic fixture. The fixture calls `page.setExtraHTTPHeaders({'x-e2e-client-address': …})` with an address unique per test within the run: 198.18.0.0 plus `workerIndex × 4096 + the worker's test counter`. (A7.) Specs import `test` from `support.ts`. A test keeps one address for its whole run.
  - Reauth R3.5 makes 6 `begin` calls in one test. It keeps its one address and its single wait (seceng, A7), and it is the S2 list's only entry. Expected: 11 of the 12 waits are gone.
- *Specs that keep the shared address.* `rate-limit.spec.ts` imports `test` from `@playwright/test` and sends no header (A5). The forged-address test in `second-step-misc.spec.ts` (7b) depends on the recorded address, so it sends no header and keeps its own request context (A6).
- *The ledger.* `slot()` keys its ledger by address and path. `quiet()` and the rate-limit spec keep the shared key (A8).
- *The release image.* Vite is a dev dependency, the final stage installs with `--prod`, and the entry runs no Vite. A test pins all three (A4).
- *The production build.* `vite.config.ts` also drives `vite build`, which makes the release's web bundle. The e2e variant touches only `preview.proxy`, which takes no part in a build, and its module is loaded only on the preview path when the variable is set. F9 and F10 show that the build output does not change.
- *Gate.* `apps/web/vite.config.ts` is a `deploy`-key path, so this loop takes the full gate (item 5) and its CI runs `deploy-real`.

**What the build must prove. Each is shown red on its fault, asserts the code and message, and has a positive case:**
- F1. Values outside the range (`1.2.3.4`, `127.0.0.2`, two comma-separated entries, `198.018.0.1`) are ignored, and the sign-in record shows the socket address. `198.18.0.5` is recorded. Red: remove the range check.
  - The validator also gets a plain unit test of these cases. That test runs in the `unit` job.
- F2. A sign-in that carries both a forged `x-forwarded-for` and `x-e2e-client-address: 198.18.0.7` is recorded in `app.sign_in_record` as 198.18.0.7, never as the forged value. Red: the proxy passes the browser's value through, or appends to it.
- F3. Six limited calls from one e2e address in a minute: the sixth answers 429. A call from a second e2e address in the same minute answers normally. Red: the limiter changed instead of the address.
- F4. The e2e header never reaches the sign-in service (its request log shows no such header). Red: remove the strip.
- F5. The header is ignored when the variable is unset, and also when it is set to `true`, `0` or ` 1`. It is honoured only at exactly `1`. Red: accept any truthy value.
- F6. The release image has no `vite` binary, its production install has no `vite`, and its entry runs no Vite.
- F7. One passkey sign-in test and one emailed-code test are recorded under their 198.18 address. This proves Chromium sends the extra header on the fetches those pages make, including WebAuthn ones.
- F8. A static pin: `rate-limit.spec.ts` and the forged-address spec import nothing from `support.ts`'s `test`, and every other spec that calls `slot()` does.
- F9. The build is the same with or without the e2e variable. In the `db` job, which already builds the web app, a step builds `apps/web` twice, once without the variable (A) and once with it at `1` (B). It then runs `node infra/ci/build-compare.mjs A B`.
  - *Why normalisation is needed.* Two plain builds differ in 7 of 458 files. Three per-build tokens explain every difference (devops-143's measurement):
    - A, the build time, which SvelteKit uses as the app version;
    - B, a random global name in `server/chunks/instance.js`;
    - C, random file-URL ids in one source map's `sourcesContent`.

    No shipped config changes to avoid them: `kit.version.name` stays as it is.
  - *How tokens are handled.* Each token is found per build. Its exact values are then replaced, with each value counted. No pattern is ever replaced blindly.
    - **A, the stamp.** It is the `version` field of the build's own `client/_app/version.json`, and must be present, all digits, and at least 10 characters. In every file (all of them, not only the 7), each exact occurrence of it becomes `@@BUILD_VERSION@@`. The token must then appear in `version.json`.
    - **A, derived values.** `adapter-node.js`'s asset-manifest entry for `_app/version.json` holds values computed from that file's bytes: its `etag` and its `.br` size. Inside that one entry only, and in no other entry or file, those exact values become `@@VERSION_ETAG@@` and `@@VERSION_SIZE@@`. `version.json` itself is compared after normalisation, so these values carry no information of their own. If the entry is missing, or holds other fields that differ, the step fails.
    - **B, the global name.** The build's one distinct `__sveltekit_[a-z0-9]{6}` value is found. It must occur in `server/chunks/instance.js`. That exact value is replaced everywhere with `@@SVELTEKIT_GLOBAL@@`. Zero distinct values, or more than one, fails the step.
    - **C, the file-URL ids.** In `.map` files only, the distinct `ROLLDOWN_FILE_URL_[A-Za-z0-9_-]{22}` values are numbered in order of first appearance and replaced with `@@ROLLDOWN_<n>@@`. So the count and order of the ids must match between builds. An occurrence in any file other than a `.map` fails the step.
    - Nothing else is rewritten. A difference of any other kind, a new kind of token included, fails the step and comes back to the architect.
  - *Why no normalised token can hide a planted difference.* Every replacement is a counted exact value, never a pattern, so all the code around a token is still compared byte for byte. One case per token:
    - **A.** A build-time string of 10 or more digits. A planted `define` cannot know it in advance, so any value a plant introduces is outside the replaced string. The two derived fields describe `version.json`'s bytes, and those bytes are compared.
    - **B.** One identifier string, the same at every place it is used. Swapping that one value for a token changes no code around it. A plant that adds a use, or a second name, leaves a byte difference or a second distinct value, and either fails.
    - **C.** These ids sit only in `.map` source text, which is never executed. The `.js` beside each map is compared with no rewriting at all.
  - *The comparison.* Both builds must list the same relative paths, or the step fails. Every file is compared by sha256 after normalisation, and none is left out. The server sends a precompressed `.br` or `.gz` file to browsers that accept it, so those bytes ship too. Each such file is therefore decompressed first (`zlib.brotliDecompressSync`, `zlib.gunzipSync`), then normalised and compared like any other file. A file that fails to decompress fails the step.
  - *Result.* Any remaining difference fails the step, which lists each differing path.
  - *Precheck, before F9 is trusted.* Two builds without the variable must pass `build-compare.mjs`. If any file still differs for a reason other than tokens A to C, the form comes back to the architect. No path is excluded to make it pass.
  - *Tests (tests/ci/build-compare.test.ts, on fixture trees), each shown red:*
    - a planted `define` keyed on the variable (an extra literal in a server chunk of B) fails. Also shown once on a real build: the `define` is planted in a local working tree and reverted, never committed to the branch. The record is the command and its output in `process/cairn/reviews/POLY-143/red-run.md`;
    - a second, non-stamp difference in a file that carries the stamp (`server/internal.js`) fails, even though its stamp is normalised;
    - `X` identical in A and B, but B's `X.br` decompresses to different content, fails;
    - a path present in one tree only fails;
    - a `version.json` without a `version` fails;
    - a second, different `__sveltekit_` value planted in B fails, and so does B with none;
    - a `ROLLDOWN_FILE_URL_` id outside a `.map` fails, and so do maps whose ids differ in count;
    - a difference in another field of `adapter-node.js`'s `_app/version.json` entry, or in any other manifest entry's `etag`, fails.

    Red: skip the files that carry a token, replace a token's pattern everywhere instead of its counted exact values, widen the etag rule past the one entry, or skip compressed files.
- F10. Nothing e2e reaches the release. The image job's built-image check (`infra/ci/image.sh check`) asserts four things:
  - no `x-e2e-client-address` anywhere under `/app`;
  - no `198.18.` under `/app/apps`, `/app/packages` or `/app/bin`. Third-party code under `node_modules` is outside this search. Any file added to it later goes in an exact-file allowlist that seceng reviews, never a directory exclusion;
  - no copy of the e2e proxy module;
  - no `/app/apps/web/tests` directory, which pins the `.dockerignore` line by test (seceng 2, 3).

  Red: import the module from a file under `apps/web/src`, put the header name in `vite.config.ts`, or remove `apps/web/tests` from `.dockerignore`.
- F11. The variant's target is the same expression as `authProxy`'s (seceng 4). Red: build the target host from a variable.

**What keeps the real limit, in every form:**
- `rate-limit.spec.ts`, with its present assertions, the real 60 s window and the shared address.
- Every `tests/db` limiter test (`auth-client-ip`, `auth-route-policy`, `second-step-lock-band`, `step-up-reauth`, `auth-mail-flows`, `provider-routes`), on the production configuration.
- Specs that stub a 429 by route (`second-step-held-page`, `setup-dialog-states`) do not touch the limiter.

**What the build must prove about the waits:**
- S1. The 429 spec still sees the sixth call refused on the shared address.
- S2. The chromium legs record no slot waits except from tests named, with their reason, in one list. That list is for tests that themselves make more than 5 limited calls (A7). It is split across files and owners as follows:
  - **The list** is `apps/web/tests/e2e/expected-waits.json`: `{ "<full test title>": "<reason>" }`, keyed by the exact title Playwright reports. `support.ts` imports it rather than holding its own copy. Owner: frontend-143 (POLY-143e).
  - **The wait lines.** `slot()` writes each line of `slot-waits.jsonl` as `{title, address, path, waitedMs}`, with `title` taken from `test.info().titlePath` joined by ` › `. Owner: frontend-143 (`support.ts`).
  - **The leg check** is `infra/ci/slot-waits.mjs`. It reads the leg's `slot-waits.jsonl` and the JSON list, and exits 1 on any line whose `title` is missing, empty or not a key of the list. A missing file counts as zero waits. It runs as a step after the e2e step in `.github/workflows/ci.yml`, and `slot-waits.jsonl` is uploaded with the leg's artifact. Owner: devops-143 (POLY-143d holds `infra/ci/**` and `.github/workflows/**`).
  - **Red test** `tests/ci/slot-waits.test.ts` (qa-143), on fixture files:
    - an unlisted title fails;
    - a line with a null or empty title fails;
    - a listed title passes;
    - no file passes.

    Red: treat a missing title as allowed, or match titles by substring.
  - *Run-time proof.* On the first dispatch run, every chromium leg's file holds only R3.5's lines.

**Shards.** Playwright splits by test count in file order, not by time: chromium-1 and chromium-2 each ran 129 tests and took 8.7 min and 2.9 min. The 12 tests that wait for a sign-in slot (666 s of chromium-1's 821 s) are the whole imbalance. Once those waits are gone, chromium-1 is about 155 s of test time `(unmeasured)`. So:
- **The two shards stay** if, after the seam lands, the dispatch run shows every leg's e2e step at 60% of the cap or less (360 s). Otherwise the matrix goes to `--shard=1/3..3/3`. The existing test already pins the `1..N of N` form, so adding a shard is a one-line matrix change.
- **The cap stays at 10 min.** `ci-e2e.test.ts` already pins it.
- If seceng's requirements cannot be met, there is no seam. The fallback is three shards. Each leg has its own server and so its own limiter bucket, which spreads the 12 waits across three buckets. The leg guard below then decides whether three is enough.

**The leg guard (an addition to the e2e job).** After the e2e step, a step runs `node infra/ci/leg-budget.mjs`, which reads `e2eLeg: {cap: 600, warn: 0.6, fail: 0.8}` from `infra/ci/budgets.json`. It fails the leg when the e2e step ran longer than 80% of the cap (480 s, which is two minutes under the cap). It warns above 60% (360 s). The step's start is written by the step's first line, because the cap covers the whole step, browser install included. Its end is written immediately after the e2e command. When the step finds no e2e task affected, it writes `E2E_STEP_SKIPPED=1` and no clock. The guard passes on exactly that marker with no clock values. Any other missing value still fails.

This guard is a **failing** budget. That is a deliberate exception to POLY-96's "a budget only warns" rule. The cap is a hard kill, and a leg within two minutes of it is one slow runner away from a timeout that prints nothing. The cost of failing is one shard added. The cost of a timeout is a re-run with no evidence of what went wrong.

**Tests, each shown red:**
- L1 (tests/ci/leg-budget.test.ts). 481 s exits 1, 479 s exits 0 with a warning, 359 s exits 0 silently. A missing clock line exits 1 (fail closed). Red: invert the comparison, or default a missing value to 0.
- L2 (tests/ci/ci-e2e.test.ts). Every leg runs the leg-budget step after the e2e step, with `if: success()` on the e2e step, and `budgets.json` has `fail` at 0.8 or below. Red: remove the step, or set `fail: 0.95`.

---

## 3. The deploy check's 600-second step

**Cause.** The 605 s is real work and real waits (devops finding, run 46790526575):
- 266 s: one `2-rollback` case waiting out the production rollback window (`HEALTH_WAIT = 120`, `infra/ops/lib/stack.py:12`), then the restore's health wait. The test asserts that the window was at least 120 s.
- 124 s: two kill/restore cases (C28, B7).
- 213 s: part 1 (first deploy, the web served by the real app, the auth memory burst).

**No change in this loop.** The rollback window is **not** made configurable for tests. An override of `HEALTH_WAIT` would be a knob in the deploy path that could shorten the production rollback window. The test's 120 s floor is the proof that the window holds. `deploy-real` runs only when deploy paths change, and on those runs any saving below about 560 s (where `db` and `e2e chromium-1` end) buys nothing.

**The one option that needs no ruling: share the Postgres and Caddy derivative build with the `image` job (about 100 s).** It is worth a follow-up issue, but not this loop. It is not trivial in either form:
- A `needs: image` dependency with the images handed over as an artifact would put `deploy-real` behind the `image` job's 12 minutes, which is worse than today.
- The workable form is a shared Buildx layer cache (`type=gha`) that both jobs read. That brings cache scope and cache poisoning into an image a real deploy test runs, and needs seceng's look at the cache's trust boundary.

It becomes worth doing once item 2 lands. With the sign-in waits gone, `deploy-real`'s 760 s would be the critical path by about 3 min on deploy-touching runs, so 100 s off it is visible `(unmeasured)`. Proposed as a P3 follow-up under the area umbrella.

---

## 4. The database job

**4a. `gate-check.test.ts` (150 s, 293 tests, one clone each): one clone, each plant in a rolled-back transaction.**

**The form.** The file clones one database. A single psql process (`-X -tA -v ON_ERROR_STOP=0`, so one failing plant does not stop the rest) is fed a generated script. For each plant the script runs:

`\echo @@N`, `BEGIN;`, the plant, `SELECT 'applied:N';`, the text of `infra/postgres/gate-check.sql`, `ROLLBACK;`

- The script is split into about three chunks so that no single psql call comes near the test timeout.
- `beforeAll` parses the output by marker. `it.each(plants)` keeps every named test, and each asserts:
  - `applied:N` is present (a plant that fails to apply fails its own test),
  - a `FAIL` line is present,
  - the plant's expected string is present,
  - and `gate: pass` is absent.
- The gate text is read from the file at run time and is never copied into the test.
- Estimate: 150 s down to 25 to 45 s of file time (qa, `(unmeasured)`).

**Is this equal proof? Yes, with five conditions.**

What does not change:
- The gate reads the catalog and the data through the same SQL, so a plant made earlier on the connection is visible to it. That is the claim the prototype must show.
- `now()` is the same in the plant and the gate, as it is per plant today.

What this form leaves unproven, and how each gap is covered:
1. *Exit code.* `gate-check.sh` is not on the batch path, so its exit mapping is not checked per plant. It stays proven end to end by the about 9 own-clone tests qa lists (the pass case, poly_backup, the three positive twins, the two poly_owner tests, the two script tests). In addition, **one plant per class** goes through the real script on its own clone and asserts exit 1. The classes are: object missing, RLS off, trigger dropped, trigger disabled, table grant, column grant, EXECUTE to PUBLIC or a role, SECURITY INVOKER, owner, the `pg_proc` body edit, the mail row and the purge rows. That is about 12, not qa's 3: a class that never reaches the script's exit mapping is a class whose refusal the deploy never shows.
2. *No plant escapes the rollback.* A static assertion refuses any plant containing `COMMIT`, `END`, `ROLLBACK`, `ALTER SYSTEM`, `CONCURRENTLY` or `VACUUM` (case-insensitive, on word boundaries). The `402 days old` plant is rewritten without its own `BEGIN`/`COMMIT`.
3. *State is restored after every plant.* The script ends with one more gate run outside any transaction. The test asserts it prints exactly `gate: pass`. A sentinel `gate: pass` after every 25 plants localises a leak.
4. *Every plant still runs.* The test asserts the plant count equals the count before the restructure (284). A plant cannot drop out of the table silently.
5. *Same output as today.* Each plant's `FAIL` lines are compared with the per-clone run, in the prototype below.

**What the prototype must show, before the full conversion.** It uses 10 plants covering at least: trigger drop, trigger disable, table grant, column grant, EXECUTE to PUBLIC, SECURITY INVOKER, the `pg_proc` body edit, RLS off, the unsent mail row, and the rewritten 402-day row.
- Pr1. Each plant's `FAIL` lines from the transactional batch are byte-identical to its lines from today's per-clone path. The diff is recorded in the build-green comment.
- Pr2. After the batch, the gate on the shared clone prints `gate: pass`.
- Pr3. A plant with a syntax error fails its own test (no `applied:N`), and the next plant still passes.
- If Pr1 differs for any plant, that plant keeps a clone of its own, and the build-green comment says which plants and why.

**Prototype result (qa).** 12 plants ran in one batch in 200 ms, 17 ms each. Per clone, the same plants took about 105 to 132 ms to clone, 66 to 79 ms to plant and 93 to 125 ms to run the gate.
- Pr1: 0 plants differ; all 10 classes are byte-identical to the per-clone output.
- Pr2: after the batch, the shared clone prints `gate: pass` (exit 0).
- Pr3: the syntax-error plant shows no `applied:N` and no `FAIL` line, and the trigger-drop plant after it applies and matches.

The full conversion proceeds.

**Proof after the conversion, each shown red:**
- G1. Delete one check from a scratch copy of `gate-check.sql`. Its plant fails.
- G2. Replace one plant's SQL with `SELECT 1`. Its test fails on the missing `FAIL` line.
- G3. Add `COMMIT;` to one plant. The static assertion refuses it.
- G4. Make one plant leak, by running it outside the transaction in a scratch copy. The final `gate: pass` assertion fails.

**4b. The 60 s hung-handler wait.** No test-only deadline. The `R4: the timers, driven (B16)` describe needs no database and no cluster state: it starts the product's `startWebServer` on port 0 with a fake handler. It moves out of `web-server-limits.test.ts`, which is in `SERIAL`, into a new `tests/db/web-server-timers.test.ts` in the parallel project. The new file is added to `DB_AREAS.ops.tests`. The real 10, 30 and 60 s timers and their bounds stay unchanged.

S7 (the 512-socket and RSS test, on port 3000) keeps `web-server-limits.test.ts` in `SERIAL`, so the serial list that `tests/ci/db-harness.test.ts` pins does not change. Effect: about −40 to −45 s of db wall time `(unmeasured)`: −60 s off the serial tail, and 60 s more on one parallel worker. Test-only scaled deadlines are deferred, and nothing is built for them in this loop.

Proof:
- T1. Set the hung-handler timer to 120 s in a scratch copy of `apps/web/src/ops/server.ts`. The moved test goes red.
- T2. The `db-areas` preflight goes red if the new file is missing from `DB_AREAS`, which it already does for any unmapped file.
- Run the moved file three times under the parallel project to show it is stable under contention. Record the three times.

**4c. Ports chosen by the OS, not from the pid (Q1, Q2).** Only two tests derive a port from the pid: `auth-service-main.test.ts:37` and `second-step-screens.test.ts:434`. The other `process.pid` uses are ids, not ports, and are out of scope. In order of preference:
1. Port `0`, reading the bound port back from the service's reported origin, if `startAuthService` already accepts 0 and reports the bound port.
2. Otherwise, `freePort` from `helpers/web-server.ts`, extended to probe the **address the service binds** (`0.0.0.0` for the auth service: the flake was `EADDRINUSE 0.0.0.0:42676`, and today's helper probes 127.0.0.1). The start is retried once on `EADDRINUSE`.

The product's port validation is not loosened to make option 1 possible.

Proof:
- R1. A static test in tests/ci (beside `db-harness.test.ts`) fails when any `tests/db` file uses `process.pid` in an expression assigned to a name matching `/port/i`. Red on today's two files.
- R2. The two tests keep every existing assertion, including R1.1's "one listener" check against the port actually bound.

---

## 5. The lighter gate

**Classifier.** `node infra/ci/changes.mjs --gate`, given the same NUL-separated diff (merge-base with `origin/main`), prints `gate=full` or `gate=light`. It is exported as `gateClass(paths)` beside `classify`. The result is **full** when any changed path:
- is a migration or its SQL (`packages/db/migrations/`, `packages/db/sql/`),
- is under `packages/auth/` or `apps/auth/` (tests included),
- sets the `deploy` key,
- sets the `ci` key (`.github/workflows/`, `infra/ci/`, `tests/ci/`),
- or matches the `cairn` detector's own pattern (`scripts/cairn/`, `.claude/`, `process/WORKFLOW.md`, `process/TRACKER.md`, `.githooks/`, `tests/workflow/`). "Workflow loops" means both the CI workflow and the process workflow.
- or is security-relevant code outside those paths (seceng 9):
  - `packages/config/`, `packages/db/src/`,
  - `apps/web/src/hooks.server.ts`, `apps/web/src/lib/server/`,
  - `.gitleaksignore`,
  - `pnpm-workspace.yaml`, `pnpm-lock.yaml`, and any `package.json` at any depth.

Anything else is **light**. An empty diff exits 1, like the existing mode.

Classing an unknown path as light is safe here: a light loop still gets one full CI dispatch run. What it gives up is local container runs, not CI coverage.

**Tests (tests/ci/changes.test.ts), each shown red by deleting the matching rule:** one case per full trigger above; `apps/web/src/routes/x.svelte` and a `tests/db/*.test.ts` path are light; a mix of light and full is full; an empty diff exits 1.

**WORKFLOW text.** This lands in `process/WORKFLOW.md` → Implement, after "Tiered test gating":

> - **Pre-PR gate.** Before the PR, the lead runs `node infra/ci/changes.mjs --gate` on the branch diff (`git diff --no-renames -z --name-only $(git merge-base origin/main HEAD) HEAD`).
>   - `gate=light`: `pnpm pre-pr` green on the build-green sha, then one `gh workflow run ci.yml --ref <branch>` run green on the same sha, then the PR. No local container suites beyond the touched module's.
>   - `gate=full` (a migration, auth, a deploy path, configuration, database code, web's security gate, secrets scanning, dependencies, the CI workflow, or the process workflow; the full list is `gateClass` in `infra/ci/changes.mjs`): the full local gate as before, `pnpm pre-pr`, the dispatch run, then the PR.
>   - Either way, the PR's own run is the merge check, and a push after the PR opens follows the one-pusher rule.
>   - The gate class does not decide the security review: a diff touching auth, data flow, secrets or a third-party integration gets seceng's review whatever its class.

---

## D1. The `cairn` job and a dispatch `base`

`infra/ci/cairn-changes.sh` (moved out of the inline `ci.yml` step, with the same logic) takes `EVENT_NAME`, `BASE` (the PR base, or the dispatch `base` input) and `ANCHOR=1|0`. A dispatch with an empty `base` gives `run=true`, as today. A dispatch with a 40-hex `base` diffs `base..HEAD` like a PR. A `base` that is not 40-hex, or is not an ancestor of `HEAD`, exits 1 (seceng 8). The `pull_request` path never reads the dispatch input.

Test (tests/ci/cairn-changes.test.ts, on a fixture repository):
- A dispatch with a `base` whose diff touches only `apps/` gives `run=false`. One that touches `scripts/cairn/` gives `run=true`. Red on today's logic, which gives `run=true` for both.
- A malformed `base` exits 1.
- A `base` set to an unrelated commit exits 1. Red: it gives `run=false`.

## D25. The picomatch audit exemption (devops builds, seceng reviews the sha)

The advisory GHSA-fc5q-39xc-vjpf was withdrawn on 2026-11-18 (`security-read.md` §3), so the exemption goes (seceng 11).
- The `auditConfig` block and its comment are deleted from `pnpm-workspace.yaml`.
- `tests/ci/audit-exemption.test.ts` asserts there is no `ignoreGhsas`, and its date test goes. Red: add any advisory back. The production-install check may stay.
- The proof is CI's `pnpm audit --audit-level high` step, green on the PR.
- If that step still reports the advisory, the change stops and returns to the lead: moving the date would then be the Principal's risk acceptance.
- The lead writes the `process/DECISIONS.md` entry that closes the 2026-11-17 one.

## D2. The job clock starts first

In every job that sets `JOB_START`, the `Start clock` step is `steps[0]`, ahead of Checkout. Test: `ci-workflow.test.ts`'s existing assertion (which accepts `ss[0]` or `ss[1]`) is tightened to `steps[0]` for every such job. Red on today's ci.yml, where the clock is `steps[1]`.

---

## Deferred (not built in this loop)

- A shared Buildx layer cache for the Postgres and Caddy derivatives between `image` and `deploy-real` (item 3). P3; it needs seceng on cache trust.
- Form B of the limiter seam (item 2). It is not ruled. If form A fails, the item returns to the lead.
- Test-only scaled deadlines for the web server and provider timers (items 2 and 4). If a later loop asks for them, `security-read.md` §2 holds the conditions.
- The pid-derived ids in `second-step-gates.test.ts` and `helpers/second-step.ts` (`pid % 90`, `pid % 97`): two workers can collide on them.

## Open questions for the lead

None.
