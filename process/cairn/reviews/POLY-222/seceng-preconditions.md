# POLY-222: seceng preconditions for split and combine (before the ruling)

Tree read at `8e722880` (migrations through 0056). Written for architect-222 to rule against. P numbers are new; X, M, S keep POLY-219's numbers (`reviews/POLY-219/seceng-preconditions.md`, `seceng-conditions.md`).

## 1. Invariants, each a test that can be shown red

- **P1. One live home.** At commit, every posted raw row's draft links exactly one entry, and that entry has no reversal. Split: every draft of E lands on some successor; combine: every draft of every original lands on R. Red on: one draft routed, one left (the A2 case, now reachable by design).
- **P2. Never back to review.** Raw rows stay `posted`, `dedup_hash` untouched, drafts keep `entry_id` non-NULL throughout (no NULL-then-set step, which would fire `draft_60_flip`/`draft_70_drop_lines` paths).
- **P3. Bank lines from the server.** Each successor's bank lines are built server-side from the raw rows of the drafts routed to it (account, amount, currency, memo by the posting code's own `cleanBankText`), never from the body. Matching E's lines to drafts by amount is not enough: L4 (`0052:208-231`) compares custodial, currency and amount only, so two equal-amount drafts swapped across successors pass L4 with each other's payee memo. The date is E's, which G3 already ties to every raw row.
- **P4. Each successor stands alone.** `check_import_entry` (G3, L4, ruling §3, P1-postable) and `check_import_feed` run on every successor with its drafts linked; each balances; a leg with no category posts to Suspense. No exemption (X7).
- **P5. The partition is exact.** Split: the request's groups are a partition of E's drafts: every draft once, none foreign, none twice, at least two groups, each group non-empty. A successor with no draft is already refused ("linked to no draft", `0052:189-191`); the server refuses the rest before any write (one 422 code), and the database refuses them again at commit through P1 and P4.
- **P6. Who routes.** In a split, only the manager knows which bank lines belong together, so the request names the grouping (draft ids per successor) and nothing else about a bank line. This widens the Principal's POLY-219 decision ("the database moves every link itself"): the lead should tell the Principal in plain words that a split lets the manager choose the grouping, while the database still refuses any grouping that leaves a bank line behind, crosses entities or mismatches amounts. For a 1→1 correction and for combine there is no choice to make: X5's database-driven move stays.

## 2. Misrouting: what stops it

- **P7. Across entities.** Draft ids are resolved under the caller's RLS for E's entity (`draft.entity_id = E.entity_id AND entry_id = E`); an id that is not E's draft is P5's 422, never a 404 that tells entities apart (H5/SC9 order kept: role read before any id is resolved). At the database, `draft_entry_fk` is `(entity_id, entry_id)` (`0039:69`), and every guard read carries `entity_id`.
- **P8. Onto an entry it does not belong to.** A draft may move only from E (reversed in this transaction) to an `import` successor of E made in this transaction. A route into an unrelated new import entry, a successor of another original, or a live entry is refused at the row (X2, X3), and an amount mismatch at commit (L4).
- **P9. A routing definer, if one is used** (sketch §2, `app.route_import_draft(draft, entry)` callable by `poly_app`): `poly_journal` has no RLS on `draft` (`USING (true)`, `0040:49`, `0056:14`), so the definer is the only tenancy check. It takes ids only; derives the entity from the draft row and requires the entry's entity to equal it; re-checks `app.has_role(entity, 'manager')` for the session user inside the body; issues one `UPDATE … SET entry_id` scoped by `entity_id`, `id` and `entry_id = E`; is `SET search_path = ''`, `REVOKE … FROM PUBLIC`, granted to `poly_app` only; and is the second and last `UPDATE public.draft` in the catalog pin (SC3, 27 → n definers, measured at the ruling).

## 3. POLY-219 guards

