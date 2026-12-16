# Ledger hash chain: canonical encoding, `alg_version` 1 and 2

This file is the specification. Three things implement it and share no code: `app.chain_entry()` (writes the chain), the verifiers (`verify.sql` judges versions 1 and 2, in the database and in the restore drill; `verify-v1.sql` is version 1 frozen, for a restored instance that predates version 2) and the test-only TypeScript reference encoder (`tests/db/helpers/chain-encoder.ts`), which produces the expected values in `vectors.json` (version 1) and `vectors-v2.json` (version 2).

Version 1 is specified first, as written; [Version 2](#version-2) adds one block to it.

The encoded columns and their order are in [`fields-v1.json`](fields-v1.json), the one machine-readable list. Its array order is the encoding order: E2 to E12 for the entry, L1 to L10 for each line.

## Bytes

- **Field.** `int4send(octet_length(b)) ‖ b`, where `b = convert_to(text_form, 'UTF8')`: a 4-byte big-endian signed length, then the bytes. NULL is the 4 bytes `ff ff ff ff` (length −1) and nothing else, so NULL differs from `''` (length 0). Every value is a field; nothing is delimiter-separated.
- **Canonical(entry)** is, in order:
  - E1, `alg_version` (the text `1`);
  - E2 to E12, the entry's encoded columns;
  - E13, the line count;
  - then, for each line in `line_no` ascending, L1 to L10.
- **Excluded:** `journal_entry.created_txid`, an internal transaction id and not a fact of the entry; `journal_entry.description_search` and
  `journal_line.memo_search`, derived (`to_tsvector` of the encoded `description` and `memo`, POLY-225). Every other column of the two tables is encoded. A column added to either table must be added to `fields-v1.json` (encoded or excluded, with its reason) and needs a new `alg_version` if it is encoded.

## Text forms

None of these reads a session setting.

| Type | Text form |
|---|---|
| uuid | `x::text` (lowercase, hyphenated) |
| bigint, integer, line count | `x::text` |
| numeric | `x::text` of the stored value, which carries the column's scale (`numeric(20,4)`: four decimals; `fx_rate numeric(20,10)`: ten); `-` only, no exponent |
| date | the year as an integer, then `to_char(d, '-MM-DD')`: `2026-12-06`; a year BC is negative; a non-finite value is `d::text` (`infinity`, `-infinity`) |
| `created_at` | with `u = created_at AT TIME ZONE 'UTC'`: the year of `u` as an integer, then `to_char(u, '-MM-DD"T"HH24:MI:SS.US"Z"')`; non-finite as `created_at::text` |
| text (`description`, `actor_kind`, `source_ref`, `currency`, `memo`) | the stored value, unchanged |

## Seed and link

- **Seed:** `sha256(convert_to('polycarpic.ledger.chain.seed.v1', 'UTF8') ‖ uuid_send(entity_id))`. Every verifier recomputes it; none reads it from the counter.
- **Link:** `entry_hash = sha256(prev_hash ‖ canonical(entry))`, with `prev_hash` as 32 raw bytes: the previous link's `entry_hash`, or the seed for journal number 1.
- `sha256` is `pg_catalog.sha256(bytea)`. No extension.

## Unicode

Text is normalized to NFC once, at write, by Postgres: `journal_entry_10_stamp` does `description` and `source_ref`, `journal_line_15_chain_guard` does `memo`. The hash covers the stored bytes and never normalizes. Rows posted before the chain keep their bytes and are hashed as stored.

## Versions

`alg_version` is on every chain row and in the hashed input. A verifier treats an unknown version, or a version lower than an earlier link's, as a break. A new version is a new specification, new vectors and a migration that changes the trigger's constant; old rows are never re-hashed.

## One vector, written out

The first vector of `vectors.json`, "plain two-line entry". Each row is one field: its 4-byte length, then its bytes.

| Field | Column | Text | Length | Bytes |
|---|---|---|---|---|
| E1 | `alg_version` | `1` | `00000001` | `31` |
| E2 | `entity_id` | `00000000-0000-4000-8100-000001000000` | `00000024` | `30303030303030302d303030302d343030302d383130302d303030303031303030303030` |
| E3 | `journal_number` | `1` | `00000001` | `31` |
| E4 | `id` | `00000000-0000-4000-8200-000001000000` | `00000024` | `30303030303030302d303030302d343030302d383230302d303030303031303030303030` |
| E5 | `posting_date` | `2026-12-06` | `0000000a` | `323032362d31322d3036` |
| E6 | `description` | `Groceries` | `00000009` | `47726f636572696573` |
| E7 | `actor_kind` | `user` | `00000004` | `75736572` |
| E8 | `actor_id` | `00000000-0000-4000-8000-0000000000a1` | `00000024` | `30303030303030302d303030302d343030302d383030302d303030303030303030306131` |
| E9 | `reverses_entry_id` | NULL | `ffffffff` |  |
| E10 | `replaces_entry_id` | NULL | `ffffffff` |  |
| E11 | `source_ref` | NULL | `ffffffff` |  |
| E12 | `created_at` | `2026-12-06T10:11:12.000001Z` | `0000001b` | `323032362d31322d30365431303a31313a31322e3030303030315a` |
| E13 | `line count` | `2` | `00000001` | `32` |
| line 1 L1 | `line_no` | `1` | `00000001` | `31` |
| line 1 L2 | `id` | `00000000-0000-4000-8300-000001000001` | `00000024` | `30303030303030302d303030302d343030302d383330302d303030303031303030303031` |
| line 1 L3 | `entry_id` | `00000000-0000-4000-8200-000001000000` | `00000024` | `30303030303030302d303030302d343030302d383230302d303030303031303030303030` |
| line 1 L4 | `entity_id` | `00000000-0000-4000-8100-000001000000` | `00000024` | `30303030303030302d303030302d343030302d383130302d303030303031303030303030` |
| line 1 L5 | `account_id` | `00000000-0000-4000-8400-000001000001` | `00000024` | `30303030303030302d303030302d343030302d383430302d303030303031303030303031` |
| line 1 L6 | `currency` | `USD` | `00000003` | `555344` |
| line 1 L7 | `native_amount` | `12.3400` | `00000007` | `31322e33343030` |
| line 1 L8 | `base_amount` | `12.3400` | `00000007` | `31322e33343030` |
| line 1 L9 | `fx_rate` | NULL | `ffffffff` |  |
| line 1 L10 | `memo` | NULL | `ffffffff` |  |
| line 2 L1 | `line_no` | `2` | `00000001` | `32` |
| line 2 L2 | `id` | `00000000-0000-4000-8300-000001000002` | `00000024` | `30303030303030302d303030302d343030302d383330302d303030303031303030303032` |
| line 2 L3 | `entry_id` | `00000000-0000-4000-8200-000001000000` | `00000024` | `30303030303030302d303030302d343030302d383230302d303030303031303030303030` |
| line 2 L4 | `entity_id` | `00000000-0000-4000-8100-000001000000` | `00000024` | `30303030303030302d303030302d343030302d383130302d303030303031303030303030` |
| line 2 L5 | `account_id` | `00000000-0000-4000-8400-000001000002` | `00000024` | `30303030303030302d303030302d343030302d383430302d303030303031303030303032` |
| line 2 L6 | `currency` | `USD` | `00000003` | `555344` |
| line 2 L7 | `native_amount` | `-12.3400` | `00000008` | `2d31322e33343030` |
| line 2 L8 | `base_amount` | `-12.3400` | `00000008` | `2d31322e33343030` |
| line 2 L9 | `fx_rate` | NULL | `ffffffff` |  |
| line 2 L10 | `memo` | NULL | `ffffffff` |  |

`prev_hash` (this entity's seed): `4affd9213b35d893105b3302e4ac9f0a431c1a98119b8c618924a2bf81f37ea5`

`entry_hash = sha256(prev_hash ‖ the rows above, concatenated)`: `5ac1bdf73af78313d4aac0e7e65f38fff01110d2804177e20561e8e26ecb163f`

## Version 2

Every chain row written from migration `0058` on is version 2; a row claiming any other version is refused at insert (`journal_chain_10_version`). Rows written before it stay version 1 and are never re-hashed. A verifier builds each entry's canonical form at the version of that entry's own chain row.

**Canonical(entry)** at version 2 is, in order:

- E1, `alg_version` (the text `2`);
- E2 to E13, as version 1;
- **E14, the originals count**: the number of rows of `journal_entry_original` whose `entry_id` is this entry, in this entry's entity (the text `0` for an entry that combines nothing);
- **E15 onward, each original's id**: `original_id` as `uuid::text`, one field each, ascending by uuid. The uuid order is byte order, which equals the code-unit order of the lowercase text; a text sort under a locale collation is never used;
- then, for each line in `line_no` ascending, L1 to L10, as version 1.

Every field is encoded as in [Bytes](#bytes); the seed and the link rule are unchanged. The encoded originals are exactly the table's rows for the entry: a link row is accepted only for an entry not yet chained, so a row added, removed or changed afterwards is a `hash_mismatch` at that entry. A link row whose `entry_id` has no version-2 chain row, or names no entry of the entity, is covered by no hash, and a verifier reports it as `hash_mismatch` at that entry's journal number, or at 1 when the entry does not exist.
