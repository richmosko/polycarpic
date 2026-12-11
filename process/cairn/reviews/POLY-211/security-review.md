# POLY-211 security build review (seceng)

Reviewed at the exact sha `a08a4dea`, against `security-conditions.md` (SC1–SC12 and §7) and the ruling with Addenda 1–3. Reading only. Tests are judged from their code; qa's planted-fault log is not used.

**Verdict: pass.** No blockers. Three follow-ups (§5).

## 1. Migration 0053 (`packages/db/migrations/0053_manual_entry.sql`) against SC1–SC5

| Condition | As built | Result |
|---|---|---|
| SC1: line guard | `app.check_manual_line()` runs from `journal_line_13_manual`, a `BEFORE INSERT` row trigger with ENABLE ALWAYS. It reads the line's entry by `(entity_id, id)` and applies L0–L4 per line, so `SET CONSTRAINTS` cannot move it. L4 counts the entry's existing lines (`v_n >= 2`) and refuses a repeated side. A missing entry returns `NEW`, and the immediate, non-deferrable FK refuses it. | met |
| SC1: entry backstop | `journal_entry_45_manual` is `DEFERRABLE INITIALLY DEFERRED`, ENABLE ALWAYS: S1, R1, L0, D1, C1, M1, O1, O2. | met |
| Trigger order | `_13` sorts between `_12_postable` and `_15_chain_guard`, and `_45` before `_50_chain`. Both are pinned (`manual-entry-guards.test.ts:269`). | met |
| SC2 (L1) | A reversal line must match its original's line on `line_no`, account, currency, `fx_rate` (`IS NOT DISTINCT FROM`) and the negated native and base amounts. It applies to every reversal; `_30_mirror` stays. | met |
| SC3 | L0 at the line and at the entry. S1 applies when either marker is a hand marker, comparing with `IS DISTINCT FROM`. | met |
| SC4.3 fail-closed shape | L3 and M1 are `NOT EXISTS` over the entity-scoped account row on the full hand predicate: custodial excluded, inactive excluded, nature not `fixed_income`/`marketable`. | met |
| D1 | `posting_date > (pg_catalog.statement_timestamp() AT TIME ZONE 'UTC')::date + 1`. | met |
| O1 / O2 | O1: exactly two lines, one on 3100, and the other on an asset or liability account on the predicate. O2: another live `opening` entry (not a reversal, not reversed) with a line on that account. | met |
| SC5 | `GRANT SELECT (currency) ON public.ledger_account TO poly_journal` only. Pinned to the ten-column set (`manual-entry-guards.test.ts:249`). | met |
| Definers | Both functions: `SECURITY DEFINER`, `SET search_path = ''`, owner `poly_journal`, EXECUTE revoked from PUBLIC and then from `poly_owner`, `CREATE ON SCHEMA app` revoked at the end. No backfill and no UPDATE. | met |
| Lists | `gate-check.sql:123` holds both definers; `restore-lib.sh` `LEDGER_TRIGGERS` holds both triggers; the matrix note names `journal_entry_45_manual`. | met |

The fallback for a ratio over 1.05 was not taken (qa measured 1.012), so `journal_line_open_entry` is unchanged.

## 2. Routes and `packages/ledger/src/manual.ts` against SC6–SC12

- **SC6:**
  - **Role before entry.** `checkCaller` runs `app.has_role` for viewer and manager under RLS. No membership or a locked seat → `LedgerRefused` (404); below manager → `LedgerForbidden` (403). Malformed entity and entry ids answer 404 at the route, before any read.
  - **The correction's original** is read under RLS, filtered by `entity_id`, after the role. A foreign or unknown id → 404.
  - **`policyRefusal` and `atSavepoint`.** Steps 3–6 run in `tx.transaction(...)`, a savepoint. A 42501 anywhere in the cause chain (`internal.ts` `refused`, keyed on the code) rolls the savepoint back; the role is then read again on the outer `tx`:
    - no visible entity → 404;
    - below manager → 403;
    - still a manager → the original error is rethrown (500).
  - **Nothing half-written, nothing leaked.** The savepoint undoes the entry, its lines and the counter step. The re-read is step 2's own read. The route holds no SQLSTATE logic (`lib/server/journal.ts`).
