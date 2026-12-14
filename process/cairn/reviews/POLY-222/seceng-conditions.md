# POLY-222: seceng conditions against the ruling @ `c3ba985c`

Against `ruling.md` @ `c3ba985c` and my preconditions @ `0b784a3d`. Tree read at `c3ba985c`. **Nothing here blocks the build.** SC1–SC9 are conditions on it; each test is shown red on its plant and read for its own assertion.

## 1. The architect's three asks

- **§2.3, the entity taken from the successor: confirmed; it meets A4.**
  - Repoint step 1 (`0056:54`, kept byte for byte) reads E with `entity_id = NEW.entity_id`, so a successor and its original always share an entity.
  - The definer's UPDATE carries `entity_id = v_entity AND entry_id = v_original`. So another entity's draft, a draft of a live entry, or a draft of another original matches no row, and step 5's count refuses it.
  - Step 2 finds only entries created in this transaction, which the caller wrote. Its error text therefore tells the caller nothing about another entity.
- **§2.1, the key name kept on a partial unique index: accepted.** No code or test matches the constraint name (grep over packages, apps, tests, infra and scripts: only `0033:24` and `ledger.ts:161`). §2.4's postcondition is the pin.
- **§3.4 step 5, a zero-sum group answered 422 `ungroup_groups` `{group}`: accepted.** It is refused before any write. The answer carries only the 1-based index of a group the caller sent.

## 2. The NULL-marker gap: closed by construction, not in scope

**Plainly:**
- **Reachable today?** No. No role can insert a replacement with a NULL marker: not `poly_app`, not `poly_journal`, not the migrator. Only a superuser who first drops the constraint could, and that superuser can already rewrite any row.
- **What it would reach:** a second live entry beside the import successors, so a bank amount booked twice. Nothing reaches it.
- **Fixed in this loop?** No fix is owed and nothing goes to the Principal. The pin below keeps it closed.

- `journal_entry_marked` (`0054:17-18`) refuses any new non-reversal row whose `source_ref` is NULL, from every role. It is a CHECK, so it fires in replica mode as well. Being `NOT VALID` only skips rows that already exist.
- A hand-marker replacement of an import is refused by S1 (`0055:584`), and an `import` one by repoint step 1. So nothing new can sit beside the import successors.
- Unmarked replacements written before 0054 were unique under the full key, and the partial index keeps them unique.
- **Consequence for trap 6:** two NULL-marker replacements cannot be inserted to prove the predicate (`journal_entry_marked` refuses the first). Pin it instead:
  - `pg_get_indexdef` of the index equals the ruled text, with `IS DISTINCT FROM 'import'`;
  - a NULL-marker replacement insert is refused with the `journal_entry_marked` violation;
  - a second hand correction of one entry is 23505 on `journal_entry_replaces_entry_id_key`.

  Plant: the predicate rewritten to `source_ref <> 'import'`. The indexdef row goes red. Read it for that assertion, since this is the NULL case.

## 3. Conditions

- **SC1. The mover, every check pinned (trap 5).** Each of §2.3's steps 1–5 has its own refusal row, as raw `poly_app` SQL in a session transaction, asserting the exact text with the draft row unchanged. Add these to trap 5's list:
  - a `job`-kind transaction: step 1;
  - a locked seat: step 3;
  - an empty array and 201 ids: step 4.

  Each check removed in turn reddens only its own row.
