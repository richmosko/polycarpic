# POLY-201 — architect review of 3314452b

Scope: `git diff origin/main...3314452b` (d02b693f, 3314452b; qa bfbbd054, ed0f6edc, fffd43ba). Measured in the architect worktree at 3314452b: `vitest run src` in `packages/import` (6 files, 40 tests, green); a probe over persona 1's whole history; three mutations of `generate.ts`, each reverted. No container suite was run; `tests/db/import-poll.test.ts` is CI's (run 48346567471).

**Verdict: approve.** No blocking defect. Nothing reaches a migration, policy, grant or definer function. Advisories are recorded, not worked.

| # | Axis | Result | Evidence |
|---|---|---|---|
| 1a | AC1 rows from a profile and seed; same seed and range give identical rows; milliseconds | met | `persona-1.test.ts` "same profile and range give identical rows…"; `persona-profile.test.ts` "pure", "a year for every account… 2 s". Probe: a year, all accounts, tens of ms; `balanceAt` for all four accounts (six years each) 65 ms |
| 1b | AC2 the profile carries accounts, recurring with schedule and jitter, salary cadence, spend distributions, one-offs | met | `profile.ts`; `persona-profile.test.ts` "carries accounts, recurring payees…" |
| 1c | AC3 persona 1: checking, savings, card, brokerage; salary, bills, card spend, card paid from checking | met | `persona-profile.test.ts` "has checking, savings, card and brokerage", "salary lands…", "every recurring payee…", "the card has spending… both sides" |
| 1d | AC4 a connection names its persona; the three-account `fake` still passes | met (db half is CI's) | `tests/db/import-poll.test.ts` "a connection whose provider is fake-persona-1…"; `adapter-for.test.ts`; `fake.ts`, `fake.test.ts`, `link.ts` absent from the diff |
| 1e | AC5 existing import-layer tests run against `fake` unchanged | met | no existing test file changed; only one case added in `import-poll.test.ts` |
| 2 | Determinism: a row depends only on (profile, seed, its own date) | met | No `Date.now`, `new Date()` without argument, or `Math.random` in `personas/`. Every draw hashes (seed, label, date or month). Probe: five ranges (mid-month start, the card's payment day 22 alone, a whole month at `historyFrom`, a range past `historyTo`, a leap-day span), each equal to the same days of a 2019-06..2030-06 run, 0 mismatches, all four accounts. Both sides of the card payment and of each transfer fall on the same date, so no range boundary can split them. Month jitter is keyed by month, so a mid-month range start cannot move it |
| 3 | Row contract | met | `amount` `/^-?\d+\.\d{2}$/`; sign: inflows positive, outflows negative on every kind, card owed balance negative (as `profile.ts` states). Masks `4417`, `8820`, `3096`, `7712`. Payload `{source, persona, kind, key, date}`; no digit run of 9+ in payee, memo or payload (test "decimal-string amounts…") |
| 4 | De-dup | met | Accounts with provider ids (`sav`, `brk`): id = hash(seed, ref, key, date), unique per (account, key, date); at most one row per key per day by construction. Accounts without (`chk`, `crd`): probe over ten years found 0 same-day (date, amount, payee) collisions, so no ordinal is needed and none can double. The ingest ordinal would separate a legitimate twin (adapter order is stable per day) |
| 5 | Layering | met | `personas/` imports only `../adapter.ts`, `@poly/secrets` (types) and `node:crypto`; `ingest.ts` reaches personas through `adapters.ts`. The `adapters.ts` header still holds: the new line uses `../src/personas/index.ts`, which the mail guard's pattern (`@poly/mail/fake`, `mail/src/fake`, `./fake.ts`) does not match. `fake.ts`, its test and `link.ts` untouched |
| 6 | Tests read counts from the profile; controls can fail | met, with gaps (A3, A4) | Mutation M1 (card side of the payment removed): "both sides" red. M2 (a call counter mixed into `draw`, i.e. impurity): 5 tests red, incl. "same whichever range" and "pure". M3 (payment totals the current month, not the previous): all green — see A3 |
| 7 | Reads like a household; profile enough for POLY-202/203 | yes / additive changes needed | Net pay $74k/yr, rent $1,850, card $1.4–2.6k/month, checking grows ~$8.7k in 2026, savings and brokerage fed monthly. For 202/203 see A5 |
| 8 | ARCH text | change needed (wording below) | ARCH §2.3 `ImportAdapter` item describes only the three-account `fake`; integrations table row "Fake source" says three personas exist |

## Advisories (recorded, not worked)

- **A1 Card one-offs are never paid.** `monthSpend` sums spend and negative recurring rows only; the card's one-offs (flights, laptop) stay owed for ever. Probe: card balance −$1,231 at end-2025 and −$1,335 at end-2029 instead of returning to about one month's spend. Fix: include card one-offs in `monthSpend`.
- **A2 The first payment pays phantom purchases.** `monthSpend` ignores `historyFrom`, so the 2020-01-22 payment ($2,725.01) pays December 2019 spending that has no rows; the card sits in credit through 2020–21. Fix: skip days before `historyFrom` in `monthSpend`.
- **A3 The payment's amount is untested.** "both sides" compares checking against the card, both computed from the same `owed`; M3 stayed green. Add: each payment equals minus the previous month's card outflows (excluding payments), read from the rows.
- **A4 Thresholds are typed in.** `≥ 12` salary rows, `≥ 4` per recurring payee, `≥ 11` payments are numbers, not derived from the schedule; a quarterly payee in POLY-202 would fail the `≥ 4`. The range test covers 06-10..06-20 and 06-15 only; add the day-22 payment and a month boundary (the probe's ranges).
- **A5 Profile shape for 202/203.** `salary` and `cardPayment` are single required fields: a two-income profile or a profile with no card cannot be written. `Transfer` needs both accounts in one profile, so the couple's cross-entity transfers (three connections, one per entity) need a pairing rule. Persona 3 needs holdings and trades fields. All additive (arrays or optional fields; existing persona 1 keeps its data); no rewrite.
- **A6 CHECK coverage.** `provider_connection_no_credential_check` names `fake` only, so a `fake-persona-1` connection may store a credential the adapter never opens. Already noted on POLY-194.

## ARCH wording (do not apply until the lead says so)

§2.3, `ImportAdapter` item: after "It stores no credential and never opens one." insert:

> Each persona is its own adapter in `packages/import/src/personas/`, registered by provider id `fake-persona-<n>`; a connection names its persona through `provider`. A persona adapter generates rows from a profile (accounts, a salary cadence, recurring payees with schedule and jitter, category spend, one-offs, transfers between its accounts, the card's payment) and a seed: a row depends only on the profile, the seed and its own date, never on the clock or the range requested. It stores no credential and never opens one. Persona 1 (`fake-persona-1`) is a single person with checking, savings, a card and a brokerage account that reports cash movements and a balance only.

Integrations table, row "Fake source", second cell: replace "Deterministic transactions for three personas; fake EOD walk" with:

> Deterministic transactions: the three-account `fake` stub, and seeded persona profiles (persona 1; the couple and the investor are POLY-202 and POLY-203); fake EOD walk

## Delta @ 49999644

Scope: `git diff 3314452b..49999644 -- packages/import` (44b21dc3 `monthSpend`; 49999644 tests). **Verdict: approve.**

| Item | Result | Evidence |
|---|---|---|
| A1 card one-offs paid | fixed | `monthSpend` adds the card's negative one-offs. Probe: card balance at each year end 2020–2029 is −$1,766 to −$2,543, about one month's spend, with no drift (was −$1,231 to −$1,718 and growing in debt) |
| A2 no phantom first payment | fixed | `monthSpend` skips days outside `historyFrom..historyTo`. Probe: no payment in 2020-01 (was $2,725.01) |
| Determinism after the fix | held | Probe re-run: 5 edge ranges × 4 accounts, 0 mismatches against a 2019-06..2030-06 run; 0 same-day de-dup collisions. The new test adds five boundary ranges (payment day, two month ends incl. leap, year end, `historyFrom`) |
| A3 payment amount tested | fixed | New test "each card payment equals minus the previous calendar month's card outflows…". M3 (payment totals the current month) re-run: that test red, 1 failed / 18 passed; reverted |
| A4 thresholds from the schedule | fixed | Salary and payment dates equal `scheduled(cadence, YEAR)` exactly; recurring counts are `due ± 1` from the schedule (jitter can cross the year edge). No typed count remains in those three tests |
| Suite | green | `vitest run src` in `packages/import`: 6 files, 41 passed (plus `tests/types/seam.test.ts`, the lead's 7th file) |

No new advisory. The test's `scheduled` helper re-implements the schedule rule instead of importing `lands`; that is deliberate (an independent oracle), not a defect.
