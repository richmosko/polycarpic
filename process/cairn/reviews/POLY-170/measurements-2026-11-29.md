# POLY-168 deploy-real exit 137: memory measurements (backend-168, 2026-11-29)

Setup: Docker Desktop, arm64 (CI is amd64, so absolute numbers will differ). `origin/main` image built from `git archive`; branch image `polycarpic:ci`
at e1874a91. Limit runs: `--memory 192m --memory-swap 192m --network none`. CI/compose set no `memswap_limit`; these runs allow no swap.
"Service" is a stand-in: `apps/auth/src/main.ts` imported, `createAuth(authOptions(...))`, one hash; **no DB pool or listener**, so the real one is
somewhat larger. "MB" below means MiB. Probes: session scratchpad `mem/` (probe.mjs, two.sh, light.mjs, list.mjs, conc.mjs), not kept in the repo.

## Verdict: OOM kill confirmed
Branch + the test's helper: exit 137, `memory.events oom_kill 1`, peak = 192, killed during the helper's scrypt. The service survived.

## Service plus helper in one 192 MiB container (3 runs each, service settled first)
| | service RSS | service private (anon) | container, service alone | result | peak |
|---|---|---|---|---|---|
| main, test's helper | 137-138 | 73-74 | 79-81 | pass 3/3 | 180-183 (9-12 spare) |
| branch, test's helper | 141-144 | 77-81 | 84-86 | 137, 3/3 | 192 |
| branch, list in compact byte form | 142-151 | 79-88 | 85-94 | 137, 3/3 | 192 |
| branch, light helper | 145-150 | 81-88 | 88-94 | pass 3/3 | 140-144 (48+ spare) |

Across all branch runs the service alone is 84-94 against main's 79-81: +3 to +15 MiB, noisy (V8 sizing).

## The helper process
- main: RSS 126 after createAuth, peak 162 (anon 67).
- branch: RSS 136-148 after createAuth (anon 77-89), killed in the hash.
- light helper (`hashPassword` from `/app/packages/auth/node_modules/better-auth/dist/crypto/index.mjs`, no createAuth): peak RSS 95, anon 19.
- No limit, single process (one run each): RSS settled/peak: main 227/258, branch 257/288. V8 is lazier without a limit; not the staging figure.

## The list alone (bare node, gc forced, 192 MiB, one run each)
| form | kept anon | JS heap | load peak | load | lookup miss |
|---|---|---|---|---|---|
| Set of 117,585 strings (as built) | +17.4 | +7.7 | +27.0 | 52 ms | 0.001 ms |
| Set without the per-entry normalise check | +17.1 | +7.7 | +22.2 | 36 ms | |
| file bytes + `Buffer.includes("\nentry\n")` | +2.9 | 0 | +3.4 | 3 ms | 0.3 ms |

The compact form saves about 14 MiB in isolation, but in the full service I saw no saving outside the noise (table above) and it did not fix the 137.

## Hashes at once in the service alone (192 MiB, 5 rounds, ONE run each)
| at once | main peak | branch peak |
|---|---|---|
| 2 | 138 | 150 |
| 3 | 168 (24 spare) | 184 (8 spare) |
| 4 | killed 137 | killed 137 |

Each scrypt takes about 32 MiB and libuv runs up to 4 at once. **Pre-existing on main:** four sign-ins at the same moment can kill the 192 MiB auth
container (the stand-in has no pool or listener, so the real margin is smaller). The rate limit is per IP, so it does not bound this across addresses.
This is for devops and seceng (limit, or `UV_THREADPOOL_SIZE`, or a cap on concurrent hashes). I have not measured any of those remedies.

## Proposed smallest fix for CI: the test helper (qa's file, `tests/infra/deploy-real/1-web-served.test.ts` B4)
Replace the createAuth block with:
`const { hashPassword } = await import('/app/packages/auth/node_modules/better-auth/dist/crypto/index.mjs');` and hash stdin with it.
- Same function: `options.ts` sets no `emailAndPassword.password`, and our wrapper calls the original hash unchanged. B4's sign-in 200 proves the format.
- It drops "made by the container's own configuration": if someone later sets a custom hasher, B4's sign-in would fail (so it would be noticed).
- No product code and no limit change. It does not widen the service's own headroom (above).
