# POLY-191 build review (seceng)

**Read at 26659414**, against seceng-conditions D1 to D60 with addenda 1 to 7, the ruling review (RR1 to RR6, P1, conditions 1 to 4), and the architect's ruling with addenda 1 to 13.
- **Diff read:** `main...26659414`, covering migrations 0039 and 0040, `packages/posting`, `packages/ledger` (the reads and `errors.ts`), the four routes and the page load, `rate-limit.ts`, `schemas.ts` and `log.schema.json`.
- **Tests:** sampled against the ruled cases.
- **qa's gate result:** `2026-12-06-qa-engineer-gate.md`.
- **What I did not run:** no containers and no test suites.

## Verdict: pass, with two Low findings to fix in this loop

Neither finding blocks on security grounds: each fails closed or stays within what the reader already holds. Both are small. I recommend fixing them before the PR, because each is a ruled item, or the principle behind one, that is not met as built.

| # | Finding | Severity | Blocks |
|---|---|---|---|
| 1 | `ReviewRow.bank.reference` is `raw_transaction.provider_txn_id` as sent. It is not cleaned, so bidi and control characters from a provider reach the screen. Every other bank text passes `cleanBankText`. | Low | No |
| 2 | RR5's G6 row for `"draft_line"` (ruling addendum 12) is not in `packages/posting/src/refusals.ts`. A save whose line insert meets row security answers 500 `failed`, where the ruling says 422 G6. | Low | No |

**1. The bank reference is shown uncleaned** (`packages/posting/src/list.ts`, `bank.reference`).
- **The risk:** the text is provider-controlled, up to 200 characters, and visible to viewers. Svelte renders it as text, so there is no injection. But a right-to-left override can make the reference read differently from what is stored. That is the display spoofing D31 removes from payee and memo.
- **Fix:** `reference: r.provider_txn_id === null ? null : cleanBankText(r.provider_txn_id, 200)`.
- **Test:** a row whose `provider_txn_id` holds U+202E and U+0007 loads with both removed.

**2. The draft_line row-security refusal is unmapped.**
- **When it happens:** only when the caller's role drops between `requireManager` and the line insert, inside one save transaction (read committed). The result fails closed: nothing is written, and the answer is a 500.
- **Fix:** add `['42501', whole('new row violates row-level security policy for table "draft_line"'), 'gate_failed', 'G6', 'not_manager']` to `BY_MESSAGE`.
- **Test:** as a viewer, an insert of a draft line under a session marker maps through `refusalOf` to G6 `not_manager`.

## What holds (by name)

- **0039 and 0040.**
  - **RLS and grants.**
    - All three tables are born forced, and PUBLIC is revoked.
    - `poly_app`'s grants are column-exact. Actor, version, `bumped_xact` and `bumped_at` are not writable. There is no DELETE on `draft` and no UPDATE on `rule` or `draft_line`.
    - Policies are role-targeted: viewer and up read; manager writes.
  - **poly_journal's grants** match RR4, addendum 2 and D60 exactly. The only writes are `raw_transaction.status` (`unposted` to `posted`, by policy) and DELETE on `draft_line`.
  - **The definer functions** are `flip_raw_posted`, `drop_posted_lines`, `draft_link_own_entry` and `check_import_entry` (all poly_journal), and `audit_rule_change` (poly_govern). Each has `search_path = ''`, EXECUTE revoked, and an entry in `definers.json`. Every trigger is ENABLE ALWAYS. `TRUNCATE` is refused on all three tables.
  - **The stamp (decision 15, form C; condition 1):**
    - The actor is stamped on every UPDATE that leaves `entry_id`.
    - The bump is skipped only when both `pg_current_xact_id()` and `transaction_timestamp()` match.
    - Values sent by hand never survive, including on the post's link UPDATE.
  - **D60 with (a) to (c):**
    - `draft_70_drop_lines` fires only from NULL to set.
    - The frozen trigger's exemption is `DELETE` plus `current_user = 'poly_journal'` plus a posted parent.
    - `confirm` issues no DELETE.
  - **Condition 4:** `check_import_entry` and `lockedLegAccounts` count the same predicate (entity, custodial, `class = 'liability'`) and use the leg only when the count is exactly 1. The `LIMIT 1` in the trigger only picks which raw id to name in the error message.
  - **D12 per row:** an `EXCEPT ALL` multiset both ways, with currency and sign. The untouched-custodial check stands.
