# POLY-129 Part 1: Validate verdict (qa-129)

**PASS.** The eight Part 1 criteria are met and ticked in `process/cairn/issues/POLY-129.md`, each with its tests (33 citations,
checked by name against the final runs). The two invitation criteria stay unticked: they are POLY-174's. Product code judged at
`acca7c81`. The commits after it change only tests and this record. All runs are local (Docker on the Mac); CI has not run.

## Runs

| Stage | At | Result |
|---|---|---|
| L1 with the fix removed, then restored | b1c38acc | 10 ran, 9 red; restored, 10/10 |
| All of `tests/db` | b1c38acc | 73 files: 2138 pass, 0 fail, 1 skip (a measurement, `POLY_MEASURE_S6=1`); 336 s, wall 5m38 |
| `tests/db/web-server*.test.ts` again (232d48e2 changed web source) | acca7c81 | 3 files: 46 pass, 1 skip (the same); 101 s |
| Full e2e, rate-limit project included | acca7c81 + 5e459776 | 170/170; 8.6 min |
| Web unit | acca7c81 | 39 files, 479/479 |
| `tests/ci` | acca7c81 | 29 files, 925/925 |
| Other packages' unit tests (turbo) | acca7c81 | 18/18 tasks |
| `pnpm lint`, `pnpm typecheck` | acca7c81 | clean; 20/20 tasks |
| Generated-output freshness (CI's command), `cairn check` | acca7c81 | both pairs fresh; ok |

New db files: `entities-api.test.ts` 110/110 (5.3 s), `entity-members.test.ts` 25/25 (5.9 s) in the b1c38acc battery.

**Reds found during the gate, all resolved.** One product fault: another owner's row actions rendered `aria-disabled="false"`
(fixed 5748a187). Test faults: three older pins that expected the earlier behaviour (poly_app's EXECUTE set; the route crawl and
the held-viewer walk expecting a 303 on `/api/v1`), updated to the ruling; my founder case's positive case; and one apostrophe in
the Confirm it's you subtitle (5e459776: the wording file has the curly form, the screens and the dialog the straight one).

**CI's first full run** failed one test the gate above did not run, `tests/layers/relative-structure.test.ts` (the cross-spawn
version override against "overrides are all '-'"). It is changed as the architect ruled at e935733f. At that commit plus the test:
`layers/check.mjs` clean, `tests/layers` 571/571, and the lint job's other steps pass (see the pushed commit). The gate above
omitted `tests/layers`.

## Faults re-run on the final text (the rest are in `red-run.md` §2)

| Condition | Fault | Ran / red |
|---|---|---|
| S5 | 0029 as written with regex escapes: strip `[[:cntrl:]]` only | 25 / 11 |
| S14 | hooks: a DELETE skips the content-type check | 18 / 7 (S14's case and the six non-JSON types) |
| S1 | `lowerMemberBody` admits `owner` | 7 / 1 ("role owner") |

S12 is a pin and has no planted fault, as seceng asked for none.

## What the tests do not show

- **Creating from the screen** is exercised for Business, Person and Trust. Household and Holding are created through the API
  (all eight type and classification pairs); the screen's five cards are asserted, but those two are not clicked through.
- **409 `last_owner`** cannot be reached through the routes (the caller is an owner and never the target). Its mapping is a unit
  case in `packages/tenancy/src/entities.test.ts`. **409 `founder`** is reached only from a state built as superuser.
- **The name-taken race** has no test; the ruling accepts it (R2).
- **The 299 s step-up case** has a one-second margin to the edge. It passed in every run here; on a stalled runner it would fail
  closed. If it ever flakes, widen the passing side (not the 301 s refusal).
- **The database does not refuse a direct raise** (S1 is the API's alone): carried to POLY-174 as a criterion (S2, its line 28).
- **R6's "snapshot line" in `helpers/grants.ts`** was not needed: the new function is granted to none of the snapshotted roles, and
  the snapshot tests pass unchanged. The pins that did change are pgTAP 11, `second-step-gates` N1 and the gate check's new row.
- **The db runner's `oxc: { tsconfig: false }`** (`red-run.md` §4): in the full battery no existing file changed result because of
  it; the three reds of the first full run were the pins above.

## Notes for the architect's review

- **Dead exclusion:** `apps/web/src/hooks.server.ts:98-99` excludes `__data.json` paths from the API rule
  (`!pathname.endsWith(DATA)`). On the built server Kit has already removed the suffix from `event.url.pathname`, so
  `/api/v1/…/__data.json` signed out answers the API's 401 JSON, not a redirect (pinned by `web-server.test.ts`). It is safe (no
  data); the condition and its comment do not describe what runs.
- At 390 px the top bar truncates the switcher's label ("Mona Owner (Perso…") beside the breadcrumb.
