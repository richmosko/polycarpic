---
id: POLY-191
title: Import drafts and confirm
status: done
milestone: POLY-M2
parent: null
blocked_by: [POLY-64]
assignee: backend-lead
paths: [packages/posting/**, packages/import/**, packages/ledger/**, packages/db/**, packages/ui/**, apps/web/**, apps/worker/**, infra/postgres/gate-check.sql, tests/**, layers.json, eslint.config.js, apps/*/package.json, packages/*/package.json, pnpm-lock.yaml, package.json, pnpm-workspace.yaml, .gitignore, process/cairn/reviews/POLY-191/**, .github/workflows/**, infra/ci/**, scripts/layers/**, docs/ARCH/**, docs/SECURITY/**, docs/DESIGN/**]
estimate.cost_usd: "255.00"
labels: []
priority: P1
pr: https://github.com/richmosko/polycarpic/pull/201
created: 2026-12-06
updated: 2026-12-06
---

Imported raw rows become draft entries that are reviewed and confirmed into the ledger. Rows group into one entry only within a single bank date (G3); confirm enforces gates G1 to G6 and posts through `@poly/ledger`; simple rules pre-fill account and category. Tables `draft` and `rule` land here (L4 `packages/posting`). PRD §4 Story 2. Split from POLY-64 on 2026-12-06.

## Acceptance criteria

- [x] Each raw row yields at most one draft line; re-running the draft step creates no duplicate draft. — tests/db/posting-save.test.ts: "stores the lines and memo under the saver and answers the new version; saving again replaces them, one draft row" (decision 1's form)
- [x] Transactions group into one entry only within a single bank date (G3). — tests/db/posting-gates-db.test.ts: "a group holding two bank dates fails whichever date the entry takes"; tests/db/posting-post.test.ts: "G3: a group over two bank dates", and the positive "a group: one entry, a bank line per transaction in request order, then the manager's lines; the default description names the count and date"
- [x] Confirm enforces gates G1 to G6 (ARCH §3.2a) and posts through `@poly/ledger`. A failing gate leaves the draft unposted and says which gate failed. — tests/db/posting-post.test.ts: "G1: out of balance by a cent (test 53); the balanced twin posts", "G2: a line with no account", "G3: a group over two bank dates", "G5: an unmapped bank account, a crypto wallet, another currency, sub-cent digits and $0.00", "a viewer is 403; a non-member, an unknown row, another entity's row and a bad entity id are 404; a group with one bad row posts none" (G6), "posted twice: the second is 409 already_posted, one entry (test 22)"; tests/db/posting-gates-db.test.ts: "an entry marked 'import' with no draft is refused; the same entry unmarked commits" (G4); tests/layers/journal-sql.test.ts: "poly/journal-sql-in-ledger reports" (only @poly/ledger names the journal tables)
- [x] In the same transaction (owned by `posting`) the consumed raw rows flip to `posted` and the entry's `source_ref` links them; a posted raw row then refuses UPDATE and DELETE. — tests/db/posting-gates-db.test.ts: "commits, flips the bank transaction and leaves the draft linked", "as the table owner, flipping a bank transaction to posted with no entry fails at COMMIT (D10 third text)", "a posted row refuses UPDATE and DELETE"; tests/db/posting-post.test.ts: "with no saved draft, the dialog's lines post: draft, entry and link in one go, the poster on both" (as ruled, source_ref is the marker 'import' and the draft holds the link)
- [x] A viewer sees drafts; only manager and above confirm; a viewer never sees raw payload. — tests/db/posting-tables-db.test.ts: "a viewer reads drafts, lines and rules; an outsider reads none (D17, D19)"; tests/db/posting-post.test.ts: "a viewer is 403; a non-member, an unknown row, another entity's row and a bad entity id are 404; a group with one bad row posts none"; tests/db/posting-list.test.ts: "a canary that is only in the payload is absent for viewer and for manager, before and after posting, and from the route answers" (decision 4: no role is shown it)
- [x] A rule applied to a draft is visible and can be overridden before confirm. — tests/db/posting-list.test.ts: "a matching rule pre-fills for viewer and manager alike, named by its source payee", "a saved draft shows its lines over the rule and still names the rule; a revert goes back to the rule (D44, D46)"; tests/db/posting-bulk.test.ts: "a saved row keeps its account when the rule is edited after the save (D36, test 27)"
- [x] The review screen is designed first (ux-designer), with empty, loading and gate-failure states. — apps/web/src/lib/transactions/rows.ssr.test.ts: "no imports yet: the manager reviews and posts, the viewer reads who does and gets no button", "loading: the panel is busy and says so, with four skeleton rows and no empty-state words", "all caught up: nothing waiting and something posted"; apps/web/src/lib/transactions/view.test.ts: "a row with no account fails G2 with where the money came from" (gate failure); designed first: ux-designer's e7245264 to ffda7806, before the build

## Comments

### @team-lead — 2026-12-06

Feature started. Branch: `feature/poly-191-import-drafts-confirm`.

Inventory against the tree at 4311ca0a: `packages/posting` is a stub (7 lines); no `draft` or `rule` table exists; `raw_transaction` (status draft/posted) and its payload table landed in 0037/0038 with POLY-64; no web route reads imports yet. All seven criteria are open. Estimate: $130-180, comparable to POLY-107 ($111) plus a designed screen.

### @team-lead — 2026-12-06

Principal's decision 1 (2026-12-06), who makes drafts: form W1 + W5.
- The worker gets no new grant, policy or definer; R-2 and SECURITY §4.4 are unchanged.
- No draft is written on read. The review list is `raw_transaction` (not yet posted) left-joined to `draft`; the rule suggestion is computed at read time in `packages/posting` and shown to viewer and above.
- A `draft` row is written only under a manager's session, when the manager overrides, groups or confirms; one draft per raw row at most, by a unique constraint and an idempotent write.
- Criterion 1 reads as: writing a draft twice for one raw row leaves one row. ARCH changes from "one draft per raw row" to "at most one".
Not decided here: seceng's Q2 (database CHECK on ledger text), Q3 (G3 in the database), Q4 (raw payload on screen); dialog or inline posting; where rules come from in this loop; the "Pending" wording. Sources: seceng conditions bc36d2d8 (Q1), architect inventory fea99569 (§7 D3).

### @team-lead — 2026-12-06

Principal's decision 2 (2026-12-06), seceng's Q2: option A. `journal_entry.description` and `journal_line.memo` each get a database CHECK refusing control and bidirectional-control characters (the pattern of seceng's D31). The app still strips first; the CHECK is the backstop. The migration is tested over planted rows that hold such characters.
Not decided here: Q3, Q4, dialog or inline posting, whether an override is stored before confirm, where rules come from, the "Pending" wording.

### @team-lead — 2026-12-06

Principal's decision 3 (2026-12-06), seceng's Q3: option A. G3 (an entry's posting date equals the bank date of every raw row it consumes) is re-checked by the database at commit, in the same deferred trigger that checks the custodial leg (seceng D12). ARCH §3.2a's gate table changes to say so.
Also noted under decision 2: the CHECK pattern includes the C1 control range, so the database refuses exactly what the app strips (seceng 9fa4d134); told to the Principal 2026-12-06.
Not decided here: Q4, dialog or inline posting, whether an override is stored before confirm, where rules come from, the Posted tab, the "Pending" wording.

### @team-lead — 2026-12-06

Principal's decision 4 (2026-12-06), seceng's Q4: option A. No route, load function or API response in this loop selects `raw_transaction_payload` for any role (seceng D21, canary test for viewer and manager). The drawn Bank details panel keeps only fields from viewer-readable columns (bank reference, import time, stored memo); the bank's category goes, and the "Only managers and owners see these details" line goes. A manager-only payload panel is a follow-up to file.
Not decided here: dialog or inline posting, whether an override is stored before confirm, where rules come from, the Posted tab, the "Pending" wording.

### @team-lead — 2026-12-06

Principal's decision 5 (2026-12-06), where a draft is posted: the review dialog is the one review surface (designer's point 1, option A), with three additions the Principal asked for:
- an inline Post button on a row that already passes every check (a rule supplied the account), posting that row as one entry without opening the dialog; a row that needs an account offers Review only;
- a select-all control on the list;
- "Post selected" in the bulk bar, posting one entry per selected row (not a group), for rows that pass every check; rows that do not are left in the list and counted in a result summary.
Every path goes through the same server action and database checks as the dialog and posts exactly what was displayed; a row that changed since the page loaded is not posted and is reported. The inline expansion in DESIGN 5.3 / transactions.html is removed. Estimate grows by about $20-30.
Not decided here: whether an override is stored before confirm, where rules come from, the Posted tab, the "Pending" wording.

### @team-lead — 2026-12-06

Principal's decision 6 (2026-12-06), designer's point 5: option B, saved drafts. A manager can save a changed account or memo without posting. The save writes the `draft` row under the manager's session; the row then shows the saved account with a "changed from rule" marker and a way back to the rule's choice; it persists for every member who can read drafts until it is posted. A saved draft is eligible for inline Post and "Post selected", with its saved version checked at posting (seceng widens D36 to cover it). The lead's recommendation changed from A to B after decision 5 added bulk posting. Estimate grows by about $20-30 (lead's figure), to roughly $170-240 for the loop.
Not decided here: where rules come from, the Posted tab, the "Pending" wording.

### @team-lead — 2026-12-06

Principal's decision 7 (2026-12-06), designer's point 12: option B. In the review dialog a manager can tick "always use this account for this payee" (final wording is the designer's), which creates a rule when the row is saved or posted; where a rule filled a row, the dialog names it and offers to remove that rule. No separate rules page, no rule list and no editing of a rule's match text in this loop. The full rules management page is filed for a later milestone at the Principal's request (see the new issue blocked by POLY-191 and POLY-65). Estimate grows by about $25-35 (lead's figure).
Not decided here: the Posted tab, the "Pending" wording.

### @team-lead — 2026-12-06

Principal's decision 8 (2026-12-06), the Posted tab (designer's points 8 and 11): option A. A minimal, read-only Posted tab is built in this loop: date, payee, amount, account, Journal ID and who posted; grouped rows show as separate rows sharing one Journal ID; viewers can read it. No correcting, reversing or filters. The toast's View link and the "all caught up" button lead there. The lead told the Principal this is the last scope addition the lead would support in this loop. Estimate grows by about $15-25 (lead's figure).
Not decided here: editable match text on a rule created from a transaction (seceng's guard rails are in its worktree temp/rule-text.md), and the wording points 14 and 15.

### @team-lead — 2026-12-06

Principal's decision 9 (2026-12-06), follow-on to decision 7: option A. A rule created from a transaction matches the payee exactly (seceng addendum 4 as written; the browser sends only the create flag). Editable match text with seceng's guard rails (worktree note temp/rule-text.md: substring of the row's own payee, at least 4 characters, server-counted rows with a second confirmation above 10, literal only, the text in the audit event) moves to POLY-197.
Not decided here: who a viewer sees as the poster on the Posted tab (seceng's Q5), and the wording points 14 and 15.

### @team-lead — 2026-12-06

Principal's decision 10 (2026-12-06), seceng's Q5: option A for this loop. On the Posted tab managers and owners see the poster's name (current members only; a former member reads as such, G4-b); a viewer sees "A manager". No new definer and no matrix change here. The Principal wants every member of an entity to see who the other members are; that change is filed as POLY-198 and will give viewers the name. Also filed from this loop's decisions: POLY-197 (rules management page); noted on POLY-65: the aggregator's category as the second source of a suggestion.
Not decided here: the wording points 14 and 15 and the raw status value's name.

### @team-lead — 2026-12-06

Principal's decision 11 (2026-12-06), wording: (1) the tab for transactions waiting to be booked is "For review", not "Pending" (designer's point 14; it replaces the tab name in DESIGN 5.3 / transactions.html); (2) the merge action is "Group into 1 entry", beside "Post N entries" (point 15; it replaces "Group & Summarize"); (3) the raw row's status value `draft` is renamed `unposted` in this loop's migration (not shown on screen).
This closes the Principal's decisions before the ruling: 1 (W1 + W5), 2 (CHECK on ledger text), 3 (G3 in the database), 4 (no payload on screen), 5 (dialog plus inline Post, select all, Post selected), 6 (saved drafts), 7 (rule from a transaction, remove), 8 (minimal Posted tab), 9 (exact-match rules), 10 (viewer sees "A manager" until POLY-198), 11 (wording).

Lead's picks on points between the designer, the architect and seceng (not the Principal's; each is reviewable at the ruling):
- Staleness of a rule-following row: recompute and compare (seceng D37), not a rule-set version. Saved drafts: the draft version.
- Refusal bodies: a 422 names the failed gate and carries no database text; after a 409 the page reloads and shows who posted; many-row posts answer 200 with one outcome per row (the architect's lean, held to seceng D25 and D35 to D43).
- Live checks in the dialog: a checks-only part of `packages/posting` with no database code, importable by web through one `layers.json` entry, so screen, server and tests share one table of check texts. seceng reviews it in the ruling.
- Names in refusals and the bulk result: allowed under G4-b (current members only).
- Bank details (bank's description, reference, import time) is shown to viewers too.
- Split is filed, not built; a rule sets the account only (category is POLY-65's).

### @team-lead — 2026-12-06

Principal's decision 12 (2026-12-06), the restore drill: option A. This loop's guards and POLY-64's raw-row freeze are added to the restore drill's trigger list in POLY-109, written there as a required item (architect D12 option b). Until then the drill does not check them; the Principal was told the reach (no access gained; a restore that lost these triggers would not be flagged) before choosing.

### @team-lead — 2026-12-06

Decision 13 (Principal, 2026-12-06): general multi-line entries, in this loop. An import entry is locked bank lines (one per bank transaction, never merged) plus the manager's own lines (one or more; each its own account, side, amount, memo; mixed sides allowed), tied only by debits = credits. "Group" is the same dialog with more than one bank line. This replaces "one offsetting account per draft" and "one bank line per bank account". The lead's earlier pick "split filed" is withdrawn: it was the Principal's call and was not put to them. Estimate +$40 to $60 (about $295 to $315 for the loop). Design, ruling addendum and seceng addendum follow before the build starts.

### @team-lead — 2026-12-06

Decision 14 (Principal, 2026-12-06): option A. A saved draft with more than one manager's line posts only from the dialog, where every line is visible. Inline Post and Post selected take one-line drafts only; a multi-line row in a bulk request is skipped as needs review and no entry is written. Reason: the list shows one account per row, so another manager could otherwise post lines they never saw, under their own name. Lead's pick that follows: a draft's working lines are deleted at post, the draft keeps the saver as its actor (seceng test 28), and the deleting mechanism is seceng's to accept.

### @team-lead — 2026-12-06

Principal, 2026-12-06, on the multi-line design at e0fb0a7c: (1) a split may be saved while out of balance or with a line that has no account yet; it is Review only and cannot post until complete. (2) A 0.00 bank transaction cannot be posted or dismissed in this loop; noted on POLY-77 for the first real feed. Plan stage state: ruling addenda 1 to 5, conditions addenda 1 to 7 (D1 to D60, tests 1 to 57), seceng unconditional at e4abae95. Split entries inline with one-click posting filed as POLY-199.

### @team-lead — 2026-12-06

Principal approved the redrawn screens at e0fb0a7c (2026-12-06). Plan stage closed; build team spawned: qa-engineer (POLY-191f), backend-lead (POLY-191d), frontend-lead (POLY-191e). Estimate for the loop about $295 to $315.

### @team-lead — 2026-12-06

Build-stage rulings (lead's picks where the architect and seceng agreed, 2026-12-07 UTC), all in ruling addenda 6 to 8 (dd40b713, 086fce5c, 883a517c): three bump triggers and raw_transaction_40_import; every DTO and format, wire camelCase; inline Post sends an optional single-row basis on drafts/post and the server enforces D36/D37 and decision 14; per-address limits three times the account limit for the four new actions; a draft's version rises exactly once per transaction, over-bumping on doubt; RuleRef.displayName from the source transaction's payee. The Journal ID on the Posted tab is text in this loop. The designer's build texts are in the spec at 5f931017.

### @team-lead — 2026-12-06

Decision 15 (Principal, 2026-12-07 UTC): option C. The "already bumped in this transaction" test uses a trigger-written 64-bit transaction id column and the transaction's start time beside it, both required to match; no app grant on either. It replaces the 32-bit xmin comparison, whose wraparound collision seceng had recorded as an accepted residual; the Principal accepts no residual here. Reason: with xmin, or with the 64-bit id alone after a logical restore, one bump could be skipped and a second manager could post over another's newer save without a "changed" warning. Ruling addendum 11 carries it.

### @team-lead — 2026-12-06

Build stage closed at 69da0e63 (2026-12-07 UTC). The lead's picks during the build, none a risk acceptance:
- A viewer's dialog shows the Date as a labelled value, not a read-only field (the spec's "no fields"; qa's test stands).
- The card liability index is withdrawn and today's behaviour kept (ruling addendum 12, option b): a card's bank line is its one liability account, counted in the app and in the database; none or several is blocked and refused G5. seceng: meets D12, condition 4.
- Row order (addendum 13): For review by bank date, import batch, payee, amount. Posted keeps newest entry first by journal number, compared as a number; the first draft of the addendum would have removed that sort and was amended before any push.
- Viewer wording rule (design spec 85bae0d8): nothing a viewer reads tells them to do what only a manager or owner can.
- Harness guard C5: the competing-posts test waits through helpers/founder.ts waitingInDatabase, scoped to its own database; SERIAL and the guard untouched.
Verdicts: qa PASS on 69da0e63 (e2e 290, db 3067 in 111 of 111 files, config 99, unit 2080; reds: this Mac's Compose 5.8.1 against the 5.7.1 pin, and one existing web test that did not start once, 24 of 24 on repeat). seceng build review: pass, F1 and F2 (both Low) fixed and confirmed at 15042da2, no residual. Designer: 116 built screenshots compared, eleven fixes confirmed on the running app. Lead's browser walk as owner and viewer on 26659414: clean.
Left to CI: image, provision, backup job, deploy-real.

### @team-lead — 2026-12-06

PR opened: https://github.com/richmosko/polycarpic/pull/201. Awaiting Validate. The Principal's answer on SECURITY R-39 (posting limits in memory) is pending.

### @team-lead — 2026-12-06

Principal's decision 16 (2026-12-07 UTC), SECURITY R-39: option A. The posting routes' rate limits are counted in the web process's memory and reset on a restart; the Principal accepts that under R-39. Reach as put to them: only an account already acting as manager or owner, one fresh minute's allowance per restart, every post still checked at commit and recorded under its name. Options not taken: record it as an open finding, or build database-held counters in this loop. seceng's first edit (03bfaf6f) had widened R-39 under the 2026-12-02 signature before the question was asked; corrected at 37c73649 with both dates.

### @team-lead — 2026-12-06

Validate passed (qa PASS on 69da0e63; seceng build review pass; CI green on 355cdbe4); the Principal gave the word. Merging via PR #201. Closing.
