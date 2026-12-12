# POLY-211 inventory: manual journal entry (architect)

Read against the tree at `ada08148`. Line numbers are at that sha. Nothing here is a ruling; the ruling follows once ux-designer's open points and §9's are settled.

## 1. The criteria against the tree

| # | Criterion | State | Where |
|---|---|---|---|
| 1 | A manager posts 2–50 balanced lines; viewer and non-member refused with code and message | **part-met** | The database side holds (§2). No route, no screen, no 50-line cap (`MAX_LINES = 500`, `packages/ledger/src/index.ts:49`), no refusal mapping for this path. |
| 2 | Opening balance in one step, against Opening Balance Equity | **open** | OBE exists on every entity (§5) and the line trigger admits it; `postableAccounts` excludes it (`reads.ts:63–71`). No flow. |
| 3 | Correction by reversal + new entry (`correctEntry`) | **part-met** | `correctEntry` exists (`index.ts:171–200`) with database backing (§2). No caller anywhere in `apps/` or `packages/` (grep at ada08148). Four gaps in §2.3. |
| 4 | Who posted it; import gates restated | **part-met** | Who posted: **met in the database, no migration** (§2.2). The gate list is §3. |
| 5 | Inactive and unpostable accounts take no hand line; reversal exempt | **part-met** | `journal_line_12_postable` refuses inactive and most system accounts for every inserter, reversals exempt (`0052:289–325`). It is wider than "the postable rule" (§4): a hand line on a custodial account, Cash in Transit or the realized-gains accounts passes the database today. |
| 6 | Year-end: how income and expenses reach equity | **part-met** | Already ruled computed-on-read (POLY-210 ruling §7; DECISIONS 2026-12-10; ARCH l.616), with this criterion to bring it back if manual entries change the answer. §7 below. |
| 7 | Screens designed first | **open** | ux-designer, in parallel. Existing DESIGN text that already describes this flow is listed in §8. |

## 2. `postEntry` and `correctEntry`

### 2.1 What they take

- `postEntry(tx, {entityId, postingDate, description, sourceRef?, lines: [{accountId, currency, nativeAmount, baseAmount, fxRate?, memo?}]})` → `{id, entityId, journalNumber, postingDate, actorKind, actorId, reversesEntryId, replacesEntryId}` (`index.ts:20–46`, `140–146`).
- Package checks before any statement (`index.ts:85–98`): 2 to 500 lines; date `YYYY-MM-DD` and a calendar date; description and memo free of control and bidi characters; amounts `^-?\d{1,16}(\.\d{1,4})?$`; fx rate; base amounts sum to zero. Each refusal is a `LedgerInputError` with a code (`errors.ts:6`).
- `sourceRef` is passed through by the caller. The route must set it: `'import'` on an entry with no draft is refused at commit (`journal entry % is linked to no draft`, `0052:185–187`).
- `correctEntry(tx, originalId, replacement | null)` → `{reversal, replacement}`: reads the original under the caller's RLS, refuses a reversal (`is_reversal`) and an already reversed entry (`already_corrected`), writes the mirror reversal dated as the original, then the replacement with `replaces_entry_id` (`index.ts:171–200`).

### 2.2 Database guards that already hold for a hand entry (every inserter, `ENABLE ALWAYS` where noted)

| Guard | Object | Text (SQLSTATE) |
|---|---|---|
| Signed-in session only | `journal_entry_stamp` (`0042:324–360`) | `no user in context`, `journal entries need a signed-in user` (42501) |
| Manager on the entity, before the counter is touched | same | `new row violates row-level security policy for table "journal_entry"` (42501) |
| Posting date hook | same; `app.posting_date_allowed` is `SELECT true` (`0034:126–129`) | `posting date not allowed` (23514) — never fires today |
| A reversal cannot be corrected | same | `a reversal cannot be corrected` (23514) |
| Actor forced: `actor_kind = 'user'`, `actor_id` = the marker's user; `poly_app` has no grant on the columns (ARCH l.618, SECURITY A-5) | same, `0042` l.38–39 of the function | — |
| Gapless number | same | `no journal counter for entity %` (P0002) |
| ≥2 lines, balanced, at commit | `check_entry_balanced` (`0034:241–263`) | `journal entry % has fewer than two lines`, `journal entry % is not balanced` (23514) |
| Line joins only its own transaction's entry; manager | `journal_line_open_entry` (`0034:215–237`) | `journal entry % is posted` (42501) |
| Same-entity account and entry | composite FKs (`0033:78–82`) | 23503 `journal_line_account_fk` |
| Reversal mirrors its original | `check_reversal_mirror` (`0034:189–212`) | `journal entry % does not mirror %` (23514) |
| Reversed once, replaced once | unique keys (`0033:23–24`) | 23505 `journal_entry_reverses_entry_id_key`, `…_replaces_entry_id_key` |
| Postable line | `journal_line_12_postable` (`0052:289–325`) | `journal line posts to account %, which takes no postings` (23514) |
| Append-only, chain at commit | `0042`, `0052:436–497` | — |

