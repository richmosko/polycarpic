# Box operations, CI and the tooling that gates merges

**Paths:** `infra/` (ops, deploy, compose, caddy, backup, postgres, ci, lint, hetzner, operator, `provision*.sh`, `restore.sh`, `drill.sh`), `.github/workflows/`, `Dockerfile`, `bin/polycarpic`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, any `package.json`, `renovate.json`, `.claude/hooks/`, `.claude/settings.json`, `.githooks/`, and the four skills that make up the merge gate (`work-issue`, `risk-review`, `testing`, `security-read`).

**Questions**
1. Does anything run as root on bytes or paths another process can write: a temp file, a symlinked parent, the caller's working directory?
2. Are actions pinned by sha, and fetched tools checked against a sha256?
3. Does pull-request data appear as `${{ }}` inside a `run:` step?
4. Is there a `pull_request_target`, a widened `permissions:`, a cache restore in the attested build, or a relaxed strict dependency build?
5. Does a path filter or a shard change drop a file from every list?
6. Does a compose change publish a port, mount the Docker socket, or loosen `cap_drop` or `read_only`?
7. Does a flag or a variable skip a check?
8. For a change to the gate itself: does it make any path low that was high, let a red or unproven result count as passed, or let the author's context stand in for the reviewer's?
9. Does a new or changed dependency run an install script, and is its lockfile entry the registry's?

**What should prove it:** `tests/infra/ops/test_*.py`, `tests/infra/provision/ops.test.ts` (real root, the `provision` job, CI-only), `tests/infra/deploy-real/`, `tests/ci/*.test.ts` (`ci-workflow`, `build-workflow`, `pins`, `strict-builds`, `changes`), `tests/infra/lint*.test.ts`, `tests/workflow/test_poly277_risk.py`, `tests/workflow/test_poly278_plant_fault.py`.

**After the merge:** a change under `infra/ops/` or `infra/deploy/` reaches the box only by `infra/ops/install.sh`, which needs the Principal's go-ahead and `ssh-add`. A deploy never updates the operator tool.

**SECURITY controls:** C-81 workflow hardening and sha pins; C-83 the pull-based, verified deploy; C-70 container hardening, only Caddy publishes ports; C-99 the box checks what `install.sh` sends (R-46 and R-29 are accepted risks).
