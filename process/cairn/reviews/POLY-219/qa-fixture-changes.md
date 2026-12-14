# POLY-219: fixture changes after a red (qa)

Every fixture or assertion changed after a test first ran red, and why. Tests' expected texts are the ruling's (@ 739064d4); none was changed to match a build.

| # | File | Change | Why |
|---|---|---|---|
| 1 | `tests/db/correct-import-routes.test.ts` | dropped `plantRange` on the extra worlds (`x`) | `world` in that file is `fedWorld`, which already plants the checking range; a second range is refused (`feed ranges overlap`). My fixture error, seen on the pre-build red. |
| 2 | `tests/db/correct-import-catalog.test.ts` | "no login role is a member of poly_journal" became "the one login member is poly_migrator, INHERIT FALSE / SET TRUE / ADMIN FALSE; no login role uses its privileges without SET ROLE" | `roles.sql:78` grants every definer owner to poly_migrator for SET ROLE only (C-85). SC3's wording ("no login role is a member") is false by design; the pin now holds the property SC3 protects (no login role holds the draft grant by inheritance). |
| 3 | `tests/db/correct-import-routes.test.ts`, `apps/web/tests/e2e/correct-fixtures.ts` | the inactive bank account is planted with `ledger_account_45_lifecycle` disabled for one transaction (re-armed ALWAYS before COMMIT) | L1 (`0052:371`) refuses any custodial ledger account going inactive, for every role, so Q1's `bank_account_closed` state has no product path today; the plain UPDATE was refused on the first e2e seed. |
| 4 | `apps/web/tests/e2e/correct-fixtures.ts` | categories made through `createAccount` under `living_expense`, not looked up as 7255/7260 | the seeded chart of a new Trust has no 7255/7260 rows (0050's list is a template); the lookup failed on the first seed. |
| 5 | the files of #3, `correct-import-reads.test.ts`, `correct-imported.spec.ts`, `manual-contract.test.ts`, `correct-import.test.ts` | the Q1 case, the planted inactive bank account, the `closed` rows and `bank_account_closed` removed; ERROR_CODES pinned at 55 with `bank_account_closed` absent | ruling Addendum 2 @ 1ae0bfe1 withdrew Q1 after #3's finding. Not a change to match a build. |