**Who posted.** `journal_entry.actor_id` (NOT NULL, FK to `user`) is the poster, stamped by the database. `EntrySummary.actorId` already carries it (`reads.ts:94–121`). Names come from `app.my_entity_members()` for a manager; a viewer sees "A manager" and a departed member "A former member" (POLY-191 ruling §5). **This loop needs no migration for "who posted it".** Whether it needs one at all is §4's question.

### 2.3 Gaps in `correctEntry` a route will hit

1. An unknown or invisible original throws a plain `Error` (`index.ts:181`): a 500 unless the route maps it. A non-member and an unknown id must get the same 404.
2. `originalId` is not checked as a uuid: a malformed id reaches Postgres as 22P02.
3. Two concurrent corrections of one entry: the second fails on 23505 `journal_entry_reverses_entry_id_key`, which `journalRefusalGate` does not map (`errors.ts:31–46`), so it is a 500, not a 409 `already_corrected`.
4. The reversal's description is `Reversal of <uuid>` (`index.ts:188`); POLY-189 F5 sends it to ux-designer.
5. A viewer passes the read (viewer can select) and is refused at the stamp with the row-policy text; a non-member fails at the read. The route must tell 403 from 404 by the caller's role, as the other routes do, not by the database text.

## 3. Criterion 4: the import gates for an entry with no raw row

Sources: POLY-191 ruling §3, §4 and Addendum 1 RR5 (`reviews/POLY-191/architect-ruling.md:46–67, 85–94, 254–270`); POLY-65 ruling §6 and Addendum 2 P1 (`reviews/POLY-65/ruling.md:134–142, 281–283`); ARCH §3.2a (l.640–656), which already says G3–G5 do not apply to a manual entry and G1, G2, G6, G7 do.

| Gate / rule | For a hand entry | Note |
|---|---|---|
| G1 balanced, ≥2 lines | **holds** (package + `check_entry_balanced`) | Restated: 2 to 50 lines at the route (package allows 500). |
| G2 same-entity account | **holds** (composite FK) | |
| G2 postable account (POLY-65 P1, POLY-210 §3) | **restated** | P1 lives in `check_import_entry`, which returns early for an entry with no draft and no `import` marker (`0052:183–189`). Only the line trigger applies, and it is wider than the predicate (§4). |
| G3 entry date = the raw rows' bank date | **does not apply** | Restated as: a calendar date, and `posting_date_allowed` (always true). Whether the route bounds the date (future, far past) is open (§9). |
| G4 linked: D10 marker, D11 own-transaction link, D14 frozen draft, raw flip | **does not apply** | One part holds in reverse: the route must never send `sourceRef: 'import'`. |
| G5 custodial leg locked; Q3 "no line on a custodial account the rows do not touch" | **does not apply as written** | Q3 existed so a line could not move a second fed account's balance outside matching (POLY-71). A hand entry has no rows, so the database admits a line on any custodial account. Whether a hand entry may touch a fed account is open (§9, design point 2). |
| G6 manager, actor forced, `posting_date_allowed` | **holds** (stamp) | |
| G7 securities line carries a lot | **does not apply yet**: no lot table exists (`packages/securities/src` has only `index.ts`; no lot migration) | ARCH l.654 says G7 binds manual entries. Until lots exist, a hand line on a securities nature account breaks the future lot tie (ARCH "Lots tie to the ledger"). Open (§9). |
| Currency (POLY-191 Addendum 1: USD only, base = native) | **restated** | `journal_line.currency` is not tied to the account's currency (POLY-189 O11). A hand entry is the first path where a person types it. |
| RR5 refusal mapping (`journalRefusalGate`) | **restated** | Maps texts to import gate codes; `posting date not allowed` maps to G6 `not_manager` (`errors.ts:45`). The hand route needs its own code table in the ruling, exact texts included. |
| D16/C-23 actor stamp | **holds** | |
| D21 no payload read; D10–D14, D44 draft rules | **do not apply** | |
| Rate limit (D42) | **restated** | A new `LimitedAction` (`rate-limit.ts:6`). |
| POLY-65 S24: replacement not exempt from the postable rule | **holds** | |