- **SC7:** see §3.
- **SC8:**
  - Bodies are `{code}`, plus only `line` (`inactive_account` / `not_postable`), `journalNumber` (`opening_exists`), or `by` + `at` (`already_corrected`).
  - `by` + `at` are read by `correctionOf` and `memberNames` in a second `withSession` as the caller. A read that finds nothing gives the bare code.
  - A foreign account and an unknown id both fall to `not_postable` at their line: `accountFacts` filters by `entity_id`.
  - The error schema `journalError` is strict.
- **SC9:**
  - `readCappedBody` caps both routes at 131072 bytes.
  - `checkField` counts code points of the NFC form, refuses whitespace-only and empty text, and applies `TEXT_CONTROLS` to the NFC text.
  - Log lines carry exactly `entity_id`, `entry_kind`, `line_count` / `entity_id`, `entry_kind`.
  - The rate limit `entry` is 60 per account per minute, shared by both routes and applied before the entity id.
- **SC10:**
  - `manual-reads.ts` holds no definer, and every read filters `entity_id` under RLS.
  - `posting/list.ts` gives a viewer `postedBy: {kind: 'manager'}`, trail included, and `entryAccounts: []`.
  - `focus` must be a uuid and a live hand entry of the entity.
- **SC11:** `tests/layers/poly-211-unmarked-writers.test.ts` scans every non-test file under `apps/web/src`. Its scanner is shown seeing each import shape on planted text.
- **SC12:** the step-5 refusals throw inside the savepoint after the entry row, so the number is rolled back. Pinned by `manual-entry-routes.test.ts:123, 203`.
- **Races:**
  - **Concurrent corrections:** the second blocks on the counter lock in the stamp, then hits 23505 `journal_entry_reverses_entry_id_key`. That is mapped to `already_corrected` by constraint name (`isReversedKey`).
  - **Concurrent openings:** the second blocks on the same lock, then `liveOpening` (a new READ COMMITTED snapshot) answers `opening_exists`, and O2 backs it at commit.

## 3. Pages (SC7, SC11)

- **Synchronous disable.** `EntryDialog.svelte:78–82` and `OpeningDialog.svelte:75–78` set a plain `working` flag before the first `await`. A second click or Enter returns at the guard. Enter on an input calls the same `post()`.
- **No-answer texts.** `refusals.ts:25–30` holds the three Addendum 1 texts, plus the opening correction's. Status 0 gives "No answer." with `unknown: true`, so the dialog reports back and Posted reloads. The fields stay.
- **No page imports a banned writer** (SC11 test).

## 4. Must-fail-first tests: present, and do they show the fault fired?

Each asserts SQLSTATE and exact text, and most assert where the refusal fired (`stage: 'insert' | 'commit'`).

