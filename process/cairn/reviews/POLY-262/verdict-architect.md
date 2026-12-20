# POLY-262 verdict (architect)

Build @ 759bdcf5f against `ruling.md` K1–K16 and §5. Read from the diff 6574b338f..759bdcf5f and the tests it adds; nothing was run here. CI run 2 is the run of record.

| Rule | Result | Evidence |
|---|---|---|
| K1 indent, one place | met | `view.ts` `nameIndent(r, step)`: 0 for a root, `(depth+1)×step` otherwise; both local wrappers gone; CategoriesView, TemplatePreview and the computed Equity lines call it; `view.test.ts` |
| K2 picker step | met | `PICKER_STEP` + `pickerIndent` in `picker.ts`; markup uses `--lvl × --tree-step` (`picker.css`), no per-depth `rem` |
| K3 tree from ids | met | `pickerTree` keys by id and `parentId`; `path` feeds only `flatPath`; `readParents`/`chartParents` give the same shape; `picker-tree.test.ts` |
| K4 tree state | met | one open `Set`; `startOpenKeys` (value → ancestors, else `startGroup`); `sect`/`showBalance`/caption removed; `isShort`, `clearLabel`, `leadId`, `dimmed` kept; `picker-tree.spec.ts` |
| K5 search | met | `searchItems` flat, number order; `showsNumber` only on a number match; tree rows and closed field name-only |
| K6 accessibility | met | `combobox` + `aria-haspopup="tree"`, `role="tree"`, `treeitem` with `aria-level`, `aria-expanded` on parents, `aria-selected` on choosable rows; `treeArrow`; keys hint by `aria-describedby`; keyboard e2e |
| K7 truncation | met | `.pk-name` block box with ellipsis; `title` = full name on row, name and closed field; `category-picker.ssr.test.ts`, e2e at both widths |
| K8 debit-first, display only | met | one `debitFirst` in `register.ts`, used by EntryDetail, ManualPopover, ImportPopover; forms never call it; `ORDER BY l.entry_id, l.line_no` kept; no export file in the diff; `debit-first.static.test.ts`, `journal-form.spec.ts` |
| K9 amount columns | met | `.trail-dr`/`.trail-cr`, no sign; `legAmount` only in EntryDetail |
| K10 POLY-258 | met | `listOf` reads `systemKey`/`custodial`; lock via `lockOf`; `view.test.ts` owner/viewer rows |
| K11 reads disclose nothing new | met | same `tree(entityId)` CTE, same tx, `manager` gate on `accountParents`; `tests/db/picker-reads.test.ts` (other entity, viewer, postable id set) |
| K12 width | met | `inRow` drops `relative` (`.pk-root.pk-in-row`); only LineGrid and EntryLines pass it |
| K13 no number on a tree row | met | row text, `title`, `aria-label` and chevron label use `n.name`; count added when closed |
| K14 muted from the predicate | met | `isMutedRow` reads `inactive`, `storedKey`, `custodial`; `canRename` left only on the actions menu |
| K15 five top levels | met | `TOP_LEVELS` always kept; empty one opens to one `aria-disabled` line; unit + e2e |
| K16 placement | met, one gap | right-edge alignment `endsPastRight`, `fit-in-box-edge.test.ts`; sticky-footer limit `footTop` has no automated test, only the built-screen check (`design-check.md` D1) |
| §5 scope | met | the static test's VIEWS and FORMS lists match the table |

**Data path.** No migration, grant or policy file in the diff. `postableAccounts`' predicate moved verbatim into `POSTABLE`, shared with `pickerParents`; its row set is unchanged (the `tree` CTE only gains `name`), so `write.ts`, `bank-categories.ts` and `chart.ts` read the same set. ARCH 1.72.1 records the new fields.

**Open.** K16's footer case is proven by eye only; the lead's call whether to add an e2e assertion.
