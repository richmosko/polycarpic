# POLY-220 architect build review

Read against the frozen ruling @ `130e9662` and Addenda 1–6, on origin @ `6bbf0782`. The verdict waits for pnpm pre-pr and the final sha the lead names.

## Counts the ruling pins

| Pin | Ruled | @ 6bbf0782 | Read by |
|---|---|---|---|
| `ERROR_CODES` | 54: +in_feed_range, hand_entry_after, import_posted, in_hand_range, feed_overlap, feed_open; −no_imports | 54, all six present, `no_imports` absent | `apps/web/src/lib/api/schemas.ts:184` |
| Registry operations (`method:` count) | 41 | 41 | `apps/web/src/lib/api/registry.ts` |
| `definers.json` | 137 | 137 | `packages/db/sql/definers.json` |
| `LEDGER_TRIGGERS` | 135 | 135 | `infra/backup/restore-lib.sh` |
| Export tables (`exported`) | 16, with `custodial_feed_range` carrying `moved_from` (Add. 1) | 16; 14 columns including `moved_from` | `packages/ledger/export/lists.json` |
| gate-check `definers` / `def137` (Add. 2 §2) | +3 / +2 | `end_connection_feeds`, `check_import_feed` (poly_journal), `audit_feed_range` (poly_govern) / `map_provider_account`, `move_feed_start` | `infra/postgres/gate-check.sql:135`, `:87` |

## Boundaries and generator

- **The map lives in `@poly/ledger`** (Add. 2 §1). `packages/import/src` holds no `@poly/ledger` import and no `mapAccount`. The route `PATCH …/provider-accounts/[pa]` calls `mapProviderAccount` directly.
- **`layers.json`:** `@poly/import`'s `allow` is `["db","secrets"]`. `reservedLiterals` pins `map_provider_account` and `move_feed_start` to `packages/ledger/src/feeds.ts`. posting → ledger is allowed, as `heldInfo` needs (Add. 6 correction).
- **openapi** (Add. 2 §4): `apps/web/scripts/openapi.ts:29` reads `required: !(schema as z.ZodType).isOptional()`.

## 0055 against the ruling and addenda

| Point | Found |
|---|---|
| `moved_from` and its CHECK (Add. 1) | `:22`, `:39` `CHECK ((kind = 'moved') = (moved_from IS NOT NULL))`. The guard compares it to the superseded start (`:99`). The audit reads `NEW.moved_from` and no table |
| No `poly_govern` read (Add. 1, 2 §3) | none granted |
| Purge (Add. 4) | `:47` `SELECT (entity_id), DELETE`; both policies `:52–53` |
| `poly_journal` reads (Add. 2 §7, Add. 5 §8) | `provider_connection (id, entity_id, state, created_at)` `:148`; `provider_account (connection_id, tracked)` `:150` |
| `poly_app` UPDATE (custodial_account_id) revoked | `:153` |
| Map no-op compares both columns (Add. 5 §6) | `:205–210`; a tracked-only change writes `tracked` alone |
| Backfill checks 1–6, case (d) from `created_at` (Add. 2 §7) | `:785–828`; `:741` |
| `bump_write_seq` grant and revoke around the triggers (Add. 4 §1) | revoke `:139` |
| Temporary `entity (id, purged_at)` read for the backfill | granted `:155`, policy `:156`, dropped and revoked `:834–835`: the 0034/0036/0042/0044 form; the net ACL is unchanged |

## Reads

| Point | Found |
|---|---|
| Preview body (Add. 5 §5) | `feedPreviewAnswer` is strict `{offered, stopped}` of `previewSide` (`schemas.ts:452`) |
| `EntryAccount.lockedAccount` (Add. 5 §7) | `manual-reads.ts:75`, `chart-types.ts:84` |
| `handSpans`, `opening.date` (Add. 6) | `custodial.ts:404`, `:571` |
| Viewer's `moves.by` (Add. 6 correction) | `custodial.ts:555`: `{kind: 'manager'}` when not a manager |
| `lastRow` per mapped provider account (ruling §4) | `packages/import/src/list.ts:83` |

## Findings needing a build change

None so far.

## ARCH changes this loop owes (prepared, to land after green)

1. **§3.2 Hand entries (`#invariants`):** the "feed start" definition, today the earliest `posted_date` of any raw row, becomes the stored ranges:
   - the definition: `custodial_feed_range`, the `custodial_feed_current` view and `app.feed_start_at`; half-open; the guard; the version kinds;
   - "The feed" bullet: H1–H4, with an unfed account taking entries by hand and `in_feed_range` / `in_hand_range`;
   - the line "an adjustment is refused when its locked account has no feed start" changes to "no current range".
