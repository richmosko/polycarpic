# seceng closing verdict: dfcb95d3d

**Pass, on condition that CI run 51706821909 on dfcb95d3d ends green.** It was still running when this was written. No open finding. The range is 6ada14822..dfcb95d3d, 14 commits.

| Axis | Result | Evidence |
|---|---|---|
| Settings | Pass. Only the `sandbox` block is removed; hooks and permissions are unchanged. | dfcb95d3d |
| Ruling § 3 | Pass. 14 of 14 items closed. | 57798a320, 9a7def465, 40cb1a094, c9dbee580 |
| Controls kept | Pass. No code path in `install.sh`, the hooks or `run_tests.py` changed: comments and one message only. | 57798a320 |
| SECURITY | Pass. 1.77.1: C-99, R-46 (the Principal's words, 2026-12-25), R-10 corrected. | c9dbee580 |
| PDF | Pass. `SECURITY.pdf` is byte-identical to the artifact of `pdf` run 51704920850 (sha256 `60ea12d1…c10bbbb`). That run rendered 57798a320, and no render input changed after it. | 62a3a6d0a |
| Tests | Pass locally: `test_poly274_sandbox_off` (6, the settings pin included), the identity hook tests (32), `test_agent_git_identity` (17). At 57798a320: `test_poly224_*` (104), `test_install*` (49, 1 skip). | dfcb95d3d |

Not run by me: `tests/ci/anchor.test.ts` and the full suite. CI covers both.

## What stays open

- **POLY-269 (P1).** Any process running as the Principal can swap the box-install files during the ssh step and get root on the box. Not accepted. Until it lands, `install.sh` runs only on his go-ahead.
- **R-10 and R-46.** The Principal acknowledged the facts behind both. The corrected R-10 line is to be shown to him in the PR before the merge.

## After the merge

Pull `main` into the main checkout, check that `.claude/settings.json` has no `sandbox` key there, and only then delete `.claude/settings.local.json`. In the other order the sandbox comes back on.
