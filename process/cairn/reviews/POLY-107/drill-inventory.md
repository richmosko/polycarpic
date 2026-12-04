# POLY-107e inventory: the restore drill's ledger check (devops-engineer)

Scoping note against R15 and R15a (`security-conditions.md`), the tip's `0033`/`0034`, `infra/drill.sh`, `tests/infra/backup/`. No build.

## 1. What changes in `infra/drill.sh`

- **DR9 block (lines 176-181):** replaced by `ledger_check <instance> <container>`, run on the dump and the base scratch. Today the block sits inside `if [ -n "$SC_DUMP" ]`; the base needs its own path, so DR9 moves out of that `if`. One psql call per sub-check (L0 to L4, plus L5 on base) as `postgres`; ids to stderr, counts to stdout.
- **Ledger present?** `to_regclass` on the four tables. None of the four: `SKIP DR9`. Some but not all: L0 FAIL naming the missing ones.
- **L4 trigger list** read from `pg_trigger` (`NOT tgisinternal`, by name), expected modes in a table inside the script: `A` for the `_05_refuse`/`_90_append_only` pairs on journal_entry, journal_line, entity_journal_counter and ledger_account, the four `_91_no_truncate`, `entity_90_journal_counter`, `journal_line_10_open_entry`; "not `D`" for `journal_entry_10_stamp`, `journal_entry_20_lines`, `journal_entry_30_mirror`, `journal_line_20_balanced`. That is 14 armed plus 4 not disabled.
- **L5** on base only; `T` is `$START` or `--before`; windows 20 min back, 5 min forward, cases 1/2/2b/3 as R15a.
- **DR12:** new block after DR9 (`to_regclass('public.journal_chain')`): SKIP with the ruled text, or the FAIL tripwire. Also added to the `skip_rest` lists (line 95 and 185) and the F6 `for id in` list (line 205).
- **F8 (lines 202-211):** the `$id != DR9` exemption becomes catalog-tied: DR9's SKIP accepted only if the dump instance has none of the four tables, DR12's only if it has no `journal_chain`. If there is no dump instance, no exemption (the run already carries a FAIL).
- **Header comment (line 5-8)** and the final-line text stay.

## 2. Disagreements and gaps in the ruling (answers needed)

1. **Migration vs R15 L4:** at tip `05818514`, `0034` has ENABLE ALWAYS on the `_05`/`_90`/`_91` triggers of the four tables, `entity_90_journal_counter` and `journal_line_10_open_entry` only. The stamp, mirror and the two balance constraint triggers are origin-enabled today. The lead said they become ALWAYS in a change landing now; R15 lists them as "not disabled", which holds either way. I build L4 as "not disabled" for those four, and tighten to `A` only if seceng rules it.
2. **One line or one per instance?** R15 says "one result line, FAIL if either instance fails", but the PASS text starts with `<instance>:`. DR5/DR6 already take one per instance (F6 `need=2`). I build **two lines per instance, same id**, F6 need=2 for DR9, unless told otherwise. That also gives the failed-base case a line.
3. **Base instance missing** (`SC_BASE` empty; DR4 already FAILs): DR9 base then prints `FAIL DR9 "base: no restored instance to check"`. Dump missing: same, and DR8 already FAILs.
4. **L5 and the happy run:** the stack seeds once at global setup and the drill cases run later in the same suite. If more than 20 minutes pass between the seed and a drill run, the happy run goes red by L5 case 2. Qa's seed must be dated at backup time and the suite's drill cases must run inside the window, or the harness back-dates `T` with `--before` (which R15a allows; `--before` also changes the WAL selection, so it must be checked). I cannot build around this from drill.sh.
5. **L5 case 3 fails every empty ledger:** every existing drill case that runs on a stack with the ledger tables but no seeded entries goes `FAIL DR9`. The stack migrates all 34 files already, so this is every drill case, not only the happy run, unless the global setup seeds the ledger.
6. **L5 on a quiet day is a FAIL by ruling;** seceng has the open question to the Principal. I build as written.
7. **B3 (restore relies on replica mode?):** it does not. `restore-lib.sh` uses `pg_restore --create` (loads rows before post-data triggers); no `session_replication_role`, no UPDATE or DELETE on journal rows (to be confirmed by `grep` in the build commit).

## 2a. What L5 means for the two drills that exist

