# POLY-216 inventory: hand entries on linked accounts (architect)

Read against the tree at `fc523fc6`. Line numbers are at that sha. Nothing here is a ruling. Counts are by `grep`/`git grep` over `packages apps tests infra scripts` (migrations excluded unless named); the method is given with each count so qa can re-take it.

## (a) Every writer of `journal_entry` / `journal_line`

### a.1 The one statement in production code

There is **one `INSERT INTO public.journal_entry` outside migrations and tests**: `insertEntry`, `packages/ledger/src/entry-sql.ts:78–84`. It takes `sourceRef` from its caller and writes `null` when none is given (l.81). Lines are written by `insertLines` (l.86–94) and, for a reversal, by the `INSERT … SELECT` in `writeReversal` (l.105–108). No worker, seed, script, infra file or migration writes an entry (`grep -rliE "journal_(entry|line)"` over `apps/worker infra scripts`: only the restore trigger list and gate-check, which read the catalog).

| # | Path to `insertEntry` | file:line | Marker today | Reversal? | Production caller |
|---|---|---|---|---|---|
| W1 | `postEntry` | `packages/ledger/src/index.ts:56–62` | the caller's `sourceRef`, **optional** | no | `packages/posting/src/write.ts:164` with `sourceRef: 'import'` (l.168) |
| W2 | `postEntries` | `index.ts:69–80` (calls W1) | the caller's, optional | no | **none** |
| W3 | `correctEntry`, replacement | `index.ts:87–108` (l.105) | the caller's, optional (`...replacement`) | no (`replaces_entry_id`) | **none** |
| W4 | `writeReversal` (from `correctEntry` l.102 and `correctManualEntry` `manual.ts:247`) | `entry-sql.ts:97–110` | **none, by rule** (L0 refuses a marked reversal) | **yes** | via W3 (none) and W6 |
| W5 | `postManualEntry` | `packages/ledger/src/manual.ts:140` | `'manual'` | no | `POST …/journal-entries` |
| W6 | `postOpeningBalance` | `manual.ts:156` | `'opening'` | no | same route, `kind: 'opening'` |
| W7 | `correctManualEntry`, replacement | `manual.ts` (replacement after l.247) | the original's (`'manual'` / `'opening'`) | no | `POST …/correct` |

**Count: 1 insert site; 7 paths into it; 2 of them (W2, W3) have no production caller; 1 (W4) is a reversal; of the 6 non-reversal paths, 4 always carry a marker (W1 via its only caller, W5, W6, W7) and 3 can write none (W1, W2, W3, by signature).** `reverseEntry` is named in the SC11 layer test's banned list but does not exist as an export (`grep -n reverseEntry packages/ledger/src`: no definition).

The marker values in use: `'import'` (posting), `'manual'`, `'opening'`. One test writes an arbitrary one: `tests/db/ledger-posting.test.ts:34` (`sourceRef: 'src-1'`). Nothing in the schema closes the set: `journal_entry_source_ref_check` is only `char_length <= 200` (`0033:29`).

### a.2 Writers under `tests/` and `apps/web/tests/` (what a database refusal breaks)

Method: (i) every `INSERT INTO [public.]journal_entry` statement, its column list parsed for `source_ref` and `reverses_entry_id` (script in the session scratchpad, re-run on demand); (ii) every call of the package's `postEntry`/`postEntries`/`correctEntry` or the test helper `postEntry(f, …)`.

| Kind | Sites | Files | Marked | Note |
|---|---|---|---|---|
| Raw SQL insert, no `source_ref`, not a reversal | **38** | **21** | none | includes the two shared helpers below, so the reach is wider than 21 |
| Raw SQL insert, reversal (`reverses_entry_id` set, no marker) | 10 | 7 | none | unaffected by "non-reversal" |
| Raw SQL insert carrying `source_ref` | 12 | 7 | yes | `helpers/manual.ts:210`, `manual-entry-*`, `posting-gates-db:278`, `posting-tables-db:180`, `ledger-chain-text:96/123`, `infra/backup/ledger-seed.ts:15` (optional `extra`) |
| Package/helper calls (`postEntry`, `postEntries`, `correctEntry`) | 143 lines naming them (calls and imports) | **31** | mostly none | `helpers/posting.ts:147` sets `'import'` unless `sourceRef: null`; `helpers/export.ts:114` sets `'import'`; the rest pass none |
| Union of files that write an unmarked non-reversal entry | — | **41** | — | `cat callers rawf | sort -u` |

The fan-out helpers: **`tests/db/helpers/ledger.ts:73–79`** (`postEntry(f, tx, …)`, raw SQL, no marker; used by ~20 `tests/db` files) and **`tests/db/helpers/locked.ts:160`**. The e2e fixtures **`apps/web/tests/e2e/custodial-fixtures.ts:49`** and **`export-fixtures.ts:33`** post through `L.postEntry` with no marker, onto Opening Balance Equity. Three files insert with triggers disabled under `session_replication_role = replica` (`ledger-chain-backfill.test.ts:45`, `ledger-chain-text.test.ts:47`, `posting-migration.test.ts:31`): a CHECK constraint still binds them, a trigger does not. Four unit tests (`packages/ledger/src/input.test.ts`, `entity-ids.test.ts`, `posting-text.test.ts`, and `manual.test.ts`) call the writers against a stub or a sentinel `tx` and never reach the database.

**Existing rows.** Staging: 0 journal entries (lead). Every entry committed before 0053 on any database is unmarked unless imported, and the journal is append-only and hash-chained (`source_ref` is chain field 11, `verify-v1.sql:33`), so no backfill can add a marker.

## (b) The criteria against the tree

