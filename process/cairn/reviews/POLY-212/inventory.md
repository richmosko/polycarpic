# POLY-212 inventory: account move and renumber

Architect, read-only. Measured against the tree at `a0b84d49` (61 migrations, 0000–0060). Nothing was run against a database. Claims about behaviour after a build are marked **(unmeasured)**. POLY-210's own inventory (its §5 is cited by the issue) was a `temp/` file and is not in the tree; its decision is on `POLY-210.md` (Q3, l.69) and the ruling's out-of-scope line (`reviews/POLY-210/ruling.md:8`).

Paths below are relative to the repo root; `M/` = `packages/db/migrations/`.

## 1. What fixes an account's parent and number today

**No login role can change either column.**

| Control | Where | Effect |
|---|---|---|
| `poly_app` UPDATE grant | `M/0034_ledger_rules.sql:20` granted `UPDATE (name, parent_id)`; `M/0050_chart_rules.sql:138` revoked `parent_id`; `M/0052…:9` added `inactive_at`; `M/0059…:15` added `contra` | `poly_app` may UPDATE `name, inactive_at, contra` only. `number` was never granted. |
| `poly_journal` | `M/0036…:49`, `M/0050…:135–136`, `M/0052…:403`, `M/0059…:16` | INSERT, some SELECT columns, DELETE (remove). No UPDATE on `ledger_account`. |
| `poly_owner` (migrations) | owns the table; `FORCE ROW LEVEL SECURITY` (`M/0034…:9`; last re-forced at `M/0054…:65`) | Only a migration can renumber, as `M/0050`'s four-digit renumber did (SECURITY l.1683). |
| Update policy | `M/0034…:27–28` | `poly_app` UPDATE needs `has_role(entity, 'manager')`. Would cover a move. |
| `ledger_account_40_parent_lock` | `M/0036…:31–45`, `ENABLE ALWAYS` | Refuses any `parent_id` change when `OLD.nature_class` or `OLD.custodial_account_id` is set, every role. Since POLY-210 a hand-added account under a nature parent (cash on hand, a self-held wallet) carries `nature_class`, so it is caught too. |
| `ledger_account_30_shape` (R1–R8, P1–P7) | trigger `M/0050…:284` **BEFORE INSERT only**; body `M/0059…:20–165` | Judges class, side, tag, nature, contra, closed parents, depth (12-step walk, l.64–66) and the number form — at insert only. An UPDATE of `parent_id` or `number` is judged by nothing today. |
| Number CHECKs | `packages/db/src/schema/ledger.ts:113, 115` | `char_length 1–20`; form `^[1-7][0-9]{3}(-[0-9]{3})*$`. Every role, INSERT and UPDATE. |
| Number unique | `ledger.ts:111` `ledger_account_entity_id_number_key` | One number per entity, not deferrable. |
| Sibling name unique | `M/0052…:14` `ledger_account_sibling_name_key (entity_id, parent_id, lower(name))` for non-system, non-custodial rows | A move into a parent with a same-named child is 23505. |
| Parent FK | `ledger.ts:112` `ledger_account_parent_fk (entity_id, parent_id)` | Same entity only. No cycle check exists anywhere. |
| Contra | `M/0059…:170–212` (`46_contra`, BEFORE UPDATE OF contra) | C2–C4: no flip under a contra parent, with children, or with lines. |
| Lifecycle | `M/0052…:501` (`45_lifecycle`, BEFORE UPDATE OF inactive_at) | A parent goes inactive only with no active child. Nothing stops an active child arriving later by a move. |
| Audit | `M/0059…:269–272` AFTER UPDATE OF `name, inactive_at, contra` | A parent or number change writes no audit row. |
| Write sequence | `M/0044…:96` AFTER UPDATE, any column | A move bumps `entity_write_seq`. |
| SECURITY | T-113 (`docs/SECURITY/index.html:209`) names "a tagged or custodial account moved under another parent" as a threat; C-95 carries S8 "no login role moves an account" (`M/0050…:137`). | Has to be re-ruled by seceng. |
| DESIGN | `docs/DESIGN/index.html:1031` "Numbers are shown, never typed." | Option (b)/(c) in §4 reverse it. |

**What a move has to change.** A writer for `parent_id` and `number` on the moved account, and `number` on every account beneath it (a child's number carries its parent's: `P-NNN`, or `P+1…P+49` under a level-1 category). The shape rules have to run on that UPDATE; `40_parent_lock` has to be narrowed to custodial rows (or kept, if the Principal rules out moves across nature parents, Q4); the audit trigger needs the two columns; a cycle refusal is new.