## 4. The postable rule, the inactive column and the reversal exemption (POLY-210, 0051/0052)

- **0051** adds `ledger_account.inactive_at`. **0052 §4** rewrites the line trigger and P1.
- ARCH l.613 and POLY-210 ruling §3 say one predicate is written three times and kept identical. **They are not identical for a hand entry.**
  - `postableAccounts` and P1: no custodial, a parent, active, and either tagged income/expense with no system key, or asset/liability/equity with no system key or `suspense` (`reads.ts:66–69`, `0052:273–279`).
  - `journal_line_12_postable`: refuses a system key outside (`suspense`, `cash_in_transit`, `opening_balance_equity`, `st_gain`, `lt_gain`), an inactive account, and an untagged income/expense account under a category group (`0052:303–323`).
  - So the trigger also admits **custodial accounts, Opening Balance Equity, Cash in Transit, and 4100/4200 realized gains**. For imports P1 and G5 close the gap; for a hand entry nothing does.
- **How a hand line meets the rule.** Inactive: refused by the trigger, same text. Unpostable non-system accounts (roots, groups, nature parents, untagged categories): refused. OBE: admitted by the trigger, excluded from `postableAccounts`, so criterion 2 needs a named exception in the app predicate.
- **Reversal exemption.** Every refusal of the line trigger is skipped for a line whose entry has `reverses_entry_id` set (`0052:319–322`); a replacement is not exempt. So a correction of an entry whose account has since gone inactive reverses, but the replacement cannot use that account.
- **Consequence for the ruling.** To hold "an account the postable rule refuses takes no hand-posted line" in the database, as ARCH says every gate is, the hand entry needs a marker (e.g. `source_ref = 'manual'`) and a deferred check like P1 on it. That is a migration. Without it the rule holds in the app only.
- Small finding: `PostableAccount.class` is typed `'asset' | 'income' | 'expense'` (`reads.ts:11`) though POLY-210 made liability and equity accounts postable. A hand entry's picker shows both.

## 5. Opening Balance Equity

- Every entity holds it: `3100 Opening Balance Equity`, class equity, credit, `system_key = 'opening_balance_equity'`, parent `3000 Equity`, in the `base` template (`0050:36`). `seed_chart` applies `base` to every new entity before its type's template (`0050:347–361`); 0050's postcondition refused to finish unless every live entity held each of the 17 base accounts exactly once (`0050:582–586`).
- It cannot be removed or made inactive (system account: `0052:372`, `0052:427`), and the shape guard refuses a child under it (`0052:90`).
- **An entity whose chart lacks it** cannot arise through the app or a migration since 0050. If one did, the route's lookup by `system_key` would find nothing; the ruling gives that a refusal text rather than a 500.
- Equity side: OBE is posted equity, so it shows on the balance sheet as a posted line beside the computed Retained earnings and Net income (§7). An opening balance on an income or expense account would fold into computed Retained earnings for the years before; whether the form offers income/expense accounts at all is a design point.

## 6. Routes, loaders, matrix and standing guards

**Existing pieces this write path touches.**
- No route posts a hand entry or a correction. Registry: 34 routes today (`apps/web/src/lib/api/registry.ts`, count of `path:` at ada08148).
- `apps/web/src/routes/general-ledger/+page.server.ts` loads `chartTree` only; the Journal entries tab is a placeholder (POLY-206).
- `apps/web/src/routes/transactions/+page.server.ts`: the Posted tab lists raw rows joined to `draft.entry_id` (`packages/posting/src/list.ts:203–211`). **A hand entry appears on no screen today.** Design point 1.
- Permission matrix (`packages/tenancy/permission-matrix.json:425–449`, SECURITY §4.2.1 l.531): row `post-split-group-correct`, "Post, Split, Group, + New entry, Correct entry", viewer deny, manager and owner allow, insert probes on both journal tables. No new row is needed; its note names G4 and G5, which do not bind a hand entry, and is reworded.

