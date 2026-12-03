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
- **run**: a `run:` step whose `if:` is true for the computed keys. It runs with the step's own `env:`, plus `TURBO_SCM_BASE=<merge-base>`.
  - The check does **not** set `CI`, and it removes any `CI` it inherits. It is not a CI runner. In this repository `CI=true` is read only by guards that turn "this host lacks the tool" from a skip into a failure, so that CI can never skip silently: `render-isolation`, `render-cwd`, `release-bundle` and the `deploy-real` harness.
  - On a host without the tools, for example `render-isolation` on macOS, which needs Linux and root, those cases skip with their printed reason. They run in CI's lint job, which is still the merge check. No step is skipped as a whole: the step's other tests (the Compose fixtures among them) still run.
  - Test P10: the environment of every run step has no `CI`, even when the parent has `CI=true`. Red: set it, or pass it through.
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

**The secret scan runs locally** (the Principal's decision). CI's gitleaks step downloads a Linux build and so cannot run verbatim here. `pre-pr` puts the step in `SUBSTITUTE`, beside actionlint, and runs it as follows:
- **Version.** It reads the pinned version from the step's own `V=` line in `ci.yml`; the version is never restated in `pre-pr` or anywhere else. It then runs the `gitleaks` on `PATH` only if `gitleaks version`, trimmed and with one leading `v` removed, equals that pin.
- **Fails by name.** A missing binary, any other version, or a step with no single `V=<x.y.z>` line fails the step and names the pin and what is installed, as the Compose pin does. It is never a skip and never a download.
- **Same command as CI.** The command is `gitleaks git --redact --no-banner --log-opts "<merge-base>..HEAD" .`, run in the clean checkout. `<merge-base>` is the merge base with `origin/main` that `pre-pr` already uses for every other step.
  - `pre-pr` reads CI's invocation line, `"$RUNNER_TEMP/gl/gitleaks" git --redact --no-banner --log-opts "${BASE}..HEAD" .`. If that line is anything else, the step is refused (exit 2), so a change to CI's arguments cannot leave the local scan behind.
  - `--redact` is always passed, and no report file is written.
  - It runs with every `GITLEAKS_*` variable removed from its environment (seceng). Gitleaks reads `GITLEAKS_CONFIG`, so a stray value would scan with other rules and could pass what CI fails.
- **A finding fails the step.** Under P9 the other steps still run.
- **The binary is the operator's.** Its checksum is not checked here, because there is no pinned build for this platform to compare with. It is an early warning only: CI's checksummed scan over the PR range still decides.

Owner: devops-143 (`infra/ci/pre-pr.mjs`). Red tests, P11, by qa-143 in `tests/ci/pre-pr-*.test.ts`. Each uses a fake `gitleaks` on `PATH` that records its arguments and working directory.
- The plan lists the step as run, never skip, and prints the substituted command with `--redact`.
- The pin is read from `ci.yml`: a fixture with `V=9.9.9` requires 9.9.9. A fixture with no `V=` line, or two, is refused with exit 2.
- A fixture whose invocation drops `--redact`, or changes `--log-opts`, is refused with exit 2.
- With no binary, the step FAILS and names the pin. With a fake that reports `8.30.0`, it FAILS and names both. With `v8.30.1` or `8.30.1`, it runs.
- The fake receives exactly `git --redact --no-banner --log-opts <merge-base>..HEAD .`, and its working directory is the clean checkout.
- A fake that exits 1 fails the step, and the other steps still run.
- A fake `curl` on `PATH` is never called by this step.
- `GITLEAKS_CONFIG` set in `pre-pr`'s environment does not reach the fake.
- The closing "left to CI" line does not name gitleaks.

Red: skip on a missing binary, accept any version, drop `--redact`, or run in the working tree.

The positive case with the real binary uses a dummy key in a scratch repository under `temp/`, never a branch commit, and is recorded in `red-run.md`.

**Left to CI on purpose:** `unit`, `db`, `e2e`, `image`, `provision`, `backup` and `deploy-real` (containers, browsers or a real host). The output ends by listing which of these CI will run for this diff, from the same keys.

**The cairn suite's tier.** CI runs `python3 scripts/cairn/run_tests.py` bare. Inside a Claude Code session, `run_tests.py` refuses an un-tiered full run. The pre-PR check does not get around that refusal by changing the environment.
- It declares the tier: a second `SUBSTITUTE` entry, for the cairn job's "Run cairn Python suite" step only, runs CI's command plus exactly ` --gate finish`, and nothing else is changed.
- `pnpm pre-pr` is the lead's command at the pre-PR gate (the WORKFLOW text), which comes at the finish stage. That run **is** the lead's finish-tier full run under PT-94 C9, recorded under the HEAD sha, not an extra one. `/finish-feature` does not run the cairn suite again on the same sha when `pre-pr` is green on it.
- Teammates do not run a full `pnpm pre-pr`. A builder of `pre-pr` checks it with `--plan`, the fixture tests, or `--jobs` limited to its own job; the full run is the lead's.
- Test P8: the plan marks that step `sub`, and its command equals the workflow's `run:` plus ` --gate finish`. Red: any other change to the command, or the substitution applied to the ledger-only step, which is already narrowed by `-p`.

**Every step runs.** In each group, a failed step does not stop the steps after it. The check runs every planned step, then reports every failure at the end, each with its log tail, and exits 1 if any failed. CI stops a job at its first failure. Here one pass should show everything that would need a fix, so a cascade (a later step failing because an earlier one did) is noise worth accepting.
- Test P9: a fixture plan with two failing steps in one job reports both, and the step between them still runs. Red: stop at the first failure.

**Time.** Two groups run at once, `lint` and `cairn`, each logging to a file in the temporary checkout that is printed when its group fails. Each step's seconds are printed. Budget: 6 min on the reference Mac when every key is on, 3 min typical `(unmeasured)`. The PR records one run, with each step's printed seconds: the lead's finish-tier run, which is also the gate's one cairn run (PT-94 C9). No other full run is taken. The budget is not enforced by a test.

**Tests (tests/ci/pre-pr.test.ts), each shown red:**
- P1. With `--plan` and a set of keys, every `run:` step of `lint` and `cairn` is listed as run or skip. Red: delete a step's name from the derived list (a hard-coded list), or add a step to a fixture copy of ci.yml and see it missing.
- P2. A `SKIP` name that is not in ci.yml exits non-zero. Red: rename a step in the fixture.
- P3. Each of these fixture steps is refused with exit 2: one with `if: github.actor == 'x'`, one with an unknown `uses:`, and one whose `env:` or `run:` holds `${{ secrets.* }}` or `${{ github.token }}`. A secret is refused by name; it is never filled in from the local environment (seceng 7). Red: make the evaluator default to false, or fill the secret from `process.env`.
- P7. gitleaks: the CI step, its pin and `.gitleaksignore` do not change in this loop. The step is not in `SKIP`; it is a `SUBSTITUTE` (the secret scan, below). Test: P1's plan lists it as run, with the substituted command. Red: put it back in `SKIP`.
- P4. The checkout is clean: a fixture repository with an untracked file that a test imports fails under `pre-pr` and passes in the working tree. Red: run in place instead of in a worktree.
- P5. `infra/ci/actionlint.json`'s version equals the version the CI step uses, and the step reads the pin file. Red: change one of the two.
- P6 (D8). `image.sh` has no numeric literal compared with the route count. Red: put `54` back.

---

## 2. Sign-in waits and browser shards

The requirements are in `security-read.md` §1 (seceng). Production must not be able to turn the mechanism on. The shipped code does not change: the limiter stays at 5 calls a minute per address, in every leg.

**One mechanism: form A.** Minted sessions are not used. Of the 12 waiting tests, 5 have a sign-in as their subject, 3 do no sign-in at all (they wait on `/second-step/reauth/begin`), and only 4 use the sign-in as setup. So minted sessions would remove at most 4 waits, and form A is needed either way. Every test keeps its real sign-in through the UI. Form B is not ruled. If form A fails its conditions, the item returns to the lead.

**Form A: a per-test client address, in the Vite preview proxy only.**
- *Where it lives: a separate preview config under `tests/`.*
  - `apps/web/vite.config.ts` stays exactly as it is on `main`: it names nothing e2e, it reads no variable, and it imports nothing under `tests/`.
  - The e2e preview runs with its own config, `apps/web/tests/e2e/vite.preview.config.ts`. `serve.ts` starts it as `vite preview --config tests/e2e/vite.preview.config.ts`, from `apps/web`, so Vite's root is still `apps/web`.
  - That file is `mergeConfig(base, { preview: { proxy: { '/api/auth': e2eAuthProxy(target) } } })`, importing `../../vite.config.ts`. Nothing else is overridden: the plugins, SvelteKit's configuration and the dev proxy come from the base config unchanged.
    - Measured by frontend-143, in a scratch copy: the merged config loads under SvelteKit with all 5 plugins kept. The merged `/api/auth` preview entry is the e2e handler: it turned the header `198.18.0.9` into `x-forwarded-for`, and its target is `http://127.0.0.1:<port>`. The dev proxy is unchanged.
    - The merge's result is pinned by F11, below.
  - Chosen over starting the preview through Vite's JS API with the proxy inline, because this form is measured and that one is not, and the JS API has no advantage that outweighs that. Both keep the base config untouched.
  - The e2e module (`client-address.ts`) is imported only by that file and by `support.ts`. Both live under `apps/web/tests`, which `.dockerignore` keeps out of the image.
  - `vite build` and `vite dev` use the base config, so they never load e2e code. A tree without `tests/`, such as the image's build stage, builds as `main` does.
  - Why not the alternatives frontend-143 listed:
    - (a) a computed import path plus a lint exemption keeps e2e code named in shipped config;
    - (b) a stub module in the image breaks F10;
    - (c) copying `tests/` into the build stage breaks the `.dockerignore` pin.
  - `vite preview --config` running as a server is not yet measured. The first `serve.ts` run is the proof: F2 and F7 green through the new config, recorded in the build-green note.
  - Without the variable, seceng 5's variable condition has nothing to apply to. A3 holds by structure: only `serve.ts` passes `--config`. Seceng 1 is met in a stronger form, because the base config names nothing e2e at all.
  - The variant's `target` is read from the imported base config's own `preview.proxy['/api/auth'].target`, never built anew, so it cannot point anywhere the base does not (seceng 4).
- *What the variant does.* Inside `proxyReq` it reads `x-e2e-client-address`. If the value is one dotted-quad IPv4 address (no leading zeros) in 198.18.0.0/15, it becomes `x-forwarded-for`. Any other value, or no header, means the socket address, as today. The e2e header is always removed before forwarding. A browser-sent `x-forwarded-for` is always overwritten. (A1, A2.)
- *How a test gets its address.* `support.ts` exports a Playwright `test` with an automatic fixture. The fixture calls `page.setExtraHTTPHeaders({'x-e2e-client-address': …})` with an address unique per test within the run: 198.18.0.0 plus `workerIndex × 4096 + the worker's test counter`. (A7.) Specs import `test` from `support.ts`. A test keeps one address for its whole run.
  - Reauth R3.5 makes 6 `begin` calls in one test. It keeps its one address and its single wait (seceng, A7), and it is the only chromium entry on the S2 list. Expected: 11 of the 12 waits are gone.
  - `rate-limit.spec.ts` calls `slot()` on the shared address (its lines 24 and 47) and may wait for the real window by design. The leg check runs on its leg too, so both of that spec's test titles are on the list, with that reason. Nothing else is listed.
- *Specs that keep the shared address.* `rate-limit.spec.ts` imports `test` from `@playwright/test` and sends no header (A5). The forged-address test in `second-step-misc.spec.ts` (7b) depends on the recorded address, so it sends no header and keeps its own request context (A6).
- *The ledger.* `slot()` keys its ledger by address and path. `quiet()` and the rate-limit spec keep the shared key (A8).
- *The release image.* Vite is a dev dependency, the final stage installs with `--prod`, and the entry runs no Vite. A test pins all three (A4).
- *The production build.* `vite build` reads only `apps/web/vite.config.ts`, which this loop does not change. F13 holds that, and F10 checks the image.
- *Gate.* `apps/web/vite.config.ts` is no longer a changed path. The loop still takes the full gate through its other paths (the CI workflow among them).

**What the build must prove. Each is shown red on its fault, asserts the code and message, and has a positive case:**
- F1. Values outside the range (`1.2.3.4`, `127.0.0.2`, two comma-separated entries, `198.018.0.1`) are ignored, and the sign-in record shows the socket address. `198.18.0.5` is recorded. Red: remove the range check.
  - The validator also gets a plain unit test of these cases. That test runs in the `unit` job.
- F2. A sign-in that carries both a forged `x-forwarded-for` and `x-e2e-client-address: 198.18.0.7` is recorded in `app.sign_in_record` as 198.18.0.7, never as the forged value. Red: the proxy passes the browser's value through, or appends to it.
- F3. Six limited calls from one e2e address in a minute: the sixth answers 429. A call from a second e2e address in the same minute answers normally. Red: the limiter changed instead of the address.
- F4. The e2e header never reaches the sign-in service (its request log shows no such header). Red: remove the strip.
- F5. Withdrawn. There is no variable left to test, and F13 now pins that the base config honours nothing.
- F6. The release image has no `vite` binary, its production install has no `vite`, and its entry runs no Vite.
- F7. One passkey sign-in test and one emailed-code test are recorded under their 198.18 address. This proves Chromium sends the extra header on the fetches those pages make, including WebAuthn ones.
- F8. A static pin: `rate-limit.spec.ts` and the forged-address spec import nothing from `support.ts`'s `test`, and every other spec that calls `slot()` does. (As built, 7b's call goes through `request.newContext` with `SHARED`. The pin asserts that, as recorded in arch-review finding 3.)
- F9. Withdrawn. The build config does not change, and no variable reaches a build, so a build comparison has no difference to look for. F13 and F10 take its place.
- F10. Nothing e2e reaches the release. The image job's built-image check (`infra/ci/image.sh check`) asserts four things:
  - no `x-e2e-client-address` anywhere under `/app`;
  - no `198.18.` under `/app/apps`, `/app/packages` or `/app/bin`. Third-party code under `node_modules` is outside this search. Any file added to it later goes in an exact-file allowlist that seceng reviews, never a directory exclusion;
  - no copy of the e2e proxy module;
  - no `/app/apps/web/tests` directory, which pins the `.dockerignore` line by test (seceng 2, 3).

  Red: import the module from a file under `apps/web/src`, put the header name in `vite.config.ts` or any file under `apps/web/src`, or remove `apps/web/tests` from `.dockerignore`.
