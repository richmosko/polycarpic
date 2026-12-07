---
kind: review
issue: POLY-191
sub-issue: POLY-191b
author: seceng
base: f24963a7
reviews: architect-ruling.md @ 76487139
---
# POLY-191 seceng review of the architect's ruling

Read at f24963a7: `architect-ruling.md` (76487139) against `seceng-conditions.md` D1 to D58 (addenda 1 to 6), SECURITY §4.2.1, the redraw at cb49825e, and `apps/web/src/lib/server/rate-limit.ts`.

**Verdict: approved, on condition that the ruling adopts RR1 to RR6 below as a ruling addendum.** None of them reopens a design choice. Each one closes a gap between the ruling's text and what the conditions require.

## §9 departures

| # | Departure | Verdict |
|---|---|---|
| 1 | D12 gains a fourth refusal: an import entry's line on a custodial-linked account must be the locked account of a custodial its raw rows touch | **Accepted.** It is stronger than D12. It closes a transfer that skips matching (POLY-71) and an offset onto another bank's balance. It also refuses an offset onto a touched custodial's non-cash sub-account (marketable, fixed income), which is right while G7 is unbuilt. Test C stands, with its positive twin. |
| 2 | D5's text names `unposted` | **Accepted.** This is D55. |
| 3 | D39 read as select-all over the loaded rows (at most 500), sent in parts of at most 100 | **Accepted.** It matches addendum 6. RR6 makes the ruling adopt addendum 6 whole: the ruling's base (840dbce7) predates it. |
| 4 | D52's rule version travels as `?version=` | **Accepted.** The value is not secret, and the route validates it as an integer (400 otherwise). |
| 5 | D4 and D11 owned by `poly_journal` | **Accepted.** It is NOLOGIN and NOBYPASSRLS, and the role membership set does not change. RR3 and RR4 pin what it gains. |
| 6 | Bank details' description from `payee`, not `memo` | **Accepted.** `payee` is viewer-readable, NOT NULL, and the bank's own text. D57's reach is unchanged, and D21's canary test still covers the panel. My D57 named `memo` without checking what the adapters fill. |

**One further departure the ruling does not list.** D37's precedence gains "then the most recently created" before "the lowest id". **Accepted:** it can decide nothing this loop. Only `equals` rules exist, and the unique `(entity_id, match_kind, pattern)` lets at most one of them match a payee. The ruling records it in §9 so that POLY-197 inherits it knowingly.

## Required additions (RR)

- **RR1. Offset accounts must be postable, checked by the server.** §4 defines `postableAccounts` and drops 41 and 42 from the picker, but no route refuses a non-postable account sent in a request. The composite FK (G2) and D12's fourth line stop another entity's account and custodial-linked accounts. They do not stop `15` (Cash in Transit), `31` (Opening Balance Equity), `41`/`42` (realized gains, whose tie to `lot_match` §4 protects), or a root or nature parent.
  - Save (D45), every post basis (`rule`, `saved`, `chosen`) and the rule a create derives (D49) refuse an `offset_account_id` not in `postableAccounts(tx, entityId)`, read in the same transaction: 422 `invalid_account`, the same body as the FK case.
  - A rule whose account later stops being postable yields no suggestion on read.
  - Tests: a save and a post naming `15`, `31` and `41` each get 422 `invalid_account`, with no draft, rule or entry written. A positive twin uses `5`.
