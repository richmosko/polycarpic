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
- A row's toggle: button aria-label "Show the legs of JE-000212" (aria-expanded), as drawn. Opened block testid `entry-detail`; while it loads testid `entry-loading`; on failure role `alert` with button "Try again".
- Journal ID: link to `/general-ledger?entity=…&focus=<entryId>#je-000212`.
- Page size: select labelled "Entries per page" (options "Show 25/50/100"; shown when there is more than one entry). Pager: `nav` aria-label "Pages", links "Previous" and "Next" (the page and size ride in the URL).

## Journal entries tab

- Table testid `journal-table`; rows testid `journal-row`, element id `je-<number as shown>` (`je-000212`).
- Controls: button named "Date range: <label>" (opens dialog "Choose a date range": preset buttons This month, Last 30 days, This quarter, Year to date, Last year, All dates; fields From and To; button Apply), select labelled "Sort entries", select labelled "Entries per page"; pager `nav` "Pages" with buttons "Previous" and "Next". Row toggle as the register.
- States: testid `journal-loading`; testid `journal-none` with button "Show all dates"; testid `journal-empty`; failure role `alert` with button "Try again".

## Legs (register, Journal entries, Transactions popover)

- Each leg testid `entry-leg`; its tax treatment testid `leg-tax` (absent when the account has none).

## Other names

- `#je-` parser: `parseJeHash(hash): string | null` in `apps/web/src/lib/gl/journal.ts` (journal number without leading zeros).
- Chart rows: the rows of testid `category-table` (no row testid: POLY-212 edits that row).
- The 404 page: heading "There’s nothing at this address", document title "Page not found" (the shell's +error.svelte).

## Balance sheet map

- testid `bs-map`. Each tile testid `gl-map-tile`. Tiles of accounts are links named "<path>: <amount>"; computed tiles are `role="img"` named "<path>: <amount>, computed: no register".
- The list of blocks too small to label: testid `map-small`. Narrow fallback (760px and below): testid `map-narrow`. Nothing to draw: testid `map-empty`.

## Transactions Posted popover

- Link "Open in General Ledger" → `/general-ledger?entity=<entityId>&focus=<entryId>#je-<number>`, for every role, on hand and imported entries. The tab reads the entry by `focus`, widens the range to its month when it falls outside, opens the row and scrolls to it.
