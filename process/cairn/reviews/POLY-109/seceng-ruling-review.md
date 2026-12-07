---
kind: review
issue: POLY-109
sub-issue: POLY-109a
author: seceng
base: a91098ef
---
# POLY-109 ruling review (seceng)

Reviewed `architect-ruling.md` @ a91098ef (revision one) against `seceng-conditions.md` H1–H33, with the lead's decisions @ 5b5f0513 applied. Since 54c3af69 the head mail (§8) is out of the build, §9 rules H29, and ARCH §7.4 is updated. Nothing in that diff touches R1–R10. Checked against the tree: migrations 0034 (journal policies), 0002 (`audit_event`, `notification` columns), every `ENABLE ALWAYS` statement in `packages/db/migrations`, and `infra/drill.sh`.

**Verdict: conditional.** One condition fails as written (H31: the backfill reads under FORCE RLS as a role with no policy). Three are conditional (H12, H16, H26/H28). Everything else passes. All changes are in one list at the end (R1–R10), so the architect revises once.

## Per condition

| H | Result | Note |
|---|---|---|
| H1 | pass | §2.1 policies and grants match; the pin includes poly_verify. poly_worker has no SELECT, which agrees with H28. |
| H2 | pass | qa, `ledger-chain-grants`. |
| H3 | pass | The existing three functions, ENABLE ALWAYS. |
| H4 | pass | `poly_purge` USING (true), with the tombstone test in the row trigger (the C-21 pattern); §4.5 sets the order. |
| H5 | pass | §4.1: six refusals, two positives. Rule 1 is dead code once `head_hash` is NOT NULL; that is harmless. |
| H6 | pass | The seed is in the `counter_journal_insert` WITH CHECK. |
| H7 | pass, with R7 | The temporary trigger is dropped in the same file, so after 0042 no poly_journal function is attached to anything but its own table. The catalog test runs on the migrated database. R7 makes the drop provable. |
| H8 | pass | Only `NEW.id` and `NEW.entity_id` are used; `alg_version` is a constant and no column has a default. |
| H9 | pass | `FOR UPDATE`; 23505 and 23514 with their texts. |
| H10 | pass | |
| H11 | pass | `_50`; correctness stated as independent of firing order. |
| H12 | **conditional (R2)** | `_15` looks up `journal_chain` by `entry_id` alone. A manager of entity A who names entity B's entry id gets `journal entry <id> is chained` when B's entry is chained. `_10` deliberately limits its lookup to the line's own entity and leaves the rest to the foreign key; `_15` must do the same. A random uuid makes this hard to exploit, but it reopens the oracle `_10` was built to close. |
| H13 | pass | The domain tag carries v1, then `uuid_send`. |
| H14 | pass | The expected values come from a test-only TypeScript encoder written from ENCODING.md, so the vectors are not circular. |
| H15 | pass | Length-prefixed fields; NULL = −1; line count before the lines. |
| H16 | **conditional (R3)** | The column list is complete today: I checked 0033 against later migrations, and no column has been added to either table. But the catalog test H16 requires (a new column in neither list fails) is not named in §12 or §14. |
| H17 | pass | No text form reads a session setting: `AT TIME ZONE 'UTC'` then `to_char`, `extract(year)`, `::text` on uuid, integer and numeric. The SET clauses are belt and braces; §14.6 tests it. |
| H18 | pass | Normalised once at write, and the hash covers stored bytes. Note: NFC can lengthen a few code points, so a 500-character non-NFC description may be refused by the length CHECK. That is a refusal, not a silent change, and acceptable. |
| H19 | pass | |
| H20 | pass | |
| H21 | pass | |
| H22 | pass | Codes fixed; `unknown_entity` added. |
| H23 | pass, with R8 | One statement, REPEATABLE READ, no checkpoint. R8 is a cost note. |
| H24 | pass | `verify-v1.sql` reads five tables and `pg_catalog` built-ins only and calls no `app.` function. It shares no code with `chain_entry`, and both are bound by vectors that came from neither. The copy inside `verify_chain` is in the database the worker checks; a superuser can replace it, but the same superuser can rewrite the chain anyway (§8 of the conditions). DR12 uses the repository's file, which is the independent check. |
| H25 | pass | `unreadable` reaches the operator mail and the log. The status item shows a persistently unreadable entity RED after 8 days, because only `verify_chain` writes freshness. |
| H26 | **conditional (R4)** | §5.2 says to write the break event "always", then mail "unless a `ledger.chain_break` event for the entity exists in the past 24 h". Read in that order, the new event is always found, so the owners are never mailed. §14.15 expects one mail, so qa would catch it, but the ruling should state the order. |
| H27 | pass | The entity name appears in the owners' mail only; the operator mail, log, notification and audit payloads carry ids, codes and counts. |
| H28 | **conditional (R5, R6)** | Grants are column-exact and match my H28. The WITH CHECKs pin only `kind`: `audit_event.actor`, `notification.recipient_user_id`, `mail_outbox.to_address` and `user_id` are free. The function's text is fixed, so this matters only if `verify_chain` has a bug, but the role's reach should not be wider than the function's (R5). R6 covers call-flooding. |
| H29 | pass (deferral recorded) | §9: the newest `ledger.chain_verified` per entity is the record, and only `verify_chain` writes it, only on `ok`. `10_ledger.py` reads it as postgres in a read-only session and has five line forms: unreadable is RED, postgres down is WAIT, and an entity whose newest event is a break is RED. The lines carry counts and times, no ids or names (H27). An entity the verifier cannot read writes no event, so it turns RED after 8 days. The Path B ping waits for POLY-103 (DECISIONS 2026-12-07). With R6, the `ok` event written at most hourly still leaves the 8-day reading exact to the hour. |
| H30 | pass | Non-member and unknown id give the same null. |
| H31 | **fail (R1)** | §4.4 step 2 runs the consistency check "as the owner". `poly_owner` has no policy on `journal_entry` or `journal_line` (0034: only poly_app, poly_journal and poly_purge do), and FORCE RLS applies to the owner, so the check reads zero rows and passes on any ledger. If the loop in step 4 reads entries as the owner too, it chains nothing. Every counter then stays at head 0 while `last_number` is N, and the first posting after the deploy fails `out of chain order` in every populated entity: staging breaks at deploy. §14.7 over planted rows would catch it, but the ruling must name the reading role and a postcondition. |
| H32 | pass | 51 ENABLE ALWAYS triggers in the migrations (50 `public`, 1 `app`), plus 5 = 56; set equality both ways; no exclusions. See N1. |
| H33 | pass, with R9 | Repository file, run as postgres, never the restored function; counts only; FAIL when it cannot read. The drill runs from the operator's checkout (INFRA, `laptop$ infra/drill.sh`), so `$HERE/../packages/...` exists there. |

