# POLY-186 red run (qa-engineer)

Base: 651ece1d. Form (c) per seceng's security-read.md (a count script in the installing jobs; `image.sh check` takes EXPECTED_ROUTES from env, runs no host node).

Command: `pnpm vitest run --config tests/ci/vitest.config.ts tests/ci/shared-script-setup.test.ts tests/ci/auth-route-count.test.ts --exclude '.claude/**'`

Result: 36 tests, 14 red, 22 pass (c7220927 had 33/13/20; the next commit adds three install-gate controls and turns the ci.yml install rule red).

Install-gate rule: an earlier install step counts only with no `if:` or the caller's identical `if:`. `ci.yml: every unprivileged step that calls a host-tool mode has an earlier install` is red today: the `image` job runs on image, node or backup changes, but its install step carries `if: needs.changes.outputs.image == 'true'`, so a node-only change calls the tool with no install.

`shared-script-setup.test.ts`: 30 tests, 10 red.
- derivation: `real image.sh: check, scan and sbom run no host tool` red: `check: expected true to be false` (the arm runs node on the host).
- `build.yml: no privileged job calls a host-tool mode` red: the `build` job calls `image.sh check`.
- `build.yml` and `ci.yml: every image.sh check call passes EXPECTED_ROUTES from an output` red: no `env: EXPECTED_ROUTES`.
- six `image.sh check` refusal tests (unset, empty, non-numeric, mixed, zero, leading zero) red: stderr is `image check: uid 1000 can write under…`, not a message naming EXPECTED_ROUTES.
- passing: the controls (positive and negative for each rule, order), `ci.yml` privileged/install rules, the positive valid-count case.

`auth-route-count.test.ts`: 3 tests, 3 red: `Cannot find module .../infra/ci/auth-route-count.mjs`.

The earlier `image-check-no-modules.test.ts` (red with `Cannot find package 'better-auth'`, c8696293) is removed: under form (c) the read leaves `image.sh`, and criterion 1 is carried by the refusal tests (which run with a stub `docker` and no node).

## Green

(to be filled after devops-186's build)
