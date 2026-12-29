# POLY-287 review

Risk script: `high`, surface box (`infra/ops/install.sh`); the test file is `reviewed`. One reviewer, a `Plan` agent started with `model: "fable"`, read against the box checklist. No security reviewer: the script names none of auth, tenancy, ledger, migrations, secrets or imports, and no path under `docs/SECURITY/`.

## Reviewed shas

- general: `4e7792cab`
- blocking open: none

## General reviewer

Two reads: `9af606f98..9583e1071`, then `9583e1071..4e7792cab`. No blocking finding in either.

| Finding | Outcome |
|---|---|
| NOTE. The 128+N test runs through the fake ssh and a pass-through sudo; `tests/infra/provision/ops.test.ts` has no signal case, so real sudo and sshd carrying 143 or 137 to the operator is unproven | Left, and said to the Principal at the merge question |
| NOTE. Every test started `install.sh` with bash; the new `sha256_stdin` never ran under the `#!/bin/sh` the operator gets | Fixed in `4e7792cab`: the hash tool case and one whole install also run under `sh`. On this Mac `sh` is bash in POSIX mode; dash runs it on CI only |
| NOTE. The hash tool test asserted a non-zero exit, not 1 | Fixed in `4e7792cab` |

## Not checked by the reviewer

No test or plant was run. Behaviour over real ssh and sudo. Whether the exit code the ssh client gave for a signalled installer before POLY-269 was 128+N: the criterion says so, and it was not measured.

## Author's notes

- Red first: `b94ea0bb8` holds the two tests alone; they failed with ssh reached, and with 241 where 143 was wanted.
- Planted faults: 3 listed in `plants.json`, 3 of 3 caught on `4e7792cab`.
- `install.sh` was not run against the box in this loop.
- No design doc states either behaviour; none was edited.
- `pnpm pre-pr` green on `9583e1071` and `4e7792cab`.