| # | Criterion | State | Where |
|---|---|---|---|
| 1 | Hand adjustment on a linked account against a named reconciliation-adjustments account; own marker; reads as an adjustment on Posted | **open** | A linked account's ledger accounts carry `custodial_account_id`; the hand predicate excludes them (`0053:58`, L3; `manual.ts` `takes = 'custodial'`). No reconciliation account in the base template (`0050:25–43`); no third marker; `ManualRow.source` is `'entry' \| 'opening'`. A new `system_key` is refused on every line by `journal_line_12_postable` unless added to its list (`0052:307`), and `chart.ts:21` `CLOSED_KEYS` lists the closed keys. |
| 2 | One opening balance on a linked account, dated before its feed starts | **open** | O1/L4 require the non-3100 line on the hand predicate, which excludes custodial accounts (`0053:71`, `:137`). "Feed start" is stored nowhere: it can only be read as `min(raw_transaction.posted_date)` over the custodial account's provider accounts. Nothing on the import side compares a raw row's date with an opening balance. |
| 3 | Possible-duplicate warning returns for hand lines on linked accounts | **open** | Removed at `48e28fb1` (spec and `index.html`, 37 lines). The parent's rule: each custodial leg compared with imported rows For review or Posted, same custodial account, same amount and direction, date within the entity's Duplicate detection window (default ±1 day); actions Match to that transaction / Post anyway; a `possible duplicate` badge; a mirror caution on For review with **Match to that entry**. **No Duplicate detection window setting exists** (`grep -ri "duplicate"` over packages, web and migrations: only `import_batch.duplicate`, a count). Match to that entry needs the draft-link rules D10/D11 changed (POLY-211 A3). |
| 4a | Cash in Transit takes no free hand line | **met** for marked entries (L3/M1 exclude any system key but Suspense) and imports (P1). **Not** for an unmarked entry (R-46; `0052:307` admits `cash_in_transit`). |
| 4b | "Resolve transfer" clears a stuck or mispaired transfer, recording why | **open, and nothing to act on** | §(c). |
| 5 | Opening Balance Equity and the realized-gain accounts closed to hand lines | **met** for `manual` (L3) and imports (P1); 3100 is open to `opening` by design. **Not** for an unmarked entry (R-46). Closes fully with criterion 6. |
| 6 | The database refuses an unmarked non-reversal entry; every writer shown to carry a marker | **open** | §(a): 3 production paths can write none (W1–W3, two of them uncalled); 41 test files write unmarked entries. Today's control is the layer test `tests/layers/poly-211-unmarked-writers.test.ts` (web only). |
| 7 | Screens designed first | **open** | ux-216, in parallel. |

**Bond premium/discount amortisation (use case 2), the fact that decides it:** the bond itself sits on a securities nature account (1200 Fixed income, custodian sub-account), and the hand predicate excludes securities accounts because a securities line needs its lot (G7, ARCH §3.2a); amortisation changes the lot's adjusted basis, which the "Lots tie to the ledger" invariant (§3.2) holds equal to the account balance. No lot table exists (POLY-67). So an amortisation entry cannot be a hand line here without breaking that tie later.

**Use case 1, the same fact:** a holdings discrepancy on a brokerage is a hand line on its **cash** sub-account (1100-…), which this loop can open; a discrepancy in a **position** is a line on a securities sub-account, which needs a lot (POLY-67), as above.

## (c) What the transfer matcher does today with a stuck or mispaired transfer

**There is no transfer matcher.** POLY-71 (Transfer matching + Cash-in-Transit clearing) is `backlog`, milestone POLY-M3; POLY-111 (cross-entity treatment) is blocked by it; POLY-202 (the couple persona whose data exercises it) is backlog. In the tree:
- no `transfer_match` table or any matching code (`grep -rln transfer_match packages`: none; `packages/posting/src` has no pairing logic);
- **Cash in Transit never receives a line**: imports cannot name it (P1, `postableAccounts` `reads.ts:63–71`), hand entries cannot (L3), and no other writer exists. Its balance on every entity is zero;
- a transfer between two linked accounts is posted today as two ordinary imports, each leg's offset a category or Suspense, or as one grouped entry when both legs share a bank date (G3).

So no transfer is ever "stuck" or "mispaired" in the ledger's terms: the closest thing is a leg whose offset sat on Suspense, which a manager already clears with a hand entry (Suspense is on the hand predicate).

**Size of "resolve transfer" if kept in this loop:** it needs the thing it resolves first: a transfer-pair record (new table with RLS, grants, purge and export coverage), the Cash-in-Transit posting path for different-date legs (two entries, G3), the open-item read (aging, ARCH §4.3), then the resolve action (a route, a reason column or table, a posted clearing entry with its own marker, and screens). That is most of POLY-71: by my estimate **one Full loop on its own (≈2–3 days, one migration, 2–3 routes, ≥4 screens)**, roughly doubling POLY-216, and with no real data to test against until POLY-202. **Split off** costs nothing here: criterion 4a is already met for every route-reachable writer, and 4b moves to POLY-71 as an acceptance criterion.

## (d) Faults already written down that this loop meets

- **R-46 / POLY-211 Q1** is criterion 6 (this loop's to close).
- **POLY-189 U2** (replacement without reversal): closed for hand entries by R1; criterion 6 does not need it for imports.
- **POLY-189 O11** (line currency vs account currency): closed for marked entries by L2/C1; an unmarked entry is the remaining gap and goes with criterion 6.
- **POLY-218** item 2 (`transactions.html` still draws "Dismiss possible duplicate") overlaps criterion 3: whichever design ux-216 restores decides that item.
- **POLY-218** item 4 (ARCH §3.2 cross-references): this loop edits §3.2 after green and takes it.
- **POLY-217** (period close) is untouched: an opening balance dated years back moves retained earnings on read, as any back-dated entry does.
