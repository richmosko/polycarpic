# POLY-234 security review (seceng)

Reviewed commit: `90c808122` (diff `6ef95f199..90c808122`): `infra/caddy/Dockerfile`, `infra/backup/tools.Dockerfile`, `tests/infra/edge-static.test.ts`, `tests/infra/image/caddy-build.test.ts`, `tests/infra/image/gobin.ts` (new), `tests/infra/image/tools-build.test.ts` (new), `tests/infra/shipped-apt.test.ts`, `docs/INFRA/index.html`, the issue file.
Sources: the diff; `infra/caddy/Caddyfile`; `infra/compose/edge.yml`, `prod.yml`, `staging.yml`; `infra/backup/upload.sh`; `infra/ops/commands/upload.py`; `.github/workflows/build.yml` and `ci.yml`; the Go vulnerability database (pkg.go.dev/vuln GO-2026-7051, -7052, -7037, -7039, -7049); `sum.golang.org/lookup/golang.org/x/net@v0.64.0`; `downloads.rclone.org/v1.76.0/SHA256SUMS`; the registry manifests of the two builder images (read with `docker buildx imagetools inspect`, no container run); `gh release list`.

## 1. The advisories

All five were published on 2026-12-08 and are fixed in Go 1.27.5 (and 1.26.12). Two of them are also fixed in `golang.org/x/net` v0.64.0.

| CVE | GO id | What it is | Where |
|---|---|---|---|
| 97044 | GO-2026-7051 | Unicode-to-ASCII hostname conversion does not cap label length, so a long invalid hostname burns CPU | client side: `net/http` Client/Transport, `x/net/idna` |
| 97047 | GO-2026-7052 | a backend that returns a huge number of trailers makes the proxy and HTTP/2 server burn CPU and memory | `httputil.ReverseProxy`, HTTP/2 server, `x/net/http2` |
| 97048 | GO-2026-7037 | a Content-Type or Content-Disposition with many unused RFC 2231 parameters causes heavy allocation | form parsing, `mime/multipart`, `ReverseProxy` |
| 97049 | GO-2026-7039 | a long Content-Disposition stays pinned in memory during multipart parsing | `mime/multipart` |
| 97053 | GO-2026-7049 | with an `https://` client proxy, the proxy connection is pooled under the target's address, so the proxy sees later HTTPS requests | `net/http` client |

## 2. The change adds only the fixed inputs, each pinned: PASS

**Caddy.**
- Two values change, and nothing else does. The builder `FROM` digest moves from `f9beaa5d…` to `409a9e51…`, and the x/net replace moves from v0.62.0 to v0.64.0.
- The registry's `caddy:2.11.9-builder` tag resolves to `409a9e51…` today, and that image's config says `GOLANG_VERSION=1.27.5`. So the digest is the Go pin.
- The klauspost replace, `XCADDY_SETCAP=0`, the runtime `FROM` digest, the apk floors and every runtime line are unchanged.
- No checksum-weakening token is added. The R7 guard is unchanged and still covers this file.

**rclone.**
- The binary is no longer taken from the release zip. It is built from the release source archive with these inputs:
  - `golang:1.27.5-bookworm@sha256:d4287285…`. That tag resolves to this digest today, and the image sets `GOLANG_VERSION=1.27.5` and `GOTOOLCHAIN=local`. With `GOTOOLCHAIN=local`, `go get` cannot fetch a newer toolchain behind our back: it fails instead.
  - The source archive's SHA-256 `fa2b2e4a…`. I checked it against the line for `rclone-v1.76.0.tar.gz` in rclone's PGP-signed `SHA256SUMS`. I did not verify the PGP signature itself; the TLS fetch from rclone's host is the trust root, as it was for the zip.
  - x/net v0.64.0, held by its zip hash `h1:53ifrhEz…`. I checked that hash against `sum.golang.org`, and `grep -qxF` against `go.sum` fails the build if it differs.
- Every other module comes through the default proxy and is checked against `sum.golang.org`. The Dockerfile sets none of `GOFLAGS`, `GOPROXY`, `GOSUMDB`, `GONOSUMDB`, `GOPRIVATE`, `GOINSECURE` or `GOTOOLCHAIN`, and the new static test refuses all of them.
- The final stage is unchanged except for the `COPY --from=build`. It keeps the same Debian digest, the same `apt-get upgrade` and the same two packages. The `unzip` and `curl` installs left the fetch stage, and `shipped-apt` now allows nothing in the earlier stage.

**Other differences in the rclone binary (known, accepted):**
- `go get x/net@v0.64.0` raises the modules that x/net's go.mod requires, by minimum version selection. These are likely `x/sys`, `x/text` and `x/crypto`. The set is deterministic, but it is not listed in the Dockerfile. Each module is still checked against the checksum database.
- The binary is our own build, not rclone's release artifact. Its source is the same, but its build flags may differ from rclone's release script (`CGO_ENABLED=0`, `-trimpath -s`, no build tags) **(unmeasured)**. The uploader uses only `copyto` to an S3 endpoint, and none of those flags touches that path.
- The CI backup and restore tests are the check that uploads still work.

