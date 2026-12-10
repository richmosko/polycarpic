---
kind: review
issue: POLY-65
sub-issue: POLY-65b
author: seceng
base: c33f8681
---
# POLY-65 security conditions (against the data-side ruling and Addendum 1)

Read at ceb23c13: POLY-65 (body and the team-lead comments of 2026-12-10), `ruling.md`; SECURITY §4.2, §4.2.1, T-06, T-109, C-92, R-41, the T3 row of §5; migrations 0033, 0034, 0036, 0037, 0038, 0039, 0040, 0044; `packages/db/src/migrate.ts`; `packages/import/src/ingest.ts`, `packages/import/package.json`, `packages/posting/package.json`, `packages/posting/src/text.ts`, `checks.ts`; `packages/ledger/src/reads.ts`, `custodial.ts`; `packages/tenancy/permission-matrix.json`; `apps/web/src/routes/api/v1/entities/[id]/provider-accounts/[pa]/+server.ts`; `apps/web/src/lib/api/schemas.ts`; `tests/db/posting-list.test.ts`.

Written against the ruling at 538d5e28, Addendum 1 included, and the design at fdaa0df4 (`categories.html`). Addendum 1: the sibling-name index and "every tagged category is postable" agree with S7 and S12; `duplicate` reveals only a name a manager already reads. Line numbers below are ruling lines, unchanged by the addendum.

Convention: "refused with `X` (SQLSTATE)" means the test asserts both the SQLSTATE and the exact message. Every refusal test has a passing case beside it: the same statement on a row the guard lets through succeeds. Each security test is shown red on its fault before it counts. Where a condition disagrees with the ruling, the ruling line is named and the point goes to the lead (list at the end); nothing here is settled with the architect directly.

## 1. The migration (0049, 0050)

- **S1. One transaction.** `migrate()` applies every pending file inside one `session.transaction` (drizzle-orm 0.45.4 `pg-core/dialect.js` l.60). A failure anywhere in 0049 or 0050 rolls back both, the `NO FORCE` statements included (DDL is transactional), and leaves no `__drizzle_migrations` row for either. This is the answer to "fails halfway": nothing is half-applied. **Test:** a fixture that makes the postcondition fail (for example an entity whose template rows clash with an existing number) runs `migrate()`; afterwards every number is unchanged, `relforcerowsecurity` is true on `ledger_account` and `entity`, and neither tag is in the tracking table.
- **S2. The FORCE window.** `ALTER TABLE … NO FORCE` takes ACCESS EXCLUSIVE until commit, so no other session reads or writes either table while FORCE is off, and FORCE affects only the owner (`poly_owner`), which no login role is. Conditions on top of ruling §3:
  - FORCE goes off immediately before the first statement that needs it and back on immediately after the postcondition, in the same file, with nothing between that does not need it (the 0039 l.62–67 shape). No `SET ROLE` to any other role while it is off, except the `apply_chart_template` call itself.
  - The migration test asserts `relrowsecurity` and `relforcerowsecurity` true on both tables afterwards (ruling §3 step 6), and on every table this loop creates; it is shown red by a planted `NO FORCE` left in place.
- **S3. The guard (ruling §3 step 1)** counts every row, not only live entities' rows: `VALIDATE` of the number CHECK in step 5 reads every row, so a row of a purged-but-not-deleted entity must be in the map or the guard. Refused with P0001 and the message naming the count; the test plants one foreign number and asserts both.
- **S4. Postcondition (ruling §3 step 5), widened.** Besides the ruling's three checks, the DO block asserts, over every live entity:
  - every account with a non-null `tax_tag` reaches, by `parent_id`, a root whose `system_key` equals the tag's `chart_group` (the shape rule of §4, checked over the whole table, so a template row inserted before the trigger exists is still checked);
  - `system_key` values are exactly the ruled set, each base key once per entity, `legacy_expenses` at most once (Q1-B);
  - no custodial has two liability accounts (the index in S10 is created before this, but the count is asserted here too);
  - `entity_write_seq` moved for every entity whose rows changed (ruling §10.1 already lists the bump).
  Each failing check raises P0001 with its own message; the test triggers each one on a planted fixture.
- **S5. Exports taken before.** Ruling §3 is right that `recheck_export` judges only the chain and the head (0044 l.470–504) and the chain hashes `account_id`. The test of ruling §10.1 must take the export through the real route before the migration and recheck after it; a synthetic hash does not count.

## 2. The shape guard and the parent lock

