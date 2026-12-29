#!/bin/sh
# Install polycarpic-ops on a box (POLY-98 R2, A1). Run on the laptop from the verified checkout (INFRA 7.1 step 6):
#   infra/ops/install.sh polyops@<host> [--ssh-key <file>] [--commit <40 hex>]
# Ships committed content only (git archive of HEAD, or of --commit C), never the working tree, over two ssh sessions, and the box checks both files' SHA-256 first. Run twice, it changes nothing.
# --commit C (POLY-100 S21) ships C's files and C's install_box.py with no checkout; C must be an ancestor of origin/main (exit 2, before any ssh).
set -eu

usage() { echo "usage: install.sh <user@host> [--ssh-key <file>] [--commit <40 hex>]" >&2; exit 2; }
[ $# -ge 1 ] || usage
host=$1; shift
key=''
commit=''
while [ $# -gt 0 ]; do
  case "$1" in
    --ssh-key) [ $# -ge 2 ] || usage; key=$2; shift 2 ;;
    --commit) [ $# -ge 2 ] || usage; commit=$2; shift 2 ;;
    *) usage ;;
  esac
done
case "$host" in -* | *[!A-Za-z0-9@._-]* | '') echo "install.sh: bad host" >&2; exit 2 ;; esac
case "$key" in -*) echo "install.sh: bad --ssh-key" >&2; exit 2 ;; esac
# every digit and letter written out: in some locales a range like [a-f] also holds upper-case letters
case "$commit" in *[!0123456789abcdef]*) echo "install.sh: bad --commit" >&2; exit 2 ;; esac
if [ -n "$commit" ] && [ "${#commit}" -ne 40 ]; then echo "install.sh: bad --commit" >&2; exit 2; fi

# The repository that counts is the one this script lives in, wherever the operator stands (POLY-104 F2). Each git call runs from its root, in a
# subshell: the script stays where the operator is, so a relative --ssh-key keeps its meaning.
unset CDPATH
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd -P)
repo_git() { (cd -- "$repo" && git "$@"); }

PATHS="infra/ops infra/backup infra/postgres/archive-wal.sh infra/postgres/pg_hba.prod.conf infra/postgres/pg_hba.staging.conf infra/provision.sh infra/provision-check.sh infra/postgres/gate-check.sh infra/postgres/gate-check.sql infra/operator/b2-capabilities.json infra/deploy/compose-allow.json infra/deploy/compose-version infra/deploy/gh-version infra/deploy/gh-sha256 infra/deploy/systemd infra/compose/prod.yml infra/compose/staging.yml infra/compose/edge.yml packages/db/sql/roles.sql"

if [ -n "$commit" ]; then
  # no checkout: a checkout would run C's tracked git hooks on this machine
  repo_git cat-file -e "$commit^{commit}" 2> /dev/null || { echo "install.sh: $commit is not a commit here; git fetch origin first" >&2; exit 2; }
  repo_git merge-base --is-ancestor "$commit" origin/main || { echo "install.sh: $commit is not an ancestor of origin/main" >&2; exit 2; }
  sha=$commit
else
  # shellcheck disable=SC2086
  dirty=$(repo_git status --porcelain -- $PATHS)
  if [ -n "$dirty" ]; then
    echo "install.sh: uncommitted changes under the bundle paths; commit or discard them first:" >&2
    printf '%s\n' "$dirty" >&2
    exit 2
  fi
  sha=$(repo_git rev-parse HEAD)
fi
id="git-$(printf '%s' "$sha" | cut -c1-12)"

# shellcheck disable=SC2029  # the remote command is fixed text; only validated values (the two hashes, the id, the host) are substituted
ssh_run() { # remote command
  if [ -n "$key" ]; then ssh -i "$key" "$host" "$1"; else ssh "$host" "$1"; fi
}

# The temp files are not trusted (POLY-269): each hash is taken from git itself, never from them, and the box compares what it receives against it
# before anything is run or unpacked. sh gives a pipe its last command's status, so git's status is checked, and both before the first ssh.
# (Committed files only, no secrets.)
tmp=$(mktemp -d "${TMPDIR:-/tmp}/polycarpic-install.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
git_failed() { # exit code, git command
  echo "install.sh: git $2 failed (exit $1); nothing was sent to the box" >&2
  exit "$1"
}
git_to() { # file, git arguments
  out=$1; shift
  rc=0
  repo_git "$@" > "$out" || rc=$?
  [ "$rc" = 0 ] || git_failed "$rc" "$1"
}
sha256_stdin() { # prints the hash only when the tool exits 0: a pipe into cut would hide its status (POLY-287)
  line=$(if command -v sha256sum > /dev/null 2>&1; then sha256sum; else shasum -a 256; fi) || return 1
  printf '%s\n' "${line%% *}"
}
git_hash() { # git arguments; sets $hash to the SHA-256 of git's output
  # fd 3 carries git's status past the pipe; it is written before the hash tool sees the end of its input, so it is the first line
  both=$({ { rc=0; repo_git "$@" 3>&- || rc=$?; echo "$rc" >&3; } | sha256_stdin || true; } 3>&1)
  rc=$(printf '%s\n' "$both" | sed -n 1p)
  [ "$rc" = 0 ] || git_failed "$rc" "$1"
  hash=$(printf '%s\n' "$both" | sed -n 2p)
  case "$hash" in *[!0123456789abcdef]*) hash='' ;; esac
  [ "${#hash}" -eq 64 ] || { echo "install.sh: could not take the sha256 of git $1's output; nothing was sent to the box" >&2; exit 1; }
}
git_to "$tmp/install_box.py" show "$sha:infra/ops/install_box.py"
# shellcheck disable=SC2086
git_to "$tmp/bundle.tar" archive --format=tar "$sha" -- $PATHS
git_hash show "$sha:infra/ops/install_box.py"
box_hash=$hash
# shellcheck disable=SC2086
git_hash archive --format=tar "$sha" -- $PATHS
tar_hash=$hash

# The box's checker is part of the ssh command: never a file, never read from this machine's temp folder or from the box. It reads stdin (64 MiB at
# most), and exits 5 unless its SHA-256 is the one git gave. The text holds no single quote: it is sent inside a pair.
# An install_box.py killed by signal N has returncode -N there; the checker exits 128+N, as a shell would (POLY-287).
check='import hashlib,pathlib,subprocess,sys; d=sys.stdin.buffer.read(1<<26); n,want,p=sys.argv[1:4]; got=hashlib.sha256(d).hexdigest(); got==want or (sys.stderr.write("install.sh: the box refused %s: its sha256 is %s, git has %s; nothing was run or unpacked\n"%(n,got,want)),sys.exit(5));'
incoming=/opt/polycarpic/.incoming
ssh_run "sudo install -d -m 0700 $incoming && sudo /usr/bin/python3 -I -c '$check pathlib.Path(p).write_bytes(d)' install_box.py $box_hash $incoming/install_box.py" < "$tmp/install_box.py"
ssh_run "sudo /usr/bin/python3 -I -c '$check r=subprocess.run([\"/usr/bin/python3\",\"-I\",p]+sys.argv[4:],input=d).returncode; sys.exit(128-r if r<0 else r)' bundle.tar $tar_hash $incoming/install_box.py $id $host" < "$tmp/bundle.tar"