**What a renumber alone has to change.** Only `number`, on the account and every descendant. Whether it exists apart from a move is Q2.

**Shape of the writer (for the ruling, not decided here).** A `poly_journal` definer `app.move_ledger_account(p_entity, p_account, p_parent)`, like `remove_ledger_account` (`M/0052…`, POLY-210 ruling §5): it locks, checks, computes the numbers and updates the subtree. `poly_app` keeps no UPDATE on `parent_id`/`number`, so a raw UPDATE stays refused and S8 changes only to "only the move definer". The alternative, granting `poly_app` the two columns behind an UPDATE trigger, spreads the subtree renumber across app code and needs the full guard on UPDATE; I would not take it.

## 2. Acceptance criteria

| Criterion | State | Why |
|---|---|---|
| A hand-added, untagged account can move to another parent within its class; posted lines untouched; the chain rechecks unchanged. | **Open.** | No writer (§1). The chain half already holds by construction: see §3.1. "Untagged" in practice means asset, liability and equity accounts (R3 makes every category tagged). |
| A tagged category cannot move to a group where its tag is not valid; custodial and system accounts cannot move. | **Part-met** by refusal of every move. Custodial: `40_parent_lock` covers it for every role. System: no specific guard; only the grant. Tag: R4 exists but runs at INSERT only. | |
| Numbers stay in tree order after a move; whether a user may choose a number is ruled before the build. | **Open.** Tree order holds today for added accounts (ARCH l.1016; `chart.ts:387` orders by `number COLLATE "C"`). The choice is §4. | |

## 3. What a move touches

1. **Posted lines and the hash chain: untouched.** The chain encodes `journal_line.account_id`, a uuid (`packages/ledger/chain/fields-v1.json:7`; ENCODING.md E1–E15, L1–L10). No account number, parent, tag or name is hashed. A move changes no line and no chain row; `verify.sql` reads neither column. **(unmeasured until a test rechecks the chain after a move.)**
2. **The export and its fingerprint.** The export writes `ledger_account` with `number` and `parent_id` (`packages/ledger/export/lists.json:140–156`). The fingerprint carried on the receipt is the chain head (ARCH §3.2.13): unchanged. `entity_write_seq` moves (`M/0044…:96`), so an export taken before a move no longer counts as current for the purge guards — the intended behaviour, same as a rename.
3. **Tax tags.** R3/R4 (`M/0059…:93–117`): a tag is valid only under its own group root, and every non-system account under a group carries one. Each tag belongs to exactly one group (`tax_tag.chart_group`), so a tagged category can move only within its own group, and an untagged account can never enter a group. Inside a group the tag does not change, so tax figures by tag do not change. Moving out of `legacy_expenses` would need a tag at the same time: out of scope.
4. **Contra.** R7: under a contra account every account is contra. Moving a non-contra account (or subtree) under a contra parent would need a flip, which C4 refuses once there are lines → refuse. A contra account may leave a contra parent and stay contra (a top-level contra is legal, R8 aside). A contra subtree is contra throughout already.
5. **Depth and number length.** The guard's walk allows 12 levels (`M/0059…:66`), but the number caps first: 20 characters and the `-NNN` form allow four suffix levels below a four-digit number (`1000-001-002-003-004`). A subtree moved deeper can overflow → refuse before writing. **Existing fault (unmeasured):** `addAccount` at a fifth suffix level reaches the 20-character CHECK (23514), which `guarded` (`packages/ledger/src/internal.ts:13–20`) does not map (it maps 42501 only), so the route answers 500, not a code. Needs a test.
6. **Inactive parents.** Nothing may arrive active under an inactive parent (P4 for adds; the lifecycle rule assumes it). An inactive account may move.
7. **System and custodial accounts.** Refused: no `system_key`, no `custodial_account_id` (the same set as rename, contra and remove). Closed targets as for an add: under custodial sub-accounts and `suspense`, `cash_in_transit`, `opening_balance_equity`, `st_gain`, `lt_gain`, `reconciliation_adjustments` (R5), anywhere under `legacy_expenses` (P2), a root.
8. **Nature class.** R6: an account under a nature parent carries that parent's class, everyone beneath too. A move into, out of or between nature parents changes `nature_class` on the whole subtree, which changes Allocation (computed on read by `natureTotals`, `packages/ledger/src/custodial.ts:264`; no stored snapshot) and is today blocked by `40_parent_lock`. Q4.
9. **Sub-accounts move with their parent.** By the parent link, automatically; but each descendant's number must be recomputed, top-down, under the same rules as an add. Unique-number collisions inside one renumber are possible (ranges overlap under a group) — the writer must order the updates or go through a temporary form. **(unmeasured)**
10. **Cycles.** Moving an account under itself or a descendant must be refused, under a lock that stops two concurrent moves from each passing the check and forming a loop (A under B while B moves under A).
11. **Rules, bank-category maps, drafts, pickers.** Every reference is by `(entity_id, account_id)`: `journal_line_account_fk`, `draft_line_account_fk`, `rule_offset_account_fk`, `provider_category_map_account_fk` (`ledger.ts:201`, `posting.ts:61, 90`, `import.ts:203`). Paths and numbers shown in pickers and suggestions are computed on read (`packages/posting/src/list.ts:140, 173`; `bank-categories.ts:60–64`). Nothing stores a number as text except `audit_event` payloads (history, correct as written) and chart templates (not per entity). A page open across a move shows stale numbers until reloaded; writes go by id.
12. **Postability.** Within the rules above a move does not change whether an account is postable (tag, root, inactive and custodial are unchanged). A posting racing a move waits on the row lock (the FK takes KEY SHARE; an UPDATE of a unique-key column takes FOR UPDATE).
13. **Chart copy and templates (POLY-209).** The copy re-creates every source row through `createAccountAt` and refuses the whole copy if one number does not fit P7 under its parent (`chart-copy.ts:150–170`, `bad_number`). **So a moved account that kept its old number would make its entity's chart uncopyable.** A move must renumber to P7 forms. Template-seeded accounts (no `system_key`) are indistinguishable from hand-added ones in the database. Templates outside the groups use four-digit numbers (e.g. 1600/1605, Trust 3300–3320; POLY-209 ruling Addendum 2 item 7) that P7 does not admit for `poly_app`; a moved template account takes a P7 number and loses its four-digit one.
14. **Concurrent edits.** Add under the moving account (`lockParent`, `chart.ts:63–65`, FOR NO KEY UPDATE) blocks on the move's row lock and then reads the new number, since its tree read is a later statement. Two moves in one entity need one serialising lock (cycle check, number picks). Rename/contra/inactive on a moving row serialise on the row lock.
15. **Audit rows.** None today for parent or number (`M/0059…:269`). A move should write one `account.moved` row (account, old and new parent, old and new number) and, for each renumbered descendant, either its own row or a list in the one row: ruling's call, seceng's read.
16. **Restore drill.** A new trigger or a change to the trigger set on `ledger_account` must be added to `LEDGER_TRIGGERS` with the migration-count tag (`infra/backup/restore-lib.sh:270–335`; next migration is 0061, so `@62`). A definer alone adds no trigger.

