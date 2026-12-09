# POLY-200 — the journal post's cost under the MFA lock, measured again (qa-engineer, at 3bceb36a)

**Verdict: at the limit within the spread.** Case (b), 0043 against 0042: 1.270 (run 1, three rounds) and 1.245 (run 2, five rounds), against the 1.25 limit. Across all eight rounds the per-round ratio runs 1.216 to 1.282 (four rounds over 1.25, four under) and the eight-round middle is 1.250 (25.02 / 20.02 ms). Neither run decides it; the lock's cost on the 200-line post sits on the limit. No change to `app.has_role` or a policy is made in this loop.

## Method

Same harness as `process/cairn/reviews/POLY-166/hot-path.md` (throwaway, `temp/`, not tracked): enrolled sole owner, `poly_app` through `app.enter_session`; a fresh database per round; 50 posts and `VACUUM ANALYZE` first; two warm-ups then seven runs per case, median; client-side milliseconds. Three arms per round, in order 0042, 0043, head: **0042** is the migrations up to `0042_ledger_chain_rules`, **0043** adds `0043_per_entity_lock` (the lock), **head** is the repository at 3bceb36a (adds `0044_export_fingerprint`, POLY-110's triggers on ledger tables). The earlier record compared 0042 with 0043 only; the third arm separates the lock's cost from the export's. Only (b) decides; (a) and (c) are recorded.

**Machine:** a Mac Mini with Docker through Colima (4 CPUs, 8 GB), not the laptop of the POLY-166 runs, so compare ratios, not milliseconds (0042's (b) reads about 20 ms here against about 34 ms there). Quiet: no other container, browser or test run; sleep prevented by `caffeinate`. Run 1 and run 2 were taken one after the other the same hour. Raw logs are in the qa-engineer worktree's `temp/` (not tracked).

## Results

(b) is the decisive case. "Middle value" is the middle of the sorted rounds, as in the POLY-166 record.

### Run 1 (3 rounds)

| Case, ms | arm | rounds (in order) | middle value | range |
|---|---|---|---|---|
| (b) one entry, 200 lines | 0042 | 19.58, 19.69, 21.44 | 19.69 | 19.58–21.44 |
| (b) one entry, 200 lines | 0043 | 25, 24.56, 26.16 | 25 | 24.56–26.16 |
| (b) one entry, 200 lines | head | 24.87, 24.55, 24.77 | 24.77 | 24.55–24.87 |
| (a) 10,000 audit_event rows | 0042 | 193.6, 206.45, 198.77 | 198.77 | 193.6–206.45 |
| (a) 10,000 audit_event rows | 0043 | 8.65, 8.96, 10.33 | 8.96 | 8.65–10.33 |
| (a) 10,000 audit_event rows | head | 8.97, 9.47, 9.34 | 9.34 | 8.97–9.47 |
| (c) 10,000 journal_line rows | 0042 | 7.42, 7.31, 7.95 | 7.42 | 7.31–7.95 |
| (c) 10,000 journal_line rows | 0043 | 7.53, 7.3, 7.99 | 7.53 | 7.3–7.99 |
| (c) 10,000 journal_line rows | head | 7.39, 7.32, 7.7 | 7.39 | 7.32–7.7 |

| Ratio of the middle values | (b) | (a) | (c) |
|---|---|---|---|
| **0043 / 0042 (the lock; the 1.25 limit)** | 1.270 | 0.045 | 1.015 |
| head / 0042 (what the post costs today) | 1.258 | 0.047 | 0.996 |
| head / 0043 (the export triggers, 0044) | 0.991 | 1.042 | 0.981 |

(b) 0043 / 0042 per round: 1.277, 1.247, 1.220. 0042 arm spread on (b): 19.58–21.44 ms (9.5% top over bottom).

### Run 2 (5 rounds)

| Case, ms | arm | rounds (in order) | middle value | range |
|---|---|---|---|---|
| (b) one entry, 200 lines | 0042 | 19.89, 20.18, 20.23, 20.12, 19.92 | 20.12 | 19.89–20.23 |
| (b) one entry, 200 lines | 0043 | 25.14, 24.54, 25.04, 25.79, 24.96 | 25.04 | 24.54–25.79 |
| (b) one entry, 200 lines | head | 25.45, 24.85, 25.15, 25.29, 25.2 | 25.2 | 24.85–25.45 |
| (a) 10,000 audit_event rows | 0042 | 199.7, 200.25, 196.28, 197.01, 200.35 | 199.7 | 196.28–200.35 |
| (a) 10,000 audit_event rows | 0043 | 9.12, 10.01, 9.02, 8.87, 9.38 | 9.12 | 8.87–10.01 |
| (a) 10,000 audit_event rows | head | 8.86, 10.37, 9.01, 8.93, 11.03 | 9.01 | 8.86–11.03 |
| (c) 10,000 journal_line rows | 0042 | 6.98, 7.16, 7.3, 7.32, 7.43 | 7.3 | 6.98–7.43 |
| (c) 10,000 journal_line rows | 0043 | 7.44, 7.25, 7.25, 7.34, 7.5 | 7.34 | 7.25–7.5 |
| (c) 10,000 journal_line rows | head | 7.14, 7.15, 7.2, 7.21, 7.26 | 7.2 | 7.14–7.26 |

| Ratio of the middle values | (b) | (a) | (c) |
|---|---|---|---|
| **0043 / 0042 (the lock; the 1.25 limit)** | 1.245 | 0.046 | 1.005 |
| head / 0042 (what the post costs today) | 1.252 | 0.045 | 0.986 |
| head / 0043 (the export triggers, 0044) | 1.006 | 0.988 | 0.981 |

(b) 0043 / 0042 per round: 1.264, 1.216, 1.238, 1.282, 1.253. 0042 arm spread on (b): 19.89–20.23 ms (1.7% top over bottom).


## Reading

- **The lock's cost (0043 / 0042, the 1.25 limit):** 1.270 and 1.245. POLY-166's own record read 1.22 on the laptop, with one round at 1.25; here single rounds reach 1.282. The three-round run 1 had a high 0042 round (21.44 ms); run 2's 0042 arm is tight (19.89 to 20.23 ms, 1.7%) and its 0043 arm spans 24.54 to 25.79 ms (5.1%), which is wider than the 0042 arm and is the spread that decides the sign.
- **Today's post (head / 0042):** 1.258 and 1.252, also on the limit.
- **The export's triggers (head / 0043):** 0.991 and 1.006: nothing measurable. 0044 adds no cost to the post; the cost is the lock's.
- **(a) and (c):** (a) stays at 0.045 of 0042 (the once-per-statement form from POLY-166 Addendum 6); (c) at 1.0.
- **What would settle it:** nothing in this machine's noise. If the limit is to bind, the next step is the ruling's own fallback (the per-row policies that call `has_role` take the once-per-statement form `audit_event_select` uses, `app.role_entities`), which is a change to a policy and is Full tier.