- **RR2. The rate limiter keeps every existing limit.** §5 replaces the one `PER_ACCOUNT = 10` with per-action limits. Every action that exists today keeps 10 per account and its per-address limit unchanged, and only the four new actions take D42, D45 and D52's numbers. The existing `rate-limit.test.ts` cases stay as they are; a new case asserts an old action still answers 429 on its 11th call.
- **RR3. The flip's shape.** `app.flip_raw_posted()` acts only when `OLD.entry_id IS NULL AND NEW.entry_id IS NOT NULL`, and updates only `NEW.raw_transaction_id` within `NEW.entity_id`. The policy reads exactly `raw_transaction_journal_flip … FOR UPDATE TO poly_journal USING (status = 'unposted') WITH CHECK (status = 'posted')`. `poly_journal` is granted `UPDATE (status)` and nothing wider on `raw_transaction`. Test: the function is attached only to `draft` (`tgfoid` → `tgrelid`), and a direct call fails.
- **RR4. Everything `poly_journal` gains is listed and pinned.** `check_import_entry`, `draft_link_own_entry` and `flip_raw_posted` read `raw_transaction`, `provider_account`, `ledger_account`, `draft` and `journal_line`. The ruling must name each new SELECT grant and its policy (`TO poly_journal` only), with no new grant to any login role. `02_rls_catalog.sql` pins the list exactly: a planted extra grant to `poly_journal` goes red.
- **RR5. Database refusals map by SQLSTATE and exact message.** Several refusals share 42501: the stamp, D11, D14, D16 and row security. The §4 mapping matches SQLSTATE plus the exact text, or the constraint name for 23503 and 23514. Anything unmatched is `failed`, answered 500 and logged as `web.error` `{type, code}`; never G6 by default. Test: a 42501 with an unlisted message (raised from a test-only trigger in a scratch schema) answers 500, not 422 G6.
- **RR6. Addendum 6 is adopted.** That is D39 amended (the 500-row load, parts sent in sequence, the client's stop on 429, on a role-change stop or on any non-200, and no automatic retry), and D58's tests 44 to 47. §8's "1 to 43" reads "1 to 47".

## Checked and agreed (no change)

- **Grants and policies.** D2 (nothing names `poly_worker`), D13, D17 (no DELETE on `draft`), D18, D19 amended (no UPDATE on `rule`), D21 (no route selects the payload), D44 (nullable account and memo, version bumped by trigger), the actor CHECK `= 'user'`.
- **Triggers.** Every trigger on `draft`, `rule` and the new ones on `journal_entry` is ENABLE ALWAYS. Their texts match D5, D10, D11, D12, D14, D16 and D28.
- **Routes and rules.** The answers per route match D25, D39, D40, D45 and D52. `create_rule` only on a single row and never in Post selected (D48). `chosen` is refused in Post selected (D36).
- **Client and pages.** The client boundary for `@poly/posting/checks` (D56) uses the existing confinement form, with a planted root import tested. The viewer load carries no name and no `actor_id` (D54).
- **Drafts and posting.** No draft is written on read; a group is never saved. The entry's custodial leg is built from the raw rows, and the request's `amount` is only compared (D12, D37).
- **The rename.** The migration touches only rows with the old status.
- **The ledger text CHECKs** are added as validating.

## Note for the architect (not a security condition)

§4 sets `base = native, no fx` on the locked and offset lines. For a raw row whose currency is not the entity's base currency, that books a wrong base amount, with G1 still balancing. A single-row post is not covered by the "groups are single-currency" rule. If no adapter in this loop produces a non-base currency, say so in the ruling and have confirm refuse any row in a currency other than the locked account's (G5 `currency`). Otherwise the rate source has to be ruled.

**Unconditional** (seceng, 2026-12-06): read at 71d1446e. The ruling with addenda 1 and 2 adopts RR1 to RR6, conditions addendum 6 and the currency ruling, and corrects RR4 with a new poly_journal grant and policy on `ledger_account`. Nothing is open.

**At 33157676 (ruling addendum 3, design bb813db7): approved with one condition, P1.** The refusal table, #post-many-stopped, the three-account picker (RR1), the 500 and 100 lines, `memoProblem` (display only, D56; the server's 400 rules), one text for Remove's 404 and 409, and "None from the bank" all match D1 to D58. The `posted` parameter needs one rule the addendum does not state:

- **P1. `posted` is a filter on the page's own entity, and a miss looks the same whatever its cause.** The load reads the extra `PostedRow` with `entity_id` equal to the page's entity, under the caller's RLS and D54's rules, and only for a raw row in status `posted`. RLS alone is not enough: a manager who is also a member of a second entity could otherwise pull that entity's row onto this page.
  - The parameter is validated as a uuid before any query; anything else is ignored, never a 400 or a 500.
  - A malformed id, an unknown id, another entity's id (the caller a member there or not), and an `unposted` row all give the same answer: the page loads as it would without `posted`, with no extra row.
  - A non-member of an entity never has it as the page's entity (condition 3 at fbbd00b6), so `posted` is only ever read within an entity the caller belongs to.
  - A viewer gets the row as D54 shapes it: "A manager", no name and no `actor_id`.
  - The value is never echoed into the page.
  - Tests (qa): one case for each of these misses, asserting a response that matches the load without the parameter; the viewer case; a non-member, 404; the positive case, a manager's own posted row past the latest 100 returned with name, `postedAt` and `journalId`.

**Unconditional** (seceng, 2026-12-06): read at d3f956de. Ruling addendum 4 adopts P1 word for word, and the ruling with addenda 1 to 4 and the design at bb813db7 leave nothing open.

**Unconditional** (seceng, 2026-12-06): read ruling addendum 5 at 1b0540e4 against the design at e0fb0a7c and conditions addendum 7 (56f5eb47). It matches addendum 7: `draft_line` with its CHECKs (cents only, nullable account with the FK kept), D12 per row with `zero_amount`, D60 with conditions (a) to (c), the re-issued Row and save shapes, Q6 = A on inline Post and Post selected, and the grants. `definers.json` goes from 98 to 99. Section 8 plus tests 48 to 57 cover the wrong-build list; qa takes the values in test 48 from addendum 7. The design shows a split row as Review only and allows Save draft out of balance. Its refusal texts carry no database text. Its "line to a bank account" refusal is reachable only past RR1, which is harmless.

**Confirmed at dd40b713** (ruling addendum 6, the same content as 4111c76a, seceng, 2026-12-06). D44/L5 and D10 hold, and nothing in addendum 6 widens a grant or a definer. Two test notes for qa, which are not conditions on the ruling:
- **(a)** The three bump triggers each get their own case. A manager's multi-row INSERT of lines raises `version` by exactly 1. A manager's DELETE of a line raises it by 1. An UPDATE as owner raises it by 1. The catalog pins all three as ENABLE ALWAYS (`tgenabled = 'A'`).
- **(b)** `raw_transaction_40_import` returns before any read when `NEW.status <> 'posted'`, so an ingest INSERT, the worker's included, reads nothing. Test 3 of D10 is now reachable: as owner, flip a raw row to `posted` with no draft, and COMMIT fails with `raw transaction % is posted without an entry` (23514).

**Confirmed at 086fce5c** (ruling addendum 7, DTOs; seceng, 2026-12-06):
- **(a)** camelCase throughout. My snake_case names in D36, D40 and D52 map one to one onto it.
- **(b)** No DTO carries the payload: `bank` comes from columns only (D21, D57). A viewer gets `accounts: []` and `postedBy {kind: 'manager'}`, with no name and no actor id (D54). A name appears only as `{kind: 'member'}` from current members, in `PostedRow` and in an `already_posted` result (G4-b, D40 amended). `RuleRef.pattern`, `source.provider` and `canPost` show a viewer nothing beyond what it already reads; `canPost` and `ready` are display hints the server re-checks.
- **(c)** G5 `not_cents` is accepted. A sub-cent raw amount would otherwise be shown rounded by `money` and posted unrounded.
- **(d)** The saved basis is `line`, a single `ManagerLine`. The singular makes Q6 = A structural: a multi-line basis cannot be expressed. It must equal the one stored line exactly. My D36 and D60 text "`lines` with exactly one" reads as `line`.
- Inline Post now uses the dialog route with the row's one displayed line. That still posts exactly what was shown. Staleness is `draftVersion`, the rate is the dialog's 60 a minute, and a crafted request posts only lines its sender supplied, so Q6 = A's concern (lines posted unseen) does not arise.

**Confirmed at 986613be** (ruling addenda 8, 9 and 10; seceng, 2026-12-06), with one condition:
1. **The xmin skip suppresses only the version increment.** `draft_10_stamp` stamps `actor_kind` and `actor_id` on every UPDATE that leaves `entry_id` unchanged, whether or not the bump is skipped. The actor then never depends on which identity wrote the row first in a transaction. Test: in one transaction, two writes to a draft leave `version` +1 and the actor of the second write.

Read, with nothing further:
- **Addendum 8.** The inline-Post basis, the 200 on rule DELETE, the single `line`, the per-address limits and B's rules (never under, over is acceptable, D60 never bumps, the fault test) are as answered. The rule basis carries `accountId`, so D37 compares the account too. `rule_20_version` is invoker and ENABLE ALWAYS. `displayName` is read under the reader's RLS, from the same cleaned `payee` a viewer already gets, and its quoted-pattern fallback is D31-checked text.
- **Addendum 9.** `accountPaths` is RLS-bound, and it drops unknown or foreign ids silently. `journalRefusalGate` maps only by SQLSTATE plus exact text, or by constraint name. Its `null` becomes 500 `failed`, and the database text never reaches the client (RR5).
- **Addendum 10.** `accountType` is a column viewers already read: no grant, policy or definer. `blocked` is a hint computed by the server. The post route re-derives G5 itself, with the trigger as the backstop.

**Confirmed at e339ec7c** (ruling addendum 11, decision 15 = form C; seceng, 2026-12-06). Condition 1 (the actor stamped on every UPDATE) is met. The skip needs both the 64-bit id and the transaction's start time to match, so a stale value cannot skip a bump, even after a logical restore. `poly_app` has no write on either column, pinned with `has_column_privilege`. The values the trigger writes override any value sent. Rule DELETE answers 200 `{}`. One test note for qa, not a condition: an UPDATE that sets `entry_id` (a post), done as owner with hand values for `bumped_xact` and `bumped_at`, keeps the OLD values. That covers the non-bump path of "a value sent never survives".

**Confirmed at fbbd00b6** (ruling addendum 12 and the permission matrix rows; seceng, 2026-12-06), with three conditions. The matrix's shape check has not run (it runs in the container suite only).
- **§4's G6 row** now agrees with RR5:
  - the three stamp texts are unmapped, so they answer 500 `failed` with `web.error`;
  - G6 is row-security 42501 on `journal_entry`, `journal_line`, `draft` and `draft_line`, or `posting date not allowed`.
- **The rows** are right as ruled: `read-drafts-rules` (all three roles allowed), `draft-write` with `draft_line` added, `chart-rules-edit` with a rule insert, `rule-auto-post-opt-in` inactive.

Conditions:
1. **Outsider probes must not pass vacuously.**
   - The `draft_line` and `rule` insert probes take their target ids from a SELECT run under the prober's own RLS. For the outsider, that SELECT returns nothing, so the "deny" proves no write policy.
   - The probes bind the seeded ids instead (`:draft`, `:account`, `:raw`, from `tests/db/helpers/matrix.ts`), so the outsider's denial comes from the INSERT policy's WITH CHECK, the same as the viewer's.
   - The `draft` update probe meets the same bar through a row the outsider cannot see. It stays as written, but the harness must count 0 rows as deny there.
2. **Every write grant is probed.** `draft-write` adds a `draft` INSERT probe (the seed gives each entity a second raw row with no draft) and a `draft_line` DELETE probe. `chart-rules-edit` adds a `rule` DELETE probe. Each is allowed for manager and owner, and denied for viewer and outsider. As written, three granted commands go unprobed.
3. **Routes are not in the matrix, so the route tests carry their own role table.** Each of the four write routes is tested for each role:

   | Route | viewer | non-member | manager | owner |
   |---|---|---|---|---|
   | `drafts/post`, `drafts/post-selected`, `PUT drafts/{id}`, `DELETE rules/{id}` | 403 `forbidden`, nothing written | 404 `not_found`, nothing written | 200 | 200 |

   The page load is tested too. A viewer gets `canPost: false` and `accounts: []`, with D54's posted-by shape. Each D25 test names its route. The non-member's page load is ruled in the entry below.

**Addendum 12, second part (9fc18961 on origin, the same content as 1bb9b4ba; the liability index withdrawn): confirmed, with condition 4**
A counted lookup that fails closed in both places meets D12.
- **Why.** D12 needs the locked leg to be one account, chosen by the data and never by the build. "Exactly one, else none" gives that without the index.
- **The database is the authority.** If the screen and the database disagree, the post is either refused, or merely held back:
  - **web finds one, database finds two:** G5 at COMMIT, no entry;
  - **web finds two, database finds one:** the row shows as blocked when it could post. That costs availability only.
- **The second liability sub-account cannot be used as a bank leg either.** It carries the custodial account's id, so RR1 refuses it as a manager's line.
- **Wrong builds:**
  - `LIMIT 1`, or an ORDER BY, in `check_import_entry`, which posts against whichever of two accounts the plan returns;
  - a count with a predicate the other side lacks, so the two sides count different rows;
  - a web lookup that returns one of two.

Condition 4: **one predicate, tested so a pick cannot pass.**
- Both `lockedLegAccounts` and `check_import_entry` count exactly `entity_id = E AND custodial_account_id = C AND class = 'liability'`, with no other filter, and use the leg only when `count(*) = 1`.
- **Tests:**
  - (a) As owner, add a second liability sub-account under a card. Then a manager's bank line on the first account, posted through the database with the app's checks absent, fails at COMMIT with `raw transaction % has no custodial account`. A bank line on the second account fails the same way. With both cases, a `LIMIT 1` build passes one of them, so this test bites.
  - (b) The same card loads `blocked: 'unmapped_account'`, and `lockedLegAccounts` returns no entry for it, never one of the two. A dialog post gives 422 G5 and writes no entry; the raw row stays unposted.
  - (c) A card with no liability sub-account behaves the same as (a) and (b).
  - (d) A card with exactly one liability sub-account posts as before.
  - (e) `custodial-ledger.test.ts:154` stands unchanged.

**The non-member's page load (ruled; it replaces P1's "the page's 404" and condition 3's "no rows" line).**
- The Transactions page takes its entity from the layout's `resolveEntity`, which chooses only among the caller's own entities. A foreign entity is never current, so no 404 arises. The rule is "nothing of that entity, anywhere".
- X is an entity the test user does not belong to. X is seeded with a raw row, a draft with a line, a posted row and a rule.
- **Tests:**
  - (a) **No current entity.** The web gives every signed-in user a Person entity, so this case is tested at the layout load, in the db load test: the real layout and page loads run with no hooks, for a user with no memberships, with `entity=<X>` in the URL and the hint set to X. `data.review` is exactly `null`, not an empty object or empty lists, and (c) holds.
  - (a2) **Through the running server, a user whose only entity is an empty Person** loads `/transactions?entity=<X>`, with the hint cookie set to X:
    - status 200;
    - the current entity is her Person;
    - `forReview`, `posted` and `accounts` hold only her Person's own rows: none, apart from the Person's own chart accounts;
    - `counts` are `{forReview: 0, posted: 0}`.
  - (b) **A member of her own Person A only, which has its own bank row**, with the same URL and cookie:
    - status 200;
    - the current entity is A;
    - every `forReview` and `posted` row, every account in `accounts` and every rule belongs to A;
    - `counts` equal A's own counts.
  - (c) **In every case, nothing of X appears in the serialized response** (the page's `__data.json`, and the HTML):
    - X's entity id;
    - its raw row id and payee;
    - its draft line's account id and path;
    - its rule id and pattern.
  - (d) **Adding `&posted=<X's posted raw id>`** changes nothing in (a), (a2), (b) and (c).

**Ruling addendum 13 (row order) read at 3cf0f72e: no security condition.** Both orders read only stored columns of rows the caller already gets, under the same RLS and entity filter. The window runs over the entity's own posted rows. No hidden value orders the list, so the order discloses nothing, and a random id only breaks ties. The Posted amendment, read at 7365d21b, raises no condition either: the in-memory sort uses only `PostedRow` fields every reader already gets (date, `journalNumber`, payee, amount, id), and the P1 row joins under P1's own rules.
