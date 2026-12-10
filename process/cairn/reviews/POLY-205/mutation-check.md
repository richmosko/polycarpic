# POLY-205 mutation check (qa-205)

Run on the combined tip, one container suite alone. Each mutant was an edit to one source file in the worktree, the named files run, then the file restored byte for byte; nothing was committed. Test titles are shortened; the file is the one that went red. M1 to M11 are the lead's list; M12 and M13 are added for the B2 and B1 review fixes.

| Mutant | Source edited | Result | Red in |
|---|---|---|---|
| M1a mint's published check never refuses | 0048 `mint_job_grant` | killed | import-enter-job (cases k, l; 3 tests) |
| M1b mint ignores `retired_at` | 0048 | killed | import-enter-job (case l, KP15 race n; 2 tests) |
| M2 web's byte compare removed | `credential-key.ts` | killed | import-link-post MISMATCH, connections-list-route mismatch (4 tests) |
| M3 second `keyState` after the mint removed (A3) | `link.ts` | killed | import-link-post A3 (1 test) |
| M4 step-up before key | `link.ts` | **SURVIVED, then killed**: the existing order tests only covered an unset key and a published key. New test "ORDER (ruling 6.1, M4)" asserts a stale step-up is 503 for an unpublished, a mismatched and a retired key, and 403 when the key is published | import-link-post ORDER |
| M5a definer's call-text check removed | 0048 | killed | credential-keys (42501 refusal) |
| M5b EXECUTE also granted to `poly_app` | 0048 | killed | credential-keys, pgTAP (23 tests) |
| M6a audit trigger dropped | 0048 | killed | credential-keys, drill-trigger-list, pgTAP (5) |
| M6b audit trigger plain ENABLE | 0048 | killed | credential-keys, drill-trigger-list, pgTAP (4) |
| M7 no-truncate trigger dropped | 0048 | killed | credential-keys, drill-trigger-list, pgTAP (7) |
| M8a flag on replace/retire removed | 0048 | killed | connections-list-route, credential-keys, import-enter-job (5) |
| M8b restore removed | 0048 | killed | connections-list-route, credential-keys (2) |
| M9 INSERT granted to `poly_app` on the key table | 0048 | killed | credential-keys, pgTAP (5) |
| M10 log filter lets key bytes through | `log.schema.json` | killed | log-seceng S-5, S-6 (2) |
| M11 GET `linkOn` true when the key is unset | `list.ts` | killed | connections-list-route (2) |
| M12a restore ignores `published_at` (B2) | 0048 step 6 | killed | credential-keys "B2 replace, retire, return" |
| M12b replace stamps `published_at` with `now()` (B2, seceng condition) | 0048 step 1 | killed by a static pin on the definer's source: every `published_at =` in it is `pg_catalog.clock_timestamp()`, none `now()` or `transaction_timestamp()` | credential-keys (1 test) |
| M13 page reads the second-step state only when linking is on (B1) | `+page.server.ts` | killed | e2e connections.spec B1 (dialog never opens) |

M12b cannot be told from a behaviour test (each publish in the tests is its own transaction, so the two clocks agree), so it is pinned on the function source.