- F11. Kept, now as a unit test of the e2e config, because it carries seceng 4 (the target stays loopback) and F13 cannot check a file under `tests/`. The test loads both configs and asserts four things:
  - the merged `/api/auth` preview target equals the base config's target;
  - the merged entry's `configure` is the e2e one, not the base one;
  - the merged dev proxy equals the base's;
  - the plugin count is unchanged.

  It also asserts that the e2e config equals the base in everything else (seceng). The two resolved objects are compared with only `preview.proxy['/api/auth']` removed. In particular no `preview.host`, `preview.port` or other proxy key may change, because a preview bound beyond localhost would hand the choice of address to the LAN.

  Red: build the target in the e2e config, or set `preview.host: true` in it.
- F12. Withdrawn, with the gate it tested: the base config has no preview branch left to test.
- F13. The base config names nothing e2e. A static test of `apps/web/vite.config.ts` finds none of:
  - `tests/`,
  - `client-address`,
  - `x-e2e-client-address`,
  - `198.18`,
  - `POLY_E2E`,
  - and no dynamic `import(`.

  At build-green, `git diff origin/main -- apps/web/vite.config.ts` is empty. Red: reintroduce d41a0279's import.
- F14. A tree without `apps/web/tests` builds. The image job's build is that proof: the Docker build stage has no `tests/`. Red: d41a0279's config, which frontend-143 measured failing with `UNRESOLVED_IMPORT`. Measured green on the base config (`vite build` exit 0 with `tests/` removed).

