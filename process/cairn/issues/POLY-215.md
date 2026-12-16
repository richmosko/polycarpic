---
id: POLY-215
title: Contra accounts
status: done
milestone: POLY-M2a
parent: null
blocked_by: [POLY-232]
assignee: null
stage: null
estimate.cost_usd: "130.00"
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/244
created: 2026-12-11
updated: 2026-12-15
---

A manager can mark an account as a contra account, so its normal balance is the opposite of its class: accumulated depreciation under Assets is credit-normal, owner draws under Equity are debit-normal. Raised by the Principal on POLY-211's screens (2026-12-11), who asked for a toggle at account creation; agreed as its own issue, to run before POLY-206.

Facts (architect, POLY-211 ruling, "Lead's question 1"): `ledger_account.normal_side` is stored, but the account shape guard (migration 0052) forces it to follow the class. No contra concept exists in the schema, the chart templates or Add account. Such an account takes its class's side today and runs negative; the ledger balances. POLY-211 reads the Dr/Cr badge and the opening balance's sign from `normal_side`, so both follow once this issue lets the field differ from the class.

Tier: Full (rewrites the account shape guard and how balances are signed; seceng reviews the guard). Confirmed by the Principal, 2026-12-15.

## Acceptance criteria
- [x] Add account offers a contra toggle, with a plain explanation and the standard term. — apps/web/tests/e2e/contra.spec.ts: "#add-asset-off -> #add-asset-on under 1000" (and #add-liability-on, #add-equity-off/on, #cat-off/#cat-on, #cat-expense-on, #add-no-under, #add-under-contra)
- [x] The database allows `normal_side` to differ from the class only for an account marked contra; the shape guard is rewritten and seceng reviews it. — tests/db/contra-guard.test.ts: "S4 / A10: the CHECKs bind every role on both tables", "A1 through the product path: createAccount with contra", "A11 / R7", "A12 / S3 / R8", "S8"; each guard red on its plant (process/cairn/reviews/POLY-215/planted-faults.md)
- [x] The Dr/Cr badge, the opening balance's sign and the per-line sentences are right for a contra account. — tests/db/contra-routes.test.ts: "a contra asset: its line is the credit (-6000.00), Opening Balance Equity the debit", "a contra liability: its line is the debit (+900.00), …"; apps/web/src/lib/journal/contra-sentences.test.ts: "the drawn examples in full, lead included"; apps/web/tests/e2e/contra.spec.ts: "#opening-contra", "#je-contra-asset", "#je-contra-equity and #je-contra-income"
- [x] A contra account shows a badge wherever accounts are listed. — apps/web/tests/e2e/contra.spec.ts: the chart ("a contra asset reads \"Contra · Cr\" and a contra equity \"Contra · Dr\"…", the viewer's "sees the badges…"), the Under picker ("#picker-under"), the journal-entry picker ("#picker-je"); tests/db/contra-routes.test.ts: "postableAccounts and entryAccounts carry contra and the stored side…" (the data behind Transactions' pickers)
- [x] Whether an existing account can be changed to or from contra once it has entries is ruled, and enforced. — tests/db/contra-change.test.ts: "A3: an account with one line and no children: raw SET contra = true as poly_app ends in C4", "S10: …reversed entry and its reversal ends in C4"; tests/db/contra-race.test.ts: "a line on X posted uncommitted, the flip of X blocks…"; tests/db/contra-routes.test.ts: "has entries -> 409 contra_has_entries…"; apps/web/tests/e2e/contra.spec.ts: "#edit-locked", "#edit-refused"
- [ ] POLY-206's balances and register show a contra account under its parent with the correct sign. — deferred to POLY-206

## Comments

### @team-lead — 2026-12-12

From POLY-216 (seceng-conditions.md §13 @ 6b2f7981): the shape guard on ledger_account runs on insert only. If this issue grants a login role UPDATE on normal_side, it must add an update-time guard that keeps an account's side consistent with its class.

### @team-lead — 2026-12-15

The Principal's picks from POLY-232 (2026-12-15), source `process/cairn/reviews/POLY-232/contra-wording-options.md` and drawings @ a4a700f9:
- **Wording: option A.** Label "Contra account · offsets its class"; the explanation names the class chosen in Under; a "Normal balance Dr / Cr" line under the switch follows it.
- **The toggle is on every class** (the Principal: "contra toggle on every class"): income and expense categories too, so one database rule with no per-class exception. The drawings cover Assets and Equity; the designer draws the category dialog's state before the build.
- Lead's call: the list badge reads "Contra · Cr" or "Contra · Dr" (side shown).
- Not decided here: whether an account with entries can change to or from contra (the architect's ruling in this issue).
- Form order, the disabled state before Under is chosen, and the opening-balance drawing are in the options file's "Notes for POLY-215".

### @team-lead — 2026-12-15

Feature started under the Principal's milestone grant of 2026-12-15. Branch: `feature/poly-215-contra-accounts`. Tier Full. Order: the designer draws the toggle on every class (the category dialog included) and the architect writes the inventory; then one ruling; seceng's conditions against the pushed ruling sha; qa and builders after the ruling review. Estimate $100–160.

### @team-lead — 2026-12-15

Decisions on the architect's nine open points (inventory.md §4 @ 5fcd2c3a), 2026-12-15.
- **Q6, the Principal's pick ("Option 2 please"):** under its parent a contra account shows as a deduction, "Less: Accumulated depreciation ($5,000)", so the column adds as on a printed balance sheet; in its own register the balance reads on its own side, $5,000 Cr. Passed over: positive on its own side with only the badge (the architect's recommendation, one number everywhere); a minus sign everywhere. The screens are POLY-206's; this loop makes the chart read carry what that display needs (contra flag and stored side) and the designer draws the row.
- Lead's calls, each the architect's recommendation: Q1 a stored `contra` flag with a table CHECK tying side to class and flag on `ledger_account` and `chart_template_account` (passed over: derive it from a side mismatch). Q3 a sub-account takes its parent's flag. Q4 sentences speak of the account's own balance; the designer writes the exact texts. Q5 custodial accounts are never contra. Q7 templates carry the flag; POLY-209 adds the rows. Q8 the API gains `contra` on create and on the chart row. Q9 the opening balance is still offered.
- Q2 is the architect's to rule; the recommendation (a change only while the account has no lines and no sub-account) stands unless seceng's conditions say otherwise.
- Not decided: the designer's open points, due with the drawings.

### @team-lead — 2026-12-15

Lead's calls on the designer's seven open points (design-open-points.md @ 7815c88b), 2026-12-15. One list for the architect and the designer.
1. An account with entries cannot change to or from contra; the switch is locked with the reason (`#edit-locked`, `#edit-refused`). An unused account can change (`#edit-unused`). This matches the architect's recommendation on Q2 (no lines and no sub-account); the architect rules the exact condition. `#edit-editable` is not built.
2. Rename becomes Edit / Edit account, holding Name and the switch. Passed over: separate menu items.
3. A sub-account of a contra account is contra; switch on and locked.
4. **Changed by the Principal's pick:** in lists that add up, a contra row reads "Less: Accumulated depreciation ($6,000.00)", parentheses and no minus sign; own side in its own register and sentences. The designer redraws `#tree` and the spec text; the recommendation as drawn (a minus sign) is not built.
5. The switch is offered under every parent a plain account can take, 1100 to 1400 and 2100 included: one rule, as the Principal ruled. Passed over: hiding it there. Custodial accounts are never contra (architect's Q5).
6. A contra category takes a tax treatment from its group's own list. Passed over: separate treatments per contra kind.
7. Line sentences use plain words ("which lowers what you own"), as the existing sentence table does.
Not decided: nothing on the design side. The ruling starts now and cites the designer's final sha.

### @team-lead — 2026-12-15

Crossing settled, once (2026-12-15): my call 7 on the design points (plain words, "which lowers what you own") crossed my call on the architect's Q4. The sentence form is Q4's, as drawn at f314c57e: "<name>, which offsets <class>, goes up / goes down by $X", matching the switch's own label. Call 7 is withdrawn. The text table in design-system-spec.md § Contra accounts @ f314c57e is what tests pin. The design is final at f314c57e (DESIGN 0.53.x); the ruling cites it.

### @team-lead — 2026-12-15

Ruling frozen at 4292edf9 (revision two); seceng: conditions met, conditions file @ f48c8a16. Any later change is a named addendum, pushed before it is built or tested. qa (POLY-215d), backend (POLY-215e) and frontend (POLY-215f) start now; no builder pushes a row before qa's red sha for it.

### @team-lead — 2026-12-15

Validate green on 86caa57f (qa, `process/cairn/reviews/POLY-215/verdict.md`); seceng passed cc5ca124, the architect 4259f60f with two findings fixed at 7926d76f, the designer all 30 built states. Sub-issue cost $66.91 against an estimate of 130; the lead's share is not in it. Deferred: criterion 6 to POLY-206. Open before the merge: seceng's S13, a read-only count on staging of accounts whose side differs from their class.

### @team-lead — 2026-12-15

Validate passed on 86caa57f; final PR run 49685428294 green on a1ba1cdf. Merging via PR #244. Closing.

**S13 not run before the merge.** seceng's condition asked for a read-only count on staging (accounts whose `normal_side` is off their class's side, expected 0). The Principal was away from the machine that holds the staging key and decided on 2026-12-16 to merge without it, after being told the mechanism: 0059's CHECK aborts on such a row and changes nothing, so the staging deploy would stall until the row is fixed. The account shape guard has refused such rows since 0052.

**Owed:** the staging read-back once the Principal gives the key and a go-ahead: 60 migrations applied, and the running version is the merge commit or later. If the deploy stalled, run the S13 count then.

### @team-lead — 2026-12-15

Staging read back 2026-12-16 04:31Z, read-only, with the Principal's key: c868053c deployed, migrated and healthy at 03:32Z; 60 migrations. S13, run after the deploy as a role that bypasses RLS: 294 accounts, 0 off their class's side; both side CHECKs validated; RLS forced on entity, entity_type and ledger_account. Nothing is owed on this issue.
For POLY-209's migration 0060: 1 live Trust, 0 Businesses, 0 founders without an owner seat, so its backfill touches one row and the founder check passes.