2. **§3.2 new bullet, feed ranges:** how a range opens (S1 at the map, with step-up), moves (S2, the reason check, step-up) and ends (E1 at an unmap or unlink, the trigger on linked→unlinking; a provider revoke ends none). Also held rows (V1), and the backfill's outcomes by state.
3. **§3.1 Core entities (`#erd`):** a `custodial_feed_range` row (insert-only, the guard, the purge's delete). The `provider_account` row: the map goes through `app.map_provider_account` only, and `poly_app` holds no UPDATE of `custodial_account_id`.
4. **§4.2a (`#flow-hand-entry`):**
   - the 422 list drops `no_imports`, and the new codes are added with their statuses;
   - `before_feed`'s `feedStart` (Add. 3) is unchanged in meaning;
   - the map, move, preview and held routes get their order and refusals.
5. **§4.2 (`#flow-import`):** For review's `held` field, and posting refusing a held row (`in_hand_range`).
6. **§2.2 / §2.4 (`#component-table`, `#screen-dtos`):** the map moves to `@poly/ledger` (`feeds.ts`), and `@poly/import`'s row loses it. The Custodial Accounts card DTO gains ranges, hand spans, held and moves.
7. **§3.4 purge:** `custodial_feed_range` joins the purged tables.
8. **§3.4c export:** 16 tables.

## Not read

The checks above were made by targeted search and line reads, not a full read of the diff.

**0055 bodies:**
- read in part: the guard (`app.guard_feed_range`), at its purge branch `:74–75` and version rules `:89–117`; `map_provider_account` `:196–215`;
- not read: `move_feed_start`, `end_connection_feeds`, `check_import_feed` and `audit_feed_range` (only `:700`, `v_from := NEW.moved_from`). The three no-login definers are checked through the catalogue pins only: gate-check `definers`, `definers.json` and `LEDGER_TRIGGERS`. So is `feed_start_at`, and so are the replaced `check_manual_line` and `check_manual_entry`;
- the backfill: only its check lines and case (d)'s date expression.

**Code not opened:**
- the routes' bodies, except the map route: feed-start, held, journal-entries, transactions;
- web load functions and pages, all frontend components;
- `packages/ledger/src/feeds.ts` beyond the preview function; `manual.ts`, `chart.ts` beyond the lines cited; `custodial.ts` beyond `:404–581`;
- `packages/posting/src/*` (the held refusal and list); the import package's removal sites beyond a search for `mapAccount` and `@poly/ledger`.

**Tests:** none read. Their coverage of the pins review is qa's to show at the build-green gate.

Before the verdict I will read the bodies of `move_feed_start`, `end_connection_feeds`, `check_import_feed`, the full guard and the backfill on the final sha.

## Delta read on `cfda8a3b`

**Verdict: PASS on architecture.** The build at `cfda8a3b` meets the frozen ruling and Addenda 1–6 with their correction lines. Two ARCH lines are added with this read (the `before_feed` `bound`, N2's session check). Any code that pre-pr forces comes to me as a delta.

**Counts, re-read at the tree:** ERROR_CODES 54; operations 41; definers.json 137; LEDGER_TRIGGERS 135; export 16.

**0055 bodies, read in full:**

| Function | Against | Found |
|---|---|---|
| `guard_feed_range` | F0, B4, Add. 1 | Append-only; purge only on a tombstone; writer `poly_journal`; lock with FOUND; the version rules with `moved_from`; overlap and one open range |
| `map_provider_account` | B3, S1, E1, P1, Add. 5 §6, N2 | Session kind → role, seat, filters (one not_found) → lock with FOUND → no-op on both columns → step-up only when it opens or ends → E1 computed before the row changes → S1's floor, cap and hand-line rule → `tracked` follows the map |
| `move_feed_start` | S2, B5, B6, Add. 2 row 3, N2 | Session kind → step-up → role → lock → open range → reason (NFC, 1–500, C0/DEL/C1 and the bidi set) → no-op → earlier: hand line, overlap → later: cap, import or adjustment in [S, S′) |
| `end_connection_feeds` | E1, Add. 2 row 2 | Lock with FOUND. Only accounts this connection fed, left with no provider account on a linked connection. E1's end; the actor is the unlinking user |
| `check_import_feed` | H4, B1 | Both triggers; import only; the earliest uncovered row named |
| `audit_feed_range` | A1, Add. 1 | Reads NEW only; none for `backfilled`; payload of four keys |
| Backfill and checks 1–6 | §3.7, Add. 2 §7 | Case (d) from the linked connection's creation date; (c) ended; check 3's case-(d) clause; check 6 |

**Replaced functions:** `check_manual_line` and `check_manual_entry` were read at their feed clauses only (H1 at line insert and commit, H2's earliest start, H3 covered). The rest of their bodies was diffed against 0054 by seceng, not by me.

**New since the first read:**
- `handSpans` and `opening.date` (`695b96f6`) match Add. 6: manual entries only, distinct entries, zero-day gaps dropped, `latest` by date then number.
- The viewer's `moves.by` (`89297213`) is `{kind: 'manager'}` when the caller is not a manager.
- `bound` (`7183151f`): `entry` only when strictly earlier, `feed` for every adjustment. The page reads it (`0d7ba63d`).
- The 0055 snapshot (`2c7c8912`): not read, as it is generated.

**Observation, no change asked:** the backfill's "fed by" provider account (`:744–749`) orders by first row, then id, without preferring a linked connection. In case (d) with mapped accounts on several connections it can name one that is not linked. That is display only; coverage, the end and the checks do not read it.

**Still not read:**
- route bodies other than the map route;
- web loads and components other than the bound read;
- `packages/posting/src/*`;
- `feeds.ts` beyond the preview;
- the tests;
- the snapshot JSON.

## Closing on `1354ed53`

**Closing: PASS on architecture at `1354ed53`.**

`git diff --stat cfda8a3b 1354ed53`, outside tests and process, touches four files:
- `permission-matrix.json`: the approved `read-feed-ranges` row, the three action rows' `tables: []`, and N2 in two notes;
- `infra/ci/changes.mjs`: `gate-check.sql` joins the tenancy area's paths;
- `docs/ARCH/index.html`: the bound and N2 lines;
- `docs/SECURITY/index.html`: seceng's.

There is no code change.

**Counts at the tree:** ERROR_CODES 54; operations 41; definers.json 137; LEDGER_TRIGGERS 135; export 16. None moved.

The matrix has 44 rows: the ruling's three new rows plus `read-feed-ranges`. No count of matrix rows is ruled, and ARCH states none.

qa's catalogue re-pins (`ledger-numbering`, `pgtap/04`, `07` and `11`, the grant and policy tests) follow the build and change no ruled number.
