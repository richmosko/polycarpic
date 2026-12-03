# POLY-143 scope (Principal, 2026-12-03)

The umbrella held about 54 distinct items (`inventory-devops.md`, `inventory-qa.md`, `notes-from-poly-79.md`). The Principal chose test time first ("running CI to closure seems to take an hour these days"), then approved the five items below after the measurements in `ci-closure.md` and `timing-rank.md`.

Measured (last 10 merged feature PRs, PR #191's merge wait left out): waiting between runs 42%, real failures 22%, the final green run 17%, a second green run dispatched before the PR 13%, flakes 4%, cancelled runs 4%. A full run is 8 to 14 minutes; a typical PR needed about six runs.

## In this loop

1. **Catch CI-only failures before the PR.** One command that runs what CI's lint, layers and cairn jobs run, in a clean checkout of the branch (D18, D23, D8, the tests/layers clean-checkout item).
2. **Remove the sign-in waits from the browser suite** (Q9) and rebalance the shards (D12). seceng rules the test-only mechanism first: production must not be able to enable it. The rate-limit spec keeps the real limit.
3. **The deploy check's 600-second step.** Read it and report the cause; fix only if cheap and outside the deploy path's security-sensitive parts.
4. **The database job:** `gate-check.test.ts` (150 s), the 60-second hung-handler wait in `web-server-limits.test.ts` (seceng looks at any test-only deadline), and the pid-derived ports (Q1, Q2).
5. **A lighter gate** in place of the second full run before the PR (D6): a mechanical rule by changed files; migration, deploy and workflow loops keep the full gate.

Also in: the dependency-audit exemption that expires 2026-12-17 (D25), and the two timing-record faults the measurements depend on (D1, D2).

## Deferred to later loops

The container leak and the container-suite lock (Q3 to Q6), the redundancy audit (Q26), cost attribution and loop caps (D15, D16, D27), the remaining local-gate items, and every other row of the two inventories. The three web tidy-ups from POLY-129's review (D26, D28, D29) go to a web issue.
