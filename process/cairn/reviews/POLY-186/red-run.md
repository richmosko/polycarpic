# POLY-186 red run (qa-engineer)

Command: `pnpm vitest run --config tests/ci/vitest.config.ts tests/ci/shared-script-setup.test.ts tests/ci/image-check-no-modules.test.ts --exclude '.claude/**'`
Base: 651ece1d. Harness and controls only; the final assertion shape waits for seceng's form ruling.

Result: 10 tests, 8 pass, 2 fail (both for the right reason).

- `shared-script-setup.test.ts` 8 tests, 1 red: `build.yml: every step calling image.sh check has the setup it needs`
  - violation: `build: image.sh check at step N has no earlier install step`
  - passes: derivation (check needs packages, scan does not), positive control, negative control, order control, ci.yml, every other workflow.
- `image-check-no-modules.test.ts` 2 tests, 1 red: `prints a positive count in a tree with no node_modules`
  - `ERR_MODULE_NOT_FOUND: Cannot find package 'better-auth' imported from .../packages/auth/src/route-policy.ts`

## Green

(to be filled after devops-186's build)