## The four the lead asked about

- **§5.3 column by column.** SELECT on the four ledger tables USING true: this is needed for a graph-wide recompute and is acceptable inside a verdict-only definer. `entity (id, name, purged_at)`: `name` is for the owners' mail only. `membership (entity_id, user_id, role)` with role = owner, and `user (id, email)` for owners only: least data for addressing. `audit_event` SELECT of two kinds: for the 24 h gate and nothing more. The INSERTs have the WITH CHECK gaps in R5. USAGE on `public` and `app`: fine. There is no UPDATE or DELETE anywhere and no grant on `journal_chain` writes. One reach is new: `verify_targets()` hands poly_worker every live entity id, which it cannot list today. Ids carry no content, so this is acceptable, and I record it here so nobody is surprised later.
- **§4.4 temporary trigger against H7 and H31.** H7 holds after the file (R7 makes it provable). H31 fails on the read role (R1).
- **The count of 56.** It holds against the migrations' text: 51 + 5. N1 notes what the ENABLE ALWAYS scope leaves out.
- **§5.5 operator steps, if something is missing at deploy:**
  - *`poly_verify` missing:* `migrate` refuses `roles-missing` before any migration runs. All pending migrations share one transaction, so nothing is applied, the previous release keeps running, and the deploy fails closed.
  - *Env file missing:* this depends on how compose declares it. With the default `required: true`, the render fails before migrate, which also fails closed with nothing applied. With `required: false`, the worker starts without the variable and check-config refuses it at start. By then migrate may have applied 0042, and the rollback runs the previous image on the new schema. That is safe: the chain trigger works whatever the app version, and the old worker simply does not verify. It still leaves the box in a mixed state. R10 asks devops to pin `required: true` and write the failure texts into the runbook.
  - *Variable present but invalid:* check-config refuses it (`invalid`). The `line` shape refuses CR and LF, so no header injection reaches the To field.

## Changes (one list for the revision)

