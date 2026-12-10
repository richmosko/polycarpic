# POLY-65 mutation check (security build review M3)

Each fault was planted in the build, the named test file run alone on the real database, and the fault reverted with `git checkout -- <file>`.
The tree was clean after every run. Base: origin 2cdda030 plus qa's tests.

| # | Planted fault | Test that went red | Failing assertion |
|---|---|---|---|
| 1 | `ALTER FUNCTION app.ledger_account_shape() SECURITY DEFINER` appended to 0050 | `chart-shape-catalog` "the shape trigger function is SECURITY INVOKER" | expected `[['t']]` to equal `[['f']]` |
| 2 | wrong-group tag check moved inside the `poly_app` branch (`IF v_app AND NEW.tax_tag IS NOT NULL`) | `chart-shape` "a superuser insert with a wrong-group tag is refused 23514 with the same message (every inserter)" | expected a refusal, got success |
| 3 | `ENABLE TRIGGER journal_line_12_postable` (origin mode, not ALWAYS) | `chart-postable` "journal_line_12_postable is ENABLE ALWAYS … journal_entry_30_mirror is deferred and ENABLE ALWAYS" | expected `[['A','t','t']]`, got `[['O','t','t']]` |
| 4 | reversal exemption widened to every entry (`SELECT true INTO v_rev`) | `chart-postable` S24 "a NEW entry on that account is refused 23514" and "a replacing entry with a line on that account is refused 23514"; also 10 of the P1 refusal cases | expected a refusal, but the statement and commit succeeded |
| 4b | `journal_entry_30_mirror` disabled | `chart-postable` S24 "a reversal whose lines put a different amount on the account is refused at commit 23514 'journal entry % does not mirror %'" | expected a refusal, but the statement and commit succeeded |
| 5 | ingest falls back to `payload.category` | `chart-provider-ingest` "a category present only in the payload is not stored" | expected `['CANARY_FROM_PAYLOAD']` to equal `[null]` |
| 6 | `setBankCategory` refusals answer 403 `forbidden` instead of the one 404 | `chart-routes` "a non-member, an unknown entity and a viewer's write are the one identical 404; nothing is written" and "an unknown key in the body is 400 invalid (strict); a foreign or unknown account is 404 not_found" | expected status 403 to equal 404 |
| 6b | `GET …/chart` refusal answers 403 | `chart-routes` "a non-member, an unknown and a malformed entity answer one identical 404 …" | expected status 403 to equal 404 |
| 7 | the P1 branch dropped from `check_import_entry` (`IF false THEN`) | `posting-gates-db` "an imported entry refuses a line on an account that takes no import postings": cash_in_transit, opening_balance_equity, st_gain | expected a refusal, but the statement and commit succeeded |

## Findings from running it

- **Item 1 was shadowed.** With a definer shape function, every insert fails closed ("parent is not visible"), so the whole of `chart-shape` died in its fixture setup (40 tests skipped) and the `prosecdef` pin was never reached. The pin moved to `chart-shape-catalog.test.ts`, which reads the catalog on a clone with no ledger fixture; it now fails on the fault with its own signal.
- **Item 7 had no test before M1.** The P1 branch of `check_import_entry` was reachable only through an imported entry; `posting-gates-db` now carries it with the passing twins (a category, Suspense).
- **Not shown red, open:** the S4/S36 postcondition "live entities do not hold each base account exactly once" cannot be reached by deleting a base row. The run fails first with 23514 "ledger account % parent is not visible" from the shape trigger (rollback holds). The earlier `P0001` assertion on that case was satisfied by the SQL echoed in the failed-query text, so it was vacuous. Question put to architect-65.
