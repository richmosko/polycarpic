# POLY-219: fixture changes after a red (qa)

Every fixture or assertion changed after a test first ran red, and why. Tests' expected texts are the ruling's (@ 739064d4); none was changed to match a build.

| # | File | Change | Why |
|---|---|---|---|
| 1 | `tests/db/correct-import-routes.test.ts` | dropped `plantRange` on the extra worlds (`x`) | `world` in that file is `fedWorld`, which already plants the checking range; a second range is refused (`feed ranges overlap`). My fixture error, seen on the pre-build red. |
| 2 | `tests/db/correct-import-catalog.test.ts` | "no login role is a member of poly_journal" became "the one login member is poly_migrator, INHERIT FALSE / SET TRUE / ADMIN FALSE; no login role uses its privileges without SET ROLE" | `roles.sql:78` grants every definer owner to poly_migrator for SET ROLE only (C-85). SC3's wording ("no login role is a member") is false by design; the pin now holds the property SC3 protects (no login role holds the draft grant by inheritance). |
