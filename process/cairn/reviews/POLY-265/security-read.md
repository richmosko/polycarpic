# POLY-265d security read — build 8c48a00b4

Scope: the two points the lead named (privacy pin; walk-app option). Range read: `a2ac773d8..8c48a00b4`. Verdict: **pass on both points' exposure question, with three findings to fix** (F1–F3 on point 1, F4 on point 2). None needs an accepted risk.

## Point 1 — the privacy pin (`loop_key`, `loops`)

Original rule: PT-78 ruling §6 and its addendum (pre-repo; recorded in `scripts/cairn/tests/test_otel_receiver.py` docstring and `PrivacyAllowListTests`). Reason: the OTLP datapoints carry identity (`user.email`, `user.id`, account and org ids, `session.id`, `terminal.type`); `token-usage.jsonl` is committed to the `metrics` branch on GitHub, so a line carries exactly twelve ruled keys and nothing from the identity set.

What the build writes, traced in `otel_receiver.flush` → `cairnlib/loopkey.attribute_session`:
- `loop_key`: always one of four literals (`agent-suffix`, `fallback`, `lead-single`, `lead-shared`), set in code; no input reaches its value.
- `loops`: `len(open_loop_ids)`, an int.
- `issue` (an existing key whose value source changed): `agent-suffix` → `f"{prefix}-{int(digits)}"` and only if that string is in the open-loop set, so ASCII id shape by construction; `lead-shared` → literal; `fallback` → today's flush issue; **`lead-single` → `open_ids[0]` verbatim** (F1).
- `agentName` itself is never written; only the digits survive, through `int()`. No content, path, prompt fragment or user detail can reach a line through the new fields. (The `role` field already passes a non-roster `agentName` verbatim via `_normalize_role`; that is unchanged by this build.)
- Allow-list test: `assertIn(tuple(keys), (12, 12+loop_key, 12+loop_key+loops))` is an exact-tuple match, so any thirteenth unknown key, a reordering, or `loops` without `loop_key` still fails. Held.

