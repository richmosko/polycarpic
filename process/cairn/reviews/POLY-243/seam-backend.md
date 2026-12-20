# POLY-243e seam: migration 0067 and the ledger readers

backend-lead, 2026-12-19. The names below are what the build uses; qa's committed test names win if they differ (tell me).

## Migration file and how a test reaches it

- File `packages/db/migrations/0067_five_top_levels.sql`, journal tag `0067_five_top_levels`, a custom migration.
- A pre-0067 database: the `tests/db/chart-migration.test.ts` pattern. `cpSync(REAL_MIGRATIONS)` to a temp dir, journal filtered to
  `tag < '0067'`, `migrateCli`, plant the world, `setJournal(full)`, run again. A planted copy is a string replace on the copied 0067 file
  before the second run.

## Plant markers in 0067 (each exact, each once)

| Marker | Around / on | Plant it serves |
|---|---|---|
| `-- @plant:postable-begin` … `-- @plant:postable-end` | the `CREATE OR REPLACE FUNCTION public.journal_line_postable` | delete between: SC13 1-3, SC13.6 (P6) |
| `-- @plant:postable-keys` | the line directly above the key array `ARRAY['income','investment_expense','deductible_expense','living_expense','legacy_expenses','expenses']` | drop `,'expenses'`: SC13.4 |
| `-- @plant:shape-begin` … `-- @plant:shape-end` | `ledger_account_shape` | delete between: SC14 shape |
| `-- @plant:moveplan-begin` … `-- @plant:moveplan-end` | `ledger_account_move_plan` | delete between: SC14 M6 |
| `-- @plant:windowB-lock` at the end of the line `ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_40_parent_lock;` (window B's close) | | `ENABLE ALWAYS` → `ENABLE`: SC5 |

## Messages

Every pre/postcondition raises `0067 <check>: <what> (<count>)`, check one of P1-P11, SC3, SC4, SC6, SC10, SC16. Match on the
`0067 <check>:` prefix. Example: `0067 P10: ledger_account trigger not ALWAYS (1)`.

## Readers (packages/ledger), for frontend and qa

No new wire fields; values change.

- `chartTree`: a new row 5000 Expenses, depth 0, `parentId` null, class `expense`, `systemKey` `expenses`, `group` null, `add` null,
  `postable` false, `canRename`/`canMove`/`canRemove` false. The three groups: depth 1, parent Expenses, `group` their own key, numbers
  5010 / 6000 / 7000. Categories: depth one more than today, `group` unchanged. Order: `number COLLATE "C"` (tree order).
- Expenses' GL balance and total: the roll-up of its children, as for every parent.
- Path reads (`accountPaths`, `postableAccounts`, `entryAccounts`, search, GL paths): the path starts at the group ("Non-deductible
  expenses › Bills & Utilities › Rent"); `groupNumber`/`groupName` are the tax group (or the non-expense root); depth 0 is the group, as
  today. Expenses appears in none of these reads.
- Move targets: Expenses is never offered, reason `kept`.
- The investment group's number is data (`5010`); key groups by system key, never by number.
