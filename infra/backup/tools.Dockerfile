# The uploader's image (POLY-99 R4): rclone at the version the upload argv was measured with, plus curl and the CA bundle.
# Build context is infra/backup/.
# rclone is built here from the release's source archive (checked against a SHA-256 pinned here), not taken from the release zip
# (POLY-234): the v1.76.0 binary has Go 1.27.3 and golang.org/x/net v0.62.0 (CVE-2026-97044 and CVE-2026-97047, fixed in x/net
# 0.64.0 and Go 1.27.5; CVE-2026-97048, -97049 and -97053, fixed in Go 1.27.5), and v1.76.1 still has x/net v0.62.0. Go comes from
# the golang image pinned by digest; x/net and the modules it raises are verified by the Go checksum database, and x/net's hash is
# pinned here too. Go back to the release zip when an rclone release carries x/net 0.64.0 and Go 1.27.5 or later.
FROM golang:1.27.5-bookworm@sha256:d4287285014a0f2664e06158c254c19ac707abbdc2120e66cf6a5b6b6d29ed8f AS build
ARG RCLONE_VERSION=v1.76.0
ARG RCLONE_SHA256=fa2b2e4ae56c4f1b91102285b736596e2a028be77cb2aaa5a0df53f3a7fc5902
RUN set -eu; \
    curl -fsSL -o /rclone.tgz "https://downloads.rclone.org/${RCLONE_VERSION}/rclone-${RCLONE_VERSION}.tar.gz"; \
    echo "$RCLONE_SHA256  /rclone.tgz" | sha256sum -c -; \
    mkdir /src; tar -xzf /rclone.tgz -C /src --strip-components=1
WORKDIR /src
RUN set -eu; \
    go get golang.org/x/net@v0.64.0; \
    grep -qxF "golang.org/x/net v0.64.0 h1:53ifrhEzp+ONK30skBCpjs0ucZyn/eIpWUhqQQjrFNM=" go.sum; \
    CGO_ENABLED=0 go build -trimpath -ldflags "-s -X github.com/rclone/rclone/fs.Version=${RCLONE_VERSION}" -o /out/rclone .

FROM debian:bookworm-slim@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e
# Debian security fixes land between base-image digests, so the shipped stage upgrades in place from the base image's own signed sources (C-80).
RUN apt-get update && apt-get -y --no-install-recommends upgrade && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/*
COPY --from=build /out/rclone /usr/local/bin/rclone