- **R1 (MUST, H31).** §4.4 names the role that reads for steps 2 and 4. It must see every row: poly_journal under its existing USING (true) SELECT policies, or temporary policies created and dropped in-file as 0036 does. After step 4, add a postcondition that aborts the migration with its own text unless every live counter has `head_number = last_number` and `count(journal_chain) = count(journal_entry)`, both counted by a role that sees every row. §14.7 adds a test that a backfill reading zero rows is refused.
- **R2 (MUST, H12).** `journal_line_chain_guard()` looks up `journal_chain WHERE entity_id = NEW.entity_id AND entry_id = NEW.entry_id`. A line naming another entity's entry falls through to the composite FK (23503), as `_10` does. Test: a manager of A names B's chained entry and gets the FK error, not `is chained`.
- **R3 (MUST, H16).** Name the catalog test, in `ledger-chain-text.test.ts` or `15_ledger_chain.sql`. It reads `information_schema.columns` for `journal_entry` and `journal_line` and asserts set equality with ENCODING.md's encoded list plus the exclusion list (`created_txid`). The lists live in one machine-readable place that the test parses, not as text copied into the test.
- **R4 (MUST, H26).** §5.2: evaluate the 24 h gate before inserting this call's `ledger.chain_break` event, or exclude this call's own row. State which.
- **R5 (SHOULD, H28).** Tighten poly_verify's WITH CHECKs to what the function writes:
  - `audit_event`: `actor = 'system'`, and `actor_user_id` and `subject_user_id` not granted.
  - `notification`: the recipient is an owner of `entity_id`.
  - `mail_outbox`: `to_address` equals that owner's `user.email`.
  Each gets a test that the role (via `SET ROLE` in a test) is refused outside it.
- **R6 (SHOULD, H28).** poly_worker can call `verify_chain` in a loop. Each call is a full-ledger read plus one `audit_event` row, so a compromised worker can fill the disk and load the database. Write the `ok` event at most once per entity per hour, or state the flooding as accepted. Owner mail is already gated.
- **R7 (SHOULD, H7).** `app.chain_backfill` is a regular table (no role holds TEMP), with `REVOKE ALL … FROM PUBLIC`. The file ends by asserting `to_regclass('app.chain_backfill') IS NULL` and that `app.chain_entry` is attached only to `journal_entry`.
- **R8 (SHOULD, H23).** `verify_chain` wraps the whole-ledger query in `WHERE v.entity_id = p_entity`. The planner may not push that through the window functions, so each call can scan every entity. Measure one call on a seeded ledger (5 entities × 10 000 entries) against the 60 s timeout, or mark it `(unmeasured)` and have `verify-v1.sql` filter on entity first. A call that times out reads as `unreadable` every week, which fails safe but is noisy.
- **R9 (SHOULD, H33).** DR12 with `verify-v1.sql` missing or unreadable prints `FAIL DR12 <inst>: the chain could not be read (verifier file missing)`, never a shell error. Test it.
- **R10 (MUST, §5.5, for devops).** The alert env file is listed in the worker's `env_file` with `required: true`. The runbook gives the exact failure for a missing role, a missing file and an invalid value, and says which of them can leave 0042 applied under the previous image.

## Notes (no change to this ruling)

- **N1.** The drill's set is "ENABLE ALWAYS triggers" (lead O6). The guards on `app.sign_in_record` (`_05_refuse`, `_10_immutable`, `_no_truncate`) and `app.tx_identity_no_truncate` are plain ENABLE (0011, 0016). They are therefore outside the drill, and a superuser in replica mode skips them. SECURITY's sign_in_record text says they refuse "by the owner and a superuser too", which holds only outside replica mode. This predates the loop and is not this ruling's to fix; it is the lead's to file (on the POLY-189 umbrella or its own).
- **N2.** The stamp (§2.5) and `refuse_journal_row()` (§2.3) are replaced whole. At the build review I diff each against its latest definition: the stamp must differ only by the two `normalize` lines, and `refuse_journal_row` must keep every existing branch, the purge exception included.

## Confirmation @ ce0af678

**Unconditional.** All ten changes, R1–R10, are in the ruling at ce0af678, and so are the sections changed since a91098ef (§2.8, §5.3, §5.5, §8, §9, §10). One test text in §14.16 needs the correction below. qa can take it from this file; the ruling's design does not change.

- **R1: pass.** poly_journal reads through its existing `USING (true)` policies. The temporary `entity (id, purged_at)` grant and policy are created and dropped in this file, the same pattern as 0034:293–299 and 0036:92–134, and no standing grant to poly_journal is left behind. The postcondition `chain backfill: the chain does not cover the ledger` (23514) aborts unless every counter's head has reached its last number and the chain has one row per entry.
  - **§14.16 correction.** With `journal_entry_journal_select` dropped, the read sees no entries but still sees counters with `last_number = N`. The step 3 consistency check therefore fires first, with `chain backfill: the ledger is not consistent (counter)`, and the postcondition is never reached. A test that asserts the postcondition's text would be red against a correct build.
  - Assert `(counter)` for that case. Add a second case that reaches the postcondition: drop `journal_chain_journal_select`, or disable `chain_backfill_50_chain`, before step 5. Assert `the chain does not cover the ledger`, after checking that the fault is in place.
