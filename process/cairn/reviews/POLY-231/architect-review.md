# POLY-231 architect review — build at `cc12ef142`

Verdict: **changes required** (four items, below). The order, the lint and the board wiring are sound. The open items are three gaps in the drift guard and missing `after:` entries on the version milestones, which put POLY-1.0 to 1.3 above the work they wait on.

Runs (touched modules only): `node --test tests/js/milestone-order.test.js tests/js/append-milestone-only-lanes.test.js` 34/34 pass; `python3 -m unittest test_milestone_order test_tokens_endpoint` (from `scripts/cairn/tests`) 43 pass; `cairn check` ok.

## Plan, point by point

| Plan point | Result | Evidence |
|---|---|---|
| 1. State groups in-progress, planned, done, archived; `(none)` last | met | `milestoneStateGroup` / `_state_group`; `compareMilestoneIds` puts `(none)` last |
| 2. `after:` field; lint refuses unknown id and cycle; sorts after what it names | met | `lint.py` after block (scalar, unknown, self, cycle via `_detect_blocked_by_cycles`); Kahn's order in both twins |
| 3. Natural id ties | met | `naturalIdCompare` / `natural_id_key`; `POLY-M2 < M2a < M3 < M10`, `1.2 < 1.10` in the shared cases |
| 4. Token chart takes the same order; TRACKER states it | met in code, not tested by behaviour | `tokens.py` `_milestone_rank_map_for`; the only test is a source grep (R2) |
| 5. Milestone files get `after:` from their prose | partly met | 12 files done; POLY-1.0, 1.3 and M5 missed (R3) |

## Answers

**Q1, one function per language.** qa's reading is acceptable: no seam exists that lets the board's JS call Python, so one copy per language plus one shared case file is the smallest form. A grep inside each language shows one copy (`compareMilestoneIds` in JS; the per-repo `cmpFor` helpers in `uniqueMilestoneKeys` and `sortListIssues` only cache it). The shared file is not enough as it stands. These builds would pass both suites while the two copies differ:
- Python placing `cancelled` with planned, or `paused` with done, or an unknown status anywhere: no shared case carries `paused`, `cancelled` or an unknown status.
- A different fallback order after a cycle: the Python cycle test asserts only `out[0]` and the set; the JS one is its own case. Neither is in the shared file.
- An archived record with an open status: the one archived case uses `status: done`, so "archived beats status" is never told apart from "done goes to group 2".
- `tokens.py` passing records without `archived` (archived milestones would land in done): only a grep tests it.

**Q2, cancelled with done, paused with planned.** Right. Cancelled is closed and holds no work still to do, so it goes with done. Paused is open work that resumes, so it belongs with planned and not at the top beside in-progress.

**Q3, `after:` from the prose.** The twelve entries match the prose. M2b after M2d comes from M2d's "before POLY-M2b, by the Principal's word", which is a firm ordering and not weak wording. 1.1 after 1.0 ("the quick follow-up immediately after POLY-1.0") is also firm. But natural order putting the 1.x milestones above the M milestones is **wrong**. POLY-1.0's body says its definition of done "is met when all six and the gates are done", the six being M7 to M12, so 1.0 runs after them. Today the board shows 1.0 to 1.3 at the top of planned, ahead of the slices they wait on. POLY-1.3 carries no `after:` at all, so even with 1.0 fixed it would still sort first. POLY-M5's "POLY-68 also needs POLY-67 (POLY-M4a)" is a dependency the table left out. Today natural order hides that, but it should not depend on luck. With the entries in R3, `milestone_order` over the real-repo case gives: D, M2b, M3, M3a, M4, M4a, M5, M6, M6a, M6b, M7 … M12, 1.0, 1.1, 1.2, 1.3, then the done and archived groups (run on the scratch copy of the case).