- **S6. `ledger_account_30_shape` must work for every inserter (ruling §4 l.104).** As ruled it is an invoker trigger that walks `parent_id` to the root. Two defects:
  - `poly_journal` (the seed and `apply_chart_template`) holds SELECT on `ledger_account` only for `(id, entity_id, custodial_account_id, class, nature_class)` (0040 l.46). An invoker walk reading `parent_id` and `system_key` as `poly_journal` fails with "permission denied", so every entity creation fails. **Condition:** widen that column grant by `(parent_id, system_key, tax_tag)` and nothing else; the existing `USING (true)` policy stays. No new SELECT for any login role.
  - A multi-row INSERT processes rows in plan order, not parent first. A BEFORE trigger sees earlier rows of its own statement but not later ones, so a child listed before its parent finds no parent. **Condition:** `app.seed_chart` and `app.apply_chart_template` insert one depth level per statement (roots, then their children, and so on), and the walk **fails closed**: a parent that is not visible refuses the row, never passes it. Test: a template whose child row is listed before its parent seeds correctly; a planted invisible parent is refused.
- **S7. The `poly_app` branch (ruling §4 l.106–110).** Detected by `current_user = 'poly_app'` in an invoker function; a catalog test pins `prosecdef = false` on the trigger function, because a definer would silently skip the branch.
  - A parent the caller cannot see (another entity, a non-member, a locked seat) is refused with the row policy's own text, `new row violates row-level security policy for table "ledger_account"` (42501), identical to a non-member's refusal, so the walk is no existence oracle. BEFORE triggers run before the WITH CHECK, so this ordering is the trigger's job.
  - Each `poly_app` refusal in ruling §10.4 asserts 42501 and that text; the group-mismatch refusal asserts 23514 and the exact message the ruling names. **The ruling names no message for the 23514 case; it must** (point P5).
  - Add to the `poly_app` branch: the new number begins with the parent's number in the ruled form (`N0x0` under a root `N000`, `P-NNN` under `P`). This makes "text order equals tree order" a database invariant rather than a server promise. Refused 42501, same text.
- **S8. The parent lock (ruling §4 l.101).** Widening it to `OLD.tax_tag IS NOT NULL` leaves roots, groups, Suspense and every other `system_key` row re-parentable by `poly_app` (`GRANT UPDATE (name, parent_id)`, 0034 l.20). A manager could move the `6000` root under `7000`, or `suspense` under `income`; every group walk would then answer differently and the tag-to-group rule would silently change meaning for existing accounts. No product path updates `parent_id` (only `custodial.ts:171` updates `ledger_account`, and only `name`). **Condition:** `REVOKE UPDATE (parent_id) ON public.ledger_account FROM poly_app`. `poly_app` keeps `UPDATE (name)`, which is what `FOR UPDATE` in `lockParents` needs. Test: a `poly_app` parent change on a root, a group, a `system_key` row and a category is refused 42501 `permission denied for table ledger_account`; a rename succeeds (point P3).
- **S9. `system_key`.** Set only by `poly_journal` (seed, template) and `poly_owner` (migration). `poly_app` and `poly_worker` hold no INSERT or UPDATE grant on it; no login role holds UPDATE on it. A user-created account never carries one: the column grant refuses it (42501 `permission denied for table ledger_account`), and the shape trigger's branch is the second line. Tests: `poly_app` INSERT naming `system_key` refused; `poly_app` UPDATE of `system_key` refused; a category created through the route has `system_key IS NULL`; the grant test pins the exact column lists of every role on `ledger_account`.
- **S10. One liability per custodial.** The partial unique index of ruling §1 l.21. Refused with 23505 and the index name in the message; passing case: two custodials each with one liability. Index creation on live data fails the migration if a duplicate exists (S1 covers the rollback).
- **S11. Account names.** Category create and rename refuse a name of 0 or over 120 characters, or one with a control or bidirectional character, at the route (`bad_name`), with the same character class as `draft_memo_text_check` (0039 l.17). The database holds a CHECK on length only (0033), so a name with U+202E written by any other path is stored and shown to viewers in pickers and on posted rows (T-06, T-109). **Pick P6:** (a) add `ledger_account_name_text_check` `NOT VALID` with the 0039 class, and align `custodialText` in `schemas.ts` (which today omits U+061C, U+200E and U+200F) so a custodial create cannot hit it as a 500; or (b) route check only, with SECURITY saying so. I recommend (a): it is one CHECK and one regex.

## 3. Postability (architect's question, ruling §6 l.142)

