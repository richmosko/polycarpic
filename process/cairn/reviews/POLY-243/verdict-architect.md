# POLY-243 architect verdict

Reviewed: `feature/poly-243-five-top-levels` @ 4657237f9 (CI run 50600326886 green), against `ruling.md` K1–K12 (with Addendum 1) and §2's
plan. Scope: `packages/db/migrations/0067_five_top_levels.sql`, the three replaced bodies (each diffed against its latest predecessor: shape
from 0063:182, move plan from 0061:265, postable from 0054:231), the readers in `packages/ledger` and `packages/posting`, and
`apps/web/src/lib/accounts/view.ts`. Tests were read in CI, not rerun here.

**Verdict: met. No drift found.**

| K | Result | Evidence (0067 line unless named) |
|---|---|---|
| K1 five roots | met | 4.2 insert at 637-639 (5000, Expenses, expense, debit, USD, `expenses`, contra false); window A 622-635 (5000→5010, one row per live entity); window B 642-660 (three per entity); P5 at 739 |
| K2 group on path | met | Shape: `v_grp` replaces `v_root`, set only from a key in `v_groups` (diff lines 86-87, 106), used by R3 and R4. Move plan: `v_grp` and M6 (diff 77, 86, 108-111). `chart.ts`: `group_key` = the group key on the path, read by `grouped` and `bad_tag`. Walks are inline; no new function |
| K3 + Add. 1 postable | met | `journal_line_postable` takes any key on the path in {four groups, legacy_expenses, expenses} (605-610). P6 compares old-body and new-body probe answers (691-711); the two readings share only the function |
| K4 + Add. 1 nothing under Expenses | met | R5 refuses `v_pkey = 'expenses'` unless the row's key is one of the three groups, 23514 for every writer (shape diff 127-129). Move plan `v_closed` gains `expenses`. `chart.ts` `CLOSED_KEYS`/`MOVE_KEPT_KEYS` gain it |
| K5 numbers | met | Base is `left(v_pnum,1)*1000` in shape P7 and in the move branch (diff 163, 204), in the move plan (`v_base`, diff 136-138) and in `chart.ts`. The fallback still uses the parent's own number (`5010-NNN`). `v_l1`/`v_l2` and `level1`/`level2` are decided from keys (`v_tpkey`, `up_key`) |
| K6 order | met | P9 (838-851) compares depth-first order with number order per entity. No reader's sort changed |
| K7 names | met | 4.4 (663-669): exact old base names, keyed by system key; Equity untouched. P8 counts the renames exactly (816) |
| K8 templates | met | P2b checks (119-163): 29 parents moved (person 4, trust 6, corporation 19), base 19, trust + corporation 125, none left under 5000 |
| K9 reads | met | Every path anchor starts at the four other roots plus the children of Expenses (`reads.ts`, `manual-reads.ts`, `gl-reads.ts`, `search.ts`, `bank-categories.ts`). `chart.ts` tree sets `group_key` on the groups (coalesce on the child). `view.ts:15` keys groups by system key; copy carries no fixed 5000 |
| K10 unchanged rows | met | P8 (798-836): snapshot rows unchanged apart from the reshape, sums and line counts, chain heads; one added row per entity (822) |
| K11 triggers | met | Each window closes with `ENABLE ALWAYS` on its named triggers; P10 (870) checks the full trigger set and states |
| K12 one deploy | met | App and migration are in the same PR; nothing in the code tries to make the old image safe |

**Backend-243's judgment calls: both accepted.**
1. *Working tables in schema `app`, not temp.* The reason holds: a temp schema belongs to the first role that uses it, and the probe runs
   as `poly_journal`. Uncommitted DDL is invisible to other sessions, and every table is dropped before commit (715-716, 936). SC17 (940-950)
   proves no relation, probe trigger or CREATE grant is left behind. No drift.
2. *Search finds Expenses with path "Expenses".* K9 bars a path that runs through Expenses, not the account itself. It is a real account,
   so finding it by name is right. `search.ts` stops the walk below it, so no child path carries it.

**Notes, not blockers.**
- Reader depth bounds move 12 → 13 (`chart.ts`, `chart-copy.ts`) to cover the extra level. The guard's nesting limit is unchanged at 12
  under P3, so the two agree.
- The `-- @plant:` markers in 0067 are test anchors inside comments; they change no SQL.
- R6 and the staging reads for P2, P5, P9 and SC16 are still the lead's, before deploy (`preflight.sql` @ bbd076cfc).
