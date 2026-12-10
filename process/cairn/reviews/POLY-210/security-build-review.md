---
kind: review
issue: POLY-210
author: seceng
reviewed-sha: f0dbca5c
---

# POLY-210 security build review

**Verdict: pass with one condition (C1, Low).** The code and tests were read at f0dbca5c. No suite was run by seceng; the greens are the lead's (e2e 357/0/0, web unit 961, tests/db at 23167bd1 plus subset runs, tests/ci at 1a02298b).

## Findings

| # | Severity | Where | Finding | Action |
|---|---|---|---|---|
| C1 | Low | `packages/ledger/src/chart.ts` l.205–206 (`setAccountInactive`) | It takes `SELECT … FOR UPDATE` on the account before the UPDATE. `FOR UPDATE` conflicts with the `FOR KEY SHARE` that a posting's line FK check takes, and the lifecycle trigger then waits on the counter that the posting holds. Sequence: T1 locks the account FOR UPDATE; T2 inserts an entry (holding the counter) and then a line (waiting on T1's lock); T1 runs the UPDATE and its trigger waits on the counter. That is a deadlock, and Postgres aborts one transaction with 40P01. Books stay correct, but a manager's Post or change of state answers 500. Only balance-sheet accounts take the counter lock. The race tests (`account-inactive.test.ts` l.131–170) use a raw UPDATE, not `setAccountInactive`, so they cannot see this. | Use `FOR NO KEY UPDATE` (it still conflicts with `createAccount`'s parent `FOR UPDATE`, so the add-under race stays serialised), and run one race order through `setAccountInactive` (account FOR UPDATE first, then the posting): no 40P01, and the outcome is the ruled one. |
| I1 | Info | `0052` l.553–556 (`ledger_account_50_audit_account_upd`) | A single UPDATE that changes both name and `inactive_at` writes only `account.inactivated` or `account.reactivated`. The route's strict union body (`schemas.ts`, `patchAccountBody`) allows one change per request, so the app cannot reach this. | None. |
| I2 | Info | `tests/db/account-suggest.test.ts` l.198–207 | The cross-entity check on `GET …/provider-categories` uses a non-member, so RLS alone would mask a dropped filter. `bank-categories.ts` filters `entity_id` explicitly, so this is not a gap. The both-entities form of l.175 would make it a real check. | Optional. |
| I3 | Info | `tests/db/account-inactive.test.ts` l.90 | A fixture disables the lifecycle trigger to plant a state (an inactive child holding a balance, as a reversal can leave). It plants state; it does not prove a guard. | None. |

## K1–K12 against the build

| K | Result | Evidence |
|---|---|---|
| K1 shape guard | met | 0052 l.19–151: R1, R2, R3, R5 and R6 for every inserter; R4 kept; P1, P2, P4, P5, P6 and P7 for `poly_app`; invoker and ENABLE ALWAYS pinned (`account-catalog` l.20). Tests in `account-guard-all` (superuser and manager) and `account-guard-app` (R5 also as `poly_journal`). Each test asserts its message regex and has a passing twin. |
| K1.5 cards | met | R5 refuses only the five keyed accounts and custodial parents. `account-guard-app` l.46 and l.62: a plain liability under 2100 passes, has its own number, and is never the card's leg. |
| K2 postable | met | One predicate in `reads.ts` (postableAccounts), 0052 `check_import_entry` P1, and `journal_line_postable` (inactive, untagged under a group or legacy, five exempt keys, reversal exemption). Parity in `account-postable` l.51–99. F21 is shadowed and equivalent (my reply on the fault table). |
| K2.4 postcondition | met | 0052 FORCE window plus count; `account-migration` l.72 plants a row two levels down and gets P0001 with nothing applied. |
| K3 inactive | met, C1 | 0052 l.352–398: L1–L4, the stamp, and the counter lock before the sum. Grants pinned exactly (`account-catalog` l.32, pgTAP 11). `write_seq` and export are covered. Both race orders are tested (raw UPDATE; see C1). |
| K4 custodial insert | met | P5 is verbatim from 0050 shape (a); `account-guard-app` l.147. |
| K5 child under custodial | met | R5, every inserter; `account-guard-app` l.33. |
| K6 remove | met | Definer 0052 l.407–431 (has_role first, one DELETE, 42501 versus 23514); delete policy and the row-trigger branch re-check has_role. FK NO ACTION pin, sole-deleter pin, system-row pin, and F05 twin with 0 rows and no error (`account-remove` l.135–180). Five 23503 constraints map to codes, and any other is a 500 (`chart.ts` l.240–246). |
| K7 tenancy | met | One 404 for viewer, non-member, unknown and malformed ids, on POST, PATCH and DELETE (`account-routes` l.50, l.150, l.193). A manager of both entities is held to the path's entity (l.225). `locked-routes` sweeps the new routes. |
| K8 audit | met | `audit_account_change` (0052 l.511–541): created and removed carry ids, number, class and tag; the other events carry the id only; no name; depth 1 and a user. |
| K9 sibling names | met | `ledger_account_sibling_name_key`; 23505 maps to `duplicate` on that constraint only (`chart.ts` l.41). Clash migration test at l.58. |
| K10 nature index | met | 0051 narrows the index to `system_key IS NOT NULL`. `account-add` l.25–60: cash on hand and wallets are counted by natureTotals. |
| K11 POLY-211 | met | No manual-entry route. Lines on custodial accounts are unchanged. |
| K12 tests | met | qa's fault table (23 faults); the four equivalents agreed; the shadowed F05 and F06 are proven by the whole-policy pin (`account-catalog` l.65–101). |

