# POLY-211 build review (architect) at `a08a4dea`

Read against `ruling.md` §2–§6 and Addenda 1–3, with the SC6 seam and the texts as corrected for the redraw at `db0c8505`. Reading only; no run (qa's database gate is green at this sha: 168 files, 4246 pass; POLY-200 case (b) ratio 1.012, fallback not taken).

**Verdict: pass with one blocker (B1, test only, qa's) and three follow-ups.** The product code matches the ruling. B1 is a lost strength in two re-pinned tests; the fix is one added case, and no product file changes.

## By section

| Section | Result | Evidence at `a08a4dea` |
|---|---|---|
| §2.1 writers | match | `packages/ledger/src/manual.ts`. Order: shape (`checkEntryBody`), then role and date in one query (`checkCaller`), then in a savepoint the entry row (`insertEntry`), the account facts under the counter lock (`accountFacts`, `refuseLine`: inactive before not postable, first line wins), then the lines. Opening: the sign comes from the stored `normal_side` (Addendum 2), `opening_exists` carries `journalNumber`, and the description reads `Opening balance · {name}`. Correction: `not_correctable` comes before `already_corrected`, and 23505 on `journal_entry_reverses_entry_id_key` is rethrown as `already_corrected` (`isReversedKey`). |
| §2.1 SC6 seam | match | `policyRefusal` and `atSavepoint` (manual.ts:194–215). The test keys on 42501 through the cause chain (`internal.ts:6`), re-reads the role on the same `tx`, and rethrows when the caller is still a manager. It is not exported from `index.ts`, as the export pin says. |
| §2.1 A7 | match | `writeReversal` (`entry-sql.ts`) is shared by `correctEntry` and `correctManualEntry`: `Reversal of JE-000232`. |
| §2.2 reads | match | `manual-reads.ts`. `entryAccounts`'s `takes` order is custodial, inactive, securities, yes, kept, in number order `COLLATE "C"`, and it carries `normalSide`. `manualEntries` gives the live set, its order and `focus`, plus `normalSide` and `inactive` on every line and trail line. `correctionOf` is read in a second transaction (`lib/server/journal.ts`). `chartTree` gains `normalSide`, `canEnter` (the postable set less securities), `opening` and `canOpen` (`chart.ts`). |
| §2.3 posting | match | `list.ts`. In `manualRows`, a viewer's row and trail carry `{kind:'manager'}` and no actor id. `unionOrder` and `cutAtLimit` follow the ruled sort and cut, and `counts.posted` adds `manualEntryCount`. `entryAccounts` is `[]` for a viewer. `?entry=` is wired in `routes/transactions/+page.server.ts`. |
| §3 0053 | match, text for text | Every text is exact: S1, R1, D1, C1, M1, O1, O2 and L0–L4. The hand predicate equals P1 (0052:273–279) with no custodial exemption and with the securities clause; L3 and M1 use `NOT EXISTS`. `_13` is BEFORE INSERT and `_45` DEFERRABLE INITIALLY DEFERRED, both ENABLE ALWAYS. The grant is `SELECT (currency)` only. No statement reads or changes an existing row. |
| §4 routes | match | Both routes run body (capped at 131072 bytes, `.min(2)` lines), then `limit('entry')`, then the entity id (404), then one `withSession`. The codes map as §4 (`journal.ts`). The bodies are `{code}` plus only `line`, `journalNumber`, and `by` with `at` (SC8). The log keys are `entry_kind` and `line_count` (Addendum 3). |
| §4 texts | match | `lib/journal/refusals.ts` carries the §4 table and Addendum 1's three SC7 "No answer." texts. The build writes ’ (U+2019) where the ruling typed `'`; that is the product's copy convention (`copy-manage.ts`), and qa's pins pass on it. The bare `already_corrected` text is the designer's (`f92e5c00`). |
| §5 / §6 pages | match | Addendum 2 as corrected: `NormalBadge` is an `abbr` inside the line sentence and the opening line, the picker shows plain Dr/Cr titled "Normal balance: debit", and the popover shows "(inactive)" (`ManualPopover.svelte:32`). The empty memo is sent as `null` (`model.ts:124`). |
| Counts | match | Registry routes 36 (`registry.ts`); `ERROR_CODES` 45; `LimitedAction` 16 (`entry: 60`); `definers.json` 131; `LEDGER_TRIGGERS` +2 (`restore-lib.sh`); gate-check +2. |
| Layering | match | `@poly/ledger` imports neither posting nor web. `entry-sql.ts` keeps `index.ts` and `manual.ts` apart. Journal SQL stays in `packages/ledger`. `apps/web` reads `memberNames` from `@poly/posting`. |

## Re-pinned existing tests

Each new pin follows the ruling: the chart keys (§2.2), the `poly_journal` SELECT columns plus `currency` (§3, four files), `POSTED_KEYS` and `PAGE_KEYS` (§2.3), the openapi WANT list (36), the ledger export list, the log allowlist and shapes (Addendum 3), `DB_AREAS` and `SERIAL` (`manual-entry-disabled`), the definer table map, the locked-routes probes and the `ReviewData` fixtures. One lost strength, B1.

## Findings

**B1 (blocker, qa): `journal_entry_30_mirror` no longer has a failing input.**
- `tests/db/ledger-mirror.test.ts:47–64` and `tests/db/ledger-rules.test.ts:507–518` used to show `_30` refusing at commit.
- Each of their inputs now has a line L1 refuses at insert with the same text. That includes "one line missing" (l.50), whose line 2 amount differs.
- So a broken `_30`, or `_30` left ENABLE rather than ALWAYS (the ledger-rules mutant), passes every test. Yet `_30` is the only rule that proves every original line is present (Addendum 1, SC2: "the deferred mirror check `_30` stays").
- **Fix:**
  - Add one case to each file. The original has four lines in two balanced pairs; the reversal mirrors lines 1 and 2 exactly and omits 3 and 4. Each inserted line passes L1. Assert the mirror text at **commit**; for ledger-rules, on the replica connection.
  - Re-title the eight existing cases' "at the line insert" only where the stage is asserted (ledger-mirror's `fail(f.tenant(…))` does not assert it).

**F1 (follow-up): stale comment.** `packages/ledger/src/manual.ts:185` says "an asset is debited …; a liability the other way round". The code signs by `normal_side` (Addendum 2). The comment should say so.

**F2 (follow-up): dead file.** `apps/web/src/lib/journal/InactiveBadge.svelte` is imported nowhere since the redraw at `db0c8505`. Remove it.

**F3 (follow-up): partial mock.** `apps/web/src/routes/custodial-accounts/page.server.test.ts` now spreads the real `@poly/db` into its mock, because `@poly/ledger` once built `sql` at import. `c6f89757` removed the module-level `sql` from `manual-reads.ts`. If no other module-level `sql` remains in `@poly/ledger`, restore the full mock, so the test cannot reach a real connection.

**B1 closed @ `bb294bd3`.**
- `ledger-mirror.test.ts` and `ledger-rules.test.ts` (replica mode) each gain a reversal of a four-line original that mirrors lines 1–2 and omits the balanced pair 3–4.
- Both lines are admitted at insert: the ledger-mirror case asserts `inserted`, and the ledger-rules case makes plain `line()` calls before the commit. The mirror text is asserted at **commit**, and the count shows nothing was kept.
- qa planted `_30` broken three ways, and each was red on the named case (run at `2516bc66`).
