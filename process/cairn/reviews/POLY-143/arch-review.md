---
kind: review
issue: POLY-143
author: architect
---

# Build review: form A at 2f51db95 (POLY-143e)

Read against `ruling.md` item 2. I read the code only; nothing was run.

**Verdict: accept, once findings 1 and 2 are fixed.** Findings 3 to 6 accept the build as it stands.

## Must fix

1. **The e2e module is imported on the variable alone.** `vite.config.ts` does `await import(...)` at the top level whenever `POLY_E2E_CLIENT_ADDRESS_HEADER === '1'`, so `vite build` and `vite dev` load the module too when the variable is set.
   - Today `serve.ts` passes the variable only to the preview spawn, so the build does not load it in practice. But the ruling's rule (item 2, "The import is gated on the preview command") and test F12 require the gate in the config itself.
   - The fix: use the function form, `defineConfig(({ isPreview }) => ...)`, and import only when `isPreview` is true and the variable is exactly `1`.
   - F12 must be shown red on 2f51db95's form.
2. **S2 cannot apply its list as built.** `EXPECTED_WAITS` is keyed by test title, but `slot()` writes `slot-waits.jsonl` lines as `{path, waitedMs}`, with no title and no address. So the leg check has nothing to match the list against.
   - Each wait line must carry the test's title (`test.info().title`, or the full title path) and its address.
   - The leg step fails on any wait line whose title is not a key of `EXPECTED_WAITS`, and on a line with no title (fail closed).
   - The list entry's key must equal the real title of R3.5's test, character for character. Today the key is the shorthand `'R3.5 closing (Una)'`.
   - Red: a wait from an unlisted test fails the leg, and so does a line with no title.

## Accepted

3. **7b (the forged-address test) uses support's `test`.** Ruling F8 asked that the forged-address spec import nothing from it, and that does not hold. It is accepted, because 7b's call goes through `request.newContext` from `@playwright/test`, an API request context. Neither `context.setExtraHTTPHeaders` nor the patched `browser.newContext` reaches that context, so it sends no e2e header. It also passes `SHARED` to `slot()`. F8 is read from here on as:
   - a static pin that 7b's call is made through `request.newContext` and passes `SHARED`;
   - plus 7b's own runtime assertion that the address recorded is the loopback one. A leaked header would turn that assertion red, so the failure is loud, not silent.
4. **The fixture patches `browser.newContext`.** It sets an own property on the worker's `browser` and restores it in `finally`. Tests in one worker run one after another, so the patch cannot leak into another test. The spread order lets a spec's own `extraHTTPHeaders` win, which is deliberate.
   - No spec calls `browser.newPage` or `chromium.launch` (grep).
   - Whether every page and fetch really carries the header is proven at run time by F7 and S2, not by reading.
5. **Providers keyed on `SHARED`.** This is correct, not just stricter than the ruling. The provider stacks run their own web without the variable, so the header is not honoured there, and their calls really do share the socket address. Two consequences:
   - The header reaches those stacks' sign-in service without being stripped. That service ignores unknown headers, and F4 covers only the main preview. No action needed.
   - `handle-cookie.spec.ts` and `shell-signed-in.spec.ts` still import `test` from `@playwright/test` and call no `slot()`, so neither needs the fixture.
6. **The address range and its use, checked by reading:**
   - The range check holds under JavaScript's signed shifts: 197.x, 200.x, 127.x and 1.2.3.4 fall outside the range, leading zeros and comma lists fail the regex, and a `string[]` header value is ignored.
   - The variant uses the same `authTarget` expression as `authProxy` (F11).
   - The config names only the variable and the import path (seceng 1), and only the exact value `1` turns it on (seceng 5).
   - Minor, no change asked: `addressFor` uses `workerIndex`, which grows each time a worker restarts. A run with more than 31 restarts throws "address outside the range" and fails loudly.

---

# Build review: devops-143's batch, read at 7d4c85e3 (POLY-143d)

Scope: items 1 and 5, D1, D2 and the leg guard, read against `ruling.md`. I read the code only; nothing was run.

**Verdict: accept, once findings 7 and 8 are fixed.** Findings 9 and 10 are to be fixed in the same pass. 11 to 14 accept the build as it stands.

## Must fix

