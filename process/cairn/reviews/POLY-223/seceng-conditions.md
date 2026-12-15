# POLY-223: seceng conditions against the ruling @ `f2fc0edf`

Against `ruling.md` @ `f2fc0edf`, the lead's picks (`POLY-223.md` @ `8f5c3ea8`) and POLY-222 `seceng-preconditions.md` P10–P19. Tree read at `f2fc0edf`. **Nothing here blocks the build.** SC1–SC14 are conditions on it. Each test names the planted fault that must turn it red, and each red is read for its own assertion. Where a ruling §8 item already names the catch, the condition points at it and adds only what is missing.

## 1. The picks and the architect's two asks

- **O1-A, O2-A, O5-C: accepted as ruled** (§2.1, §2.5). Each is the strongest option on the table. O1-B would make `replaces_entry_id` a half-truth with a "which original" rule to get wrong.
- **D5, not applying the exact-match rule to Combine: confirmed.** No line is separated from its draft, R's bank lines are copied verbatim, and L4 checks R at commit. No body field names a bank line.
- **D7, matched transfers combinable: confirmed.** Both legs are custodial lines of the one entity with their drafts. No match row exists to orphan, and SC8–SC10 cover them like any original.

## 2. Conditions

### The chain version

- **SC1. Cut-over for every row** (§2.5, §8.2, §8.3). The writer's body is diffed against `0042:370–445`. Only E1, the originals block and the inserted constant change.
  - Rows: a plain posting, a hand entry, a correction, an ungroup and a combine after the migration are all `alg_version` 2. Chain rows' `entry_hash` are byte-equal before and after the migration on a seeded entity.
  - Plant: the writer's insert constant left at 1. The guard refuses the plain posting, and that row goes red for that text.
- **SC2. The v2 originals block, in one order everywhere.**
  - The writer orders by `original_id` (the `uuid` type, §2.5). `verify.sql` must order by the `uuid` type too, or by text `COLLATE "C"`. Never by text under the database's default collation, which may not be bytewise.
  - The reference encoder sorts the lowercase text by code unit.
  - Vectors: 2 and 3 originals, inserted in non-sorted order, and a plain entry with E14 `0`.
  - Plants: the writer's `ORDER BY` removed, so the 3-original vector goes red against the encoder; E14 omitted for a count of 0, so the plain-entry vector goes red.
- **SC3. Old version refused** (§2.5 guard and CHECK). The guard refuses `alg_version 1` as `poly_journal`, `poly_app` and `poly_owner`. With the guard disabled by the test superuser, the CHECK refuses `3`.
  - Plants: the guard dropped, so the `poly_journal` row succeeds (red); the CHECK left at `>= 1`, so the `3` row succeeds (red).
  - The postcondition reading the CHECK's definition stays. The column is `NOT NULL`, so `IN (1, 2)` has no NULL hole.
- **SC4. Link rows the hash does not cover are a finding.** `verify.sql` encodes the originals block only for a v2 row (§2.6). So a link row naming a **v1 entry** as R, or naming an entry absent from the entity, is invisible to every hash.
  - Such a row is reachable only with the triggers off or by a superuser, the tamper the chain exists to catch.
  - `verify.sql` must report it as a finding. It is `hash_mismatch` at that entry's journal number, or at 1 when the entry is absent; no new code, so the recheck code list is unchanged.
  - Every link-table read in `verify.sql` carries `entity_id = $1`.
  - Plant: the clause removed. A superuser-planted link row on a v1 entry then verifies `ok` (red).
- **SC5. Verifier rows** (§8.1, §8.4; P13; POLY-189 item 5). Clean 1…1,2…2 gives `ok`. 1,2,1 gives `downgrade` at 3, the v1 row carrying a correct v1 hash for its place. A v2 row relabelled 1 gives `hash_mismatch`. Any row relabelled 3 gives `unknown_alg`. A link row added, removed or swapped, or an original id changed, gives `hash_mismatch` at R.
  - Plant: `:91` removed from `verify.sql`. The 1,2,1 row is then no longer `downgrade` (red, read for that code).
  - `verify-v1.sql`'s file hash is pinned.

### A chain mixing versions outside the database

- **SC6. Export** (§6, §8.11).
  - Rows: a mixed-chain export's head is rebuilt from the file alone (`journal_entry`, `journal_line`, `journal_entry_original` rows) through the reference encoder. A post-migration export rechecked through the route answers 200 `unchanged`.
  - Plants: the link table left out of `lists.json`, so the rebuild goes red; `recheckBody` left `z.literal(1)`, so the route answers 400 (red).