- **SC2. The X4 premise, re-pinned.** POLY-219 SC4 rested on "no third event moves a draft". The mover is a new caller of event (b) (a draft's `entry_id` UPDATE), so it queues `draft_49_entry_live` like any move, and the premise holds. Pin it:
  - `draft_49_entry_live` stays `ENABLE ALWAYS` and deferred;
  - trap 11 is run with `SET CONSTRAINTS ALL IMMEDIATE` at two points: after V, and between two `route_import_drafts` calls. Both refuse with X4's text;
  - left deferred, the ungroup commits.
- **SC3. The definer catalog (§2.4, §7).**
  - Exactly one `poly_journal` definer has `UPDATE public.draft`, and it is `route_import_drafts`. None runs dynamic `EXECUTE`.
  - `route_import_drafts`'s EXECUTE is held by `poly_app` and its owner only, never PUBLIC.
  - `poly_journal` holds no new table grant (0056's `UPDATE (entry_id)` stays the only one on `draft`).
  - Plant: a second definer that updates `draft`.
- **SC4. Pairing (§3.1, traps 1–2).**
  - The key includes currency and the stored memo. A NULL line memo pairs with nothing.
  - The bijection is checked per key, by count on both sides.
  - Add a `pair.test.ts` case: equal counts overall but a different count within one key returns `null`.
  - The Posted read and the route call the same `pairBankLines` with the same `payeeOf` (§4). A test asserts the route's pairing input comes from `payeeOf`, not a second cleaner.
- **SC5. The 1→1 correction (§3.3, trap 4).**
  - `correctImportEntry` reads E's drafts as the caller and routes all of them. The `/correct` body stays `z.strictObject` with no draft ids.
  - Plant: the route call given all drafts but one. X4's text at commit, 409 `import_check`.
- **SC6. Answers.**
  - Role (step 2) and the original's 404 (step 3) come before the partition. An id of another entity, unknown or malformed, inside a member's own entry gets a 422 body byte-identical to an unknown id's (trap 10). `ungroup_unmatched` and `ungroup_groups` carry `{code}` and `group` only, never an id or an amount.
  - The definer's 42501 is answered by the role re-read (403/404), never its text.
- **SC7. Viewer reads (trap 13, P18).**
  - `replacedBy` carries `entryId`, `journalNumber` and `rawTransactionId` only. These are ids the Posted read already serves a viewer (`checks.ts:180`).
  - `bankLinesOf`'s new fields (`custodialAccountId`, `currency`, `native`) never reach page JSON. A test asserts `PostedRow.bankLines` keeps its four keys.
  - `ungroupable` reveals nothing a viewer cannot already compute from those rows.
- **SC8. Log (§5, P17).**
  - `journal.import_ungrouped` with `entity_id`, `draft_count` and `entry_count` only.
  - The test asserts `entry_count` is present and there is no `dropped`. Plant: `entry_count` left out of the schema.
- **SC9. Restore.**
  - The partial index is built in pg_dump's post-data section. A restore of a pre-0057 dump with 0057 applied, and of a post-0057 dump, both load (the drill's existing run covers it; no new trigger, `LEDGER_TRIGGERS` stays 138).
  - `repoint_import_drafts`'s replaced body is diffed against 0056's: steps 1–2 byte for byte (memory: replaced function drops branches).

- **SC10. X5 narrowed (§2.2, trap 3).**
  - Steps 1–2 of `repoint_import_drafts` stay byte for byte. Their tests (POLY-219 T7, and "R before V") are red when step 1 or step 2 is planted out.
  - Steps 3–4 are gone. A 3-draft entry ungrouped 2 + 1 puts every draft on its own group's successor. Plant: steps 3–4 kept, and the first successor takes all three drafts.
  - The catalog pins that `repoint_import_drafts`'s `prosrc` has no `UPDATE`.
- **SC11. The memo pairing is held by the server only (Q3c, trap 1).**
  - The database checks amounts (L4), never memos.
  - Test: ungroup two equal-amount bank lines on one account with different payees into separate groups. Each successor's bank-line memo equals its own draft's `payeeOf(payee)`.
  - Plant: memo dropped from `pairBankLines`' key. The memos come out swapped or the assertion fails, and no database check catches it.

## 4. SECURITY doc change (owed at the build review, made by me)

- C-92 "Correcting an imported entry" gains "Ungrouping": the mover, X5 narrowed, the partial key, the pairing, and the answers.
- §4.2.1: the "Post, Split, Group, … Correct entry" row gains Ungroup (manager and owner, no step-up, same reasoning).
- The Logged list gains `journal.import_ungrouped` and `entry_count`.
- No new risk, no R- entry, no change to any ✓/✗ cell.

## 5. Addendum 1 (@ `45b48943`)

SC1–SC11 hold on `45b48943`; one condition is added.
- **`bankLine`.** The server never reads it: it partitions by raw id and pairs again (§3.4 steps 5–6), so a forged index cannot steer a route. It is an index into `bankLines`, which the page already serves, so a viewer learns nothing new (SC7).
- **The cut-group read.** It returns only rows the same page would show with a larger limit, under the same RLS and entity filter, so neither a viewer nor another entity's member sees anything new.
- **SC12. The cut-group read (A1.2).**
  - It uses the posted read's own `base`, with RLS and the entity filter.
  - `short` and `loaded` are bound parameters in the `sql` tag, never joined text.
  - `cutAtLimit` keeps a row only by a journal number already in the loaded set.
  - **The test.** The caller is a manager of **both** entity A and entity B; with one membership, RLS alone hides B and no plant can reach the test. The page is A's, and the focus is a raw id of a grouped entry in B. Assert that the page has no B row, no B `bankLine`, and no extra-read row from B.
  - **The plant** that reaches it: the entity term dropped from the focus read (`list.ts:228`, `${base} AND r.id = focus` read without `r.entity_id`). B's row is then loaded, its entry counts as short, and the extra read pulls in its siblings.
  - The extra read's own entity term cannot be reached by a plant: `short` holds only entry ids of rows already loaded under A's filter. qa's doubt @ `6cc4d975` is right.

## 6. The definer allowlists and the grants pin (qa's full run @ `d9754704`)

The ruling's §7 left these out. The mover is the intended shape: a `poly_journal` `SECURITY DEFINER` that `poly_app` calls, with the role and seat checks inside (SC1, SC3), as `remove_ledger_account`, `map_provider_account` and `move_feed_start` are. **SC13 to SC15 are owed before build-green.**
- **SC13. `packages/db/sql/definers.json`** (backend-lead, as at POLY-219 `da98e471`). Add one entry beside `app.repoint_import_drafts()`: `{ "function": "app.route_import_drafts(p_successor uuid, p_drafts uuid[])", "owner": "poly_journal", "execute": ["poly_app"] }`. Nothing else changes; `repoint_import_drafts` keeps `"execute": []`.
- **SC14. `infra/postgres/gate-check.sql`** (backend-lead, as at POLY-220 `5ad32158`). Two lists:
  - the definer list (`def137`, after the POLY-220 line at `:87`): `('app.route_import_drafts(uuid,uuid[])', 'poly_journal', 'poly_app')`, commented `-- POLY-222: the draft mover, a poly_journal definer that poly_app alone executes`;
  - `poly_app`'s EXECUTE set (`app_execute`, after `:153`): `('app.route_import_drafts(uuid,uuid[])')`.

  Each list is exact both ways, so a missing entry or an extra grant fails the gate. No other line changes.
- **SC15. `tests/db/ledger-chain-grants.test.ts`, "poly_journal stays a trigger owner"** (qa-engineer).
  - Add `const ROUTE = 'app.route_import_drafts(uuid,uuid[])'` and expect it to be exactly `[ROUTE, 'integer', 'true', 'false', 'false']`: a definer with no dynamic SQL that PUBLIC cannot execute.
  - Add ROUTE to `NOT_TRIGGERS`. The last assertion still fails on any other `poly_journal` function that is not a trigger.
  - Add one assertion: the `poly_journal` functions `poly_app` can execute are exactly `remove_ledger_account`, `map_provider_account`, `move_feed_start`, `route_import_drafts` and the invoker `feed_start_at` (an invoker grants nothing beyond `poly_app`'s own rights). That catches a callable definer added later, even one that is a trigger.
  - Plant: a fifth `poly_journal` definer granted to `poly_app`. The new assertion goes red; read it for that.
- **SECURITY's definer inventory.** SECURITY keeps no single list: `definers.json` and gate-check are C-15's record, and the doc describes each definer under its own control.
  - The owed C-92 "Ungrouping" text (§4) names `route_import_drafts`: `poly_journal`, `search_path ''`, EXECUTE for `poly_app` only, its five checks, and that it is the one definer that updates `draft`.
  - One sentence elsewhere is now false and is fixed in the same change: "`map_provider_account` and `move_feed_start` are the only definers `poly_app` may execute" (§4 feeds, `index.html:1732`) becomes "the only feed definers `poly_app` may execute".

## 7. The architect's eight-place list (ruling, note on §7 @ `588397c4`)

The list is accepted as written. It agrees with SC13–SC15, and SC15's added exact-set assertion stands beside its `NOT_TRIGGERS` row. The three pins not yet ruled take these forms:
- **`second-step-gates.test.ts:845–856`.** The signature is in `poly_app`'s EXECUTE set with no step-up entry and no exact-call guard (P15). Plant: the grant revoked.
- **`pgtap/07_identity_marker.sql:144`.** `route_import_drafts` is in the `tx_identity` readers, in C order. Its step 1 is what refuses a `system:` job transaction (SC1).
- **`posting-schema.test.ts:153`.** Comment only; no assertion changes.

`permission-matrix.json` (mine): the row's action gains "Ungroup". Its note gains the mover, its order of checks, and X4 at commit. The note contains no "step-up" text, so `matrix.test.ts:109`'s step-up set is unchanged.

## 8. SC15's set, by name (static parse of 0000–0057)

Method: a static parse of the migrations following `SET ROLE` and `ALTER … OWNER`, with each `GRANT` and `REVOKE EXECUTE … poly_app` applied in file order. It finds 30 `poly_journal`-owned functions, and five of them are executable by `poly_app`. qa's count is right; my "four" left out the invoker. Each one, and why it is allowed:

| Function | Kind | Why `poly_app` may call it |
|---|---|---|
| `remove_ledger_account(uuid,uuid)` | definer | the one account-removal path; checks manager and that the account is unused inside (POLY-210) |
| `map_provider_account(uuid,uuid,uuid,date)` | definer | the feed map; step-up and manager checked inside (POLY-220) |
| `move_feed_start(uuid,uuid,date,text)` | definer | the feed move; step-up, manager and reason checked inside (POLY-220) |
| `route_import_drafts(uuid,uuid[])` | definer | the draft mover; session identity, manager, unlocked seat, then only E's drafts onto E's successor made in this transaction (§2.3, SC1) |
| `feed_start_at(uuid,uuid,date)` | **invoker** | the coverage reader; it runs with `poly_app`'s own rights under RLS, so its grant gives nothing beyond what `poly_app` already reads (POLY-220 §3.2) |

- **SC13 and SC14 are unchanged.** `definers.json` lists definers only, so the invoker is not in it. `feed_start_at` is already in gate-check's `app_execute` (`:153`, POLY-220).
- **The C-92 text is unchanged.** The narrowed feeds sentence (§6) speaks of definers, and `feed_start_at` is not one.
- **SC15's pin** is the five-name set at `cc6310ab`. Its plant is a sixth `poly_journal` function granted to `poly_app`, definer or invoker.

## 9. qa's plant run @ `2413df58`: the four green mover plants and SC12's red

Each green plant is either a test owed or an equivalent mutant, with the reason the term cannot be reached. Each term stays in the body as a second guard; no term is removed.
- **M3 (`replaces_entry_id IS NOT NULL` dropped): test owed, as qa proposes.** In a session transaction, post an import entry that replaces nothing, then call the mover onto it. The plant must turn it red on the definer's own text. With the plant in, the row-level X2 (`refuse_posted_draft`, `r.replaces_entry_id = OLD.entry_id`) still refuses, but with "a posted draft is frozen". The test asserts the exact text, so that difference is the red.
- **M4 (`reverses_entry_id IS NULL` dropped): equivalent; no test owed.** A reversal cannot be `import`: `journal_entry_marked` (`0054:17-18`) requires a NULL `source_ref` on every reversal, and `journal_entry_one_link_check` (`0033:30`) forbids a reversal that also replaces. Plant `source_ref = 'import'` already refuses it.
- **M7 (`seat_locked` dropped): equivalent; no test owed.** `app.has_role` calls `app.seat_locked` itself (SECURITY §4, the per-entity lock), so a locked manager fails `has_role` first. The term keeps `move_feed_start`'s form. If `has_role` ever stops calling it, the locked-seat row in SC1 reddens through this term.
- **M9 (`entity_id = v_entity` dropped): equivalent; no test owed.** This corrects my §1, which credited this term with refusing another entity's draft. The term that does it is `entry_id = v_original`: `draft_entry_fk` is `(entity_id, entry_id)` (`0039:69`), and repoint step 1 puts `v_original` in the successor's entity. So every draft on `v_original` already carries `v_entity`, and another entity's draft id matches no row at step 5. SC1's foreign-draft row stays and pins that.
- **SC12 red through a TypeError: not accepted as the red.** The plant must redden SC12's own assertion (memory: pin red for its own reason). The test asserts that `postedRows` (or the page load) on A with B's focused raw id **resolves**, to rows equal to a load with an unknown focus id, with no B row and no `bankLine`. With the plant in, the TypeError then fails that `resolves` assertion, and the red is read there.
  - A crash in the load is a 500 for the user, which fails closed. But it hides whether the B row would have shown had the summary lookup not thrown.
  - Second plant: the entity term dropped from both the focus read and the summary read. That must redden on the "no B row" assertion itself.

## 10. The original's description on the trail (design check V1)

**Accepted; no new condition.** Adding `description` to `TrailEntry`, `ManualTrailEntry` and `trailOf` (`list.ts:221`) shows no one anything they cannot already see:
- The same caller can already read it. `entryTrails` reads `o.description` under `journal_entry_select`, which admits viewers (`USING entity_id = any(app.visible_entities())`, `0034:29-30`), and every row is scoped by `entity_id`. A reversed original's description is therefore readable by the same viewer or manager today. A member of another entity gets nothing, because the trail never leaves the page's entity.
- It is no new kind of data. Each trail entry already carries the original's lines, memos included, and a description is text of the same kind: the hand-text-checked description, or the cleaned payee.
- **Two limits.** The field carries no actor, so P18 and SC7 hold: a viewer still gets no `actorId` at any depth. The page renders it as text, never `{@html}`.