**Standing guards a new route trips.**
- `apps/web/src/lib/api/registry.test.ts:24–45`: every `+server.ts` handler registered, `openapi.json` regenerated (`apps/web/scripts/openapi.ts`), each path parameter declared, only health public.
- Journal-SQL lint (`layers.json` `journalSql`; `tests/layers/journal-sql.test.ts`): any new read of entries (a list for the Journal entries tab, or the correction trail) lives in `packages/ledger/src/`.
- Layers: web may import `@poly/ledger`; `@poly/posting` root stays server-only (`layers.json` `serverOnly`).
- Set-cookie: `apps/web/src/hooks.server.authtree.test.ts:30–41` pins one Set-Cookie writer in `hooks.server.ts`; a route that sets no cookie trips nothing.
- Tokens: `apps/web/src/tokens.test.ts`: no colour literal outside `app.css`; new page CSS uses tokens.
- Rate limit: `LimitedAction` union (`rate-limit.ts:6`) and its test.
- If a migration lands: `packages/db/sql/definers.json`, `infra/postgres/gate-check.sql` trigger list, the pgTAP catalog pins, the `pg_policies` pin of POLY-210, `DB_AREAS` for a new `tests/db` file, and the closing step that runs every `tests/db` file locally once (DECISIONS l.1438). New pages add the whole e2e suite locally once.

## 7. Criterion 6: how a year's income and expenses reach equity

