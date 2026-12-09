#!/bin/bash
# Copy what is not on GitHub from this laptop to another Mac (first written for the Mac Mini), then set that Mac up.
# Usage:  MINI=user@mac-mini.local ./scripts/port-to-mini.sh
#    or:  ./scripts/port-to-mini.sh user@mac-mini.local
# Safe to run again: each copy overwrites the other Mac's copy with the laptop's.
#
# The passphrase is asked once: the login key is added to the ssh agent for KEY_TTL seconds (default 900) and
# every ssh and scp below shares one connection. Name the key with KEY=~/.ssh/<file>; with no KEY, ssh-add
# loads the default identities. SKIP_SETUP=1 copies only and leaves the installs alone.
set -euo pipefail

MINI="${1:-${MINI:-}}"
if [ -z "$MINI" ]; then
  echo "usage: MINI=user@host $0   (or: $0 user@host)" >&2
  exit 2
fi

REPO="$HOME/Projects/polycarpic"
MEM_KEY="-Users-mosko-Projects-polycarpic"   # Claude keys project memory by the repo's path
KEY_TTL="${KEY_TTL:-900}"

step() { printf '\n== %s\n' "$1"; }

# One passphrase prompt. An agent this script started is stopped when the script ends; one that was already
# running is left alone, and the key drops out of it by itself after KEY_TTL seconds.
STARTED_AGENT=""
SOCK_DIR="$(mktemp -d)"
OPTS=(-o ControlMaster=auto -o "ControlPath=$SOCK_DIR/%C" -o ControlPersist=120)
cleanup() {
  ssh "${OPTS[@]}" -O exit "$MINI" >/dev/null 2>&1 || true
  rm -rf "$SOCK_DIR"
  if [ -n "$STARTED_AGENT" ]; then ssh-agent -k >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT

step "0/9 ssh key into the agent for ${KEY_TTL}s"
# ssh-add -l exits 0 with keys loaded, 1 with none, 2 when no agent answers.
AGENT=0
ssh-add -l >/dev/null 2>&1 || AGENT=$?
if [ "$AGENT" -eq 2 ]; then
  eval "$(ssh-agent -s)" >/dev/null
  STARTED_AGENT=1
  AGENT=1
fi
if [ -n "${KEY:-}" ]; then
  ssh-add -t "$KEY_TTL" "$KEY"
elif [ "$AGENT" -eq 0 ]; then
  echo "the agent already holds a key; not adding another"
else
  ssh-add -t "$KEY_TTL"
fi

# shellcheck disable=SC2029  # the callers below choose, per command, which side expands
rsh() { ssh "${OPTS[@]}" "$MINI" "$@"; }
rcp() { scp "${OPTS[@]}" "$@"; }

step "1/9 folders on the other Mac"
rsh "mkdir -p ~/Projects ~/Pictures ~/.claude/projects/$MEM_KEY ~/.ssh && chmod 700 ~/.ssh"

step "2/9 clone the repo there (skipped if it is already there)"
rsh 'if [ -d ~/Projects/polycarpic/.git ]; then echo "already cloned"; else cd ~/Projects && git clone https://github.com/richmosko/polycarpic.git; fi'
rsh 'mkdir -p ~/Projects/polycarpic/.claude'

step "3/9 Claude's project memory"
rcp -r "$HOME/.claude/projects/$MEM_KEY/memory" "$MINI:.claude/projects/$MEM_KEY/"

step "4/9 teammates' memory"
if [ -d "$REPO/.claude/agent-memory" ]; then
  rcp -r "$REPO/.claude/agent-memory" "$MINI:Projects/polycarpic/.claude/"
else
  echo "none on this laptop, skipped"
fi

step "5/9 hand-off buffer (temp/)"
if [ -d "$REPO/temp" ]; then
  rcp -r "$REPO/temp" "$MINI:Projects/polycarpic/"
else
  echo "none on this laptop, skipped"
fi

step "6/9 global Claude setup"
rcp "$HOME/.claude/settings.json" "$HOME/.claude/statusline-command.sh" "$MINI:.claude/"
rcp -r "$HOME/.claude/skills" "$MINI:.claude/"

step "7/9 brand image masters"
rcp -r "$HOME/Pictures/polycarpic-brand" "$MINI:Pictures/"

step "8/9 staging and release keys"
rcp "$HOME/.ssh/polycarpic_ed25519" "$HOME/.ssh/polycarpic_ed25519.pub" \
    "$HOME/.ssh/polycarpic_release_ed25519" "$HOME/.ssh/polycarpic_release_ed25519.pub" \
    "$MINI:.ssh/"
rsh 'chmod 600 ~/.ssh/polycarpic_ed25519 ~/.ssh/polycarpic_release_ed25519'

step "9/9 tools and dependencies there (scripts/setup-dev-machine.sh)"
if [ -n "${SKIP_SETUP:-}" ]; then
  echo "SKIP_SETUP is set, skipped"
else
  # A non-interactive ssh shell has no Homebrew on its path; load it first.
  # shellcheck disable=SC2016  # expanded on the other Mac, not here
  rsh 'eval "$(/opt/homebrew/bin/brew shellenv 2>/dev/null || /usr/local/bin/brew shellenv)" && cd ~/Projects/polycarpic && git pull --ff-only && ./scripts/setup-dev-machine.sh'
fi

printf '\nPORT DONE -> %s\n' "$MINI"