- **S12. Yes: add a database check, narrow.** Today no database code checks that a non-custodial line's account is postable: `check_import_entry` checks only custodial legs (0040, the function at l.279), and `journal_line` has only the composite FK. SECURITY §4.2.1 nonetheless says "G1, G2, G4 and G5 are re-checked by the database at commit", which is already untrue for G2 beyond "the account is the entity's". With the tag now fixed on the account and read by the tax work, a line on a root, a group, `st_gain`, `lt_gain` or `legacy_expenses` is a tax misstatement, and the acceptance criterion says roots and groups "cannot be posted to". Under SECURITY's design test (delete every `can()`), only the database can say that.
  - **The rule:** in `app.check_import_entry`, every line of an imported entry that is not on a custodial account must be on an account satisfying the predicate of ruling §6 (the same two branches). And for every `journal_line` INSERT, any inserter: refused when the account's `system_key` is not null and not in (`suspense`, `cash_in_transit`, `opening_balance_equity`, `st_gain`, `lt_gain`), so roots and nature parents never take a line, while the lot engine, transfers and opening balances keep their accounts.
  - **Message:** 23514 `journal line posts to account %, which takes no postings` (the `%` is the account id), the text of ruling Addendum 2. errors.ts maps it by SQLSTATE and the whole text, anchored as `whole()` does; it collides with no mapped 23514 message, and the body carries the code only (S31).
  - **Tests:** each excluded account refused with SQLSTATE and message; Suspense, a category and each of the five admitted `system_key` accounts pass (the last only on a manual entry); an existing line on the old `4` or `5` root is untouched by the migration.
  - The ruling makes this an addendum (§6 l.142); this is my request for it (point P1). If it is not taken, SECURITY must correct the §4.2.1 sentence, and leaving roots postable at the database is a risk for the Principal to accept, not me.

## 4. The bank's category (POLY-191 D31)

- **S13. One cleaner.** Ruling §7 l.147 has `packages/import` call `cleanBankText`, which lives in `packages/posting/src/text.ts`; `@poly/posting` depends on `@poly/import`, so the call is a cycle. A second cleaner in `packages/import` would drift from the first. **Condition:** move `text.ts` (with its test) to `@poly/import` and re-export it from `@poly/posting`, so display, rules and ingest use one function (point P2).
- **S14. Bound and filter.** Ingest stores `cleanBankText(category, 100)`, then trimmed, empty as NULL. The DB CHECKs: length 1 to 100 and the 0039 character class. The two sets must agree, or one bank string aborts a whole import (the INSERT fails the job's transaction): a test feeds every character of `cleanBankText`'s class through ingest and asserts the row is stored, and a pinning test asserts the regex and the CHECK's class list the same code points.
- **S15. Outside the identity.** Not in `dedupHash`, not in the ordinal key (ruling §7, §10.6). The re-import with a changed category leaves the row unchanged (ruling §7 l.150).
- **S16. The payload stays unread.** The adapter supplies `providerCategory` as its own `RawTxn` field; no code reads `raw_transaction_payload` to get it, the fake and persona adapters included. The canary test (`tests/db/posting-list.test.ts` l.347, whose payload carries `category: canary`) stays as it is and stays green; the persona category strings are not the canary.
- **S17. Rendering.** `providerCategory` reaches viewers in the review row and the provider-categories list, like `payee`. It is rendered as a text node only (no `{@html}`, no `innerHTML`, never inside an attribute that is a URL), and an export or CSV that carries it escapes a leading formula character as payee is escaped. No log line carries it (C-33: opaque ids only), the route logs included.
  - **The design's display form** (fdaa0df4, `#bank`: "Food and drink › Groceries" for a code like `FOOD_AND_DRINK_GROCERIES`). Whatever builds that form reads only the stored, cleaned column and emits text: a split on `_` and a case change, or a lookup in a table of known provider codes that is our own data. An unknown code shows the stored text as it is, never a blank and never a guessed parent. No transform may reintroduce a character the cleaner removed (a test feeds a code holding each cleaned-out character's escape sequence and asserts the output). "from Plaid" comes from our provider id, never from bank text.
  - The design shows viewers the bank's category and the category it suggests (`#bank-viewer`), which matches the matrix row of S23. The same screen shows categories such as "Medical › Pharmacies and supplements": the reason S21 keeps this text out of `audit_event`.

## 5. New tables and grants

| Object | `poly_app` | `poly_worker` | `poly_journal` | others |
|---|---|---|---|---|
| `tax_tag` | SELECT | none (P7) | SELECT | no write grant for any role; RLS on and forced, `USING (true)` select policy per grantee |
| `chart_template`, `chart_template_account`, `chart_template_for_type` | none | none | SELECT | RLS on and forced; no write grant |
| `entity_type` | unchanged | unchanged | SELECT `(id, system_key)` only | |
| `provider_category_map` | SELECT, INSERT `(entity_id, provider, provider_category, account_id)`, UPDATE `(account_id)`, DELETE | none | none | `poly_purge` as the purge pattern; `version`, `created_by`, timestamps set by trigger |
| `raw_transaction.provider_category` | INSERT column added | INSERT column added | not added | |
| `ledger_account` | INSERT columns unchanged (no `system_key`); UPDATE `(name)` only (S8) | none | SELECT widened by `(parent_id, system_key, tax_tag)` (S6); INSERT adds `system_key` | |

