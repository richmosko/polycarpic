# POLY-244 security review (seceng-244)

Read `main...origin/feature/poly-244-page-reads-speed` at `2c203c0cf`, and the two local commits of backend-244 that follow it
(`843857e83`, `f3729772d`, recentHandEntries) by `git show`. Read the plan, `build-notes.md`, `parent-findings.md`, `test-seam.md`, the
new tests' text, and POLY-238's review (F1, F2). Ran no containers; the red and green runs are qa-244's.

**Verdict: pass on security, no must-fix.** One follow-up (RP1, the routing pool). The verdict is on the pushed sha named at the end.

## Q1. Entity filter on every table, row security second, same refusals, viewer vs manager

Yes for every rewritten read.

- **Search** (`searchPosted`, `decorate`). Each new set (`hs`, `unit`, the key lookup on `j`, `ee`, `ll`, `aa`, `cc`) reads its table with
  `entity_id = ANY(<bound array>)` of its own; the joins between sets also match on `entity_id`. Ids taken from one set into the next
  (`ARRAY(SELECT me.id …)`, `ll.account_id`, `aa.custodial_account_id`) only narrow a read that already carries the array. `live('j', …)`
  moved into the lookup with the array beside it. Nothing reaches the SELECT policy unfiltered; refusals and the empty-array early return
  are unchanged. Response shape is unchanged, so the viewer/manager byte-equality holds.
- **Register link.** Two lookups in place of the "or", each `j.entity_id = $entity` plus a key. `j.id = r.reverses_entry_id` is false on
  NULL, so it is the old condition; at most one of `lo`, `lr` holds a row.
- **Chart.** `chartBalances` now reads every date once and returns `held` and `lined`; `chartTree` takes them only when `manager`, else
  empty sets, exactly as before. Neither set is in the returned object, and `chartBalances` has no other caller. A viewer now has every
  line summed server-side (it was lines up to asOf), but that is the entity's own lines, which a viewer may read in the register; nothing
  new leaves the server. `chart-one-pass.test.ts` pins both: the oracle row by row for a manager, no manager-only field for a viewer.
- **recentHandEntries** (`f3729772d`). `cl`, `e` (by key, plus `LIVE`), `ln` and `counted` each carry `entity_id = $entity`; ids pass from
  set to set only as narrowing. The Dashboard shows a viewer what it shows a manager (SECURITY C-97, matrix row), so there is no role split
  to keep. Same rows: every candidate has a counted line, the newest `limit` win, as the old `counted_lines > 0 … LIMIT`.
- **`LIVE`** carries `e.entity_id = ${entityId}` in its own text (F2 closed), held by `tests/layers/poly-244-live.test.ts`.

## Q2. withEntityRead

- It is `withSession(handle, …)` with `entityReadSettings` first. `withSession` refuses a non-string handle and enters the session through
  `app.enter_session` (`NoLiveSession` on 42501) before `fn` runs, so there is no path to it without the identity marker.