7. **The leg guard fails every leg where no e2e test is affected.** The e2e step returns early (`echo "no e2e task affected"; exit 0`) before it writes `E2E_STEP_START`. The guard runs on `success()`, finds no start, and exits 1 by design. So any run whose change keys start the e2e job but whose turbo filter leaves `@poly/web` out goes red.
   - Fix: on the early exit, the step writes `E2E_STEP_SKIPPED=1` and no clock. `leg-budget.mjs` exits 0 on exactly that marker when start and end are both absent, and fails on every other missing value.
   - Red tests in `tests/ci/leg-budget.test.ts`: the marker with no clock passes; the marker together with a clock that is over budget still fails; the marker at `true` or `0` fails.
8. **The clock starts after the browser install, but the cap covers the whole step.** `E2E_STEP_START` is written just before `turbo run e2e`. The step's 10-minute `timeout-minutes` also covers the Playwright install and the launch probe, which can take minutes (they are bounded at 180, 60, 120 and 60 s). So a leg can pass the guard and still be killed at the cap.
   - The ruling put the clock around the e2e command, and was wrong to. It now says: the start is the step's first line; the end is immediately after the e2e command.
   - Red: a `ci-e2e.test.ts` assertion that the start line is the first line of the step's `run:` body.

## To fix in the same pass

9. **`pre-pr.mjs` reuses a cached actionlint binary without checking it again.** The binary sits under `tmpdir()/polycarpic-actionlint-<v>-<platform>/`, and when it exists it runs with no sha check. On Linux `tmpdir()` is the shared `/tmp`, so another local user could plant the binary first.
   - Fix: cache only the tarball, check its sha256 against the pin on every run, and unpack into the run's own scratch directory.
   - Red test: a cached tarball whose bytes do not match the pin is refused, and its binary is never run.
10. **A missing `run=` line reads as `false`.** `pre-pr.mjs` does `cairnRun = …?.[1] ?? 'false'` after `cairn-changes.sh` exits 0. The script always writes the line, so this cannot happen today. But the fallback is the silent `run=false` that the script's own header forbids.
    - Fix: refuse, with exit 2, when the output holds no `run=true|false|ledger` line.
    - Red test: a stub detector that exits 0 and writes nothing makes `pre-pr` refuse.

## Accepted

11. **Item 1, `pre-pr.mjs`.**
    - The steps are derived from `ci.yml` for `lint`, `cairn` and `guard`, and the three classes (run, skip, refuse) are as ruled.
    - The `if:` grammar is closed: anything else is refused. A secret or `github.token` is refused by name, and a `${{ }}` in a `run:` body is refused.
    - A stale `SKIP` entry is refused. The gitleaks entry reads "CI runs it over the PR range" (P7).
    - The check runs on the committed HEAD, in a worktree under `tmpdir()`, which is removed in `finally` and on a signal.
    - Compose is checked through CI's own pin step, which runs here, with the named pin message on failure.
    - actionlint's version and sha come from one pin file, read by both CI and the check (P5).
    - Its one gap, stricter than CI and so accepted: job-level `if:`s are not evaluated, so the lint job's unconditional "Auth row" step runs here even on a diff where CI would skip the lint job.
12. **Item 5.** `gateClass` gives full on the `deploy` or `ci` keys, or on any of the ruled paths, including seceng 9's paths and `tests/workflow/`. `package.json` counts at any depth. An empty or non-NUL diff exits 1. The WORKFLOW text is the ruled text, with seceng 10's clause.
13. **D1.** `cairn-changes.sh` is the one detector for CI and the check. On a dispatch an empty `base` runs everything; a `base` is otherwise diffed. A `base` that is not 40-hex, not an ancestor of HEAD, or missing from the repository exits 1 and writes nothing (seceng 8). The anchor rule runs only on pull requests. The fixture tests cover each case.
14. **D2.** `Start clock` is the first step of every job that sets `JOB_START`.

## The lead's two points, ruled in `ruling.md` item 1

15. **The cairn suite's tier.** `pre-pr` declares `--gate finish` through a second, named `SUBSTITUTE` entry, for that one step only. That run is the lead's finish-tier full run under PT-94 C9, not an extra one, and `/finish-feature` does not repeat it on the same sha. The check never changes the environment to get around `run_tests.py`'s refusal. Teammates do not run a full `pnpm pre-pr`. Test: P8.
16. **Every step runs and all failures are reported at the end.** Accepted, and recorded in item 1. The cost is cascade noise; the gain is one pass that shows every fix needed. Test: P9.

