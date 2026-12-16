# Caddy 2.11.9 with golang.org/x/net raised to the fixed release: the published 2.11.9 binary bundles x/net 0.60.0
# (CVE-2026-78661, HIGH, fixed in 0.62.0; CVE-2026-97044 and CVE-2026-97047, HIGH, fixed in 0.64.0) and there is no newer
# 2.11 tag. Drop the replace when a Caddy release bundles x/net 0.64.0 or later.
# The same binary bundles github.com/klauspost/compress v1.20.1 (CVE-2026-116591, HIGH, fixed in 1.20.2); 2.11.9 is the newest release.
# Drop that replace when a Caddy release bundles klauspost/compress 1.20.2 or later.
# The builder digest is the re-push of 2.11.9-builder that carries Go 1.27.5: the standard library of 1.27.4 has CVE-2026-97044, -97047,
# -97048, -97049 and -97053 (HIGH). The binary takes its Go release from this stage, so the digest is the Go pin; drop nothing, only
# never move it to a digest with an older Go (tests/infra/image/caddy-build.test.ts reads the release out of the binary).
FROM caddy:2.11.9-builder@sha256:409a9e515de42fb07fda78ac23b0c37f75d6a039858c399cad3de5c1c97eeeeb AS build
# XCADDY_SETCAP=0 (the builder image sets 1): the binary must carry no file capability. edge.yml drops every capability, and the kernel then refuses
# to exec a binary with an effective one (`operation not permitted`, POLY-104 F18). Caddy listens on 8080 and 8443 and needs none.
RUN XCADDY_SETCAP=0 xcaddy build v2.11.9 --replace golang.org/x/net=golang.org/x/net@v0.64.0 --replace github.com/klauspost/compress=github.com/klauspost/compress@v1.20.2 --output /usr/bin/caddy

FROM caddy:2.11.9@sha256:4851e54a46b206517c574821bb5cc67f170d2156041e9fbc4c9193b45e84a75b
# CVE-2026-124709 (HIGH): the pinned base ships OpenSSL 3.5.9-r0, and the 2.11.9 tag on the registry is this same digest. A floor, not `=`:
# Alpine's index keeps one version per branch (3.5.10-r0 had already replaced the fixing 3.5.9-r2 on 2026-12-01), so an exact pin stops
# resolving at the next release. From the base's own signed repositories only. Drop the line when the pinned base carries 3.5.9-r2 or later.
# CVE-2026-140044 (HIGH): the same base ships busybox, busybox-binsh and ssl_client 1.37.0-r31; fixed in 1.37.0-r32. A floor for the same reason.
# Drop these three when the pinned base carries 1.37.0-r32 or later.
RUN apk add --no-cache 'libcrypto3>=3.5.9-r2' 'libssl3>=3.5.9-r2' 'busybox>=1.37.0-r32' 'busybox-binsh>=1.37.0-r32' 'ssl_client>=1.37.0-r32'
COPY --from=build /usr/bin/caddy /usr/bin/caddy
COPY Caddyfile /etc/caddy/Caddyfile
# A locked placeholder account (random password nobody holds) so the Caddyfile adapts without the secret. Compose
# mounts the real staging_basic_auth file over it; if that mount is missing, compose refuses to start.
RUN mkdir -p /run/secrets \
 && echo "locked $(caddy hash-password --plaintext "$(head -c 32 /dev/urandom | base64)")" > /run/secrets/staging_basic_auth