**What is withdrawn, so that qa deletes it rather than leaving it red:**
- **F5, F9 and F12.** Their test cases go:
  - in `apps/web/tests/unit/client-address.test.ts`: every case that sets `POLY_E2E_CLIENT_ADDRESS_HEADER`, calls the base config's function form, or reads the `__polyE2eClientAddressLoads` counter;
  - in `tests/ci/e2e-address.test.ts`: the case that asserts a `db`-job step building `apps/web` with and without the variable;
  - all of `tests/ci/build-compare.test.ts`.
- **devops' `infra/ci/build-compare.mjs`**, and any `ci.yml` step for it. They are withdrawn unbuilt; if either exists, it is deleted.
- **The load counter** at the top of `client-address.ts`, along with the `POLY_E2E_CLIENT_ADDRESS_HEADER` comments in it and in `serve.ts`.

**Gate.** `apps/web/vite.config.ts` is no longer a changed deploy path, so it no longer makes this loop's gate class full. The class stays full through the loop's other paths (`.github/workflows/`, `infra/ci/`, `tests/workflow/`, `pnpm-workspace.yaml`). The lead runs the full gate either way.

**What keeps the real limit, in every form:**
- `rate-limit.spec.ts`, with its present assertions, the real 60 s window and the shared address.
- Every `tests/db` limiter test (`auth-client-ip`, `auth-route-policy`, `second-step-lock-band`, `step-up-reauth`, `auth-mail-flows`, `provider-routes`), on the production configuration.
- Specs that stub a 429 by route (`second-step-held-page`, `setup-dialog-states`) do not touch the limiter.

