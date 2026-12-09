#!/bin/bash
# Install what a Mac needs to work on this repo beyond a clone: the Postgres client, a container runtime
# (Colima, no desktop app), and both sets of JavaScript dependencies.
# Usage:  ./scripts/setup-dev-machine.sh        (run on the machine being set up, from anywhere)
# Safe to run again: every step checks first and skips what is already there.
# Needs first: Homebrew, Node and pnpm. The script says which is missing and stops.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
COLIMA_CPU="${COLIMA_CPU:-4}"
COLIMA_MEMORY="${COLIMA_MEMORY:-8}"   # GB; tests/db runs its files in parallel
COLIMA_DISK="${COLIMA_DISK:-60}"      # GB
PLUGINS="$(brew --prefix 2>/dev/null || echo /opt/homebrew)/lib/docker/cli-plugins"

step() { printf '\n== %s\n' "$1"; }
need() {
  command -v "$1" >/dev/null 2>&1 || { echo "missing: $1. $2" >&2; exit 1; }
}

step "1/6 prerequisites"
need brew "Install Homebrew from https://brew.sh, then run this again."
need node "Install Node (brew install node), then run this again."
need pnpm "Install pnpm (npm i -g --allow-scripts=pnpm pnpm), then run this again."
echo "brew, node $(node --version), pnpm $(pnpm --version)"

step "2/6 Postgres client (psql)"
# libpq is the client only; it is keg-only, so link it onto the path.
brew list libpq >/dev/null 2>&1 || brew install libpq
command -v psql >/dev/null 2>&1 || brew link --force libpq
psql --version

step "3/6 Colima and the Docker command-line tools"
for f in colima docker docker-compose docker-buildx; do
  brew list "$f" >/dev/null 2>&1 || brew install "$f"
done

step "4/6 Docker finds the Compose and Buildx plugins"
CONFIG="$HOME/.docker/config.json"
if [ ! -f "$CONFIG" ]; then
  mkdir -p "$HOME/.docker"
  printf '{\n  "cliPluginsExtraDirs": ["%s"]\n}\n' "$PLUGINS" > "$CONFIG"
  echo "wrote $CONFIG"
elif grep -q cliPluginsExtraDirs "$CONFIG"; then
  echo "$CONFIG already names a plugin directory"
else
  # An existing file is the user's; it is never rewritten here.
  echo "ADD BY HAND to $CONFIG:  \"cliPluginsExtraDirs\": [\"$PLUGINS\"]" >&2
fi

step "5/6 start Colima (${COLIMA_CPU} CPUs, ${COLIMA_MEMORY} GB, ${COLIMA_DISK} GB disk)"
if colima status >/dev/null 2>&1; then
  echo "already running"
else
  colima start --cpu "$COLIMA_CPU" --memory "$COLIMA_MEMORY" --disk "$COLIMA_DISK"
fi
docker version --format 'docker server {{.Server.Version}}'
docker compose version
PIN="$(cat "$REPO/infra/deploy/compose-version" 2>/dev/null || true)"
HAVE="$(docker compose version --short 2>/dev/null || true)"
if [ -n "$PIN" ] && [ "$PIN" != "$HAVE" ]; then
  echo "note: Compose here is $HAVE; the repo pins $PIN (infra/deploy/compose-version). CI installs the pin itself."
fi

step "6/6 JavaScript dependencies"
(cd "$REPO" && pnpm install --frozen-lockfile)
# The tracker dashboard has its own lockfile, outside the pnpm workspace. Without this the finish gate's
# check of scripts/cairn/dashboard/dist cannot rebuild and fails.
(cd "$REPO/scripts/cairn/dashboard" && npm ci --ignore-scripts)

printf '\nSETUP DONE. Colima does not start at login by itself; for that:  brew services start colima\n'