## The five functions 0052 replaces

I compared each body with its latest earlier definition by a script over the migration text, not by reading backend's list: `check_import_entry` and `journal_line_postable` against 0050, `refuse_journal_row` against 0042, `refuse_journal_statement` against 0034, and `ledger_account_shape` against 0050. Backend's list (`backend-210e/temp/2026-12-10-backend-lead-fn-diffs.md`) is accurate.
- `refuse_journal_row`: the purge branch is nested with the same result; the new ledger_account branch is for `poly_journal` only, with has_role; 0042's counter and chain rules are byte-identical.
- `refuse_journal_statement`: one added line, `poly_journal` DELETE on ledger_account only.
- `check_import_entry`: only the P1 block differs.
- `journal_line_postable`: old decisions kept; two refusals added.
- `ledger_account_shape`: shape (c)'s system-keyed-parent check is subsumed by R5 (4100 and 4200 are the only such parents; legacy_expenses is a root, caught by P2).

**Pin.** A later replace that drops a rule is caught today only by behaviour tests, as it was here. Each of the five carries an error text that a test asserts, so a dropped branch turns tests red. I do not require a body pin in this loop. I recommend filing one: a catalog test asserting that each guard's `prosrc` contains its ruled error messages, shown red by deleting one branch.

## Other items

- **The two read fields** (`ProviderCategoryAccount.inactive`, `none.quiet`): entity-filtered reads; the both-entities test at `account-suggest` l.175 with its twin at l.187 (fixed as advised).
- **gate-check.sql and definers.json:** `remove_ledger_account` (owner `poly_journal`, execute `poly_app`), `ledger_account_lifecycle` and `audit_account_change` are listed; `audit_category_change` is removed. `restore-lib.sh` `LEDGER_TRIGGERS` carries the new triggers.
- **SECURITY 1.48.0 names checked against the build:** migrations 0051 and 0052, `ledger_account_45_lifecycle`, `app.remove_ledger_account`, `ledger_account_sibling_name_key`, the `account.*` kinds, the `account` bucket, the `accounts` routes and each 23514 text all match. C-95's "Tested by" now names the account-* test files (this commit).

## Addendum: the C1 fix at ebae93b8

**C1 met; the wider change is confirmed.** I read `git diff 189a2d77..ebae93b8 -- packages/ledger/src/chart.ts`. `FOR NO KEY UPDATE` conflicts with `NO KEY UPDATE`, `UPDATE` and `SHARE`, and not with `KEY SHARE`. So it still serialises every account write against every other account write, and it stops blocking only the FK checks that posted lines make.

| Lock | What it is there for | Still serialised? |
|---|---|---|
| `lockParent`, add (l.62) | Two adds under one parent taking the same next number | Yes. Both take `NO KEY UPDATE` on the parent, so the second waits and then reads the first's child in a new statement. The unique number index backs it. `custodial.ts` `lockParents` (l.47, `FOR UPDATE`) conflicts with it too, so a custodial sub-account and cash on hand under 1100 never share a number. |
| same | An add racing make-inactive of the parent (ruling §4, P4 and L2) | Yes. The inactive pre-lock and its UPDATE take `NO KEY UPDATE`. Inactive first: the add waits, then P4 reads the stamp and refuses. Add first: the change waits, then L2 sees the active child and refuses. |
| same | An add racing remove of the parent | Yes. The DELETE takes `FOR UPDATE`, which conflicts with both the parent lock and the child's FK `KEY SHARE`. Add first: the removal gets 23503 on `ledger_account_parent_fk`, which is `has_children`. Remove first: the add's lock finds no row, which is 404. |
| `renameAccount` (l.175) | Rename racing rename, remove or inactive on one row | Yes. All of those take `NO KEY UPDATE` or `FOR UPDATE`. Duplicate names stay with `ledger_account_sibling_name_key`. |
| `setAccountInactive` (l.206) | C1 | The deadlock is gone. A posting's line FK `KEY SHARE` no longer waits on the pre-lock, so only the counter orders the two (K3.3), and qa's race through `setAccountInactive` (189a2d77) is green. |

No K-condition named an app-side lock mode. K3.3's counter lock and K6.3's DELETE-versus-FK serialisation are in the database and unchanged. Ruling §4 still says "locks its parent `FOR UPDATE`"; the argument holds with `NO KEY UPDATE`. That wording is the architect's to align, not a security gap.

**B1 (legacy flag in the tree):** the flag is now carried down the CTE from any `legacy_expenses` ancestor, which matches P2 in the shape guard. It is a hint only; the database refuses regardless.
