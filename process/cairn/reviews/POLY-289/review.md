# POLY-289 review

Risk script: `low` (design docs and tracker files). No reviewer; the lead read the diff against the two criteria and looked at five redrawn states in a browser. Parked for the Principal's eye all the same: both criteria are judgements of a screen.

## Criterion 1: the drawings

`chart-templates.html` (three states) and `account-move.html` (eight states) now draw the picker as `account-picker.html` and the built `CategoryPicker` do: the five top levels, one indent step a level, a chevron on every parent, names only, a count on a closed parent, a check on the chosen account; a search is one flat list with paths, a left-out place dimmed with its reason; the "Not listed" text sits behind the closed line "Why some accounts aren't listed". The closed field shows the name without its number.

Looked at in a browser at desktop width: `#move-picker`, `#move-search`, `#move-group-self`, `#picker`, `#picker-search`.

Not checked: the drawings at phone width (the browser window would not go below 500px; the styles are the ones `account-picker.html` uses); dark theme; the other six redrawn states by eye. The counts beside closed parents are the old drawing's numbers, split where the tree needs it (Assets 7 and Liabilities 2 for the old "9 accounts"): they illustrate, they were not read from a seeded book.

Found and left: five more drawings still show the old grouped picker (`contra-accounts.html`, `correct-imported.html`, `custodial-feeds.html`, `journal-entry.html`, `linked-entries.html`). The issue names two.

## Criterion 2: the phone number column

Shown on the built app at 390px, from a seeded run of the end-to-end books (a throwaway test, not committed):

- `deep-open-390.png`: Move Co, a chart with numbers three levels deep (`1000-003-001`). Every row, deep or not, puts its number on its own line with the name under it. 34 rows measured: one left edge (17px).
- `ordinary-open-390.png`: Tpl Source Trust, the Trust template with two sub-accounts (`1000-001`, `1100-001`). Every row gives the number one 88px track (5.5rem) with the name beside it. 79 rows measured: one left edge (17px), one width (88px).

On each chart the number column is one width on every row. No row was found where it differs, so no fault is shown and nothing was changed in the app. Closed as already met, with these two shots. If the fault was something else (for example that the two kinds of chart differ from each other), the shots are where to point at it.