**What the build must prove about the waits:**
- S1. The 429 spec still sees the sixth call refused on the shared address.
- S2. The chromium legs record no slot waits except from tests named, with their reason, in one list. That list is for tests that themselves make more than 5 limited calls (A7). It is split across files and owners as follows:
  - **The list** is `apps/web/tests/e2e/expected-waits.json`, with two kinds of entry. `support.ts` imports it rather than holding its own copy. Owner: frontend-143 (POLY-143e).

    ```
    { "byTitle":  { "<full test title>": "<reason>" },
      "byPrefix": [ { "pathPrefix": "B/", "address": "shared", "specs": ["providers.spec.ts", "viewer-gate.spec.ts"], "reason": "<reason>" } ] }
    ```

    - `byTitle` holds R3.5 and the rate-limit spec's two tests, keyed by the exact title Playwright reports.
    - `byPrefix` has one entry. The provider stacks do not run the e2e preview config, so they do not honour the header, and every `slot('B/…')` call shares one real bucket: six in `providers.spec.ts` and one in `viewer-gate.spec.ts`. Which of those tests waits depends on run order, so a list of titles would be fragile.
    - A `byPrefix` entry is valid only with:
      - `address` exactly `shared`, the one address that cannot be chosen per test;
      - a `pathPrefix` that is non-empty and ends in `/`;
      - a `specs` list that is non-empty and names spec files (seceng);
      - a non-empty `reason`.

      `specs` names the two specs that call `slot('B/…')` today. Without it, any future spec that puts a `B/` key on the shared address would pass silently.

      Any other entry makes the list invalid, and the check fails.
  - **The wait lines.** `slot()` writes each line of `slot-waits.jsonl` as `{title, address, path, waitedMs}`, with `title` taken from `test.info().titlePath` joined by ` › `. Owner: frontend-143 (`support.ts`).
  - **The leg check** is `infra/ci/slot-waits.mjs`. It reads the leg's `slot-waits.jsonl` and the JSON list, and exits 1 on any line that fails either of these:
    - its `title` must be a non-empty string, always, including for a prefix match;
    - and either the title is a key of `byTitle`, or the line's `address` is **exactly** `shared` and its `path` starts with a `byPrefix` entry's `pathPrefix`, and its title starts with one of that entry's `specs` followed by ` › `.

    A `B/` wait at any address other than `shared` fails, and so does any non-`B/` wait that is not listed by title. A missing file counts as zero waits. It runs as a step after the e2e step in `.github/workflows/ci.yml`, and `slot-waits.jsonl` is uploaded with the leg's artifact. Owner: devops-143 (POLY-143d holds `infra/ci/**` and `.github/workflows/**`).
  - **Red test** `tests/ci/slot-waits.test.ts` (qa-143), on fixture files:
    - an unlisted title fails;
    - a line with a null or empty title fails;
    - a listed title passes;
    - no file passes;
    - a `B/sign-in/social` wait at `shared` from an unlisted title passes;
    - the same wait at `198.18.0.9` fails;
    - a `/sign-in/email` wait at `shared` from an unlisted title fails;
    - a `B/` wait at `shared` with a null title fails;
    - a `B/` wait at `shared` whose title comes from a spec not in `specs`, for example `offers.spec.ts › …`, fails;
    - a `byPrefix` entry with no `specs`, or an empty one, makes the list invalid;
    - a list whose `byPrefix` entry has an address other than `shared`, an empty prefix, a prefix without a trailing `/`, or no reason fails.

    Red: treat a missing title as allowed, match titles by substring, match the prefix at any address, or accept a prefix entry naming another address.
  - **Addendum: the positive control and the list's own keys** (seceng).
    - **(a) A missing waits file cannot pass blind.** `slot()` in `support.ts` already appends one `{path, at}` line to `.auth/slot-calls.jsonl` on every call it completes, whether or not it waited. `slot-waits.mjs` takes that file as a third argument:
      - with `E2E_STEP_SKIPPED=1` in its environment, it passes, and no files are needed. This is the same marker the leg guard reads, and only the value `1` counts.
      - Otherwise `slot-calls.jsonl` must exist and hold at least one line that parses as JSON with a non-empty string `path`; a line in it that does not parse also fails the check, as in the waits file (seceng). Otherwise the check fails ("no slot calls recorded: the wait record is not being written").
      - An absent `slot-waits.jsonl` still means zero waits, but only once that control has passed.

      Every leg today makes slot calls; the rate-limit spec calls `slot()` at its lines 24 and 47. So no leg needs an exemption, and none is provided: a future leg that makes no call has to add one in this ruling first. The `ci.yml` step passes the calls file and `E2E_STEP_SKIPPED` from the job environment. Owners: devops-143 for `slot-waits.mjs` and the step. frontend-143 owns `support.ts`, which needs no change; the calls file's name is pinned in the red test.
    - **(b) The list's own keys.** A blank or whitespace `byTitle` key, or a `byTitle` reason that is not a non-empty string, refuses the whole list, even when there are no waits. Owner: devops-143.
    - **Red tests** in `tests/ci/slot-waits.test.ts` (qa-143):
      - no calls file and no marker fails;
      - an empty calls file fails;
      - a calls file holding only `\n`, or only `x`, fails;
      - no calls file with `E2E_STEP_SKIPPED=1` passes;
      - `E2E_STEP_SKIPPED=true` with no calls file fails;
      - a calls file plus no waits file passes;
      - a byTitle key of `""` or `"  "` fails;
      - a byTitle reason of `""` or `null` fails.

      A static test pins that `support.ts`'s `slot()` writes `slot-calls.jsonl` and that the `ci.yml` step passes that same path. Red: drop the control, accept any marker value, or accept a blank key or reason.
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