- **SC7. Restore** (§6, §8.12). A pre-0058 dump reads `PASS … (verify-v1.sql)`. A mixed chain reads `PASS … (verify.sql)`.
  - Added: the file is picked by the link table's presence, so the choice must not hide a v2 row. A restored instance with no link table but any alg-2 row must FAIL (v1's `unknown_alg`); assert it.
  - Plants: the picker inverted, so the pre-0058 row goes red; the alg-2 row on a link-less instance asserted to fail.

### The many-parent link

- **SC8. Originals from the path's entity only** (§3.2 step 3, §8.5).
  - Step 3's read must carry `entity_id = <path entity>` explicitly. RLS alone shows every entity the caller can read, a viewer seat included.
  - The not-found check runs before the reversed check. So another entity's reversed entry is 422, never 409 with `by`/`at`.
  - Plant (the caller is a manager of A and a member of B): an A combine naming one B entry, with the explicit filter removed. The B entry then resolves, and the test goes red on "B's entry unreversed and body identical to an unknown id's".
  - Without the filter, a viewer-of-B caller would read B's lines into A's R, and L4 or the FK would be the only stop.
- **SC9. The link row's checks** (§2.2, §8.8, §8.9), each raw `poly_app` SQL in a session transaction, each refused with its own text. One check removed per run reddens only its row.
  - §8.8's list, plus one addition: **an original created in this transaction is refused** (`created_txid = pg_current_xact_id()`).
  - Without it, raw SQL in one transaction can make R1 an original of R2 and R2 an original of R1. `UNIQUE (original_id)` allows it, both end reversed, and the trail walk loops to its depth limit of 100.
  - No route needs it: combine-then-ungroup-then-combine (O10) spans requests.
  - §8.9's two X2 rows stand. Plant: X2's link clause widened to "any `import` entry made this transaction", so the O2-only row succeeds (red).
- **SC10. Bank lines from the database; body lines are manager lines only** (§3.2 steps 5–6, §8.6, §8.7, §8.10).
  - A body line on a custodial account, on another entity's account, or on an inactive or non-postable account is refused, by `checkBody` / `accountFacts` and again at commit (G5).
  - Plants: the custodial check removed from the body path, so the database still refuses at commit; assert the 422 or 409 `import_check` code, not a 201. A copied bank line's account taken from the wrong original, so the per-custodial-account balance row goes red.
- **SC11. Purge.** An entity holding a combined entry is purged to nothing by the purge path. Link rows go before `journal_entry` (FK), through `refuse_journal_row`'s tombstone exemption.
  - Plant: the link table left out of the purge order, so the purge fails on the FK (red).
- **SC12. The trail** (§3.3; P18).
  - Both walks (`up`, `replacedBy`) read link rows with `entity_id` of the entry.
  - A viewer sees no actor id or name at any depth.
  - Nothing reads `raw_transaction.payload`.
  - Plant: the up-walk's actor mapping skipped for depth > 1, so the viewer's depth-2 row (after O10's round trip) shows an actor (red).

### Authorisation and log

- **SC13. Matrix** (P15, P16).
  - §4.2.1 and `permission-matrix.json` row `post-split-group-correct` add "Combine": viewer ✗, manager ✓, owner ✓. Enforced by the link table's INSERT policy, `check_entry_original` and the existing G6. Seceng lands this with SECURITY.
  - **No step-up:** no money leaves, no credential or membership changes, and the act is chained and attributed.
  - Route rows:
    - viewer: 403 from the route's `checkRole`, before any id is read;
    - non-member, locked seat, unknown or malformed entity: one byte-identical 404;
    - 42501 mid-request: answered by the role re-read;
    - `limit('entry')`: 429;
    - body over `JOURNAL_BODY_MAX_BYTES`: 413;
    - 201 `entryIds`: 400;
    - an id twice: 400.
  - Plant: `checkRole` removed, so the viewer's answer comes from RLS later. Assert that no reversal was written and the body is the route's.
- **SC14. Log `journal.import_combined`.** The whole line is asserted: keys exactly `entity_id`, `draft_count`, `entry_count`, with no `dropped`; no amount, payee, memo, account, description, or entry or original id.
  - Plants: an `entry_ids` key added, so `dropped` appears (red); `entry_count` 201 out of range (red).

## 3. For the Principal

None. Every condition is built and tested in this loop, and no risk is accepted. If the build cannot meet SC3, SC4 or SC7, that goes to the Principal through the lead as a question.