- **S18. `tax_tag` to `poly_worker` (ruling §1 l.15).** No worker path reads tags. Least privilege: grant it when a worker path needs it (point P7, minor).
- **S19. `provider_category_map`.** Policies `TO poly_app`: select `entity_id = any ((select app.visible_entities()))`; insert, update and delete `app.has_role(entity_id, 'manager')`, with `WITH CHECK` on update. Born FORCE. TRUNCATE refused. Triggers `ENABLE ALWAYS`. Add a surrogate `id uuid` primary key and keep `(entity_id, provider, provider_category)` unique (S21 needs the id). Cap: at most 500 rows per entity, refused 23514 in the insert trigger (the rule cap of 200 is the precedent; aggregator taxonomies are a few hundred detailed codes, unmeasured). `provider_category` carries the same CHECKs as the raw column; `provider` the CHECK of `provider_connection.provider`.
- **S20. `app.apply_chart_template`.** EXECUTE held exactly by its owner `poly_journal` and by `poly_owner` (for the migration); `poly_app`, `poly_worker`, `poly_govern` refused 42501. It is a definer that writes accounts into any entity, so the pgTAP definer allowlist (`packages/db/sql/definers.json`) carries it with its owner, EXECUTE list and `search_path ''`, shown red by a planted `poly_app` grant. `p_template` is checked against `chart_template.key`; an unknown key raises, never inserts nothing silently.

## 6. Routes, the matrix and the audit

