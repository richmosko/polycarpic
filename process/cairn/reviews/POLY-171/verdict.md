# POLY-171 verdict (qa-engineer): **PASS**

- **Tested code:** `4e721f41d77c6e05e41d7020e41cb0af0b776551`.
- **Docs head:** `026a9611927f7c73c0d14cc5c9e921d3f6a6be24`. Nothing outside `docs/` and `process/` differs from the tested sha.
- **CI:** run `46345130279` (workflow_dispatch) on `4e721f41`, conclusion success, every job.

| Criterion | Result | Evidence at `4e721f41` |
|---|---|---|
| 1 identity-check procedure reviewed and in INFRA §7.5 | pass | `seceng-conditions.md` §4; §7.5's lead-in and seven steps read against it and match (docs head). seceng approved the build in `security-review.md` @ `a696408b` |
| 2 the pass-through verb, `--staging`; four others refused | pass | `test_cli.py` alone, local: 24 run, 0 failed (argv pinned element by element, prod and staging; one case per refused verb; W2 word counts) |
| 3 same checks as `user invite`; exit code passed through | pass | same 24: the bad emails, stopped service, unpinned image and unreadable release pointer give both verbs one line and code; 0, 1, 2 pass through. `cli.py` has one path after the verb check |
| 4 the owner is emailed; a mail failure does not stop the reset | pass | local db battery: `second-step-reset` A1, A2, A3, R2.2 fail-closed; `worker-mail-jobs` A4 (502, no status, 10 attempts spent, then delivery); `mail.test.ts` M1 to M3, 14 of 14 |
| 5 no grant changes | pass | A8: the three roles' privileges equal the literal captured before the build; its planted-grant red is in `red-run.md`; migration 0026 read: `CREATE` on `app` granted and revoked in the same file |
| 6 SECURITY and INFRA say the same as the build | pass, at the docs head | diffs read against the code: SECURITY @ `a696408b`, ARCH @ `27ca33b0`, INFRA D1 @ `4fca670d`. INFRA §7.1 step 16 omitted the two new gate-check requirements; fixed @ `026a9611` and read against `gate-check.sql` |

| Suite | Where | Result |
|---|---|---|
| db battery | local | 70 files, 1741 passed, 1 skipped |
| db battery | CI `db` | 70 files, 1741 passed, 1 skipped |
| `pnpm exec turbo run test --force` | local | 19 tasks successful |
| `pnpm typecheck` (unchanged packages from turbo's cache), `pnpm lint` | local | clean |
| `tests/ci`; `tests/layers`; `tests/config` | local | 902 passed; 568 passed; 100 passed, 15 skipped |
| `cairn check` | local | ok |
| full ops Python suite ("Operator CLI tests") | **CI only** | 686 run, OK. Not run locally: the `test_run_guard` hook refuses it, on the host and through `docker run`; the lead ruled to cite CI |
| image (Trivy, container and backup tests), deploy-real, unit with web e2e, lint (compose policy, infra fixtures), provision, guard | **CI only** | success |

**R3.10.7** (ruling addendum @ `cd5b61b1`) passes before and after the build: it guards one `method_removed` row per transaction, off the reset.

**Not shown by any run:** `polycarpic-ops cli user reset-mfa` has not run against a real compose stack or box. The wrapper is tested with a
fake process runner and the app command through `bin/polycarpic` against a real database; deploy-real does not call the verb. No real mail
was sent (fake mailers).

**Suite time** (local, same evening, base `73cc8ac7`; one clean run each, load average at start 3.0 base and 5.3 tip, so small differences
are noise). A first base run is discarded: it used a web build made on the tip, and 7 web-server cases failed with 503.

| Suite | Base | Tip | Tests |
|---|---|---|---|
| full db battery | 309.46 s | 318.75 s (+9.3 s) | 1713 → 1742 |
| `gate-check` (the four db files below were timed together) | 72.76 s | 75.44 s | 259 → 268 |
| `second-step-reset` | 2.29 s | 3.80 s | 10 → 27 |
| `worker-mail-jobs` | 1.25 s | 1.50 s | 9 → 12 |
| `auth-method-hold` (one case rewritten) | 12.16 s | 12.23 s | 26 → 26 |

`mail.test.ts` (12 → 14) and `test_cli.py` (11 → 24, 0.4 s on the tip) stay under a second.
