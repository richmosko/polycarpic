#!/usr/bin/env bash
#
# vendor-mermaid.sh — fetch the pinned Mermaid UMD bundle into
# docs/_assets/vendor/mermaid.min.js, checking it against the sha512 that npm
# publishes as `dist.integrity` for that exact version. The docs load this file
# (docs/_assets/mermaid-init.js), never a CDN, so a hostile release or a
# compromised CDN cannot reach the docs pages; a version bump is a reviewed
# diff of the two pins below plus the bundle.
#
# Run from the repo root:
#     ./scripts/vendor-mermaid.sh
#
# Bump the pin: read the new version's integrity from npm
#     curl -fsS https://registry.npmjs.org/mermaid/<version> | python3 -c 'import sys,json; print(json.load(sys.stdin)["dist"]["integrity"])'
# then run with both values (and commit them below):
#     MERMAID_VERSION=<version> MERMAID_INTEGRITY=<sha512-...> ./scripts/vendor-mermaid.sh
#
# The UMD build (mermaid.min.js) is used instead of ESM so file:// URLs work —
# the HTML docs can be opened from Finder.

set -euo pipefail

MERMAID_VERSION="${MERMAID_VERSION:-11.17.2}"
MERMAID_INTEGRITY="${MERMAID_INTEGRITY:-sha512-V6K3C8EBdEsPFZXSKMJe6ppQOENxuHARr9GvHX4hh47lAbhMRD9qf4oEK7LoaRQxULMa80/qt5gHO73aCleBBg==}"
VENDOR_DIR="docs/_assets/vendor"
TARBALL_URL="https://registry.npmjs.org/mermaid/-/mermaid-${MERMAID_VERSION}.tgz"

if [ ! -d "docs/_assets" ]; then
  echo "Error: docs/_assets/ not found. Run this script from the repo root." >&2
  exit 1
fi
for tool in curl openssl tar; do
  command -v "$tool" >/dev/null 2>&1 || { echo "Error: $tool is required but not found in PATH." >&2; exit 1; }
done

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

echo "→ Downloading mermaid@${MERMAID_VERSION} from the npm registry…"
curl -fsSL "$TARBALL_URL" -o "$WORK/mermaid.tgz"

ACTUAL="sha512-$(openssl dgst -sha512 -binary "$WORK/mermaid.tgz" | openssl base64 -A)"
if [ "$ACTUAL" != "$MERMAID_INTEGRITY" ]; then
  echo "Error: integrity mismatch for mermaid@${MERMAID_VERSION}; nothing written." >&2
  echo "  expected $MERMAID_INTEGRITY" >&2
  echo "  actual   $ACTUAL" >&2
  exit 1
fi
echo "  integrity ok ($MERMAID_INTEGRITY)"

tar -xzf "$WORK/mermaid.tgz" -C "$WORK" package/dist/mermaid.min.js
mkdir -p "$VENDOR_DIR"
cp "$WORK/package/dist/mermaid.min.js" "$VENDOR_DIR/mermaid.min.js"

# The bundle's own sha256, committed beside it: a test fails on a hand edit.
BUNDLE_SHA256="$(openssl dgst -sha256 -r "$VENDOR_DIR/mermaid.min.js" | cut -d' ' -f1)"
echo "$BUNDLE_SHA256  mermaid.min.js" > "$VENDOR_DIR/mermaid.min.js.sha256"

BUNDLE_SIZE=$(wc -c < "$VENDOR_DIR/mermaid.min.js" | tr -d ' ')
echo "✓ $VENDOR_DIR/mermaid.min.js ($BUNDLE_SIZE bytes), mermaid@${MERMAID_VERSION}"
