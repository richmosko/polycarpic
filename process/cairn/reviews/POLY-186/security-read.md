# POLY-186 — seceng: the form of the fix

Read at `651ece1d`: `.github/workflows/build.yml` in full, `infra/ci/image.sh` (check mode), `packages/auth/src/route-policy.ts`,
POLY-100 ruling R11 and seceng B1/B2 (`process/cairn/reviews/POLY-100/`), `tests/infra/build-pins-poly100.test.ts`,
SECURITY C-80, C-81, C-83 and the build-once control ("only `build` and `siblings` may push or attest, and they run no
package manager"). Nothing run.

## What the `build` job can do

It holds `packages: write`, `id-token: write` and `attestations: write`. After `docker/login-action` the runner holds a
GHCR credential on disk; `id-token: write` puts the OIDC request URL and token in every step's environment. Any code that
runs on that runner can therefore push to `ghcr.io/richmosko/*` and mint a Sigstore certificate naming
`build.yml@refs/heads/main`, i.e. a provenance attestation for a digest of its choosing. C-83's verify (repository,
workflow, `--source-ref refs/heads/main`) accepts that attestation. That is T-64 in full: the prod box pulls an image no
commit holds, short only of the operator's tag signature.

Today's `image.sh check` already runs host `node` on repository source (`route-policy.ts`) inside this job. It fails only
because nothing is installed. The pin test reads workflow text, so a script called from an allowed `run:` slipped past B2.

## The forms

| Form | Third-party code in `build` | What a malicious dependency gains | Verdict |
|---|---|---|---|
| (a) `pnpm install --frozen-lockfile` in `build` | Yes. Lifecycle scripts stay blocked, but `import('./route-policy.ts')` executes the top-level code of `better-auth`, `@poly/db`, `@poly/tenancy` and their trees on the runner. | Everything above: a pushed image and a valid main-branch attestation for it (T-64), plus the GHCR credential. Blocked install scripts do not help; the import is the execution. | **Refused.** Breaks POLY-100 B1, the build-once control and B2's pin (its mutant "pnpm install in build" exists to catch exactly this). |
| (b1) Count read with no packages (bash/awk over the `AUTH_ROUTES` literal) | No. | Nothing in `build`. Cost is drift: a second parser of the route list that a spread, a computed key or a one-line object breaks. It fails closed (a wrong count cannot match the image), so the cost is a red `main` build, which is itself a security cost (no signed image, no post-merge scan), as today. | **Acceptable**, only with a `tests/ci` parity test that runs on every PR touching the route list and asserts parser == `Object.keys(AUTH_ROUTES).length` from the real import. |
| (b2) Expected count as an argument or variable, fail if absent | No. | Nothing, but it only moves the question: the number comes from a hand-kept value (refused, POLY-143 D8) or from (c). | Acceptable only as the interface of (c). |
| (c) `release-lint` computes the count, hands it to `build` as a job output | No. | `release-lint` holds `contents: read` only and already runs installed code (the compose-policy lint). A malicious dependency there can set the number. A wrong number fails the check, or passes it only for an image whose route list was altered by some other compromise of `build` itself, which this check exists to detect and which (c) does not make easier. Gain: denial of the release, and the falsification of one check. No credential, no push, no attestation. | **Preferred.** |

**Stronger option, plainly:** (c) and (b1) are equally strong on what matters, the privileged job runs no dependency
code. I prefer (c) because the count comes from the module itself, the same way `ci.yml` and the image smoke read it, with
no second parser to drift; its one cost is a value crossing jobs, which the conditions below bound. (b1) is the fallback
if devops shows (c) costs more than one output and one env line. Either costs no CI time worth measuring
`(unmeasured)`: `release-lint` already installs.

## Conditions on (c)

1. One way to compute the count, used by both `build.yml`'s `release-lint` and `ci.yml`'s `image` job (a script or an
   `image.sh` mode that only the installing jobs call). No number in any script or workflow (D8).
2. The value travels step output → `release-lint` job output → an `env:` entry on `build`'s check step. Never a `${{ }}`
   expression inside a `run:` body (C-81, T-93). No file crosses jobs (R11).
3. `image.sh check` no longer runs host `node` and imports no repository source. It takes the count from the environment
   and fails, with a message naming the variable, when it is absent, empty, not all digits, zero, or has a leading zero.
   The in-container smoke (`--network none`, `--cap-drop ALL`, no runner environment passed beyond the count) stays.
   No fallback that computes the count with `node` when the variable is unset: "how was I called" is not something the
   script can know, and a fallback is the path by which a later install in `build` would start executing dependency
   code again. `ci.yml`'s `image` job and local runs compute the count in a step of their own (condition 1) and pass it.
4. `release-lint` stays exactly `permissions: {contents: read}`, frozen lockfile, strict builds. `build` gains no
   permission, secret, action, network fetch or `run:` outside B2's set; `needs: [siblings, release-lint]` unchanged.
5. Pins, each shown red on its mutant: `build`'s check step reads the count from `needs.release-lint.outputs.<name>`
   and nothing else; the output is dropped; the env entry is replaced by a literal number; `release-lint` gains a
   write permission. And criterion 3 from the security side: no mode of `image.sh` (or any `infra/ci` script) that
   `build` or `siblings` calls runs `node`, `pnpm`, `npm`, `npx` or `corepack`, read from the script, not only the
   workflow text. Red on today's `image.sh`.

## Review of the build

_Part 2: pending the sha._
