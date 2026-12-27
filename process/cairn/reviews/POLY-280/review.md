# POLY-280: review

Reviewer: a fresh `Plan` agent started with `model: "fable"`, briefed from `.claude/skills/risk-review/assets/reviewer-brief.md`. It read `b1fb3517c..081e99133` (text and tracker only), surface gate, and ran nothing.

## Blocking, fixed

| Finding | Fix |
|---|---|
| Nothing enforced "two conditions come first": POLY-292 and POLY-293 blocked nothing but POLY-283, and the entry did not say what a high change on a security surface gets before POLY-293 lands | POLY-281, POLY-282, POLY-283 and POLY-286 are blocked by both. DECISIONS states the interim rule: until POLY-293 lands, such a change also gets a `seceng` agent's read on Fable before the merge word |

## Notes

| Note | Fix |
|---|---|
| "money" is not a surface of the risk script, and migrations were left out | DECISIONS, pilot.md and POLY-293 name the auth, tenancy, ledger and migrations surfaces |
| "Accepted without evidence" left out limits pilot.md states | The entry now lists them: no screen look, every session on Fable, no domain skills, merges under a day old and not confirmed on staging |
| "three red CI runs": the table sums to two | pilot.md and POLY-292 say both red runs |
| "less than half the time" is false for POLY-255 (47 minutes against 43) | Stated per issue |
| POLY-255's one blocking finding was missing from the findings table | Added |
| The Why gave only the favourable rows | The entry now states POLY-259's cost and time against the Standard median, and the red runs |
| POLY-259's row (2 reads, 8 notes) did not match its review.md | 3 reads, 11 rows |
| The table differs from the pilot record comments | pilot.md says how each column is counted |
| Secrets and imports are not in the second reviewer's scope | Kept, and put to the Principal as a scope question |
| Criterion 2 has no baseline side | pilot.md says the baseline counted no findings per loop; the criterion's proof line says so |

## Second read: `081e99133..268bf9363`

No blocking finding; the first read's blocking finding is closed. Three notes:

| Note | Outcome |
|---|---|
| "Notes, all fixed" listed six of nine | Fixed in `c49e61f62`: the three are in the table above |
| The interim seceng read and the wider surface list were written after "Approved by" | Put to the Principal by name; approved 2026-12-27 ("yes, approve the interim rule and merge when green") |
| The interim rule is in DECISIONS only; a loop that reads only the skills gets one reviewer | Fixed: one sentence in `risk-review`, author step 2 |

Open for the Principal, not part of this change: whether the second reviewer's scope also takes the secrets and imports surfaces.

## Third read: `268bf9363..7fbd96a5c`

No blocking finding. Three notes, fixed in `7fbd96a5c..63ce285e7`:

| Note | Outcome |
|---|---|
| The interim sentence had no test | `tests/workflow/test_poly280_interim_security_read.py` holds it whole; planted (sentence removed): caught |
| "read-only" is by instruction only (`seceng` has edit tools and `model: opus`); no brief named; whether a spawn-time model beats the agent file is not measured | The sentence names the brief and the instruction, and has the model the read ran on recorded in `review.md`. The measurement stays open |
| No POLY-293 criterion removes the sentence | Added |

## Fourth read: `7fbd96a5c..63ce285e7`

No blocking finding. Reviewed sha: `63ce285e7`; after it, only this record. Found sound: the pass-through entry's reason in `tests/workflow/test_cairn_test_boundary.py` is true (the new test opens the skill file only; no guard pattern or list changed), and the held sentence equals the skill's line word for word. One note: this record still called the fixes unread; corrected here.

## Checked and found sound by the reviewer

The five costs, commit counts, minutes to a PR, the baseline medians, and the POLY-251 and POLY-291 rows.

## Not checked by the reviewer

Figures that need the network (`gh`), and any run.