## 3. The tests: PASS, with one CI condition

- **Static pins** (`edge-static.test.ts`). They strip comments first. They then require the exact builder digest, the x/net replace at `v0.64.0` followed by a space, and each of rclone's six pinned strings, and they refuse the ten tokens that would weaken checksums or the toolchain. Each test goes red if its pin is taken out, changed, or moved into a comment.
- **Image tests** (`caddy-build`, `tools-build`). They read `go version -m` out of the built binary and require Go ≥ 1.27.5 and effective x/net ≥ 0.64.0; Caddy also needs klauspost ≥ 1.20.2. The rclone test also requires `rclone v1.76.0` and a static link.
  - The pure cases show the Go parser goes red on 1.27.4 and returns null when the binary names no Go release. A null fails the test rather than passing it.
  - `expect.soft` reports Go and x/net together, and still fails the test.
  - The old binaries (go1.27.4 Caddy, and go1.27.3 with x/net 0.62.0 for rclone) would fail through these same parsers, and devops-234 reports that the tests went red before the fix.
- **CI condition.** The `image` job's cap is 20 minutes. It now builds Caddy and also rclone from source with no cache, and the rclone test allows itself 900 s. The PR's `image` job must go green inside the cap. Merge only on that green job. If the job runs close to the cap, that is a POLY-187 follow-up, not a reason to loosen a pin.
- The backup and restore container tests are CI-only. They prove that the rebuilt rclone still uploads, which is acceptance criterion 3, and they must be green on the PR.

## 4. Evidence: ENOUGH TO MERGE once the PR's `image` and backup jobs are green

- devops-234 reports that the pinned Trivy 0.76.2 (local arm64) found 7 HIGH before and 0 after, for both Caddy and tools. App and postgres had 0 before and after.
- The `build` run on `main` fails closed: nothing is signed or deployed unless Trivy passes (SECURITY §8).
- Note: criterion 1 cites `865f435ec`. That is a pre-rebase sha that is not on the branch. Its Caddy and test content equals `7327f04d0`, which is on the branch, so the lead should cite `7327f04d0`.

## 5. Exposure until the fixed binaries run

**Caddy on the running edge (`edge-5`). No path from the internet; two paths from our own backend.**
- **97044.** The edge proxies only the exact `app.` and `staging.` site hosts, and it dials fixed ASCII upstream names (`prod-web`, `staging-auth` and the like). ACME dials our own names. Not reachable.
- **97047 and 97048.** These are reachable only through responses that come from our own `web` or `auth` containers. A compromised backend could make Caddy burn CPU, or push it into OOM under its 128 MB limit. That takes both sites down until the restart. It exposes no data, and it needs a backend that is already compromised.
- **97049.** No directive parses request forms or multipart bodies. Not reachable.
- **97053.** No client proxy is set: `edge.yml` sets no `*_PROXY` variable. Not reachable.
- These paths come from reading the config and Caddy's code paths. I did not trace symbols in the binary **(unmeasured)**; `govulncheck -mode=binary` would settle it.

**rclone (the uploader). Not running anywhere today.**
- The uploader exists only in the prod project. `staging.yml` has no upload network, and there is no `v1.*` Release yet (only `edge-1` to `edge-5`).
- Once it runs, only 97044 applies, because rclone is an HTTPS client. A hostname that triggers it could come only from Backblaze, for example in a redirect. Our endpoint must match a plain-ASCII pattern, and TLS keeps out anyone on the path.
- The worst cost is a stalled upload that times out, so a backup arrives late. Nothing leaks: the credential can only add files, and every object is age-encrypted.

**How each fix reaches the box.**
- **Tools image.** The normal `main` build rebuilds it and writes its digest into the release's `images.env`. Prod's copy is written only at a promotion, which is already the Principal's step. No extra step is needed.
- **Caddy.** The running edge keeps the old binary until the Principal cuts and deploys a signed `edge-<n>` tag (criterion 6).

**When.** INFRA's patch rule for a HIGH finding with a fix is within 7 days of detection (2026-12-16 08:43Z). The edge tag is therefore due by **2026-12-23 08:43Z**. Recommendation: cut `edge-6` right after the merge, once the `main` build is green. Nothing found here argues for going sooner.

## 6. SECURITY doc

No control, threat entry or open risk changes. INFRA's uploader row is updated in this sha. SECURITY §8 does not name builder digests or the rclone fetch method, so no sentence in it goes stale.

## Verdict

**PASS on `90c808122`.** Merge on a green PR `image` job, which includes `tools-build` and stays within its 20-minute cap, and on green backup and restore jobs.