- **CI's happy run.** The drill's `T` is wall-clock `$START` unless `--before` is given. The fixtures are backed up once in `global-setup` and the drill cases run minutes later in the same suite, so wall-clock `T` gives no guarantee. Guarantee: the seed's last entry is posted in global-setup right before the backup (inside the stamped `created_at`, no back-dating), and `DRILL()` in `drill.test.ts` passes `--before <TS0 + 2 min>` (the planted objects are uploaded at TS0 + 60 s), so `T` is fixed relative to the seed and the suite's wall clock stops mattering. Cases that rename the set to a fresh `TS` (the all-faults run and `faultFixture`) cannot use that `--before`; they run with wall-clock `T`, get `FAIL DR9` from L5 case 2, and assert nothing about DR9, so they stay valid. Not yet verified: that `--before` at that value still selects the planted set and the WAL for the base recovery; I check it first in the build, and report if it does not.
- **A staging drill on an empty ledger** (no entries yet): ends **`DRILL FAILED: DR9`**, exit 1, where today it ends `DRILL INCOMPLETE: not checked: DR9`, exit 3. L5 case 3 fails on `newest entry none`, by ruling, and the DR12 SKIP does not rescue it. Same for a quiet ledger whose newest entry is older than 20 minutes before the drill start. The POLY-116 drill gate (exit 0 only) cannot pass on such a ledger even after POLY-109.

## 3. What the harness needs (qa)

- **Seed** in `tests/infra/backup/stack.ts` after the migrations (superuser): two entities (the counter-creation trigger makes their counter rows), a few `ledger_account` rows, entries with two or more lines each, one correction (reversal plus replacement), one tombstoned entity (`purged_at` set, no counter row, no journal rows). As `postgres` the stamp trigger needs the user context (`42501 no user in context`), so the seed runs through the same path `tests/db` uses, or plants with the triggers disabled and re-enabled to `ALWAYS`/origin as in `0034`. The last entry must be dated just before the backup.
- **Plants.** Every fault except the F8 mutant needs a source change before the backup (R15), but `fixtures()` is built once in `global-setup`. Two ways, qa and the lead choose:
  - (A) **per-fault backups:** one extra backup set per fault in global-setup (about 9 sets; each is a dump, base backup and WAL, so minutes each, and 10 more fixtures to hold); or
  - (B) **scratch-side plant, as the existing DR8 mutants do** (`mutantInfra` adds SQL after `restore_dump` and `restore_base`): cheap, one run each, but the plant is not in the dumped schema, and the L4 `DISABLED`/`ENABLE` cases then test the check and not the dump's content. I recommend (B) for L1 to L3, L5 and L4, and one case of (A) (the trigger left disabled in the source) to prove the dump carries the mode.
  Each plant must name the trigger it turns off (`ALTER TABLE ... DISABLE TRIGGER <name>` as superuser; replica mode no longer skips them). A plant needs the triggers back to `ENABLE ALWAYS` afterwards unless it is the fault itself.
- **`public.journal_chain` plant:** `CREATE TABLE public.journal_chain ()` in the scratch or source.
- **Mutants for F8:** the DR9 block always `res SKIP DR9`, expecting `DRILL FAILED: DR9`; an L5-removed mutant and an L5-on-dump-only mutant, each with the 21-minute back-dated case passing.
- **Cases:** R15's ten faults plus R15a's four, plus mutants: about 16 drill runs of 2 to 5 minutes each.

## 4. Existing drill tests that change

- `drill.test.ts` happy run (lines 66-95): `SKIP DR9` becomes `PASS DR9` (both instances); `DR12` is `SKIP`; the last line is `DRILL INCOMPLETE: not checked: DR12`, exit 3; the report holds DR12 (line 86 list); the header comment (lines 5-7).
- F8 test (line 207): the filter excluding DR9 from "no other failure" no longer needs it; DR9 must be PASS there.
- The DR8 mutants (178-193), F6 mutants (198-224) and the all-faults run (97) end on a stack with the ledger tables: they stay green only if the stack is seeded (item 2.5); the DR8 table-drop mutant adds a DR9 L0/L3 FAIL line that no assertion forbids.
- Other files that read DR9 (`backup.test.ts`, `restore.test.ts`): none by grep in `tests/infra/backup/*.ts` besides `drill.test.ts`; confirm in the build.

## 5. Docs

`docs/INFRA/index.html` lines 553-554 (the line shapes and "listing DR9 while the schema has no ledger") and the DR9 row of the drill table; DR12 row; the L5 restore-point placement if the Principal moves it. Held until the lead says.

## 6. Size

drill.sh: about +100 lines, one helper function and one new block, no new files. Harness: stack.ts about +50 (seed), drill.test.ts about +300 lines and 16 runs (qa). Local backup-job run on the CI commands: about 25 to 40 minutes of container time, one request. Build: about half a day of work; the harness is the larger half.