- **`packages/posting`.**
  - Every write starts with `requireManager` (404 for a non-member, 403 below manager). Rows are read inside the entity, and the drafts are locked in id order.
  - **D34 and D37:**
    - `stillShown` checks the version, the amount and the date.
    - A rule basis is recomputed with `suggest` over the postable accounts.
    - A saved basis must equal the one stored line.
    - Q6 = A: more than one stored line, or a failure on G1 or G2, answers `needs_review`.
  - RR1 runs through `postableAccounts` (no custodial account, no 1, 15 or tax-tagged account, no equity, no liability).
  - `refusalOf` maps by SQLSTATE and exact text, or by constraint name. Anything else is 500, and no database text reaches the client.
  - **Post selected:** checks every row before any posts, runs one transaction per row, keeps the 20 s budget, and stops on G6, `forbidden` or `not_found`. `postedBy` goes only to the manager and names only current members.
- **Routes and load.**
  - Bodies are strict zod objects:
    - memos over the limit or with controls are refused;
    - L1's amount pattern;
    - a basis only with one row;
    - `createRule` only with one row and one line.
  - Each route rate-limits after the body (60/180, 6/18, 120/360, 30/90). Rule DELETE answers 200 `{}`.
  - The page load takes the entity from the layout's own `current`. P1's `posted` is checked as a uuid and read only within that entity's posted rows.
  - D54: a viewer gets `{kind: 'manager'}` and `accounts: []`.
  - **No route or load reads `raw_transaction_payload`:** a grep of the diff finds it only in the generated drizzle snapshots. There is no `{@html}` in the diff.
- **`log.schema.json`:** exactly D30's and D40's keys, with the ruled bounds. `posting.gate_failed` carries `{entity_id, gate, draft_count}` and nothing else.

## The tests

The cases I sampled are as strong as ruled. None is weaker. They cover:
- test 48's whole list;
- tests 28 and 57, and the D60 fault case with `draft_70` disabled;
- condition 1 (two writes, the second actor);
- the restored-cluster and savepoint cases;
- condition 4 (a) to (d), with both liability accounts tried;
- D21's payload canary for viewer and manager, before and after posting;
- the non-member cases (a) to (d);
- the route role table;
- test 56;
- the bulk log keys, asserted exactly.

## qa's C5 change, ruled

The `pg_stat_activity` wait moves into `tests/db/helpers/founder.ts` as `waitingInDatabase`, which is allowed.
- It reads only, and only rows of the test's own database (`datname = current_database()`). This is the same form as the existing `waitingOnLock`.
- C5 exists to keep parallel files from touching cluster-wide state. A scoped read meets that purpose. It is not a loosening.
- The C5 scan reads only `*.test.ts`. That is a gap in the guard, not something this change uses unfairly.

## The fixes, re-read at 15042da2 (qa's tests at 32a2271b)

- **F1: fixed as ruled.**
  - `bank.reference` is `cleanBankText(provider_txn_id, 200)`.
  - qa's test asserts the mixed input becomes `REF123-` + U+00E9 for viewer and manager, that 100 U+202E characters among 200 leave the other 100, that a 200-character plain value is unchanged, that NULL stays null, and that the stored bytes are untouched.
  - **A reference that is empty after cleaning loads as `null`.** Ruled right: a value made only of control characters carries nothing to show, and "None from the bank" is the honest reading. Showing an empty string would hide that something was removed no better.
  - qa adds one case to the same test, not blocking: `provider_txn_id = U+202E U+0007` loads `bank.reference === null` for both roles.
- **F2: fixed as ruled.**
  - The `"draft_line"` row is in `BY_MESSAGE`.
  - qa's tests take the real viewer insert (`42501`, the exact text), map it to `gate_failed` / G6 / `not_manager`, and answer 422 with exactly `{"code":"gate_failed","gate":"G6"}`.
  - `"rule"` and `"draft_line_x"` still map to `null`.