**F1 (low) — `lead-single` writes an unvalidated tracker string as `issue`.** `scripts/cairn/cairnlib/loopkey.py:61` appends `str(fm.get("id") or path.stem)` with no shape check; `attribute_session` line 79 returns it as the row's `issue`. The source is the main checkout's `process/cairn/issues/*.md` frontmatter, including uncommitted working-tree edits, so a malformed `id:` (or a stray file's stem) is pushed to GitHub as-is. Fix form: give `open_loop_ids` the prefix and keep only ids matching `^<re.escape(prefix)>-[0-9]+$` (ASCII, `re.fullmatch`); test: plant an in-progress parent issue whose `id:` is free text and a second whose stem is not an id; both absent from `open_loop_ids`.

**F2 (low, availability) — unbounded `\d+` crashes the flush.** `loopkey.py:30` `_SUFFIX_RE = r"^(.+)-(\d+)$"`, then `int(m.group(2))` at line 41. Measured: an `agentName` of a roster stem plus 5,000 digits raises `ValueError` (Python 3.15 int-string limit); `flush`'s callers catch only `ReceiverError`/`BackfillError` (`otel_receiver.py` ~2042, ~1972, ~2677), so the serve loop stops and metrics go unrecorded until restart. Also `\d` takes non-ASCII digits (`qa-engineer-٢٣١` → `POLY-231`). Fix form: `r"^(.+)-([0-9]{1,9})$"`; test both inputs return `None`.

**F3 (low, test) — the pin checks key shape, not the new values.** `scripts/cairn/tests/test_otel_receiver.py:243-253`. Via `--ingest` the throwaway repo has no open issues, so only `loop_key: "fallback"` rows are produced and the `loops` shape is never exercised there. Fix form: in `PrivacyAllowListTests` assert each line's `loop_key` ∈ `cairnlib.loopkey.LOOP_KEYS`, `loops` (when present) is an `int`, and `issue` matches `^<prefix>-[0-9]+$` or is one of `lead-shared`/`main`/a `milestone:` value as today; add one ingest case whose repo root holds two open parent issues so a `lead-shared` line goes through the same key-order assertion.

SECURITY does not state the receiver's record fields (no section names `token-usage.jsonl` or the otel line keys), so no SECURITY edit is needed for `loop_key`/`loops`.

## Point 2 — `--print-mfa-secret` in `apps/web/tests/e2e/serve.ts`

- Reachable only as `process.argv` of `serve.ts` (line 135); no `process.env` read. Node has no environment variable that appends script arguments (`NODE_OPTIONS` sets node flags, and node refuses this one as a node flag).
- Whole-tree `git grep -- --print-mfa-secret` at 8c48a00b4: two files only, `serve.ts` and `tests/layers/poly-265-walk-flag.test.ts`. Not in `.github/`, `infra/` (compose, deploy, ops), `scripts/`, `Dockerfile`, `.claude/`, or any `package.json`. The only harness route, `apps/web/playwright.config.ts:21` (`node tests/e2e/serve.ts`), passes none; `playwright test` CLI arguments go to Playwright, not to the webServer command.
- Not in the runtime image: `.dockerignore` excludes `apps/web/tests`; `infra/ci/image.sh:124` fails the built image if `/app/apps/web/tests` exists; `tests/ci/e2e-address.test.ts:196` pins both.
- The secret is a fixture: `enrolTotp('tess@e2e.test')` enrols against the throwaway Postgres container `serve.ts` starts and stops itself; the same value is already written to `.auth/tess.json` (mode 0600) for the specs. Never a real user's.

**F4 (low, test) — the layer test misses routes.** `tests/layers/poly-265-walk-flag.test.ts:20` scans only `playwright.config.ts`, `.github/workflows/*`, `apps/web/package.json` and the root `package.json`. It would not go red for the flag added to: `infra/**` (compose files, deploy and ops scripts), `scripts/**` (e.g. pre-PR runners), `packages/*/package.json`, `turbo.json`, `Dockerfile`, `.claude/**` (skills, hooks), `.github/actions/**`. Fix form: scan `git ls-files` (or a recursive walk excluding `node_modules`) for the literal and allow exactly the two files above; keep the `process.env` check on line 17 but locate the line by the flag literal rather than the first `if (process.argv` line, so an earlier unrelated `if (process.argv` cannot satisfy it.

## Owners

F1, F2: implementation-lead-265. F3, F4: qa-engineer-265. Re-read the fix sha before close.

## Re-read at ca62c3e42 (F1, F2)

- **F1 fixed in code.** Branch path: ids are built as `f"{prefix}-{int(digits)}"` from `feature/<prefix>-[0-9]{1,9}` refs, so ASCII id shape by construction; refs come from `for-each-ref` (start with `refs/`, no option injection into `git show`). Working-tree fallback: `re.fullmatch(r"[A-Za-z]+-[0-9]{1,9}", id)`, and a missing `id:` no longer falls back to the file stem. Probe: a planted in-progress file with a free-text `id:` and one with no `id:` are both dropped; a well-formed one is kept.
- **F2 fixed in code.** `_SUFFIX_RE` is `[0-9]{1,9}`. Probe: 5,000 digits and Arabic-Indic digits both return `None`; `qa-engineer-231` still gives `POLY-231`.
- **Open: no regression test pins either fix.** `test_loopkey.py` at ca62c3e42 has no case for the planted ids or the long and non-ASCII suffixes. Fix form: add both cases (the inputs from the probes above) to `test_loopkey.py`; a revert of either regex must go red. Owner: implementation-lead-265.

## Re-read at f4612cf59 (F1, F2 tests)

**F1, F2 closed.** `test_loopkey.py::IdAndSuffixShapeTests` (5 tests) is green at f4612cf59. Plant run on copies of `scripts/` against that green control: suffix pattern set back to `\d+` → the 5,000-digit test errors (`ValueError`) and the Arabic-Indic test fails; id-shape `fullmatch` removed → the free-text-id and no-id tests fail. Each plant turns red only the tests for its own fault. F3, F4 are still open with qa-engineer-265.

## Re-read at 434c364da (F3, F4)

**F3 closed.** `PrivacyAllowListTests` now checks the values on every line: `loop_key` is one of `LOOP_KEYS`, `loops` is an `int` and appears only with `lead-shared`, and `issue` is an id, `lead-shared`, `main` or a `milestone:` bucket. A two-loop ingest on two branches gives `lead-shared` lines with `loops == 2` through the same key-order check.

**F4: the scan is right, one correction to its exception.** `git ls-files` scan allowing `serve.ts` and the test itself; a planted carrier in each route I named is found. Correction: "files under `process/cairn/**` and `docs/**` never run" is not true of every file there. Both folders hold tracked runnable code: `process/cairn/reviews/*/{measure,plants,diag}/*.sh|.ts|.py|.mjs` (run by hand during loops) and `docs/DESIGN/styled-screens/js/*.js`. None reaches CI or deploy, and no tracked file but the two allowed ones and this review quotes the flag (`git grep -l` at adc1d2a9b), so nothing is exposed today. Fix form (`tests/layers/poly-265-walk-flag.test.ts`, `PROSE`): exempt by extension within those folders, e.g. `/^(process\/cairn|docs)\/.*\.(md|html|pdf)$/`, so a script under them is still scanned; add `process/cairn/reviews/X/run.sh` to the plant test's expected carriers. F4 closes on that change. Owner: qa-engineer-265.

## Re-read at 2cef33176 (F4)

**F4 closed.** `PROSE` is `/^(process\/cairn|docs)\/.*\.(md|html|pdf)$/`, so scripts in those folders are scanned. Checked with node: `process/cairn/reviews/X/run.sh`, `docs/DESIGN/styled-screens/js/a.js` and `docs/x.md.sh` are scanned; `.md` and `.html` files there (including this review) are exempt. The plant test expects both script routes as carriers. I did not run the vitest file (this worktree has no `node_modules`); qa reports it red with the folder-wide exemption restored. `IdAndSuffixShapeTests` still holds the F1 and F2 cases after 5121e44f5 and is green.

All four findings are closed. Pass covers code at f4612cf59 and tests at 2cef33176, subject to the builder's R1 push touching neither point.
