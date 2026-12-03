---
kind: red-run
issue: POLY-143
author: qa-engineer
---

# POLY-143 red run (qa-143)

Each block: command, files, result on the parent sha, and the reason each test is red. A test red because its script does not exist is red for the right reason (the builder's file is the thing under test); behaviour cases go green only when the contract in each file's header is implemented.

## Gate 1: item 4a prototype (Pr1 to Pr3), run 2026-12-03, no commit (prototype deleted)

Command: `pnpm exec vitest run -c tests/db/vitest.config.ts tests/db/zz-proto-gate.test.ts --project db-parallel` (one container, Docker, this Mac). Result: 1 passed, 7.75 s. Plants: trigger drop, trigger disable, table grant, column grant, EXECUTE to PUBLIC, SECURITY INVOKER, `pg_proc` body edit, RLS off, unsent mail row, the 402-day row rewritten without its own BEGIN/COMMIT, plus a syntax-error plant and a plant after it.
- Pr1: the FAIL lines of all 10 plants are byte-identical between the transactional batch and today's per-clone path.
- Pr2: after the batch the gate on the shared clone prints `gate: pass` (exit 0); the tail run after the last rollback also prints `gate: pass`.
- Pr3: the syntax-error plant has no `applied:N` line and no FAIL line; the plant after it applies and matches.
- Cost measured: batch 12 plants in 200 ms (17 ms each). Per-clone path: clone 105 to 132 ms, plant 66 to 79 ms, gate 93 to 125 ms (about 300 ms a plant), so about 284 plants take 5 s as a batch against about 85 s of the 150 s file time. The 150 s total is under 3-worker contention.

## Gate 2: tests/ci, parent sha fd439baa plus this commit's test files

Command: `pnpm exec vitest run -c tests/ci/vitest.config.ts tests/ci/pre-pr.test.ts tests/ci/changes.test.ts tests/ci/cairn-changes.test.ts tests/ci/leg-budget.test.ts tests/ci/ci-e2e.test.ts tests/ci/ci-workflow.test.ts`
Result: Test Files 6 failed, Tests 52 failed | 174 passed (226). The 174 are the pre-existing tests and the controls; no container, browser or server started.

| ruling id | file | red tests | why red |
|---|---|---|---|
| P1 to P3, P4, P5, P6 | tests/ci/pre-pr.test.ts | 13 of 14 | `infra/ci/pre-pr.mjs does not exist` (10); `infra/ci/actionlint.json` missing (1); `image.sh` still compares `AUTH_ROUTES` length with a literal (1); the P4 control (the step passes in the working tree) is the one that passes |
| item 5 (`--gate`) | tests/ci/changes.test.ts | 17 new | `--gate` is not a mode today: the CLI prints key lines, so `gate=` is null (15 full cases, the light and mixed cases) and the two empty-input cases |
| D1 | tests/ci/cairn-changes.test.ts | 9 of 9 | `infra/ci/cairn-changes.sh does not exist` (7); ci.yml still holds the inline `PATTERN=` (1) and no `inputs.base` in the step env (1) |
| L1 | tests/ci/leg-budget.test.ts | 8 of 8 | `infra/ci/leg-budget.mjs does not exist` (7); `budgets.json` has no `e2eLeg` (1) |
| L2 | tests/ci/ci-e2e.test.ts | 3 new | the e2e step writes no E2E_STEP_START/END; the step after it is job-report, not leg-budget; budgets.json has no `e2eLeg.cap` |
| D2 | tests/ci/ci-workflow.test.ts | 2 | `lint`'s steps[0] is Checkout, not Start clock (the new test and the tightened old assertion) |

## Gate 3: item 2, F1 to F10 (held back from the push until seceng-143 agrees the ruling)

Commands (no server, no browser): `pnpm exec vitest run -c tests/ci/vitest.config.ts tests/ci/e2e-address.test.ts` and, from apps/web, `pnpm exec vitest run tests/unit/client-address.test.ts` (apps/web/vitest.config.ts now also includes `tests/unit/*.test.ts`; Playwright's testDir is tests/e2e and its default pattern also matches `*.test.ts`, so vitest files must not live there).
- tests/unit/client-address.test.ts (F1, F2 and F4 against the proxy handler with a fake outbound request, F5 through `loadConfigFromFile` of vite.config.ts): 8 red, 3 pass. Red: `apps/web/tests/e2e/client-address.ts does not exist` (7), the preview does not honour the header with POLY_E2E_CLIENT_ADDRESS_HEADER=1 (1). Passing controls: no variable means the header is ignored, a value other than "1" leaves it off, vite dev never honours it.
- tests/ci/e2e-address.test.ts (F6, F8, F9, F10, the support.ts contract): 8 red, 3 pass. Red: support.ts exports no `test`, no per-address ledger, no wait list; image.sh has no vite/header/198.18/module search; no db-job build-parity step; Dockerfile `--prod` and F8's "every spec that calls slot() imports test from support.ts" fail. Passing controls: rate-limit.spec.ts takes Playwright's own `test`, second-step-misc 7b has its own request context and no e2e header, the Dockerfile's last stage names no vite.
- apps/web/tests/e2e/client-address.spec.ts (F2 recorded under 198.18.0.x with a forged x-forwarded-for, F3 sixth call 429 and a second address answered, F7 passkey and send-code fetches carry the header): written, NOT run (no seam to run against, and no browser run was called). They need the build; show them red by running the spec with `POLY_E2E_CLIENT_ADDRESS_HEADER` unset in serve.ts.

## Gate 4: items 4b and 4c (static reds, shown before the fix)

- `tests/ci/db-areas.test.ts` (4b): `web-server-timers` added to the ops row of the pinned table first: 4 red (the area table and the three selector unions), green once `infra/ci/changes.mjs` lists the new file and the file exists.
- `tests/ci/db-harness.test.ts` R1 (4c): 2 red on the old tree: `no file under tests/db assigns process.pid arithmetic to a port name` (named auth-service-main.test.ts and second-step-screens.test.ts) and `helpers/free-port.ts does not exist`; the detector's own self-check (flags the old forms, leaves `pid % 90` ids alone) passes. After the fix: tests/ci db-harness, db-areas, db-filter-imports 146 passed.
- Note found on the way: tests/ci's C5 detector reads every parallel tests/db file for the cluster-wide setting command, so the converted gate-check test spells it in two parts.

## Gate 5: seceng's 11 conditions (security-read.md § "Ruling review at fd439baa"), added after the ruling was agreed

Variable renamed to `POLY_E2E_CLIENT_ADDRESS_HEADER` in every test and in this file. Added, all red on the parent sha:
- F5: set to `true`, `0`, ` 1`, `1 `, `yes`, `11` leaves it off (unit). F11: the variant's target is `http://127.0.0.1:<AUTH_PUBLIC_PORT>` whatever host-like variables say (unit, 1 red).
- F10 (tests/ci/e2e-address.test.ts): the 198.18. search names /app/apps, /app/packages, /app/bin and not node_modules; `image.sh` asserts /app/apps/web/tests is absent and `.dockerignore` lists apps/web/tests; `vite.config.ts` names neither the header nor 198.18 and holds the variable name and a dynamic import.
- P3 (pre-pr): four secret / github.token fixtures refused with exit 2, the value never filled from the environment; P7: gitleaks listed as skip with "CI runs it over the PR range".
- D1: a dispatch base that exists but is not an ancestor of HEAD exits 1, writes nothing; the true ancestor still gives run=false.
- Item 5: eight more full-gate paths (packages/config, packages/db/src, hooks.server.ts, lib/server, .gitleaksignore, pnpm-workspace.yaml, pnpm-lock.yaml, a nested package.json), one case each; red now because `--gate` does not exist, and each case names the rule whose deletion turns it red.
- F9's byte-stability precondition (two builds without the variable hash the same) is the builder's to show before F9 is trusted; it is not a static test.
- Counts now: cairn-changes, pre-pr, e2e-address 35 red of 39; client-address unit 9 red of 13; changes.test.ts 25 red of 118.

## Gate 6: container runs (single slot, 2026-12-03, Docker on this Mac)

- gate-check.test.ts converted: `--project db-parallel`, 309 passed in 13.9 s (the 284 plants pinned, 12 per-class runs through gate-check.sh, sentinels). Before: about 150 s under contention.
- G1 (RLS check made unable to fire in gate-check.sql, reverted): 7 red, naming the RLS plants. G2 (one plant's SQL replaced by `SELECT 1`): 1 red, `expected ... to contain 'FAIL'`. G3 (a plant ending in COMMIT): 2 red, the escape-word check and the sentinel after plant 25. G4 (plants run outside BEGIN/ROLLBACK): the sentinel test and the leaked plants' tests red. All files restored (tree clean).
- web-server-timers.test.ts, three runs alone: 63.03, 63.02, 62.97 s, passing. T1 (hung-handler timer 60_000 to 120_000 in apps/web/src/ops/server.ts, reverted): red, `hung handler closed: expected false to be true`. web-server-limits.test.ts (serial, after `pnpm --filter @poly/web build`, which it requires): passes, 10.5 s.
- auth-service-main + second-step-screens (OS-probed ports): 46 passed, 10 s.

## Gate 7: F12, F5 as preview, conditions 6 and 10, the src narrowing (against frontend's 2f51db95)

- F12 (apps/web/tests/unit/client-address.test.ts, 4 new): 3 red, 1 green. Build and dev with the variable at 1 are red (the top-level import puts the variant in place); preview-loads-once is red (the module sets no `globalThis.__polyE2eClientAddressLoads` counter yet; contract in the file's header). Green control: preview with `undefined`, `0`, `true`, ` 1`, empty loads nothing. F5, F11 and the dev case now load the config with `isPreview` set (true for preview, false for dev): 14 of 17 pass.
- Condition 6 (tests/ci/gitleaks-pin.test.ts, 5 tests): GREEN from the start, a pin on existing behaviour. Red by mutation on copies of ci.yml's text, each asserted in the file: a changed sha256, a dropped `sha256sum -c -` line, the range narrowed, the step moved out of `guard`.
- Condition 10 (tests/workflow/test_poly143_gate_class_text.py, 3 tests): green, devops-143's WORKFLOW text (7d4c85e3) is already there. Red on a copy without the clause or with it weakened (asserted in the file).
- Src narrowing (tests/ci/e2e-address.test.ts): now checks non-test files under apps/web/src for an import of the module (static, dynamic, require) and for the header and variable names; test files are skipped. The detector self-check passes; planting `import '../../tests/e2e/client-address'` in apps/web/src/lib/csp.ts (reverted) turns the test red naming that file.

## Gate 8: S2 leg check and F9 build-compare (fixture files and trees, no container)

Command: `pnpm exec vitest run -c tests/ci/vitest.config.ts tests/ci/slot-waits.test.ts tests/ci/build-compare.test.ts`. Result: 34 red of 34, all `infra/ci/slot-waits.mjs does not exist` (8) or `infra/ci/build-compare.mjs does not exist` (26). The CLI shapes are in each file's header (`slot-waits.mjs <jsonl> <list>`; `build-compare.mjs <treeA> <treeB>`, stdout `identical` on exit 0, stderr one path per line on exit 1). The fixture tree copies the real layout from a build in this worktree (adapter-node.js's escaped manifest entry, `client/_app/version.json` and its .br/.gz, `server/chunks/instance.js`, a .map with ROLLDOWN ids). The positive cases (tokens only; same tree twice; different compressed bytes with equal content) are unverified against an implementation until the builder's script exists: if one fails then, check the fixture before the script. The planted-define case on a real build is the builder's to record here (local tree, reverted).

## Gate 9: lint fix, expected-waits.json, seceng's three token-step pins

- `apps/web/tests/unit/client-address.test.ts`: the computed `import(MOD)` is a static `import * as addr`, so `poly/no-computed-import` is clean (`pnpm exec eslint` on the file: no output). Files under tests/ci and tests/db are outside ESLint's configuration (it reports them as ignored). The unit file: 14 of 17 pass, the 3 red are the F12 cases above.
- tests/ci/e2e-address.test.ts S2 check now reads `apps/web/tests/e2e/expected-waits.json` (object, non-empty, a reason string per title, one reason naming R3.5) and `support.ts` naming the file with no inline copy. Red today: the file does not exist in this tree.
- tests/ci/cairn-token-step.test.ts (6 tests, GREEN from the start: pins on existing behaviour, on the step `Detect path changes`, which holds GH_TOKEN, and infra/ci/cairn-changes.sh). Mutations that turn each red, asserted inside the file on copies: `; curl ...` appended to the run body; `${{ github.token }}` in it; a second GH_TOKEN step in the job; each of GH_TOKEN, curl, wget, gh, nc added to the script; a `git diff` moved ahead of the 40-hex check; a `git diff` moved ahead of the `merge-base --is-ancestor` check.

## Gate 10: condition 6 strengthened (tests/ci/gitleaks-pin.test.ts, 5 tests, green from the start)

Pins the whole guard-job gitleaks step as one exact object (name, env, run text; no `if`, no `continue-on-error`, nothing else) and `.gitleaksignore` by sha256. Mutations on copies, each asserted to be found: `|| true`, `--exit-code 0`, `continue-on-error`, a step `if:`, `--config`, `GITLEAKS_CONFIG`, `BASE="HEAD"` in the pull_request branch, a changed sha256, a dropped sha256 check, a narrowed range; the step moved or duplicated outside `guard`; an appended `.gitleaksignore` entry. A change needs seceng's review (comment in the file).

## Gate 11: item 2 re-ruled (separate preview config); F5, F9, F12 withdrawn

Withdrawn and deleted, per ruling.md item 2: F5 (the variable cases), F12 (the config-function and load-counter cases) in apps/web/tests/unit/client-address.test.ts; F9's db-job build-parity case in tests/ci/e2e-address.test.ts; all of tests/ci/build-compare.test.ts (26 tests). The old F11 cases (variable set, vite.config.ts loaded) are replaced.
New red, on the branch's vite.config.ts at d41a0279 (which still imports the e2e module):
- F13 (tests/ci/e2e-address.test.ts): `vite.config.ts` names nothing e2e, no tests/, client-address, x-e2e-client-address, 198.18, POLY_E2E, dynamic import(: red on `tests/`. Its detector self-check (each forbidden thing added to a copy is found) passes.
- F14 (same file): the config and the files it imports (walked through relative imports) name nothing under a directory `.dockerignore` excludes: red, `apps/web/vite.config.ts imports ./tests/e2e/client-address.ts, which .dockerignore keeps out of the build context`. The real proof stays the image job's build, which has no tests/.
- F11 (apps/web/tests/unit/client-address.test.ts, 5 tests) on `tests/e2e/vite.preview.config.ts`: red, `does not exist`. Harness checked against a scratch `mergeConfig(base, { preview: { proxy: { '/api/auth': e2eAuthProxy(target) } } })` (deleted afterwards, untracked): 13 of 13 pass. Mutations on the scratch: `preview.host: true` gives 1 red (the equal-in-everything-else test); a target of `http://evil.example:1` gives 3 red (target, host variables, equality).
- Still in place: F1, F2, F4 (unit, against client-address.ts), F8, F10, S2 (expected-waits.json red until frontend's file lands), F6, slot-waits.
- Note for the L1 leg-budget tests: the ruling now has `E2E_STEP_SKIPPED=1` (no clock, passes) for a leg with no e2e task; tests/ci/leg-budget.test.ts does not cover it yet. Say if you want me to add it.

## Gate 12: seceng round 2 pins (green from the start; 16 tests across both files)

- tests/ci/cairn-token-step.test.ts: the script's only interpreter call is `node infra/ci/anchor.mjs`. Mutations on copies, each found: `node -e`, `python3 -c`, `bash -c`, `sh -c`, `eval`, `node` on another script, a command-substitution `node -e`, a second anchor call (2 calls), the anchor call removed (0 calls).
- tests/ci/gitleaks-pin.test.ts: no `.gitleaks.toml` (or gitleaks.toml / .yaml) at the repository root; GITLEAKS appears nowhere in ci.yml outside the pinned step; no `continue-on-error` on the guard job or its steps. Mutations on copies, each found: GITLEAKS_CONFIG in the job env, the workflow env, another step's env, and written to $GITHUB_ENV by a run body; continue-on-error on the job and on a step; the three config file names in a root listing.

## Gate 13: no --host on the e2e preview commands (seceng, last pin on item 2; green from the start)

tests/ci/e2e-address.test.ts: every `vite preview` argument list in serve.ts and providers.ts (two, asserted) carries no `--host`, `--host=...` or `-h`. Mutations on a copy of serve.ts, each found: `'--host'`, `'--host=0.0.0.0'`, `'-h'` added after `'--strictPort'`. After rebasing over frontend's rebuild the whole file passes, 17 of 17 (F13, F14 and the expected-waits.json check are now green).

## Gate 14: F8 strengthened, F4 closed by a real-proxy test (after the first browser run)

- tests/ci/e2e-address.test.ts F8: a helper "reaches slot()" when its body calls slot( or another reaching helper (fixpoint over the non-spec e2e files; a spec's own helpers count for that spec only). Every spec reaching it, except rate-limit, takes `test` from support.ts: 1 red, `passkey-offer.spec.ts reaches slot() through signInUi, signOut`. No `beforeAll` calls a reaching helper without an address in its arguments: 1 red, two hits, both `second-step-held-page.spec.ts: freshHold` (the Tess and Pk2 hooks). The analysis's own check (a two-level fixture is found; an addressed call is not flagged) passes. 19 of 21 pass in the file otherwise.
- apps/web/tests/unit/client-address.test.ts F4: Vite's own proxy runs the real `e2eAuthProxy` entry in front of a stub upstream on an OS-assigned loopback port, which records the headers it receives (3 tests: a valid address, an invalid one, no e2e header). Green on the tree (16 of 16). Red by mutation, in a scratch edit of client-address.ts (the `removeHeader` line commented out, reverted): 4 red, two of them the new valid/invalid cases that see `x-e2e-client-address` at the upstream.

## Gate 15: two causes read from run 1 and 2 (Pia, V3), static tests (tests/ci/e2e-address.test.ts, 2 red, 22 pass)

- Every `slot()` on a `B/` path passes SHARED: red on `viewer-gate.spec.ts:284` (`slot('B/sign-in/social')`, the one call without it; providers.spec.ts passes `5, SHARED` in all six). The detector self-check (bare, private address, SHARED) passes.
- client-address.spec.ts uses no storageState file another spec uses: red on `pia.json`, also used by second-step.spec.ts:143. F7 signs Pia into the set-up dialog and sends a code, which leaves her past the password step for whichever spec runs second. Fix: F7 takes a seeded user of its own (named `fay`), to be seeded by serve.ts like Pia (password, no second step, no manager seat) and the spec's `pia.json` changed to `fay.json`; the test goes green then.
- error-context.md for the failed Pia run could not be read: Playwright's test-results directory is cleared by every run, and none of run 1 or 2's is kept. Whether the dialog showed a later step is therefore unknown from files.
- A general rule "no state file used by more than one spec that changes second-step state" is not stated soundly: whether a spec changes that state is not visible in the text (read-only users such as ent-mona, user.json are shared on purpose; una, pend, vera, dina are each used by two specs today and nothing static says whether they change state). Only the narrow rule above is pinned.

## Gate 16: S2 re-ruled, path-scoped waits (ruling at b9cffee0; list shape { byTitle, byPrefix })

tests/ci/slot-waits.test.ts: 8 existing tests now use the new list shape, plus 8 new on the provider-stack prefix entry (a B/ wait at shared from a listed spec passes; at a private address, with a null/empty/missing title, from an unlisted spec or a spec name without the separator, or on a non-B/ path fails; byTitle still passes anywhere; 11 invalid byPrefix entries make the list invalid even with no waits; a list without byPrefix grants nothing). tests/ci/e2e-address.test.ts's list-shape test now expects { byTitle, byPrefix } with the two rate-limit titles, one entry `B/` / `shared` / the two specs / a reason.
Run on 99817ba5 plus devops's flat-list slot-waits.mjs: 6 red, 34 pass. Red: the listed-title case, the prefix-passes case, the byTitle-anywhere case, the invalid-entry case, the empty-byPrefix case (all because the script reads a flat list), and the e2e-address shape test (the json is still flat). The negative cases (private address, unlisted spec, null title) pass today only because the flat script rejects everything; they get their teeth once the positive cases pass.

## Gate 17: S2 negatives with teeth, on the built infra/ci/slot-waits.mjs (3669045c) and the list at 7307f3f5; run 4

Mutations in the working tree only (file restored from a copy; `git status` clean for infra/):
- the address check dropped (`rec.address === 'shared' &&` removed): 1 red, "the same wait at a private address fails".
- the spec check dropped (`e.specs.some(...)` removed): 1 red, "a B/ wait at shared whose title comes from a spec not in `specs` fails".
- the title check dropped (`if (!nonEmpty(t))` made `if (false)`): 0 red at first, so the title check had no test with teeth: a null title crashes the script (exit 1) and an empty one is simply not a key. Added: an empty or blank title fails even when the list has that key (`""` and `"  "` in byTitle): 1 red under the mutation, 17 of 17 pass without it.

Run 4 (all three legs, caffeinate, Docker engine 29.10.1; files temp/e2e-run/run4/): chromium-1 165 s, tests 2.7 min, 133 passed, one wait (R3.5, 198.18.0.54, 67.9 s, by title), Pia passed (117); chromium-2 104 s, tests 1.7 min, 129 passed, one wait (viewer-gate.spec.ts V3 Google, address shared, B/sign-in/social, 21.8 s, by prefix), both V3 variants passed (128, 129); rate-limit 31 s, 3 passed, no waits. slot-waits.mjs exit 0 on all three. docker ps empty and 4173 free afterwards.

## Gate 19: item 4b, three runs of the ops area under the battery's contention (Gate 6's three were the timers file alone)

Command, three times back to back, `caffeinate -i`, Docker engine 29.10.1, quiet machine: the files `DB_AUTH=false DB_TENANCY=false DB_MIGRATE=false DB_OPS=true node infra/ci/changes.mjs --db-select` names (ops-hardening, ops-status, web-server, web-server-limits, web-server-start, web-server-timers), then `pnpm exec vitest run -c tests/db/vitest.config.ts --reporter=default --reporter=json --outputFile=<f> <those files>` (CI's db step for that area). Logs: temp/db-run/.
Each run: wall 110 s, 82 tests passed, 0 failed, 6 of 6 files passed, no timeout. web-server-timers.test.ts alone took 60.0 s in all three; the others 18.6 to 18.7 (web-server), 11.0 to 11.1 (web-server-start), 7.6 to 7.7 (web-server-limits), 6.1 to 6.2 (ops-hardening), 5.0 to 5.3 s (ops-status). The timers file is the longest file and sets the parallel project's 60 s; the serial files add about 45 s after it.

## Gate 20: S2 addendum (positive control, the list's own keys), tests/ci/slot-waits.test.ts: 8 red, 25 pass of 33 on the 3669045c script

The script form is `slot-waits.mjs <waits.jsonl> <list.json> <calls.jsonl>`; every older case now passes a good calls file, `calls: null` passes none. Red today (the script ignores the third argument and the marker): no calls file and no marker; empty, `\n`, `x` calls files; a calls line that does not parse; lines with no non-empty string `path` (10 shapes); marker values other than exactly 1 (8 values); a blank byTitle key (4); a byTitle reason that is empty, whitespace, null, a number, true, an object or an array; and the static pin (support.ts writes slot-calls.jsonl: passes; the ci.yml step's third argument and no `E2E_STEP_SKIPPED` in its own env: red). Green controls: a good calls file with no waits file; the marker with no calls file; with the marker an invalid list still fails and a present waits file is still checked; a good list; a non-object byTitle. byTitle `null` is deliberately not tested (read as absent).

## Gate 21: S2 addendum against devops-143's built script (read from its worktree, copied into mine for the run; not committed), and the line-108 correction

The Gate 17 title case contradicted addendum (b): it built a list with blank byTitle keys and expected a listed title to pass. Rewritten: a blank or empty title fails against a clean list and under the prefix; the list holding those keys is refused whole (even a real listed title then fails); the clean list passes the same wait as control.
On the built script: 32 pass, 1 red. The one red is the static pin, because ci.yml's step is not in my tree until devops's commit lands.
Mutations on the built script, each in the working tree only, restored after (`git checkout`, `git status` shows only the test file):
- calls control dropped (`if (false) {`): 5 red beyond the pin (no calls file, empty/`\n`/`x` calls files, unparsable line, no-path lines, marker values).
- any marker value accepted (`!process.env.E2E_STEP_SKIPPED`): 1 red beyond the pin, the marker-values case.
- blank byTitle key accepted: 2 red (the blank-title case and the blank-key case).
- empty byTitle reason accepted: 1 red (the bad-reason case).
- explicit title check dropped (`if (false) bad.push`): 0 red beyond the pin. Redundant defence, as expected once blank keys are refused: a blank-titled wait cannot match any key or spec, so the check is unreachable. Its cases stay covered by addendum (b)'s tests; it is not a guard with teeth.

## Gate 22: run 5, all three legs on 2a38c27e (Docker 29.10.1, caffeinate; files temp/e2e-run/run5/), calls file passed as the third argument

- chromium-1: 167 s (tests 2.8 min), 133 passed; slot-calls.jsonl 76 lines; one wait, R3.5 (198.18.0.54, 67.9 s) by title; slot-waits.mjs exit 0.
- chromium-2: 104 s (1.7 min), 129 passed; 44 calls lines; one wait, viewer-gate.spec.ts V3 Google at `shared`, `B/sign-in/social`, 21.8 s, by prefix; exit 0.
- rate-limit: 30 s, 3 passed; 3 calls lines (the fewest, and enough: the control passes); no waits; exit 0.
Control by hand, no container: chromium-2's and rate-limit's real waits files with the calls path pointed at a missing file: both exit 1 with "no slot calls recorded: the wait record is not being written (<path> holds no slot call with a path), so an empty waits file proves nothing". docker ps empty and 4173 free afterwards.

## Gate 23: the pre-pr failure, tests/workflow/test_cairn_test_boundary.py read the changes literals from ci.yml (D1 moved them to infra/ci/cairn-changes.sh)

Red on 2a38c27e (the lead's pre-pr run): 30 failures in that file, 14 test names: test_a_changes_step_contains_every_ruled_path, test_pattern_literal_matches_the_poly_80_shape, test_tracker_only_paths_give_run_false (5), test_still_relevant_paths_give_run_true (9), test_no_longer_relevant_paths_give_run_false (5), test_tracker_and_code_mixed_gives_run_true, test_unrelated_doc_path_gives_run_false, the four PinnedRulingFilesSurviveExcludeTests, test_anchor_comes_from_anchor_mjs_not_shell, test_every_git_diff_passes_no_renames, test_run_false_write_appears_exactly_once. The log's 31st failure and "files=2" do not show up as a second failing file: the only other files that name ci.yml (test_ingest_ci_runs, test_test_run_guard_discover) pass with it.
Fix: the file reads the changes step's text plus infra/ci/cairn-changes.sh (helper changes_detector_text). Literals are found in the script; every forbidden pattern (pipe into grep, `|| true`, `gh api`, an ancestry check) is refused in both. Two assertions needed a truthful edit, not a loosening: the `echo "run=false"` count now also counts `emit false` (still exactly one); the ancestry test says the ci.yml step holds none and the script holds exactly one, `"$BASE" HEAD` (D1's dispatch-base check; the anchor's two stay in anchor.mjs).
Now green: 33 of 33 in the file; with test_ingest_ci_runs and test_test_run_guard_discover 81 of 81 (`run_tests.py -p` for the three).
Mutation (working tree only, restored): `.githooks/` dropped from PATTERN in cairn-changes.sh: 2 red, test_pattern_literal_matches_the_poly_80_shape and test_a_changes_step_contains_every_ruled_path.

## Gate 24: P8, a failed step's full log is kept and named (tests/ci/pre-pr.test.ts, 3 new)

pre-pr.mjs prints `tail(log, 60)` of a failed step and then removes its scratch (checkout and logs), so the first of 31 cairn failures was lost. New tests use a throwaway repo whose steps print a marker on line 1, 120 lines, then a last line, and exit 1: (1) the output names a `.log` path, the file exists after pre-pr exits and holds line 1, the last line and over 120 lines (the console itself shows the tail only); (2) two failing steps name two different kept logs, each with its own line 1; (3) control: a passing run prints no log path and exits 0.
On 6ed978e5's pre-pr.mjs: 2 red, 1 pass. The first two fail at "a .log path in the output" after their earlier assertions held (exit 1, FIRST absent from the console, LAST present), i.e. for the right reason: no log is named. The log must be written outside the scratch directory, which the script removes.

## Gate 25: the last cairn failure, scripts/cairn/tests/test_otel_receiver_watchdog_attribution.py ForeignSessionFilterTests.test_a_dropped_flush_logs_a_count_only_line_naming_no_session_id

Cause (devops's reading, now shown by the fix): after SIGUSR1 the helper returned on "out file exists + a fixed 0.3 s"; a dropped session writes no row, and the count line is printed by the flush, so a loaded machine outran the 0.3 s (stderr was '').
Fix, test file only: stderr is drained by a thread from the spawn, and the test waits for the count line itself (30 s deadline, the expect_rows branch's bound) before SIGTERM; absence still fails by the same assertRegex, now with "within 30 s of the flush" in its message. No receiver change, no retry.
Proof: (1) mutation, `if state.foreign_dropped_datapoints:` made `if False:` in otel_receiver.py: the test is red after 38.6 s (the 30 s wait), "Regex didn't match … not found in ''"; receiver restored, tree clean. (2) The file alone with run_tests.py -p: 18 of 18 pass (74 s). (3) The one test three times while tests/ci's vitest suite ran beside it: 10.9 s, 9.6 s, 8.8 s, all pass.

## Gate 26: F10 matched its own script (CI run 47193564807), tests/ci/image-f10.test.ts (6 tests)

The F10 container script is cut out of infra/ci/image.sh and run with /app mapped to a temp tree (no Docker). On image.sh as it stands (the header name contiguous on line 125): 3 red, 3 pass. Red, for the reason CI hit: image.sh holds the contiguous header name; a fake tree WITH infra/ci/image.sh is flagged ("the e2e client-address header is named in"); the same, beside a planted leak, names image.sh as well as the leak. Pass: the F10 block is found and greps /app with no path exclusion; a fake tree with nothing of the seam passes (the control that the fake tree and the script's own controls are sound); a file holding the full header name is still found under /app/apps/web/build/server, /app/apps/web/build/client, /app/lib and /app/infra/ci (the positive case, seceng's condition).
Mutations, working tree only, restored (`git status` shows only the new file): a correct split (`x-e2e-client-""address` in the grep): 6 of 6 pass. A mis-split (`x-e2e-client-""adress`): the 2 positive cases go red, so a bad split cannot blind the search unseen.
e2e-address.test.ts: the check that image.sh holds the header name now asks for the `hdr="$(grep -rIl -e <name> /app` search line (the name is split); the proof that it finds the name is image-f10's positive case. 27 pass, plus the 3 red above.

## Gate 27: the receiver race, CI run 47196043311 (399dcb42): scripts/cairn/tests/test_otel_receiver_session_vanish.py (7 tests)

ClosingOpenEnoentIsNotFatalTests failed with `watchdog: fatal FileNotFoundError .../.sessions/s1`, raised at `entry.read_text` in otel_receiver.live_session_ids after `iterdir`. d7fc9c33 touched only ForeignSessionFilterTests' flush helper and one test, no receiver code, so it cannot have caused it.
Deterministic, no timing: Path.read_text (or Path.iterdir) is patched to raise FileNotFoundError for one named entry. On the receiver as it stands: 4 red (a vanished entry is skipped and the others returned; every entry vanishing gives {}; the directory vanishing between is_dir and iterdir gives {}; reap_dead_sessions still reaps the others when one vanishes), all by the FileNotFoundError of the CI trace. 3 pass: the control with no vanish; a PermissionError still raises (so the fix cannot be a blanket except); a session ending between its liveness probe and its removal (deregister_session already tolerates it).
With a candidate fix in the working tree only (try/except FileNotFoundError around iterdir and read_text, reverted after): 7 of 7 pass. The watchdog tick is a closure inside serve; its calls reach the race only through live_session_ids and reap_dead_sessions, so those are pinned and ClosingOpenEnoentIsNotFatalTests remains the whole-daemon pin.

## Gate 28: P11, the secret scan runs locally (ruling at 2e5d4b26): tests/ci/pre-pr-gitleaks.test.ts (16) and P7 in pre-pr.test.ts

On pre-pr.mjs as it stands (the step is in SKIP): 14 of the 16 new tests red, 2 pass (the recorder control, which runs the stand-in directly, and one that holds vacuously today: nothing is downloaded); P7 red (the row is `skip`). Every red is because the step is skipped: no row `run`, no stand-in call, no exit 2 for a bad V=/invocation, no failure for a missing or wrong binary, no arguments recorded.
The harness: a throwaway repository (commit 1 = origin/main, commit 2 = HEAD) holding the real gitleaks step of ci.yml plus a step after it; a stand-in `gitleaks` on PATH that answers `version` and records its arguments, `pwd -P` and any GITLEAKS_* variable; fake `curl`/`wget` that record a call; PATH holds only those, node, git and /usr/bin:/bin (no real gitleaks). Cases: the plan row is `run` with `--redact`; the pin comes from the step's V= line (V=9.9.9 is printed); no V= or two V= lines, no `--redact`, a changed `--log-opts`, an added flag, a dropped `--no-banner` each exit 2 naming the step; no binary, 0.0.1, one patch lower, one higher, `<pin>0`, `<pin>-rc1`, `vv<pin>` fail by name without scanning, and `v<pin>`, `<pin>` and `<pin>\n` run; the stand-in gets exactly `git --redact --no-banner --log-opts <merge-base>..HEAD .` with its working directory ending in `/checkout` and not the repository; no report/config/baseline flag and the repository left clean; a stand-in exiting 1 fails that step only (the next step and the other jobs run); curl and wget are never called; a GITLEAKS_CONFIG, _ENABLE_RULES and _LOG_LEVEL in pre-pr's environment never reach the stand-in (with a control that the recorder does see one given to it directly); the "left to CI" line does not name gitleaks.
The real-binary positive case (the installed gitleaks 8.30.1, a dummy key generated inside a scratch repository under temp/, never in a branch commit and not quoted here) is run after devops-143's build.

## Gate 29: P11 on devops-143's build (a7c02d79), and the real-binary case

Stand-in tests on a7c02d79: tests/ci/pre-pr-gitleaks.test.ts and pre-pr.test.ts, 35 of 35 pass (16 + 19).
Real binary: the installed gitleaks 8.30.1 (/opt/homebrew/bin), pre-pr run on a throwaway repository under temp/real-gl/ (commit 1 = origin/main, commit 2 = HEAD, the real gitleaks step of ci.yml plus a step after it). The dummy key is generated at run time by temp/real-gl/run.mjs (a cloud-access-key-shaped random string in a config file of commit 2), never printed and never in a branch commit; this record does not hold it.
- With the key in commit 2: pre-pr exits 1, the line `FAILED guard: gitleaks over the PR range (C-82)`, a finding is reported, the key does not appear anywhere in pre-pr's output (redacted), and the step after the scan still runs.
- The same repository with a harmless line instead: exit 0, `ok guard: gitleaks over the PR range (C-82)`, no finding.

Not red-checked here: the behavioural cases that need the builder's script (each shows red now only through "does not exist"). The builder's build-green run shows them green; the mutation each title names (`[red if: ...]`) is the plant to show red afterwards.