**Q4, token chart.** It takes the new order end to end. `build_tokens_payload` sorts milestone buckets by `milestone_order` over live and archived files, and `token-chart-logic.ts` keeps milestone bars in payload order (`issues.filter(kind === 'milestone')`, never re-sorted). Chronological mode omits them as before. The TS comment need not be fixed in this loop: `check_dist_freshness` compares source and `dist/` commit times, and a comment-only edit yields no `dist/` change to commit. Fix it at the next dashboard source change (R4 files that). The **Python** comment, though, has the same stale claim and costs no rebuild: `tokens.py` "milestone buckets by their own CREATION timestamp" above `_issue_sort_key`. Fix it here.

**Q5, TRACKER "Milestone order".** It matches the code on keys, groups, the cross-group rule, the lint refusals and `(none)` last. Add one sentence: a lane or bar naming a milestone with no file sorts after every known milestone, in natural order, before `(none)`. The code does this in `compareMilestoneIds` and `tokens.py`.

## Required

- **R1 (qa, fixture):** add shared cases to `tests/fixtures/milestone_order_cases.json`:
  - `paused` and an unknown status sit with planned;
  - `cancelled` sits with done;
  - an archived record with `status: in-progress` lands in group 3;
  - a two-node cycle beside a free milestone, with the full expected order.

  Then drop or keep the private cycle tests as qa prefers. Also fix the fixture `_comment`, which names `orderMilestones` / `order_milestones` where the functions are `milestoneOrder` / `milestone_order`.
- **R2 (qa, test):** one behavioural `/api/tokens` test. Two milestone files, one of them archived, plus a milestone bucket for each and one for an id that has no file. Assert the payload order. It replaces the source grep as the proof of plan point 4.
- **R3 (builder, files):** add these `after:` entries, then update the real-repo case and `EXPECTED_AFTER` (pin 1.0 to 1.3 and M5 too):
  - `POLY-1.0`: `[POLY-M7, POLY-M8, POLY-M9, POLY-M10, POLY-M11, POLY-M12]`
  - `POLY-1.3`: `[POLY-1.2]`
  - `POLY-M5`: `[POLY-M4a]`
- **R4 (builder):** fix the `tokens.py` comment above `_issue_sort_key`. Add the TRACKER sentence from Q5. The lead files a follow-up for the `token-chart-logic.ts` comment, to fix at the next dashboard rebuild.

Nit, not required: `sortListIssues` matches repo-less milestones to every repo, while `uniqueMilestoneKeys` treats a missing repo as `""`. They are two repo-matching rules for one comparator. They agree whenever issues and milestones both carry a repo or both lack one (unmeasured against a multi-root payload).

## Re-read at `3f152e79d` — approve

| Item | Result | Evidence |
|---|---|---|
| R1 | met | four new shared cases (paused and unknown with planned; cancelled with done; archived in-progress in group 3; two-node cycle beside a free milestone, full order); `_comment` names fixed |
| R2 | met | `TokenChartTakesTheSameOrderTests` asserts the `/api/tokens` order over a planned, a done, an archived open-status file and a file-less bucket; the source grep is gone |
| R3 | met | `after:` on POLY-1.0 (M7–M12), POLY-1.3 (1.2), POLY-M5 (M4a); `EXPECTED_AFTER` pins them and 1.1, 1.2; the real-repo expected order matches Q3 |
| R4 | met | `tokens.py` comment states the board order; TRACKER carries the file-less sentence |

Runs: JS milestone-order and append tests 38/38; `test_milestone_order` and `test_tokens_endpoint` pass; `cairn check` ok. Not in this re-read: the `test_cairn_test_boundary` / `infra/ci/anchor.mjs` LEDGER_TESTS item qa raised with the lead; it must be green before the merge. The `token-chart-logic.ts` comment waits on the lead's follow-up issue.

Property form at `2a7f55029`: it catches a bad, unknown or cyclic `after:` and any order that breaks the groups or a same-group `after:`. It does **not** catch what R3 was for, an `after:` that is missing or deleted: drop POLY-1.0's entry and every property stays green while 1.0 jumps above M7 to M12. That class is checked only by qa's one-time check at Validate and, after that, by review of each milestone edit.