- `set_config(…, true)` inside `withSession`'s BEGIN: the settings end at COMMIT or ROLLBACK and cannot stay on a pooled connection
  (POLY-238's pool test still runs).
- No write route is on it. The layer test refuses it in every POST/PUT/PATCH/DELETE under `[id]`, and every changed GET or load calls only
  reads (checked by hand: `moveAccountPreview` calls the plan function, not `move_ledger_account`; `bankCategories`, `exportPage`,
  `feedPreview`, `heldRows`, `custodialSummary`, `linkedInfo` write nothing). The two `chart-templates` GETs outside `[id]` also moved to
  it; they read global templates and the caller's copy sources, write nothing, and are not in the layer test's lists (harmless).
- F1 of POLY-238 is closed for the routes and pages it named.

## Q3. Ungroup race

No leak. `isReversed` runs only after `checkRole` (manager) and after step 3 read E under row security as the caller; it reads, filtered by
the same entity, the same fact step 3 reads (a reversal of E exists). A loser learns only that its own entity's entry was reversed, which
step 3 would have told it a moment later. The refusal code changes from `ungroup_groups` to `already_corrected`; no row, id or count goes
out.

## Q4. The six reads POLY-238's plan test never planned

POLY-238's verdict stands, on new grounds. Its "the plan test plans every read" was false: six statements opened with a comment and were
classed "other". qa-244 planned all six on the parent in all five fixtures: no Seq Scan, nothing over own rows in one loop, nothing over
the bound over loops, settings off in each. So no read of the six reads another entity's rows, and POLY-238's conclusion holds; its
evidence for those six is qa-244's parent run, not POLY-238's test. The test now strips leading comments, fails closed on an unclassed
statement naming a public table, and pins each page's read sites. The bitmap-entry gap (counted now, over loops) hid an own-rows cost
(recentHandEntries, 44 s unanalyzed), not a foreign read: a dropped entity filter shows as a heap or Seq Scan read, which was counted.

SECURITY C-97 corrected: the plan test names the four pages it plans; the per-loop check is for relation scan nodes, bitmap index entries
are held over loops; the register exception is gone; the settings now cover the entity routes and the four other pages through
`withEntityRead`, which are not planned; `LIVE` is self-filtering. Version 1.63.0.

## Q5. Routing pool, leading comment (`packages/auth/src/routing-pool.ts:26-27, 76-79, 115`)

**Follow-up RP1 (file it; not must-fix here).** `PASS` and `CONTROL` are anchored at the start of the trimmed text, so `-- x\nCOMMIT` or
`/* x */ ROLLBACK` is passed through as a plain statement; inside our transaction it would end the request's transaction early (the
identity marker is keyed on that transaction's xid, so later statements run with no identity), and what follows would no longer commit or
roll back with the request. The same holds for a
control statement after a `;` in a simple-protocol text.

Reach: no user input reaches the SQL text. Better Auth builds statements through its adapter with every value as a bound parameter;
user data travels in `values`, never in `text`, and the classifier only reads `text`. The only way in is Better Auth itself, or a dependency
upgrade, emitting a commented or multi-statement control text. That is a supply-chain or upgrade drift, not an attack path today.

Fix, for its own issue: strip leading `--` and `/* */` comments (and whitespace) before both tests in `rewrite` and in
`refuseObjectControl`, and refuse any text that holds a `;` followed by more than whitespace; planted tests for each form. Small, but it is
in `packages/auth`, out of this loop's scope, and needs its own review.

## Not checked

- Container runs: none by me. The verdict leans on qa-244's red and green runs of the tests named above.
- Timing figures (search under 1 s, chart under 150 ms, Dashboard on the 100,000-line book): performance, not security; qa-244's.

## Verdict sha

**Pass on `f64378ee2`, no must-fix.** `git diff f3729772d f64378ee2 -- packages/ apps/web/src` is empty: the recentHandEntries read above
landed unchanged (a rebase). ARCH 1.67.2's two lines (web's entry list and `packages/db`'s exports) state `withEntityRead` as built: a
read entry that is `withSession` plus the settings, on every `GET` under `[id]` and the ledger page loads, writes on `withSession`. The
`search.spec.ts` change is test-only. RP1 is filed as POLY-251.

**Pass on `09d2825cb`, no must-fix.** The one code change since `f64378ee2` is `8e3c5ba6f` (`searchPosted`). Each table read keeps its own
`entity_id = ANY(<bound array>)`: `me`, `raw_transaction`, `draft`, the hand arm's `journal_entry` by key (paired with `me.entity_id`), the
`live` lookup in `top`, and `ha` (`journal_line`, ids from `top`). The bank arm's `d.entry_id IN (SELECT me.id FROM me)` drops the entity
pairing, which costs nothing: `draft_entry_fk` is `(entity_id, entry_id) → journal_entry(entity_id, id)` (0039), so a draft's entry is in the
draft's entity, and both sides are already inside the caller's array. `total` is the window count taken before `FETCH … WITH TIES`, so it
still counts every match; the final order is the old one (`ha.amount` stands where `hs.amount` stood). Rows, refusals and the response
shape are unchanged, so a viewer's body stays byte-equal to a manager's. ARCH's `packages/db` row now names both entries (`e2947c6bf`).
