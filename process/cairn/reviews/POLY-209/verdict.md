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
