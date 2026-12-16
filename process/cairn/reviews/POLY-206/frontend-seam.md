# POLY-206e frontend seam (frontend-lead)

The names and roles qa-engineer's e2e tests reach the General Ledger screens by. Changes are agreed by message and land here.

## Tabs (`/general-ledger`)

- Role `tab`: "Chart of accounts", "Balance sheet map", "Journal entries". Panels `#gl-panel-list`, `#gl-panel-map`, `#gl-panel-journal`.
- Hash: none or `#chart` = Chart of accounts; `#map`; `#journal`. `#je-<digits>` (`^je-\d{1,19}$`, G8) selects Journal entries, opens that entry's legs and scrolls to it.

## Chart of accounts

- Table testid `category-table` (kept), column header "Balance". Each row's figure: testid `balance`.
- Every non-root account name is a link to `/general-ledger/accounts/<accountId>?entity=<entityId>`. Roots and computed lines have no link.
- Period line: testid `gl-asof`. Nothing posted: testid `gl-empty-note` (role `status`).
- Retained earnings and Net income: rows testid `computed-line`, badge "Computed", no number, no link, no actions.
- Contra under a parent of the other side: "Less:" before the name, the figure in parentheses "($6,000.00)".

## Account register (`/general-ledger/accounts/[accountId]?entity=…`)

- `nav` aria-label "Breadcrumb", first item a link "General Ledger".
- Header figure: testid `register-balance`.
- Table testid `register-table`; rows testid `register-row`; the year line testid `year-line`.
- A row's toggle: button aria-label "Show entry JE-000212" (aria-expanded). Opened block testid `entry-detail`; while it loads testid `entry-loading`; on failure role `alert` with button "Try again".
- Journal ID: link to `/general-ledger?entity=…#je-000212`.
- Page size: select labelled "Show" (25, 50, 100). Pager: `nav` aria-label "Pages", buttons "Previous" and "Next".

## Journal entries tab

- Table testid `journal-table`; rows testid `journal-row`, element id `je-<number as shown>` (`je-000212`).
- Controls: button "Date range" (opens a dialog with From and To date fields and Apply), select labelled "Sort", select labelled "Show"; pager as the register.
- States: testid `journal-loading`; testid `journal-none` with button "Show all dates"; testid `journal-empty`; failure role `alert` with button "Try again".

## Legs (register, Journal entries, Transactions popover)

- Each leg testid `entry-leg`; its tax treatment testid `leg-tax` (absent when the account has none).

## Balance sheet map

- testid `bs-map`. Tiles of accounts are links named "<path>: <amount>"; computed tiles are `role="img"` named "<path>: <amount>, computed: no register".
- The list of blocks too small to label: testid `map-small`. Narrow fallback (760px and below): testid `map-narrow`. Nothing to draw: testid `map-empty`.

## Transactions Posted popover

- Link "Open in General Ledger" → `/general-ledger?entity=<entityId>#je-<number>`.
