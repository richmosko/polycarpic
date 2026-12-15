# POLY-209 design: points to decide

Drawn in `docs/DESIGN/styled-screens/chart-templates.html` (23 states, listed in its header); text in DESIGN 5.28 and design-system-spec.md § Chart templates. The drawing follows POLY-209's comments up to c9ef2404 (the copy pick, the inventory calls, the copy's shape), inventory.md @ 45c45199 and template-rows.md @ 09d70eaf. The copy list (manager or owner) and the copy's group names (the source's) are settled there; the new tags' names and glosses, and the classification names, are in template-rows.md @ f78bc359 and are drawn. For each point, the recommendation (as drawn) comes first, then the alternative.

| # | Point | Who | Recommendation (drawn) | Alternative |
|---|---|---|---|---|
| 1 | Long lists in the picker | Principal | **One searchable picker with collapsible group headers**: search first; with nothing typed, each group is a header with a count, and the current value's group is open; typing gives one flat list with each match's path (`#picker`, `#picker-search`). | Two drop-downs: choose the group, then a category in it. This costs two picks every time and hides search. |
| 2 | Long lists on the chart | Principal | **Find, plus disclosures on every chart**: classes and groups open, accounts with accounts under them closed with a count, Expand all / Collapse all (`#chart-trust`, `#chart-search`). | Groups closed to start. The page is shortest, but every visit starts with opening a group. Or no collapsing at all, only Find. |
| 3 | Group names follow the template, not the type | Architect | **Follow the template** (lead's call 4: a template row carries the label). A Trust set up with Corporation reads Operating expenses, and the chooser's caution says so. | Follow the type. A Business on Bare groups would then read Operating expenses, but that needs a label map outside the template. |
| 4 | Field label in New entity | Principal | **Chart of accounts template** (the accounting term), with a help line. | "Starting categories": plain, but not the standard term. |
| 5 | Copy row cap | Architect (measured) | The refusal is drawn with 500 standing in (`#copy-too-many`); its wording takes the measured cap. | No alternative: a cap is ruled, and only the number is open. |

Out of this loop: saved templates, Settings › Chart templates and a template editor all go to POLY-233. Save as template is not drawn. The contra badge wording ("Contra · Cr" / "Contra · Dr") belongs to POLY-215 and is used here unchanged.