---

# Second-round review: devops-143 at 4175e70d (POLY-143d)

I read the code only; nothing was run. **Verdict: accept.** Findings 7 to 10 are closed, P8 to P10 are built as ruled, and S2's leg check matches the ruling.

17. **Finding 7 is closed.** The early exit now writes `E2E_STEP_SKIPPED=1` before `exit 0`. `leg-budget.mjs` passes only when the marker is exactly `1` and there is no `E2E_STEP_END`; any other value of the marker excuses nothing.
    - The start clock is now written before the skip, so a skipped leg has a start and no end. The ruling said "no clock"; only the missing end matters, so this stands.
    - A marker that arrives with an end is ignored, and the elapsed time is judged as usual.
18. **Finding 8 is closed.** `E2E_STEP_START` is the step's first line, ahead of `turbo ls`, the browser install and the probe.
19. **Finding 9 is closed.**
    - Only the tarball is cached, in the user's cache directory (created 0700), not `/tmp`.
    - Its sha256 is checked against the pin on every run. A mismatch is discarded and downloaded again, through a `.part` file renamed into place only after its sha matches.
    - The binary is unpacked into the run's own scratch directory.
20. **Finding 10 is closed.** `readCairnRun` refuses output with no `run=true|false|ledger` line.
21. **P8.** The substitution is stricter than ruled. The step's command must be exactly `python3 scripts/cairn/run_tests.py`, or the step is refused. The plan prints the substituted command. Only ` --gate finish` is appended.
22. **P9.** A failed step no longer stops its group. Each step has its own log, every failure is printed with its own log tail, and a closing line lists them all.
23. **P10.** `CI` is dropped from the inherited environment and never set.
24. **S2.**
    - `slot-waits.mjs` passes when the file is absent or empty. It fails a missing, null, empty or non-string title, a title that is not an own key of the list, a jsonl line that is not JSON, and a list that is unreadable or not an object.
    - The ci.yml step runs `if: always()` and is followed by an upload of the file per leg (`if-no-files-found: ignore`). This matches the ruling.
    - One thing to watch on the first dispatch, not a finding: the `rate-limit` leg runs the same check. If any of its specs reaches `slot()` and waits, those lines carry titles that are not in the list, and the leg fails. The list, or the spec, is then the fix.
25. **The loosened `ci-e2e.test.ts` exit rule.** The allowed `exit 0` line may now carry one exact prefix, `echo "E2E_STEP_SKIPPED=1" >> "$GITHUB_ENV"; `, which is optional and anchored, before the echo. Nothing else is admitted. The rule still requires `grep -q '@poly/web'` and that the line sits before the install. Accepted.

---

# Build review: frontend-143's rebuild at 3e287faa (POLY-143e)

Read against item 2 as ruled at 46c6bc30. The `apps/` tree at 3e287faa is identical to the e25eb002 I read (`git diff e25eb002 3e287faa -- apps` is empty). I read the code only; nothing was run. **Verdict: accept.**

26. **The base config.** `apps/web/vite.config.ts` has an empty diff against `origin/main`. Nothing on the shipped path names the header, the address range, the variable or `tests/`. A `git grep` of `apps`, `infra` and `.github` at e25eb002 finds no `POLY_E2E` and no load counter. This is what F13 and the empty-diff pin require.
27. **The e2e preview config.** `tests/e2e/vite.preview.config.ts` is exactly `mergeConfig(base, { preview: { proxy: { '/api/auth': e2eAuthProxy(target) } } })`. Its `target` is read from the base config's own `/api/auth` entry, never built (seceng 4, F11). It sets no `host`, `port` or `strictPort`, and touches no other key (seceng's F11 equality).
28. **`serve.ts`.** Only the main preview runs `vite preview --config tests/e2e/vite.preview.config.ts`. It passes `--port <port> --strictPort` on the command line, as it did before this loop, and no `--host`. The build and the provider stacks use the shipped config. A3 holds by structure: no environment variable is involved.
29. **`client-address.ts`.** The load counter and the variable comments are gone, and the header comment names its one importer.
30. **`expected-waits.json`.** It holds three entries: R3.5 and the rate-limit spec's two tests, each keyed by its full title path with a reason. This matches item 2. Whether the keys equal Playwright's reported titles exactly is proven on the first dispatch run, where a mismatch fails that leg.