- **S21. Audit payloads (architect's question, ruling §8 l.173): the bank's category text may not be written.** `audit_event` is kept indefinitely and survives the entity purge (SECURITY §3.6 l.773, the T3 row of §5), while the raw rows go with the purge. The text is the bank's label for the user's spending (a pharmacy, a clinic, a place of worship): T3 data whose retention must follow the ledger. The rule audit already never carries the pattern (D29, 0040 l.409). **Condition:** `provider_category.mapped` carries `{ map_id, provider, old_account_id, new_account_id }`; `provider_category.cleared` carries `{ map_id, provider, old_account_id }`. `provider` is our fixed id, not bank text. `category.created` carries `{ account_id, parent_id, tax_tag }`; `category.renamed` `{ account_id }`. Written by `poly_govern` definer triggers in the changing transaction, mirroring `audit_rule_change`; the seed and the migration write none. Tests: each kind's payload keys are exactly these; a canary category text is absent from every `audit_event` row after map, remap and clear.
- **S22. Answers.** Every new route answers a viewer's write, a non-member, an unknown entity, an unknown or other-entity account id and a locked seat with one `404 not_found`, never 403 (the `provider-accounts/[pa]` pattern). Any other failure is a logged 500, never `not_found`. Body schemas are zod, strict (unknown keys refused 400). The two write routes are rate-limited as `map` is. Logs carry opaque ids only.
- **S23. Permission matrix (§4.2.1).** New rows, all **manager+, no step-up**, each with a pgTAP row and an endpoint test (C-17):
  - *Add or rename a category* (Income and the three expense groups only): the existing "Edit the chart of accounts" row, with its enforcement text now naming `ledger_account_30_shape`, the parent-lock and the revoked `parent_id`. No step-up: it moves no money and is audited.
  - *Map a bank category to a category*: new row, manager+, no step-up, audited. It changes a suggestion, never a post: every post still passes G2 at the server and (S12) the database.
  - *Read categories, tags and bank categories*: viewer+, under the read row.
  - `packages/tenancy/permission-matrix.json` probes at l.172 and l.326 insert accounts numbered `probe-9998`/`probe-9999`, with no parent and no tag, one of them an asset. After this loop the number CHECK and the shape trigger refuse those for managers too. qa rewrites them as a valid category insert, and asserts that the viewer's refusal is still RLS's 42501 text, not the CHECK or the trigger (pin red for its own reason).

## 7. Risks for the Principal

None, if S6 to S9, S12 and S21 are taken. If S12 is not taken, "roots and groups take no postings at the database" becomes an R- entry for the Principal: a bug in `web` or a crafted request from a manager can post to a root, a group or a realized-gain account, the tax work reads a wrong figure, and the stronger option is S12 at about one trigger and eight tests. Category names fall under R-41 as signed ("Ledger account names … are free text on the same terms"); nothing here widens it.

## 8. What SECURITY says after this loop

Folded at the verdict, present tense, no history:
- **§4.2.1:** the rows of S23; the "Post …" row's G2 sentence corrected to what the database checks (S12 or not).
- **T-109:** bank-supplied text lists the provider category. New threat **T-113:** a chart change misfiles tax treatment (wrong-group tag, re-parented group, posting to a root), T, M/M, mitigated by the new control.
- **New control C-95, chart integrity:** the tag table, `ledger_account_30_shape`, the parent lock and revoked `parent_id`, `system_key` writers, the one-liability index, postability at the database, `apply_chart_template`'s EXECUTE list, with their tests.
- **C-92:** the provider category: own column, bound, filter, outside the hash, insert-only, never from the payload, the mapping and its audit without text, the suggestion order with its source.
- **§5 T3 row:** the provider category and the mapping listed with the raw rows (purged with the entity), and "audit payloads carry ids, never bank text".
- **§3.6 / C-51:** the export carries `provider_category_map`; the system tables are not exported.

## 9. Addendum 2 (2df71cc8): delta review

No blocking points. P1 to P7 and the §8 answer are folded as written (ruling Addendum 2, lines 280 to 306). The two changes made on technical grounds:

- **S24. The reversal exemption (Addendum 2 l.284): narrow enough.** A line is exempt from `journal_line_12_postable` only when its entry has `reverses_entry_id` set, and `journal_entry_30_mirror` (0034 l.187 to 207, deferred to commit, `ENABLE ALWAYS`) then requires the reversal's lines to equal the original's, account by account, in both directions. The stamp trigger refuses a reversal of a reversal (0034 l.168 to 172, `a reversal cannot be corrected`), and `reverses_entry_id` is unique. So an exempt line can only negate a line that was already posted; it can never put a new amount on a root. A replacing entry (`replaces_entry_id`) is not exempt. Conditions:
  - The trigger reads `reverses_entry_id` from the `journal_entry` row of `NEW.entry_id`, and nothing else (no session setting, no line column). An entry it cannot find is not exempt: the row is refused, never passed.
  - **Tests**, each asserting SQLSTATE and message:
    - a reversal of an entry posted before the migration to the old `4` root (now `4000`) and one posted to `legacy_expenses` commits;
    - an entry with `reverses_entry_id` set whose lines put a different amount, or a different line, on a root is refused at commit with 23514 `journal entry % does not mirror %`. This is the test that pins the exemption: it shows the mirror, not the exemption, decides;
    - a replacing entry with a line on a root is refused with 23514 `journal line posts to account %, which takes no postings`;
    - a catalog pin: `journal_entry_30_mirror` is deferred and has `tgenabled = 'A'`, and `journal_line_12_postable` has `tgenabled = 'A'`; each is shown red by a planted `DISABLE`;
    - the reversal of an imported entry whose category was postable then and is not now commits (`check_import_entry` does not see the reversal, which links no draft; the test proves it).
- **S25. The number form (Addendum 2 l.292 to 296, replaces S7's third bullet): correct.** Children of a level-1 `P` fall strictly between `P` and the next multiple of 50; `P-NNN` sorts right after `P` and before `P+1`. Conditions:
  - "Level 1" is read from the parent chain: the parent's parent is a group root. Never from the digits.
  - The `P+k` form applies only when `P` matches `^[1-7][0-9]{3}$`. Under a suffix-form parent (`N000-NNN`, `P-NNN`) only `P-NNN` is valid.
  - The check compares by integer arithmetic on four-digit numbers and by `left(number, length(parent) + 1) = parent || '-'` for the suffix form. No regular expression is built from a stored number.
  - **Tests**, refused with 42501 and the row-policy text: `N025` and `N975` under a root; `P+50` and `P+0` under a level-1 parent; a four-digit child under a level-2 parent; `P+1` under a suffix-form parent. Passing cases: one of each valid form.
- **S26. The three-level tree (decision 10).** The conditions hold for the nested Person template:
  - S6: a depth level per statement now means three statements below the roots;
  - S8 and S12: a parent category stays postable and cannot be re-parented;
  - S4's postcondition walks the chain of any depth.
  - One addition to §10.2: the seeded tree's maximum depth equals the approved file's, and the text order equals the tree order over the seeded Person chart.

Not reviewed here: the design commit 038fbcbf (suggestion source, category on Posted, blocked card). It goes in the build review.

## 10. One-click Post on a bank-suggested row (design a4c4e050, `import-review.html` `#suggest-bank`)

Allowed, with S27 and S28 (lead's confirmation). This file is the source for this point; the ruling's last addendum (61e9d5e0) does not carry it. The guard is the one a rule row already has in `confirmRow` (`packages/posting/src/write.ts`): the server posts only what the page showed (D36, D37).

- **S27. The basis and the recheck.** A bank-suggested row's basis is `{ kind: 'provider_category', mapId, mapVersion, accountId }`. At Post the server runs `suggestAccount` again on the row as stored. If any of the following holds, it answers `changed` and writes nothing:
  - the source is no longer `provider_category` (a rule now matches, or there is no suggestion);
  - the mapping's `id` or `version` differs, or it was cleared;
  - the suggested account differs;
  - the account is no longer postable.
  Then it posts the implied line, which passes G2 at the server and S12 in the database like any line. A stored draft line still wins: a row with saved lines posts on the `saved` basis, never on this one.
- **S28. Post selected.** If bank-suggested rows can be selected, each selected row goes through S27; a mixed selection that fails on one row answers `changed` for that row, as a rule row does today.
- **Tests** (qa, red first; each refusal asserts the code and that no `journal_entry`, `journal_line` or draft change was written):
  - between page load and Post: a remap to another account, a clear, a new rule that matches the payee, and the mapped account made unpostable each answer `changed`;
  - a basis naming another entity's map id, or a forged `mapVersion`, answers `changed`, the same answer as a stale version, so it says nothing about the other entity;
  - an unchanged row posts with the mapped account, and the entry is the one the row showed;
  - S28: Post selected with one stale bank-suggested row among valid ones answers as today's rule-row case does;
  - a viewer's Post is the existing 404 `not_found`.

**S29. The bidi checker after the move (P2).** `infra/ci/check-bidi.mjs` reads every file `git ls-files` lists, with no path list or allowlist, so the cleaner is scanned in `packages/import` as it was in `packages/posting`. No test, lint rule or `layers.json` entry names `packages/posting/src/text.ts` (searched at 892a4436), so the move breaks no path-bound check. The checker refuses only U+202A to U+202E and U+2066 to U+2069 as literals, and the cleaner writes every code point as an escape; the S14 pinning test, not the checker, keeps the cleaner's set equal to the database CHECK.

## 11. Addenda 3 and 4 (2df71cc8 to aa185e76): delta review

No blocking points. The base sha of this file is now aa185e76. S1 to S29 stand; Addendum 3's table keys them correctly into §10. Two notes on the addenda's text: Addendum 4's `Proposal` of `kind: 'provider_category'` carries S27's basis fields, so S27 binds as written. Addendum 3 says `check-bidi.mjs` "keeps its own list"; it does not (S29).

- **S30. The wider bank-categories GET exposes nothing new to a viewer.** `raw_transaction_select` (0038 l.79) already gives a viewer every raw row of the entity, all columns, the new `provider_category` included. The GET is an aggregate of rows the viewer can already read. The mapped account's `id`, `number`, `path` and `taxTag` are chart data a viewer reads on Categories. `mapId` and `mapVersion` are opaque. Conditions:
  - The GET runs as `poly_app` in `withSession`, under RLS, with no definer. The SQL also filters `entity_id` explicitly, so the RLS filter is the second line, not the only one.
  - The text reaches the page only as described in S17.
  - **Test:** a viewer's answer equals a manager's, minus `canEdit`. A non-member, an unknown entity and a locked seat get 404 (S22). A raw row of another entity holding a canary category never appears.
  - The list has no row cap. A provider that puts per-transaction text in its category makes the list grow with the row count. That costs the entity's own members time, and reaches nothing across tenants. qa's persona-1 timing (Addendum 3) is the measurement. If it grows past what one page can show, that is a design point, not a security one.
- **S31. The split G5 message is no oracle.** `check_import_entry` runs only inside a post that has already passed `has_role(entity_id, 'manager')`. A card that has no liability account, or more than one, is a fact about the poster's own custodial, which they read on Custodial Accounts. Each message carries only the raw row's id. `poly_journal` already reads `custodial_account.account_type` (0040 l.44), so no grant is added. Conditions:
  - `errors.ts` maps each message by SQLSTATE 23514 **and** its exact text to its own code.
  - Any other 23514 message stays a logged 500. It is never mapped to `unmapped_account` or `card_account_missing`.
  - Neither message, nor the raw id, reaches the HTTP body. The body carries the code only.
  - **Test:** the two raises are asserted with SQLSTATE and message (Addendum 4 (A)). A planted 23514 with a third message answers 500.
- **S32. `@poly/ledger/categories` against the layer rules.** The subpath is browser-loadable, so it must not reach `@poly/db`.
  - The same pin `posting/checks` has (`tests/layers/poly-191-server-only.test.ts` l.41–44) applies to the new module: it imports and re-exports nothing, or only `import type` from files that themselves import nothing. A planted `@poly/db` import shows the test red.
  - `layers.json`: `ledger.subpaths` gains `./categories`, and `web.allow` gains `ledger/categories`. `packages/ledger/package.json` `exports` gains the subpath.
  - The layer `check.test.ts` and `structure.test.ts` pass unchanged.
  - **Not this loop:** `serverOnly` names only `@poly/posting`, so `@poly/ledger`'s root is not refused in browser code. `apps/web/src/lib/custodial/view.ts` already imports it. The lead may file a follow-up to add `@poly/ledger` to `serverOnly` once the browser imports move to the subpath. It does not block this loop: the code holds no secrets, and a server import in a component fails the build rather than leaking.
- **Design at cf489e0b:** reviewed in the build review, against the built screens. Only the states S17 and S27 name were checked here.

## 12. The build's 0050: the wider FORCE window and `app.apply_chart_template`

Read in backend-65's worktree (`packages/db/migrations/0050_chart_rules.sql`, uncommitted, read on the disk, l.262 to 331 and l.486 to 579). It is not pushed, so the line numbers below are that file's.

- **S33. The wider window is acceptable.** FORCE comes off on `entity_type` and `app.entity_write_seq` as well as on `ledger_account` and `entity`. The DO block reads the type mapping and the write sequence as `poly_owner`, which has no policy on either table. Why that is safe:
  - Each `ALTER … NO FORCE` holds ACCESS EXCLUSIVE until commit, so no other session reads those tables in the window.
  - FORCE binds only the owner, and no login role is the owner.
  - The window holds one DO block and nothing else (l.492 to 579), as S2 asks.
  - The block only reads `entity_type` and `entity_write_seq`. The writes to `entity_write_seq` come from `bump_write_seq`, a definer owned by `poly_journal`, which runs under its own policies, not the owner's.
- **Failure between the lift and the restore.** Everything is one transaction (S1), so a raise in the DO block, or a failure on a `FORCE` line, rolls back the `NO FORCE` statements with the rest. The S1 test covers it: plant a postcondition failure, then assert `relforcerowsecurity` is true on all four tables and that neither 0049 nor 0050 is recorded.
- **S34. Proof that every table is forced again**, in two places:
  - **In the migration.** After the step-8 `FORCE` statements, a last DO block raises P0001 `chart rules: % tables are not forced` unless `relrowsecurity AND relforcerowsecurity` holds for each of: `ledger_account`, `entity`, `entity_type`, `app.entity_write_seq`, `tax_tag`, `chart_template`, `chart_template_account`, `chart_template_for_type` and `provider_category_map`. The test plants a missing `FORCE` line and shows the migration fail.
  - **On the box.** `infra/postgres/gate-check.sql`'s `tbls` list (l.11) gains the same nine tables, so a deployed database that lost FORCE on any of them prints a FAIL line.
- **S35. The write-sequence check is vacuous as written (l.569 to 572).** `s.seq > 0` is true for any entity that has ever written, so it proves nothing for live entities. **Condition:** take each live entity's `seq` into `v_before` with the counts, and assert `seq` after is greater than `seq` before. The test runs it over an entity that wrote before the migration.
- **S36. `app.apply_chart_template`.**
  - **What holds already:** owner `poly_journal` (created after `SET ROLE poly_journal`), `SECURITY DEFINER`, `search_path ''`, EXECUTE revoked from PUBLIC, and an unknown template raises 22023 `chart template % does not exist` (test it with SQLSTATE and message).
  - **The skip by `system_key` (l.302 to 303) is accepted.** It departs from ruling §5 l.128 ("no ON CONFLICT"), but a number clash still fails the statement. Only rows that carry a `system_key` are skipped, and the S4 count check (l.556 to 561) raises if any row beyond the three new roots was skipped, because the count would then fall short. **Test:** an entity missing one base row other than the three roots fails the migration on the count check.
  - **A parent that resolves to nothing must raise.** A template row whose `parent_number` names neither a template row nor a base row is inserted today with `parent_id` NULL (l.292 to 296), which makes a stray root that no postcondition catches. Raise 23514 `chart template % row % has no parent` before the insert. The test plants such a template row.
  - **EXECUTE:** revoke `poly_owner`'s EXECUTE at the end of 0050, as 0036 l.138 did for `seed_chart`. The function is then reachable only through `entity_91_seed_chart`. A later migration that needs it grants it back inside its own file. This replaces S20's "poly_owner" with an exact list of the owner alone. `definers.json` records `execute: []`.
  - **gate-check.sql:** the `definers` list (l.95) gains `app.apply_chart_template(uuid,text)` and `app.seed_chart()` as `poly_journal`, `app.journal_line_postable()` as `poly_journal`, and `app.audit_provider_category_map()` and `app.audit_category_change()` as `poly_govern`. The gate then checks each one's owner and `prosecdef` on the box, and that no login role can execute it.

## 13. Addenda 5 to 7 (aa185e76 to c33f8681): delta review

No blocking points. The base sha is now c33f8681. S1 to S36 stand, with the renames below.

- **Addendum 5.** The names are what S8 and S10 asked for. The tagged-account parent lock is now a second line: `poly_app` holds no `UPDATE (parent_id)` (P3). So the test of its 23514 `ledger account % carries a tax tag; its parent cannot change` runs as a role that still holds the grant, the owner in the test harness. A `poly_app` attempt stays 42501 `permission denied for table ledger_account` (S8). Both are asserted.
- **Addendum 6 is a tightening, and I agree with it.** An allowlist of three shapes replaces a list of refusals, so a shape nobody thought of is refused by default.
  - **Shape (a)** relies on `ledger_account_custodial_fk` (0035 l.23, composite on `entity_id`), so the custodial is the entity's own. The invoker guard reads `custodial_account.account_type` under the manager's own RLS, which `custodial_account_select` grants.
  - **Shapes (a) and (b)** take the S25 suffix-form check (`P-NNN` under the parent, by prefix comparison, never by a regex built from a stored number).
  - **The refusals** listed in Addendum 6 each assert 42501 and the row-policy text (S7).
  - **The tax-authority accounts** stay refused until POLY-113 widens the table. That issue then needs its own security review of the new shape.
- **S37. What `ChartTree` (Addendum 7) gives a viewer: nothing new.**
  - Every `ChartRow` field comes from `ledger_account`, which a viewer reads under `visible_entities` (SECURITY §4.2.1, first row).
  - `custodial` comes from `custodial_account`'s `name`, `institution`, `account_type` and `number_mask`. A viewer reads the whole of that row today (`custodial_account_select`, 0036 l.13; matrix row "Read linked-account name and last-4"), and the table holds no secret column.
  - A full account number typed into a name is R-41's case. R-41 as signed already covers it, viewers and derived ledger names included, so `ChartTree` shows the same field to the same members and widens nothing.
  - `canEdit`, `canParent` and `canRename` are presentation only. The writes are enforced by the database (S7, S8, S9).
- **S38. 404 on `GET …/chart`.**
  - The route establishes membership before it reads: a non-member, an unknown entity, a malformed id and a locked seat get one `404 not_found`, as `provider-accounts/[pa]` does (S22).
  - It never infers "not a member" from an empty result. It never returns `200` with an empty `accounts`: every live entity holds at least the seven roots, so an empty answer would be a fault, logged as a 500.
  - It runs as `poly_app` in `withSession`, with no definer, and filters `entity_id` explicitly as well as through RLS.
  - **Tests:**
    - a viewer's `ChartTree` equals a manager's except `canEdit` and the edit flags;
    - a non-member, an unknown id, a malformed id and a locked seat each get 404, with byte-identical bodies;
    - another entity's account, holding a canary name, never appears.
- **S30, S32 and S17 carry over.**
  - **S30:** the `GET …/provider-categories` route is unchanged; only its page moves to `/transactions/rules`. The page loads through `+page.server.ts`, and `locked-routes.test.ts` sweeps it. A viewer sees the Rules page read-only, as `#bank-viewer` showed.
  - **S32:** it now binds `@poly/ledger/chart`, which replaces `@poly/ledger/categories`. The same "imports nothing" pin applies, with the same `layers.json` and `package.json` entries.
  - **S17:** applies to the bank text wherever it is now drawn.
- **The redrawn design** goes in the build review.

## Points for the lead to pick

- **P1** (ruling §6 l.142): add the database postability check of S12. Recommend yes.
- **P2** (ruling §7 l.147): `cleanBankText` cannot be called from `packages/import` (cycle); move `text.ts` down (S13).
- **P3** (ruling §4 l.101): revoke `poly_app`'s `UPDATE (parent_id)` rather than only widening the lock (S8).
- **P4** (ruling §4 l.104, §5 l.132): the shape trigger as ruled fails every entity creation; widen `poly_journal`'s column grant and seed parent-first (S6).
- **P5** (ruling §4 l.105): name the 23514 message.
- **P6** (S11): database CHECK on account names, with `custodialText` aligned. Recommend (a).
- **P7** (ruling §1 l.15): drop `tax_tag` SELECT for `poly_worker`. Minor.
- **§8 l.173 answered:** no bank text in audit; surrogate `map_id` on `provider_category_map` (S19, S21).
