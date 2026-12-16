# POLY-209 verdict (architect, the one reviewer)

Read at **2b9de608**: the whole diff against `origin/main`, code and migration, against `ruling.md` revision 2 with Addenda 1-8.

## Must-fix

None.

## Should-fix (none blocks the merge)

- None in the code. ARCH's ledger row now lists `copyPreview()` (this commit).

## Axes

| Axis | Result | Evidence |
|---|---|---|
| §1.1-§1.3 tags, templates, type map, 125 rows, label rows | holds; a postcondition counts the 125 rows | `0060_chart_templates.sql` (1) |
| §1.4 column: FK, `chart_template_not_base`, INSERT-only grant | holds | 0060 head, (2) |
| Addendum 4 backfill: precondition A4-1 (catalog FORCE flags, 2 types, live join), row-count postcondition, named `SET CONSTRAINTS` IMMEDIATE then DEFERRED, then FORCE | holds, in the ruled order | 0060 (1b) |
| §1.5 template reads: SELECT plus `FOR SELECT … USING (true)`, W1 text in place | holds; the permission matrix records the allow | 0060 (3); `packages/tenancy/permission-matrix.json` |
| §1.6 apply: 2-argument form dropped first; label rows left out of the walk (T1 hazard); names from `p_names`; REVOKE PUBLIC; no poly_owner grant (W4) | holds | 0060 (4) |
| §1.7 `seed_chart`: chosen, else type map, else bare; base named by it | holds | 0060 (4) |
| Addendum 3 standing lists | holds | `definers.json`, `gate-check.sql` |
| §2 `createAccountAt`: number on the copy's path only; P7 forms checked as `bad_number`; not exported (named exports in `index.ts`) | holds | `chart.ts` `numberFits`/`addAccount`; `index.ts` |
| §2 copy order: match on (number, parent number, tag, contra) under a system or matched parent; remove deepest first; rename or create in depth order; never writes `contra` | holds | `chart-copy.ts` `copyChart` |
| Addendum 6 `asRow`: only LedgerInputError, LedgerRefused, 23514/23505/42501 | holds | `chart-copy.ts` `asRow`, `refusalState` |
| Addendum 7 201 bodies; Addendum 5 log `count` | holds | `routes/api/v1/entities/+server.ts` |
| Addendum 8 recursive `copyable`: one SQL fragment `COPYABLE` read by `copyChart`, `copySources` and `copyPreview` | holds; the three cannot drift | `chart-copy.ts` |
| W5/W6 after 10d0e32f | unchanged: the commit edits only the `copyable` term inside the same poly_app reads under RLS; no definer, no new read path, no new log field. **seceng need not read again.** | `git show 10d0e32f` |
| W7 | holds: no path inserts as poly_journal into a committed entity | 0060; `chart-copy.ts` |
| §4 cap 500 | ruled; the timing gate (≤ 2 s locally) is read from qa's battery, still running at this sha | `chart-types.ts` `COPY_ROW_CAP`; `tests/db/chart-copy-cap.test.ts` |
| Size and modules | `chart-copy.ts` 226 lines: one concern, with its own db tests (`chart-copy*.test.ts`, `chart-preview-routes`). `picker.ts` 69 and `tree.ts` 50: pure modules with unit tests (`picker.test.ts`, `tree.test.ts`). `CategoryPicker.svelte` 238 and `TemplateField.svelte` 164 stay readable. `chart.ts` grows to 478; no split needed. | `wc -l` at 2b9de608 |
| ARCH | 1.63.0 matches the build | `docs/ARCH/index.html` |

## Extension to 822ab515 (apps/web/src and packages only)

**Holds. No must-fix.** Read: `git diff 2b9de608 822ab515 -- apps/web/src packages`. packages is unchanged.

- `fit-in-box.ts` (52 lines): `fitIn` is pure and tested in `fit-in-box.test.ts`; the action reuses `side` from `shell/place` and removes its resize listener on destroy. It is a standalone module.
- The `flip` prop is gone: no `.svelte` caller under `apps/web/src` still passes it. `place` is still used by `QuickCategory.svelte`.
- TemplateField: the list opens in flow (`relative`), so the dialog-box measurement is gone. The open uses `focus({ preventScroll })` plus `scrollIntoView`.
- Text and path: the search text names number; `flatPath` drops a group root's own path; `NothingFor` uses the shared `isMatch` (`accounts/view.ts`) and `PICKER_COPY.none`. This is display only, with no server or contract change.

## Validate (qa-engineer)

Measured tip: **822ab515** (holds the UI settled at d63f6223 and every test fix). Logs are in qa-209's worktree `temp/` (not tracked).

| Suite | Sha | Result | Log / run |
|---|---|---|---|
| tests/db, full battery | 55a02cda (CI run 49716897884, all shards) | green except one red: `ungroup-routes.test.ts:103`, POLY-222's concurrent-ungroup race (422 for 409), filed on POLY-189, not this loop's | CI 49716897884 |
| tests/db, full battery, local | 2b9de608 | 5164 passed, 44 failed (14 no web build, 24 test-side, 6 allowlists), all closed below | `20261216T035354Z-qa-209-db-battery.log` |
| tests/db, the 44 reds' 18 files plus chart-copy, local | 3852a559 | 396 of 397; the one (pgtap 02 count 13 → 16) fixed at 55a02cda | `20261216T041420Z-qa-209-db-rerun.log` |
| pgtap + sign-in-controls-pins, local | 55a02cda | 103 of 103 | `20261216T041634Z-qa-209-pgtap.log` |
| chart-templates-backfill (A4-T1..T5), copy, routes, cap | 88b1b040 / e4210369 | green but W6, closed by 62e41767 (Addendum 7) and confirmed on CI | `20261216T034426Z…`, `20261216T034513Z…` |
| 500-row copy timing (ruling §4, gate 2 s) | e4210369 | 1466, 1158, 1232 ms: middle 1232 ms | `20261216T034513Z-qa-209-db-run.log` |
| e2e, whole suite, local | 9c89485a | 553 passed, 2 failed (test-side), 3 did not run (serial followers) | `20261216T043457Z-qa-209-e2e-full.log` |
| e2e, contra.spec + linked-entries.spec, local | 822ab515 | 63 of 63 (the two reds and the three followers) | `20261216T044259Z-qa-209-e2e-contra-linked.log` |

Not run locally: the backup suites (`tests/infra/backup`, drill-sc7 included) are CI-only on this machine; they were green on CI 49716897884. drill-sc7 holds with 0060 by reading (TO_58, MIGRATIONS and TRIGGER_COUNT read from the tree).

Criteria: all four ticked in POLY-209.md with their proving tests; criterion 3 against the copy at setup, the editor deferred to POLY-233.

Verdict: **validate green at 822ab515.**