## 4. How numbers are assigned, and whether a manager may choose one

**Today.** The server picks every number; the add request has no number field (ARCH l.1013, l.1016–1021). Rules (`chart.ts:105–124`, `internal.ts:23–31`):
- directly under an income or expense group (4000, 5000, 6000, 7000): the next multiple of 50 (7650 after 7600);
- under one of those categories: the next number after its last child (7601, 7602 … up to 7649);
- anywhere else, and when a range is full: the parent's number plus a three-digit suffix (`1100-001`, `1100-002`).

Because a child's number begins with or sits just after its parent's, sorting by number lists the chart in tree order. That is what the page, pickers and dashboard rely on (`chart.ts:387`, `reads.ts:79`, `dashboard.ts:185`). The only number a person ever supplies is in the chart copy, and there it must already fit these rules.

**What a move does to numbers, in plain terms.** An account's number says where it lives. When it moves, it has to take a number that belongs to its new home, and every account under it has to follow, or the list would show it in its old place. So a move always renumbers the moved account and everything under it. The question is only who picks the new number.

| Option | What the manager sees | How it works | Cost | What can go wrong |
|---|---|---|---|---|
| **(a) Automatic only** (recommended) | Chooses the new parent. A preview shows the new numbers before Save. Never types a number. | The move picks the next free number under the new parent by today's rules, then renumbers the sub-accounts the same way. | Lowest. One new action, one dialog. Keeps the design rule "numbers are shown, never typed". | A manager cannot put an account in a particular slot (e.g. 7275 rather than the next free 7651). An old number can later be given to a new account (today's rule already reuses the lowest free slot in a category range); anyone reading an old printout or export by number could be misled. Names and paths stay right. |
| **(b) Chosen within the parent's range** | Chooses the parent, and may change the suggested number to any free number that fits there (e.g. any free 76xx under 7600). May also renumber in place to reorder siblings. | Same rules decide what "fits"; the database already checks the form (P7) and the copy path already validates a given number (`numberFits`, `chart.ts:159–171`). Adds a number field and its refusals (taken, doesn't fit, range full). | About +$15–25 over (a): the field, three refusal states, the in-place renumber, tests. | More ways to make a mistake (a typo'd number that still fits); reorders change numbers people may have written down; reverses the design rule. Tree order still holds. |
| **(c) Free choice** | Types any number of the right form. | Numbers stop meaning place. The tree is drawn from parent links, sorted within each parent by number; the copy, the pickers and the dashboard all change their ordering. | High: several screens and the chart copy (which assumes P7) change; likely a second loop. | "Numbers stay in tree order" (criterion 3) is given up by definition; a copy of such a chart is refused unless the copy changes too. |

**Recommendation: (a), automatic only.** It meets all three criteria, matches how numbers work today, and keeps the chart copyable. (b) can be added later without undoing anything in (a), because (a)'s rules are exactly what (b) would check against.

## 5. Other questions for the Principal, and faults found

**Questions (one decision each):**
- **Q1.** Number choice: (a), (b) or (c) of §4. Recommend (a).
- **Q2.** Renumber without moving (reorder siblings)? Under (a) it has no meaning; under (b) it comes with the field. Recommend: none in this loop.
- **Q3.** Which accounts may move: only those added by hand, or every account that is not system or custodial — which includes accounts the template seeded (e.g. a person's "Groceries", a Trust's 3300)? The database cannot tell the two apart. Recommend: every non-system, non-custodial account, the same set as rename, contra and remove.
- **Q4.** May an asset move into, out of or between the Cash / Fixed income / Marketable / Alternative parents (e.g. a wallet put under Other assets by mistake moved to Alternative)? That changes the Allocation figures, today and for past dates, because they are computed from where accounts sit. Recommend: yes — it corrects the mistake the move exists for — with the dialog saying the account will count in the new class.
- **Q5.** May an inactive account be moved? Recommend: yes, but never under an inactive parent while active.

**Faults in existing code:**
- **F1 (unmeasured).** A fifth suffix level overflows the 20-character number CHECK; `addAccount` lets 23514 through `guarded` as an unmapped error (500). Same path will hit a move. Fix: a `too_deep` code before the insert; a test.
- **F2.** `refuse_custodial_reparent` (`M/0036…:36–38`) tests `nature_class IS NOT NULL`, which since POLY-210 also covers hand-added accounts under nature parents; its message calls them custodian sub-accounts. Harmless while no role can change `parent_id`; must be narrowed or ruled with Q4.
- **F3.** `ledger_account_30_shape` runs on INSERT only. Safe today only because no login role may UPDATE a structural column; the move writer must re-run every rule on the new place, or the guard must also fire on UPDATE OF `parent_id, number` (recommended: both — the definer checks first for clean codes, the trigger stays the backstop for every role).
- **F4.** No cycle guard on `parent_id` (`ledger.ts:112`). Not reachable today.

## 6. Who builds what, and cost (unmeasured estimates)

| Part | Owner | Content | Estimate |
|---|---|---|---|
| Ruling, ARCH, build review, verdict | architect | ruling after Q1–Q5; ARCH §3 numbering and chart; review | $18 (as 212a) |
| SECURITY read | seceng | T-113/C-95 rewrite (S8), definer review, audit payload | $10 |
| Design | ux-designer | Move dialog: parent picker filtered to legal targets, number preview for the subtree, refusal states; (b) adds the number field | $12 ((b) +$5) |
| Tests | qa-engineer | refusals by code and text for every rule in §3, cycle and both race orders, subtree renumber incl. range-full and overflow, chain recheck and line counts unchanged, audit, write_seq, copy of a chart after a move, drill trigger list | $25 ((b) +$8) |
| Migration 0061, ledger, route | backend-lead | move definer, guard on UPDATE, narrowed parent lock, audit trigger, `chart.ts` move + preview read, `canMove` flag in `ChartTree`, route + permission matrix + rate bucket, definers.json, drill list | $35 ((b) +$8) |
| Screen | frontend-lead | Move action and dialog on the Chart, preview, refusals | $15 ((b) +$5) |
| **Total** | | | **about $115 for (a); about $140 for (b); (c) is a separate loop** |

POLY-210, the nearest comparable loop, came in at about $113 against $155.