| Guard | Split | Combine | Reach if widened carelessly |
|---|---|---|---|
| X1 only `entry_id` changes, never NULL, no DELETE | holds | holds | a memo rewrite under a kept actor (A3); a NULL step strands the raw row |
| X2 NEW is OLD's `import` replacement, this txn | holds as built (C1) | widens: "R names OLD.entry_id in its chained original set, this txn" | widened to "any import entry made this txn": drafts move into an unrelated entry with matching amounts (A4) |
| X3 OLD's entry reversed in this txn | holds | holds, for each original | a long-reversed entry's drafts pulled onto a new entry |
| X4 no draft on a reversed entry at commit | holds unchanged; it is the all-or-none net for P1 | holds unchanged | none if kept; removed or narrowed, a bank line silently leaves the books |
| X5 the database moves every draft | replaced for split only by the routed move (P6, P9); stays for 1→1 | holds: every draft of every original to R | X5 left as is in a split: the first successor inserted takes every draft, and later ones fail "no draft" (safe, but the build will be tempted to weaken it) |
| X5a reversal before replacement, same txn | holds per successor; it is also what refuses a second split later | holds per original | dropped, a later transaction adds a successor to a long-split E |
| X5b one grant, one mover | widens to the movers named in P9; still `UPDATE (entry_id)` only | holds | a mover not in the pin; a grant beyond `entry_id` |
| M1 import replaced only once reversed | holds per successor / per original | holds | as X5a |
| M5 bank lines copied server-side | widens to P3 (per routed draft, not per E line) | holds: R's bank lines are the union of the originals' | a body-built line changes a reconciled balance |
| S1 marker symmetric (`0055:584`) | holds byte for byte | holds; every original must be `import` | narrowed: a hand entry dressed as imported takes a locked line (G5) |

**Unique key.** `journal_entry_replaces_entry_id_key` (`0033:24`) may become a partial unique index `WHERE source_ref IS DISTINCT FROM 'import'` (NULL-marker rows stay unique; memory: CHECK passes on NULL applies to predicates too). Reach if dropped outright: two live corrections of one hand entry, the amount booked twice. "Replaced twice later" stays refused by X5a; a concurrent second split stays 409 `already_corrected` (unique `reverses_entry_id`). Each replaced function body is diffed against its latest prior one (0056 for `refuse_posted_draft`, `repoint_import_drafts`).

## 4. Combine: the chain

- **P10. The link is chained.** R's set of originals is in R's hash. A link table alone is not: a row inserted, deleted or swapped would pass `verify`. If a table holds the rows (for the composite FK `(entity_id, original_id)` → `journal_entry`), it is append-only `ENABLE ALWAYS`, written in R's transaction, and a deferred check makes its rows equal R's encoded set.
- **P11. v2 is a cut-over, not a per-row option.** After the migration every new row is written as alg 2, by the database, never chosen by the app. If only combine rows were v2, a legitimate chain would read 1,2,1 and the downgrade branch (`verify-v1.sql:91`) could never fire.
- **P12. v1 is untouched.** v1 fields and encoding (`fields-v1.json`, `ENCODING.md`, `vectors.json`) do not change; every existing row re-verifies byte for byte; no stored hash is rewritten.
- **P13. Before I accept v2 I need to see:** v2 vectors computed by the independent encoder (`tests/db/helpers/chain-encoder.ts`); verify red on a link row added, removed or swapped, an original id changed, a v2 row relabelled v1, and a 1,2,1 chain (POLY-189 item 5, with `:91` removed as the plant); verify ok on a clean 1→2 chain; the export fingerprint (`export.ts`, 0044) unchanged for a pre-cut-over prefix and verifiable on a mixed chain; the restore drill (`tests/infra/backup/drill.test.ts`, `laptop.ts`) restoring a pre-cut-over dump with the new verifier, and a mixed chain, both `ok`; the link table and its triggers in `LEDGER_TRIGGERS` and post-data.
- **P14. Combine's own guards.** Every original is `import`, live, same entity, same `posting_date` (G3), not a reversal, reversed in this transaction by its own reversal; R holds all their drafts (X4). Across dates is POLY-71's Cash in Transit, not a combine.

## 5. Authorisation

- **P15. Role.** §4.2.1 row "Post, Split, Group, … Correct entry": manager and owner; viewer 403; non-member, locked seat, unknown, malformed or foreign entry one byte-identical 404; 42501 mid-request answered by the role re-read. No step-up: a regroup moves no money out, touches no credential or membership, is chained, attributed and visible. A step-up is a new decision for the Principal, not this loop's default.
- **P16. Rate limit.** `limit('entry')` as the correct route (`…/correct/+server.ts:18`), one request per regroup. Fan-out capped: successors ≤ E's draft count; originals ≤ a ruled cap; body `z.strictObject`.
- **P17. Audit.** Chained actor and `created_at` on every successor or R are the record. Log: a closed event (e.g. `journal.import_regrouped`) with `entity_id`, a closed `regroup_kind` (`split`, `combine`) and bounded counts only; no amount, payee, memo, account or id. Schema enum added; the test asserts no `dropped`.
- **P18. Viewer reads.** One-to-many trails go through `byOf` (`list.ts:212-218`); no `actorId` or name at any depth for a viewer; nothing read from `raw_transaction.payload`.

