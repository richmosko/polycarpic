# POLY-221 QA verdict (qa-221)

**Verdict: pass.** The green tree is 6b8e186bc. Every run below is local, on the lead's Mac mini, under a container slot the lead granted. seceng-221's C1 line is pass (security-review.md @ 2f9a40614), and C1's source is unchanged since the reviewed 29eb957c0 (`git diff 29eb957c0 6b8e186bc` on feeds.ts, the map route and custodial.ts is empty).

| Run | Tree | Result | Time | Cap |
|---|---|---|---|---|
| tests/db, whole battery | 9fa7bc302 | 6,149 pass, 5 fail, 1 skip (S6, by intent). All 5 are fixed and rerun green below | 815 s (762 s at POLY-196) | job 15 min, in 3 CI shards |
| tests/db, the files the fixes touched (posting-post, posting-bulk, posting-list, feed-hand, feeds-221, dashboard-recent, dashboard-recent-hand, import-opening; earlier connect-map-refused-log, connections-list-route, custodial-create-form) | 6b8e186bc (the last three at e91ffffb7 and 051463b12) | 206/206; 141/141 | | |
| e2e chromium, whole | 9fa7bc302 | 662 pass, 1 fail (bank-categories:94, the C7 class, fixed at efd2f6e8d) | 505 s, one run | step 10 min, leg guard 8 min, in 2 CI shards |
| e2e bank-categories, feeds-221, linked-entries | 6b8e186bc | 39/39 | 1.8 min | |
| e2e connections.spec (connect-save, sync, failure, 221 cases) and feeds-221 | e4ce93b88 era (after f5f520d0f) | 38/38 | 1.6 min | |
| unit: apps/web; packages, apps/parser, apps/worker; tests/ci | 6b8e186bc | 1,466; 1,894; 1,336, all pass | | |
| SC7 isolating case on Linux 6.8 (node:26.12.0-slim, `--network none`) | c3cbcfd1d (server.test.ts unchanged since) | control 3/3 green; plant 3/3 red | | |

**Plants.** Every C1 condition (SC1 to SC6, with SC2 isolated below the route and SC5 for a non-member), C4, C6, C7 (twice: the no-range hold, and G5 keeping a card with no liability account), C8's SC7 case and failure-reason went red on their planted faults. Each was reverted with a clean tree read after (`plants.md`). Two plants are recorded as staying green by design: SC2 b at the route level (the route also upper-cases the mask; the case below the route is red), and SC5's entity-bind plant for a non-member (RLS answers 404, the second barrier).

**Found and fixed in the loop.** C7's hold first took over rows G5 refuses: crypto wallet, tax authority, and a card with no liability account. backend-221 fixed it at 19c2f9ad9 and efd2f6e8d; posting-post, posting-bulk, posting-list C7 and bank-categories pin it. Three pins followed C1 and C2. The POLY-253 connect-save cases moved to the one-request create. The create_failed sentence was false after a lost answer; designer-221 re-ruled it and frontend-221 built it at f5f520d0f.

**For the lead.** The chromium-2 shard's e2e step ran 6.4 to 7.4 min on recent main merges, past the leg guard's 6-minute warning in every run and at 92% of its 8-minute fail line (`suite-times.md`). No split was made in this loop; that call is yours with devops-engineer. The local battery grew 53 s (762 to 815 s).