Proof still owed at build-green: the first `serve.ts` run through `--config` with F2 and F7 green, and F11 and F14 green.

---

# Final architecture read: 4b96a6b1..d990e4b2

I read the code only; nothing was run. **Verdict: accept.** The built S2 matches ruling S2 exactly, and every ruled item across 1 to 5, D1, D2 and D25 is built and pinned by a test. Three records are owed at the gates (item 33).

31. **S2 as built, against S2 as ruled, at 3669045c and 7307f3f5.**
    - `slot-waits.mjs` passes a line only when both hold:
      - the title is a non-empty string;
      - either the title is an own key of `byTitle`, or all three of these hold:
        - the address is exactly `shared`;
        - the path starts with a `byPrefix` entry's `pathPrefix`;
        - the title starts with `<spec> › ` for one of that entry's specs.
    - A `byPrefix` entry is refused, and with it the whole list even when there are no waits, unless all of these hold:
      - its address is exactly `shared`;
      - its `pathPrefix` is non-empty and ends in `/`;
      - its `specs` is a non-empty list of `*.spec.ts` names;
      - its `reason` is non-empty.
    - An unreadable list, a list that is not an object, and a jsonl line that is not JSON all fail. An absent or empty jsonl means zero waits.
    - `expected-waits.json` holds three `byTitle` entries (R3.5 and the rate-limit spec's two tests) and one `byPrefix` entry: `B/`, `shared`, `providers.spec.ts` and `viewer-gate.spec.ts`, with its reason.
    - 85f3c326 pins that every `B/` slot passes `SHARED`. 99817ba5 moves V3's provider slot onto the shared bucket, and 2f6100db and d990e4b2 carry the red cases.
    - Two small things, neither a finding. A list with no `byTitle` or no `byPrefix` key reads as empty, which only removes allowances, so it fails toward strictness. The comment `support.ts` carries on the check is worded loosely; the code is right.
32. **Ruled items, built and pinned. I checked each in the tree at d990e4b2.**
    - **Item 1:** P1 to P10, by their ids in `tests/ci/pre-pr*.test.ts`. D8: `image.sh` reads `AUTH_ROUTES` at check time and holds no number. The actionlint pin file is shared by CI and the check.
    - **Item 2:**
      - F1 to F4, F6 to F8, F10, F11, F13 and F14, plus S1 and S2, by id;
      - F5, F9 and F12 withdrawn, with no counter and no `POLY_E2E` left;
      - the leg guard with its skip marker and first-line clock (L1, L2).
    - **Item 4:**
      - gate-check: a pinned plant count of 284, the escape regex refusing COMMIT, END, ROLLBACK, BEGIN, ALTER SYSTEM, CONCURRENTLY and VACUUM, and G1 to G4 by id;
      - the timers file in the parallel project (T1, T2);
      - the static `process.pid` port guard in `db-harness.test.ts`, with no pid-derived port left in either file.
    - **Item 5:** `gateClass` and the WORKFLOW text.
    - **D1, D2:** the cairn detector script, and the `steps[0]` clock pin.
    - **D25:** `pnpm-workspace.yaml` has no `auditConfig`, and `audit-exemption.test.ts` asserts that no advisory is ignored.
33. **Owed at the gates, not unbuilt.**
    - Item 1: three timed `pnpm pre-pr` runs recorded in the PR.
    - Item 4b: three runs of `web-server-timers.test.ts` under the parallel project, showing it is stable.
    - Item 1/P8: the `/finish-feature` clause "skip the cairn suite when `pre-pr` was green on this sha" is a `.claude/` path outside this loop. It is the lead's to place, or to file.
34. **The shard split: confirmed not needed, with one caution.**
    - Run 4's local leg walls were 165 s, 104 s and 31 s, against the 360 s warn and 480 s fail of the 600 s cap.
    - The ruling's measure is the CI dispatch run's e2e step, browser install included, which a local wall does not show. The two shards stay unless that step passes 360 s.
    - If it ever does, the leg guard warns on its own and fails at 480 s. No further check is needed for this loop.

---

# S2 addendum as built: 09728fe4..2a38c27e

I read the code only; nothing was run. **Verdict: accept.** The built addendum matches the ruled one.

35. **(a) The positive control: `slot-waits.mjs`, bf118e64 and 2a38c27e.** The calls file is the third argument and its form is optional. Without it, the check fails closed with "no calls file given" unless the e2e step skipped itself.
    - With `E2E_STEP_SKIPPED` exactly `1`, the control is skipped. The list and any waits file are still checked; tests at lines 177 and 182 pin that.
    - Otherwise a line that does not parse fails the check, and at least one line must carry a non-empty string `path`.
    - The `ci.yml` step passes `.auth/slot-calls.jsonl`. It sets no marker of its own, so the marker can only come from the job environment, where the e2e step's early exit writes it. The test at line 219 pins that.
    - The first-line usage comment still shows two arguments; that is cosmetic.
36. **(b) The list's own keys.** A blank or whitespace `byTitle` key, or a reason that is not a non-empty string, refuses the whole list before any wait is read, and so even with no waits.
37. **Red tests, 3412dc06 and a9c7bf6f.** Every ruled red case is present:
    - the missing, empty, newline-only and `x`-only calls files fail;
    - an unparsable line beside a good one fails;
    - lines with no path fail;
    - the marker `1` passes, and eight other values fail, `true` among them;
    - a calls file with no waits file passes;
    - a blank key and an empty or null reason fail.

    The static pin matches `support.ts`'s `appendFlow('slot-calls.jsonl', { path` and the step's exact three-argument command. A self-check shows that pin rejects both the two-argument call and a renamed file.
38. **Run 5.** All three legs were green, with 76, 44 and 3 calls lines, and `slot-waits` exited 0 on each. The control is live on every leg, the rate-limit leg included, so no exemption is needed.
39. **The `/finish-feature` skip clause (item 1/P8)** is deferred to a follow-up issue, by the Principal's decision. Tests pin its text, so it is not lost; until the issue lands, `/finish-feature` still runs the cairn suite after `pre-pr`.

---

# The cairn boundary pins after D1: 274405c3

I read the code only; nothing was run. **Verdict: accept.** D1's check is a different thing from what C19 forbade, qa's new assertion is the right pin, and no assertion in 274405c3 is looser.

40. **What C19 forbade.** POLY-141's ruling, condition 19 ("One anchor implementation"), says `ci.yml` contains no `merge-base --is-ancestor`. Its purpose is that the anchor, "did only ledger files change since the last green run", has a single implementation, in `anchor.mjs` (`isAncestor`), and no second copy in shell that could drift from it.
41. **D1's check is a different thing.** `cairn-changes.sh` line 24, `git merge-base --is-ancestor "$BASE" HEAD`, checks the input: a dispatch's `base` must be a 40-hex sha and an ancestor of HEAD, or the step exits 1. It is not about the last green run. It never decides `ledger`; it only refuses. The anchor's question is still asked only through `node infra/ci/anchor.mjs` (script line 45). The ci.yml step still holds no ancestry check.
42. **qa's pin is right, and tighter than the old one.**
    - The ci.yml step must hold none, which is C19's own wording, kept.
    - The script must hold exactly one, and its arguments must be exactly `"$BASE" HEAD`.

    Any second ancestry call in the script, a copy of the anchor among them, fails the pin, and so does a change to this one's arguments. The old test could not see the script at all.
43. **The rest of 274405c3: no assertion is looser.**
    - Every pin now reads the step's text plus the script, through `changes_detector_text`. So each literal pin is satisfied only where the detector really lives, and each forbidden-pattern pin is checked in both places: a pipe into grep, `|| true`, `gh api`.
    - The count of `run=false` writes still requires exactly one. It now also counts `emit false`, and the script has exactly one of those (line 74); a second `echo "run=false"` or `emit false` would fail it.
    - The step still runs exactly that script, pinned by `tests/ci/cairn-token-step.test.ts`.
    - qa showed the new reading has teeth: dropping `.githooks/` from PATTERN turns two tests red. C19's companion literal test in `tests/ci/anchor.test.ts` already reads `cairn-changes.sh` (lines 65–75).

---

# Last read: 86f26e54..828ad705, and CI run 47193564807

I read the code only; nothing was run. **Verdict: accept.** Nothing here conflicts with a ruling.

44. **F10's split literal: 828ad705 and bc9b0975.**
    - `image.sh` now writes the header search as `x-e2e-client-""address`. It is the same string to `grep`, but no longer a contiguous match in the shipped script.
    - The search still covers all of `/app`, with no exclusion by path. That is F10 as ruled, and `image-f10.test.ts` pins it at line 55.
    - The new `image-f10.test.ts` runs the real block on fake trees:
      - a clean tree passes;
      - a tree holding the real `image.sh` passes, which is the run-47193564807 failure;
      - a file naming the header in full is still found under `/app/apps` and elsewhere, and it is named alone when it sits beside the script.
    - `e2e-address.test.ts`'s text pin on the search literal is looser: any pattern on the `hdr=` line over `/app` now satisfies it. The behavioural positive case above replaces it and is stronger, so the net pin is not looser.
    - b56c61b1 records a follow-up: `infra/ci` is in the image at all. That is outside this loop's rulings.
45. **gitleaks: d028cc27 and 2154b953.** One reviewed fingerprint, for the quoted test fixture in `inventory-qa.md`, with its reason; the row is reworded, and history is not rewritten. The `.gitleaksignore` pin follows the reviewed file. P7's skip reason is unaffected.
46. **The otel test: d7fc9c33.** The fixed 0.3 s settle becomes a wait of up to 30 s for the exact drop-count line, and that line's absence still fails. No ruling covers it, and the assertion is unchanged.
47. **CI run 47193564807 on 86f26e54, for the record.**

    | Job | This run | Before this loop |
    |---|---|---|
    | e2e chromium-1 | 261 s | 459–563 s |
    | e2e chromium-2 | 171 s | — |
    | e2e rate-limit | 138 s | — |
    | db | 401 s | 496–556 s |
    | lint | 430 s | — |
    | cairn | 213 s | — |
    | unit | 70 s | — |
    | provision | 367 s | — |

    - The leg guard and the slot-wait check passed on all three legs. Every leg is under the 360 s warn, so the shard split stays at two.
    - `guard` (a quoted fixture) and `image` (F10 matched its own script) failed. Both are fixed above, and the image fix is shown on a real image.

---

# The receiver race fix and the local secret scan, at a7c02d79

I read the code only; nothing was run. **Verdict: accept.** No findings.

48. **The receiver fix: 7f615fea, with `test_otel_receiver_session_vanish.py`.**
    - `live_session_ids` treats a session file that vanishes between the listing and the read as no longer recorded. It treats a sessions directory that vanishes between `is_dir()` and the listing as empty.
    - Only `FileNotFoundError` is swallowed, plus `NotADirectoryError` on the directory. A permission error still raises, and a test pins that.
    - A session that has just ended is in fact absent, so the answer is true, not a guess.
    - The tests cover:
      - a control with no vanish;
      - one entry vanishing;
      - all entries vanishing;
      - the directory vanishing;
      - the permission error;
      - the reap continuing past a vanished session;
      - a session ending between its probe and its removal.
    - No ruling covers the receiver. The fix matches the race in run 47196043311 and nothing wider.
49. **The local secret scan, P11: a7c02d79 against item 1's addendum.**

    | Ruled | Built |
    |---|---|
    | Pin from the step's `V=` line, never restated | `/^V=(\d+\.\d+\.\d+)$/` over the step's lines; exactly one, or refused (exit 2) |
    | CI's invocation line exact, or refuse | The literal line must occur exactly once, or refused (exit 2) |
    | A missing binary, or another version, fails by name, with no skip and no download | Both FAIL, naming the pin and what is installed; no `curl` or `wget` in the path |
    | `v` removed once, then an exact compare | `.replace(/^v/, '')` and then `!==`. Tests show a lower patch fails, a longer string that starts with the pin fails, and `vv` fails |
    | CI's exact arguments, in the clean checkout | `['git','--redact','--no-banner','--log-opts', '<merge-base>..HEAD', '.']`, run in `checkout` |
    | No report file | No report flag; a test shows the repository is untouched |
    | `GITLEAKS_*` removed | Filtered from the scan's environment, with a positive control showing the recorder sees one when it is passed directly |
    | A finding fails this step only | P9 holds; a test shows the next step and the other jobs still run |
    | "left to CI" drops gitleaks | Yes, and it says "nothing else" when the list is empty |

    - P1 and P7 now list the step as run, with `--redact`. The CI step itself is unchanged.
    - The step's own `env:` (event, PR base, dispatch base) is not passed to the scan, which is correct because the code it feeds does not run here.
    - An empty merge base fails the step, naming `git fetch origin main`.
    - `gitleaks version` runs with the unfiltered environment. Only the scan is filtered, which is what was ruled. No `GITLEAKS_*` variable changes the version output. Not a finding.