## 6. Refused outright

- **P19.** Any body field carrying a bank line's amount, account, currency, memo or date; caller routing for a 1→1 correction or a combine; a routing definer keyed on role alone or without P9's entity and role checks; the replaces key dropped rather than made partial; a hand entry in a split or combine; n→m in one step; a split leaving any draft on E; an exemption from `check_import_entry` for a successor; combine chained only through an unhashed table, or v2 on combine rows only; any rewrite of a stored hash; combine shipped before P13 is green end to end.

## 7. Tests red on a planted fault

T1–T15 and the POLY-219 SC rows stand. Added: P1 (one of two drafts routed, X4 removed), P3 (equal-amount swap, bank line built per E line), P5 (draft twice, foreign draft, empty group), P7 (another entity's draft id → same 422 as an unknown one), P9 (has_role check removed), unique key (second hand correction of one entry, with the partial index's predicate widened to cover hand markers' NULL), P11 to P13 as listed. Each red is read for its own assertion.

## 8. Crossings with the inventory (@ `7945c2a7`)

- **C1. X2: corrected; it holds as built for split.** `0056:27-28` tests `r.replaces_entry_id = OLD.entry_id`, `import`, not a reversal, this transaction; it names no single successor, so with the partial index it admits any `import` successor of E made in this transaction. §3's "X2 widens" for split is withdrawn: X2 holds byte for byte. It still widens for combine (R names OLD in its chained set). The safety X2 gave by uniqueness now rests on X5a (every successor in the reversal's transaction) and the partial index's predicate.
- **C2. Q1: form A accepted.** P19's "no caller routing for 1→1" means no *body* chooses; in A the server chooses, and the database refuses any choice but "all". Conditions:
  - **A1.** `/correct`'s body carries no draft ids (`z.strictObject`, unchanged). The server reads E's drafts under the caller's RLS (`entity_id = E.entity_id AND entry_id = E`) and routes every one to R. A split's body carries draft ids only as P5's partition, checked server-side before any write.
  - **A2. What stops a 1→1 from choosing:** X4 (unchanged, deferred, both events) refuses at commit any draft left on the reversed E, and "linked to no draft" (`0052:189-191`) refuses a successor with none. A subset fails; there is no third target, because X2 admits only E's own successors made this transaction.
  - **A3.** `repoint_import_drafts` keeps steps 1–2 (M1, X5a) byte for byte and loses steps 3–4 (diffed against 0056). The mover pin (SC3) stays at **exactly one** definer that `UPDATE public.draft`: the routing definer, not two. `repoint_import_drafts`'s `prosrc` has no UPDATE.
  - **A4.** The routing definer meets P9 in full: ids only; entity from the draft row, the entry's entity equal to it; `app.has_role(entity, 'manager')` re-checked inside; one UPDATE scoped by `entity_id`, `id` and `entry_id = E`; `search_path = ''`; EXECUTE to `poly_app` only; X1–X3 still enforced by `refuse_posted_draft` under `poly_journal`.
  - **A5. Tests red on a plant:** `/correct` of a two-draft entry with one draft routed → X4's text at commit (plant: X4 dropped); raw `poly_app` SQL calls to the definer with another entity's draft, a draft of a live entry, a target that is not E's successor, a successor of another original, and a session without the manager role → each refused (plant: the matching check removed); the T2 two-point `SET CONSTRAINTS ALL IMMEDIATE` case re-run against the routed path.
- **C3. Q3: form A accepted in place of P3's rebuild.** Pairing on account, currency, amount and memo = `cleanBankText(payee)` closes the equal-amount swap: two drafts that differ in payee pair to different lines, and two that match in every one of those fields have identical bank lines, so a swap changes nothing. Conditions:
  - **Q3a.** The pairing is a bijection: E's bank-line count equals its draft count, and each line and each draft is used once (multiset matching, not "first line that fits"). Anything else is refused before any write, never rewritten.
  - **Q3b.** It runs server-side from E's lines and the drafts' raw rows read under RLS. The body names no line.
  - **Q3c.** The database checks amounts (L4) but not memos, so the memo pairing is held only by the server. Test: split an entry with two equal-amount bank lines and different payees, and assert each successor's bank-line memo equals its own draft's cleaned payee (plant: pairing on account and amount only).
  - A refusal because `cleanBankText` drifted since posting leaves that entry unsplittable. That is an availability gap, not a hole; the architect names its answer.
