---
name: backend
description: Use when changing server code under packages/, apps/web/src/lib/server, apps/web/src/lib/api or apps/web/src/routes/api - a ledger or posting function, a route's refusal, an API error code, or a guard on a request or a connection. Holds the list of places an API answer is pinned and the rules that recorded failures left behind.
---

# backend

Server-side rules, each with a recorded failure behind it. Nothing here is general advice. Tests are in `testing`; the review questions per surface are in `risk-review/references/`.

## A new refusal code

A code a journal route answers (one mapped in `apps/web/src/lib/server/journal.ts`) is pinned in nine places. A missed one goes red in CI far from the change, or shows the user "Something went wrong" (POLY-290 found them one at a time). Another route family has its own mapper in place of 3 and its own screen table in place of 8: find them by grepping for a code that family already answers.

1. `packages/ledger/src/errors.ts`: the `LedgerInputCode` union.
2. The function that throws it, with a message a test can assert.
3. `apps/web/src/lib/server/journal.ts`: the code's HTTP status. A code with no case returns null, the route rethrows, and the user gets a 500.
4. `apps/web/src/lib/api/schemas.ts`: `ERROR_CODES`.
5. `apps/web/src/lib/api/registry.ts`: the description of that status on each route that can answer it.
6. `apps/web/openapi/openapi.json`: regenerate with `cd apps/web && node scripts/openapi.ts`. CI compares it byte for byte.
7. `apps/web/src/lib/api/manual-contract.test.ts`: the pinned count of codes rises by the number added, with the new name asserted beside it. Say in the pull request that the expectation changed and why.
8. The screen's refusal table for that route (for a correction, `apps/web/src/lib/transactions/correct-import.ts`), with its own test.
9. ARCH's list of the route's answers, which is a full list. SECURITY names some answers of a route and is not one.

## A guard that compares a request with stored rows

- Compare every field the request can set, and the number of rows. Then test each comparison alone: a case that differs in that one field only (POLY-290: a check of the first line alone, and one with no length check, both passed every test first written).
- A check that follows another check is not made redundant by it without a constructed proof. Two equal lines with their sides swapped still balance (POLY-290, found by the reviewer).
- A refusal that writes nothing is thrown before the savepoint, and its test asserts that the journal counter (count and highest number) did not move (POLY-290).
- Refuse by default and list what is allowed. A guard written as a list of refused forms misses the form nobody listed (POLY-294, POLY-296).
- A hold or refusal placed before an older gate applies only where that gate would pass the row: call the gate's own read (for G5, `lockedLegAccounts`), never a typed list of account types (POLY-221: a no-range hold took over rows G5 refuses, and the fix took two tries).

## Gotchas

- A database route test (`tests/db/*-routes.test.ts`) calls the built web bundle. After any change under `packages/` or `apps/web/src`, run `pnpm --filter @poly/web build` before reading its result; a direct ledger call in the same file reads the source, so the two can disagree (POLY-290).
- A state the database refuses cannot be a fixture. A manager line in another currency on an imported entry is refused by `app.check_manual_line` (23514): record such a guard as unreachable in the review, with the refusal, and do not build the state with guards off (POLY-290).
- A passing case must reach the boundary it stands beside. A pass case that is refused or accepted earlier on the path proves nothing about the guard (POLY-294).
- A doc sentence that cites a control is checked against that control's own text before it is committed (POLY-294).
- `apps/web` has no `tsx`: run `apps/web/scripts/openapi.ts` with `node` (recorded on POLY-299: during POLY-290 `pnpm exec tsx` exited 1 there and wrote nothing).
- A job's every reason to run (schedule, user request, pending state, retry) meets every bound, and a run whose failure leaves no record is still counted (POLY-204: a manager can re-cause a first import by remapping; unrecorded failures needed an attempt log).
- A scanner exemption keyed on a keyword also requires the tokens that must follow it; test the keyword as a variable name (POLY-134: the migration scan exempted `EXECUTE FUNCTION`, `function` is unreserved, and `EXECUTE function;` ran a built string unseen).
- State with several writers gets one owner. When a fix from a guessed cause does not hold, log fixed fields (reason, ids, state, never input content) and capture a failing run before the next fix (POLY-196: every connection cleared the running child's record).
- `packages/ledger/src/index.test.ts` pins the exact list of `@poly/ledger` exports. Keep a new helper module-private, or add its name to the pin in the same commit, and run the package's own tests before the push (POLY-215: the first CI run was red on it; recorded on POLY-209).
- An expression interpolated into both SELECT and GROUP BY gets one bind parameter per copy, and Postgres answers 42803. Group by position (`GROUP BY 1, 3`), as `packages/ledger/src/dashboard.ts` does (POLY-284: reproduced on PostgreSQL 17 with `greatest(d, $1)` grouped by `greatest(d, $2)`).
- A script run as `node file.ts` has its types stripped, not compiled: a constructor parameter property (`constructor(readonly x: number)`) is a syntax error. Declare the field and assign it (POLY-284: Node 26.14 answered ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX).