**What the tree holds.** No closing entry exists, and nothing can post one: the stamp refuses any entry not made by a signed-in user (`0042`, `journal entries need a signed-in user`), there is no Retained Earnings account (the base chart's equity holds only `3000 Equity` and `3100 Opening Balance Equity`, `0050:35–36`), and `posting_date_allowed` always answers true. The decision on record (DECISIONS 2026-12-10, ARCH l.616) is computed on read, and the read itself is POLY-206's, not built. The tax close (ARCH §3.5, l.1120–1150) is a separate thing: it posts a tax accrual each period and never moves income to equity.

**Option A: computed when the balance sheet is drawn (the rule today).** Income and expense accounts keep every line they have ever had. When the balance sheet is drawn, two extra lines are worked out on the spot: "Retained earnings" (all income minus all expenses dated before 1 January of the current year) and "Net income" (the same from 1 January to the report date). Assets minus liabilities then equals equity on any date with no job to run. In this codebase it costs nothing now: POLY-206's Balance sheet adds one query that sums income and expense lines split at 1 January, and a test that the books balance. POLY-63's net worth is assets minus liabilities and needs neither line. A hand entry dated last year, or a correction of last year, simply shows up in Retained earnings the next time the page is drawn. The cost is a read that grows with the years of history (unmeasured; a cache can come later without changing the books).

**Option B: posted closing entries.** At each year end the system writes a journal entry per entity that empties every income and expense account into a Retained Earnings account. In this codebase that needs: a migration adding a Retained Earnings system account to the base chart and every live entity (the 17-account postcondition becomes 18, the line trigger's list widens); a way for the system, not a person, to post (the stamp refuses that today, so a new identity kind and seceng's conditions); a fiscal-year setting; and a rule for entries back-dated into a closed year. Manual entries make that last part the hard one: they are the main way an entry is dated into the past, and with no period lock (not built) every such entry after a close leaves the close wrong until it is re-run, as the tax close handles with revisions. POLY-206's register and income statement must also hide the closing entries, and each one adds to the hash chain.

**Recommendation: keep A; manual entries do not change the answer, they strengthen it.** A gives the right balance sheet on every date, whatever is back-dated or corrected, with no job, no new account, no system poster and no period lock. B's costs all grow with manual entries, since each back-dated one reopens a closed year. B becomes worth revisiting only together with period locking, which the PRD defers. One thing for the screens: a manager can now post by hand to an equity account they added (POLY-210 made it postable), including one they name "Retained earnings". Nothing double-counts, but the balance sheet would show their account beside the computed line of the same name. The ruling can refuse that name or leave it; it is a design question, not a ledger one.

## 8. The umbrellas: faults this loop hits or should fold in (not fixed here)

**POLY-189 (Ledger follow-ups 1).**
1. U2: the database does not require a replacement to carry a matching reversal. `correctEntry` writes both, but a hand route is a second caller; fold in or keep the route the only path.
2. F5: reversal text `Reversal of <uuid>` goes to ux-designer. **Hit directly**: fold in.
3. O11: `journal_line.currency` not tied to the account's currency. **Hit**: a typed hand line is the first path that can carry another currency.
4. U5: no idle-in-transaction or lock timeout for `poly_app`; a hand post holds the counter lock as an import does. Not made worse.
5. POLY-200: the 200-line post sits at the 1.25 limit; a 50-line hand entry is under it. Not hit.
6. The `pg_proc.prosrc` pin for guard functions (POLY-210). **Hit if this loop replaces a guard function**: fold in for the ones it touches.
7. The ENABLE ALWAYS gate-check step. Hit only if a migration adds a trigger.

**POLY-206 (General Ledger screens).**
1. The Journal entries tab and the entry popover are POLY-206's. A hand entry and a correction need a place to be seen and a "Correct entry" control. **Overlap: design point 1.**
2. The Balance sheet's computed Retained earnings and Net income (§7) are built there, not here.
3. "Each linking to its full entry with any correction trail": the trail read is shared with this loop's correction screen.

**POLY-187 (tooling).** Nothing this loop hits beyond the closing steps of §6 (local `tests/db` run on a migration, local e2e run on new pages). The db job is now three shards (POLY-214).

## 9. What the design must answer before I rule

For ux-designer (who sends its own list), and for the lead to carry where it is the Principal's:

1. **Where a hand entry is seen and corrected.** The Posted tab lists only imported rows (`list.ts:203–211`) and the Journal entries tab is POLY-206's placeholder. Either this loop builds a minimal Journal entries list (and takes that part of POLY-206), or the Posted tab learns to list entries with no raw row. DESIGN l.333 says a manual entry is "a Posted row like any other".
2. **Which accounts the picker lists.** The app predicate plus OBE? Custodial (fed) accounts: DESIGN l.335's duplicate warning assumes hand legs on them; allowing them reopens the risk G5/Q3 closed. Cash in Transit, 4100/4200 realized gains, and securities nature accounts (G7, no lots yet)?
3. **Duplicate warning and "Match to that entry" (DESIGN l.335–336): in or out.** Match links an import to an existing committed entry; D10 and D11 refuse that today (`check_import_entry`, `draft_link_own_entry`), so it needs new database rules. I recommend out of this loop.
4. **Opening balance form.** One step: account, date, amount, posted against 3100. Where it starts (chart row, account creation, New entry). Sign by class (asset debit, liability credit). One per account, or any number? Income and expense accounts offered?
5. **Which entries can be corrected.** Hand entries only, or imported ones too? For an imported entry the raw row stays linked to the reversed original; ARCH l.656 says the replacement keeps the custodial lines unless re-linked.
6. **Reverse with no replacement.** `correctEntry` allows it; ARCH keeps `reverseEntry` internal and the UI never offers "reverse". Is an empty replacement offered?
7. **Texts.** The reversal's description (POLY-189 F5); each refusal's message, written exactly, for every code the route answers.
8. **Amount entry.** Debit/credit columns or signed; 2 decimals on screen against the ledger's 4; currency fixed to USD.
9. **Bounds.** 2 to 50 lines (the copy at 50); date bounds, given `posting_date_allowed` is always true (future dates? before the entity existed?); description required or optional (≤500).
10. **Who posted, shown where.** Names for a manager, "A manager" for a viewer (POLY-191 decision 10), on whatever list point 1 settles.
11. **A user-made equity account named "Retained earnings"** (§7): refuse, warn, or allow.

## 10. Sizing

- **Migrations: probably one** (0053), and none for "who posted". It is needed if the ruling holds the hand-entry account rule in the database (a `manual` marker and a deferred check like P1), and the currency tie of POLY-189 O11. My recommendation is to hold both in the database, as every other gate is; that is the ruling's call after point 2. A migration adds the local `tests/db` run to the closing steps.
- **Routes: two writes**, registry 34 → 36: `POST /api/v1/entities/{id}/journal-entries` (a new entry; the opening balance is the same route or a variant, per point 4) and `POST /api/v1/entities/{id}/journal-entries/{entryId}/correct`. Plus one read if point 1 lands a Journal entries list (→ 37), its SQL in `packages/ledger`.
- **Screens: three or four**: the New entry modal, the opening balance form (or a mode of the modal), the Correct entry modal, and the list of point 1 if it is this loop's. New pages add the whole e2e suite locally once.
- **Package work**: `packages/ledger` (route-facing wrappers with the 50-line cap, the correction gaps of §2.3, the OBE lookup, the entry list read if any); `apps/web` routes, schemas, rate-limit actions, openapi; the matrix note.