- **R2: pass.** The lookup is scoped to `(NEW.entity_id, NEW.entry_id)`, and §14.17 tests a chained entry in another entity.
- **R3: pass.** `fields-v1.json` is the single list. The TypeScript encoder and the catalog test both parse it, and §14.18 shows the test red on a column added in a scratch migration.
- **R4: pass.** Both gates are read before any insert.
- **R5: pass.** The WITH CHECKs pin `actor`, the recipient as an owner, the outbox address as that user's own email, and the payload's entity as one that user owns. §14.19 inserts each wrong row directly.
- **R6: pass, including the break cap.** Capping `ledger.chain_break` at one per entity per hour cannot hide an alarm:
  - The cap is per kind, so the first break after an `ok` always records, mails the owners (subject to the 24 h gate) and turns status RED.
  - The worker's operator mail counts the verdict each call returns, not the events, so a capped call still reaches the operator.
  - What a second, different break inside the hour loses is its own audit row (its code and journal number). That entity is already in SEV1. The ledger still carries the evidence, so the next uncapped call records the then-current first break.
  - If a superuser repairs the chain before then, the first event and its mails already stand.
- **R7: pass.** A regular table, revoked from PUBLIC. The `cleanup incomplete` assertion is shown firing by §14.23.
- **R8: pass.** Every base-table read is filtered on the entity first, and the cost is `(unmeasured)` until qa's 5 × 10 000 run. Over 60 s goes back to the architect rather than raising the timeout.
- **R9: pass.** The file is checked before any psql call, and DR12 now runs as `PREPARE`/`EXECUTE` per entity.
- **R10: pass.** An invalid or empty `OPERATOR_ALERT_EMAIL` leaves 0042 applied under the previous image. This is safe:
  - The chain and guard triggers are in the database, so the previous web posts are chained and refused exactly as the new ones are.
  - The previous worker never verified, so nothing that ran before is lost.
  - The schema change is additive.
  - **SHOULD (devops, not gating):** if the deployer can run the worker's `check-config` against the new release before `migrate`, these two rows would stop before 0042 as well. If it cannot, the table stands as written.

## Note on §5.3 `user` read (backend-109's question, build stage)

`public."user"` is a BetterAuth table on C-13's exemption list and has no row security, so "SELECT `(id, email)` on `user` USING an owner membership exists" cannot be a policy. **Accepted:** a column grant only, `GRANT SELECT (id, email) ON public."user" TO poly_verify`, and nothing wider.

- The reach is unchanged in practice. poly_verify is NOLOGIN, owns only `verify_targets` and `verify_chain`, and neither returns an email. The outbox WITH CHECK (R5) still pins the address to an owner's own email.
- Conditions for the build:
  - the privilege pin asserts poly_verify's grant on `user` is exactly `(id, email)` SELECT;
  - `verify_chain` reads `user` only joined to an owner `membership` row;
  - the build hand-off states this as a deviation from §5.3.

**Ruling on the two options (the lead's question).** Option 1, the column grant, stands.

- **Option 1: `GRANT SELECT (id, email) ON public."user" TO poly_verify`.**
  - A flaw in `verify_chain` (it is plpgsql with no dynamic SQL, so this means a logic bug, not an injection) can read every user's id and email inside the function.
  - It can leak them only through the paths the function writes: its return value (verdict, number, count; no text) and the outbox. The R5 WITH CHECK refuses any outbox row whose address is not the user's own email and whose payload does not name an entity that user owns. So the most a bug could do is mail an owner of some entity at their own address.
  - This follows the existing pattern: poly_govern holds `SELECT (id, email, email_verified, signup_txid)` and `(two_factor_enabled, second_step_at, email)` on `user` for its mail definers (0007:11, 0013:10). poly_app, a login role, already reads the whole table (0001:25). The grant opens nothing that is closed today.
- **Option 2: an existing definer that returns one entity's owners' addresses.**
  - None exists. `app.my_entity_members()` (0029) answers for the caller's own memberships, not for a named entity. So this option means a new definer, owned by poly_authz or poly_govern, holding the same `user (email)` grant, with EXECUTE granted to poly_verify.
  - A flaw in `verify_chain` could then call it with any entity id and collect every owner's email. In a household instance owners are most users, so the reach is nearly the same as option 1.
  - It costs a new definer, an allowlist entry and a cross-role EXECUTE. Its only gain is that non-owner users' emails stay out of reach of a bug in a NOLOGIN function whose outbox is already pinned.

**Option 1 conditions (MUST):**
- the privilege pin asserts poly_verify holds exactly `SELECT (id, email)` on `user` and nothing else there;
- `verify_chain` reads `user` only in a join through an owner `membership` row of `p_entity`;
- §14.19's outbox refusals are built as ruled;
- the build hand-off names this as addendum A1 to §5.3.
