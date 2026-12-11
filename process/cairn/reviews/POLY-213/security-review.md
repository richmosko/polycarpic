# POLY-213 security review (seceng)

Reviewed commit: `ec42f6b5` (diff `fbd22893..ec42f6b5`: `infra/caddy/Dockerfile`, `tests/infra/edge-static.test.ts`, `tests/infra/image/caddy-build.test.ts`).
Sources: the diff; `infra/caddy/Dockerfile`; `infra/caddy/Caddyfile`; `infra/compose/edge.yml`; INFRA §8 patch rule; the advisory as published (GitLab advisory DB, OSV, Red Hat; GHSA-fpmh-frq8-7rj8); the Go module proxy's version list for `github.com/klauspost/compress`.

The flaw: the zstd **decoder** (`DecodeAll` and the streaming decoder) in `klauspost/compress` >= 1.5.0, < 1.20.2 panics on a crafted two-block frame of about 27 KB instead of returning an error. Impact is availability only (CVSS 3 7.5 per Red Hat; CVSS 4 8.7 per OSV). The zstd encoder is not affected. Any program that decodes untrusted zstd can be crashed.

## 1. The change adds only the fixed module: PASS

- One existing `RUN xcaddy build` line gets a second `--replace`, from `github.com/klauspost/compress` to the same path at `v1.20.2`. The left side is the module path Caddy 2.11.9 already requires, and the right side is the same path, not a fork or a lookalike. `v1.20.2` is on `proxy.golang.org`'s version list. It is a patch release on the same minor version, so there is no API break.
- Checksum verification is untouched. The Dockerfile has no `ENV`, `ARG`, `GOFLAGS`, `GOSUMDB`, `GONOSUMDB`, `GOPRIVATE`, `GOINSECURE` or `GOPROXY` line, and the R7 static test, which fails on any of those tokens, is unchanged. The builder therefore fetches v1.20.2 through the default proxy and checks it against `sum.golang.org`, and a tampered module fails the build.
- Both `FROM` lines keep their existing digests (`f9beaa5d…` builder, `4851e54a…` runtime). `XCADDY_SETCAP=0`, the stage layout and every runtime line are unchanged.
- The Dockerfile comment says when to drop the replace (a Caddy release that bundles 1.20.2 or later).

## 2. The tests: PASS

- Static pin (`edge-static.test.ts`): it strips comment lines first, so the new comment cannot satisfy it. It then requires the build line to carry the replace at exactly `v1.20.2` followed by a space. It goes red for its own reason if the replace is removed, if its version changes, or if it moves into a comment. It sits next to the unchanged x/net pin and the R7 checksum guard.
- Image test (`caddy-build.test.ts`): it runs `go version -m` on the built binary and asserts that the **effective** `klauspost/compress` is present and at least `v1.20.2`. A `=>` replacement line takes precedence over the `dep` line. A missing module is `null`, and the `not.toBeNull` assertion fails on it rather than passing. The parser is now generic, and the module name is regex-escaped. Its pure cases show each branch can go red: 1.20.1 is below the fix, the replacement wins, an absent module returns null, and 1.20.2 meets the floor. The x/net assertions are unchanged and run through the same parser.
- Neither test proves that Caddy still works with 1.20.2. That is the existing edge image and stack tests' job in CI (not run by me).

## 3. Evidence: ENOUGH TO MERGE

- devops reports that the pinned Trivy exits 1 before the change and 0 after, locally, with the build's flags. That matches the POLY-183 precedent.
- A different Trivy database snapshot can only add advisories. The `build` run on `main` fails closed: nothing is attested, signed or deployed unless Trivy passes (SECURITY §8). The worst case of the snapshot gap is another red build, never an unscanned image on staging.
- The PR's `image` job runs the image test against a fresh build. That is the authoritative check that the binary carries 1.20.2. Merge on the PR's green `image` job plus the local scan; do not merge if `image` was skipped.

## 4. Exposure of the running edge until the tag: NO ZSTD DECODE PATH IN OUR CONFIG; THE TAG IS DUE BY 2026-12-18

- **What the config decodes.** The Caddyfile has no `encode` directive. That directive only *compresses* responses in any case, and the encoder is not affected. The Caddyfile also has no `request_body`, `decode` or other body-handling directive and no `transport` block. `reverse_proxy` streams request and response bodies through without decompressing them. The only automatic decompression in Go's HTTP client is stdlib gzip, not `klauspost/compress` zstd. ACME traffic goes through the same stdlib client. So on our config, no request body and no upstream response reaches the zstd decoder. The package is linked into the binary because Caddy's standard `encode` modules import it, not because anything we configure calls its decoder. This rests on reading our config together with my knowledge of Caddy's standard modules. I did not trace symbols in the binary: **(unmeasured)**. Running `govulncheck -mode=binary` on the old binary would settle it, but it is not blocking.
- **Who can reach the edge.** Ports 80 and 443 are published (as 8080 and 8443 in the container). `staging.<domain>` answers 403 to any address outside `POLY_STAGING_ALLOW` before basic auth is consulted. `app.<domain>` is a public site block. Without a deployed prod it proxies to nothing, but its listener is reachable by anyone who can reach the box. I could not determine the box's current network exposure, whether prod is up, or which edge digest is running. If someone did find a decode path, the effect would be a Caddy panic and restart (denial of service on both sites), not data exposure. The container runs as uid 10010 with a read-only root, `cap_drop: [ALL]` and `no-new-privileges`.
- **When.** INFRA's patch rule for a HIGH finding with a fix is within 7 days. Counting from detection (the `main` build failed 2026-12-11 05:57Z, run 48724196952), the signed `edge-<n>` tag must be cut and deployed by **2026-12-18 05:57Z**. The rule is by severity, not reachability, so that date holds even though I found no decode path. Nothing here argues for cutting it sooner. Staging's app images do not move until the `main` build is green, which needs this merge first.
- **Not determined here:** the running edge digest and whether it is the 1.20.1 binary (it was built before the advisory, so presumably yes), and the live allowlist value. Both can only be read on the box.

## 5. SECURITY doc

No control, threat entry or open risk changes. §8 does not list the xcaddy replaces by module, so no sentence goes stale. No edit is proposed.
