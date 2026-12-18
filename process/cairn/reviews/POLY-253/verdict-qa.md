# POLY-253 — qa-engineer verdict (POLY-253d)

**Green on this machine at 9aa88eae4** (browser), with the db runs below; the tip I push adds only the RR2 pin in `tests/db/posting-bulk.test.ts` and the issue's ticked criteria.

| Axis | Result | Evidence (sha) |
|---|---|---|
| Browser, whole suite (2 workers) | 646 passed, 0 failed, 8.2 min | 9aa88eae4 |
| Browser, Save tests (`connect-save-cases.ts`, imported by `connections.spec.ts`) | 12 of 12 within it | 9aa88eae4 |
| tests/db, whole battery | 5,959 passed, 0 failed, 43 skipped after a web build (42 needed the build, 1 is `POLY_MEASURE_S6`) | 35cc6d12a |
| tests/db, map limit 60 + web-server files | `import-link` 22, `web-server` 34, `locked-routes` 7, `web-server-limits` 1 (+1 S6 skip) | e9c9d6263 |
| tests/db, `posting-bulk` (RR2 pin now 60) | 32 passed; the 61-map test 0.45 s | this push |
| Unit: `provider-labels`, `account-range`, `rate-limit` | 14 + 10 passed | e9c9d6263 |
| tests/ci | 1,334 passed | before every push |

**Planted faults, each red, then removed and green:** a leaked id in `provider_account.map_refused` (log key pin); a provider type passed through unchecked; an institution left uncleaned; the first import ignoring `first_import_from` (3 of 4 red); New connection sending no feed start, the POLY-253 fault (attach and create red).

**Found and fixed in the tests during the gate:** the map limit (10 a minute) refused any Save of 11+ accounts (Principal's ruling: 60, 71fb7d0a9); `connections.spec`'s "switched off" retired the server key under New connection tests in the other worker (all New connection tests now run in that file's worker); keepalive N34 aged conn-owner's session under connections.spec (it has its own viewer now, and waits for each read); `custodial-create.spec`'s Done test pinned the superseded drawing (removed; #map-create-none is in `connect-save-cases.ts`); `posting-bulk` RR2 pinned map 10 (CI 50244492050).

**What CI must still show on the final tip:** the db job green across the whole battery (migration 0064 is in this loop, and `posting-bulk` RR2 has not run on CI at 60); both e2e chromium shards and the rate-limit leg green, each under its 10-minute step cap (local whole suite 8.2 min on 2 workers; `connections.spec` now about 1.2 min of one shard).