| Item | Test | Shows the fault |
|---|---|---|
| SC1 early fire, manual | `manual-entry-guards.test.ts:121` | yes: M1 text and C1 text at `insert`, after `SET CONSTRAINTS …_45 IMMEDIATE` |
| SC1 early fire, opening | `:139` | yes: O1 text at `insert` on the third line |
| SC1 `ALL IMMEDIATE` order | `:152` | yes: a bad line gets the M1 text (23514); a good line gets `is chained` (42501) |
| SC1 savepoint | `manual-entry-disabled.test.ts:329` | yes |
| SC2 carrier | `guards:167`, and `:178` for base and fx | yes: L1 text at `insert` after `_30` fired early; each compared column counts |
| SC3 | `guards:198` (S1, three cases), `disabled:177, :314` (L0) | yes |
| SC4.1, 4.2 (F1, F2) | `disabled:109` with `_13` dropped in the transaction | yes: custodial, 3100, CIT, 4100, 4200, root, under 1300; each with the text at commit |
| SC4.3 (F3) | none possible (`poly_journal` reads every row) | the code uses `NOT EXISTS`; reviewed above |
| SC4.4 C1, 4.5 D1, 4.6 O1/O2 and its race, 4.7, 4.8 R1 | `disabled:130–254`, `guards:214` | yes |
| SC4.10 | `guards:237` (UPDATE refused), `:242` (Q1 pin) | yes |
| SC4.11 catalog and prosrc | `guards:256` | yes |
| SC6 | `routes:69` (one 404, byte-identical, four causes, both routes), `:92`, `:98`, `:371–417` (tx wrapper with control), `manual.test.ts:51–79` (policyRefusal, other SQLSTATEs not remapped) | yes |
| SC8 | `routes:179, :192, :239, :284` | yes: whole bodies |
| SC9 | `routes:140–165` (NFC U+0958, empty memo, 501, control, bidi, `sourceRef` refused as an unknown key), `:164` (413), `:350` (exact log keys; amounts, texts, account ids and name absent from the raw log) | yes |
| SC10 | `manual-entry-reads.test.ts:223, :236` | yes |
| SC12 | `routes:123, :203` | yes |

The drop-a-trigger cases run on a per-file cloned database (`cloneMigrated`), inside a superuser transaction that always rolls back. That meets §7's containment.

## 5. Findings (follow-ups, none blocking)

1. **Follow-up: SC7's double-submit e2e counts rendered rows, not the database.** `apps/web/tests/e2e/journal-entry.spec.ts:124–147` counts `JE-` buttons on the page. SC7 asked for a count by `journal_number`. A second entry would still show as a second row today, but the test leans on the Posted reload. Add a database count of the entity's entries before and after.
2. **Follow-up: the no-answer texts are asserted in e2e only for New journal entry** (`journal-entry.spec.ts:151`). Set opening balance and Correct entry share the same `refusalOf` path with their own strings (`refusals.ts:27–29`). Add a unit test over `NO_ANSWER` per mode.
3. **Follow-up: a stale comment.** `tests/db/manual-entry-guards.test.ts:23` still lists "an untagged category" among the refused accounts; SC4.2 withdrew it. `OFF` itself is correct.

SECURITY (§4.2.1 row, the hand-entry control, Q1's outcome, the §9 log list) follows from this pass, as `security-conditions.md` §6 says.

## 6. After the review

- **Follow-ups closed @ `bb294bd3`.**
  1. The double-click and double-Enter e2e cases count the entity's `journal_entry` rows by description in the database.
  2. Set opening balance and Correct entry each have a no-answer e2e test with their own text, the field kept, the button back, and no "nothing was saved".
  3. The stale comment is gone.
  - The commit also gives `_30_mirror` an input that L1 admits: a reversal missing a balanced pair, refused at COMMIT, in replica mode too. That keeps the deferred mirror check proven now that L1 runs first.
- **Gates green on `687242a7`** (qa's run; not re-run here).
- **Open question, the Principal's: Q1 (entries with no marker).** Nothing in SECURITY accepts it.
  - The rules of C-96 bind entries marked `manual` or `opening`. An unmarked, non-reversal entry is still governed only by `journal_line_12_postable`, which admits custodial accounts, 3100, Cash in Transit and the realized-gain accounts.
  - No route reaches it, and the layer test keeps the unmarked writers out of `apps/web`. It is reachable only by code calling `postEntry` without a marker, or by SQL as `poly_app` with a live session.
  - Recommendation (`security-conditions.md` §3): accept for this loop, and file the database form (refuse an unmarked non-reversal entry) on POLY-189.
  - If the Principal accepts, the lead writes the R- entry with the Principal's reason. If the Principal declines, the database form is built before merge.
