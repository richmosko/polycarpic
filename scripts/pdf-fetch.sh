#!/usr/bin/env bash
#
# pdf-fetch.sh <run-id> <DOC>... — take the `pdf` artifact of one successful run of .github/workflows/pdf.yml and copy the named PDFs over
# docs/<DOC>/<DOC>.pdf. Everything is checked before the first copy: the run, its source commit, and every file in the artifact. A refusal
# leaves the tracked PDFs as they were (POLY-224, ruling Addendum 19).
#
# Usage:  scripts/pdf-fetch.sh 123456789 ARCH SECURITY
set -euo pipefail
export LC_ALL=C
cd "$(dirname "$0")/.."

readonly REPO='richmosko/polycarpic'
readonly WORKFLOW='.github/workflows/pdf.yml'
readonly NAMES='PRD ARCH SECURITY INFRA DESIGN'
readonly MAX_BYTES=$((50 * 1024 * 1024))
# What the render reads: the same list as on.push.paths in pdf.yml (a test pins the two equal).
RENDER_INPUTS=(
  'docs/*/index.html'
  'docs/_assets/**'
  'docs/DESIGN/tokens.css'
  'docs/DESIGN/styled-screens/thumbs/**'
  'scripts/export-pdf.sh'
  'scripts/print-pdf.mjs'
  'scripts/serve-docs.py'
  'tools/pdf/**'
  '.github/workflows/pdf.yml'
)

die() { printf 'pdf-fetch: %s\n' "$1" >&2; exit 1; }
is_name() { case "$1" in PRD | ARCH | SECURITY | INFRA | DESIGN) return 0 ;; *) return 1 ;; esac; }

[[ "${1:-}" =~ ^[0-9]+$ ]] || die "usage: pdf-fetch.sh <run-id> <DOC>... (the run-id must be digits only; DOC is one of: $NAMES)"
run_id="$1"
shift
[ $# -gt 0 ] || die "name at least one doc of: $NAMES"
for doc in "$@"; do
  is_name "$doc" || die "'$doc' is not one of: $NAMES"
done

# ── The run ────────────────────────────────────────────────────────────────
facts="$(gh api "repos/$REPO/actions/runs/$run_id" \
  --jq '[.head_sha, .repository.full_name, .head_repository.full_name, .path, .event, .conclusion] | map(tostring) | .[]')" ||
  die "cannot read run $run_id from GitHub"
{
  read -r sha
  read -r repo
  read -r head_repo
  read -r path
  read -r event
  read -r conclusion
} <<<"$facts" || die "GitHub's answer about the run is incomplete"
[ "$repo" = "$REPO" ] && [ "$head_repo" = "$REPO" ] || die "the run is from another repository ($repo, $head_repo)"
[ "$path" = "$WORKFLOW" ] || die "the run is of workflow '$path', not $WORKFLOW"
[ "$event" = push ] || [ "$event" = workflow_dispatch ] || die "the run's event is '$event', not push or workflow_dispatch"
[ "$conclusion" = success ] || die "the run's conclusion is '$conclusion', not success"

# ── Its source: an ancestor of HEAD with the render inputs as they are now ──
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || die "the run's head_sha is not a commit sha"
git cat-file -e "$sha^{commit}" 2>/dev/null || die "the run's head_sha $sha is not a commit here (fetch first)"
git merge-base --is-ancestor "$sha" HEAD || die "the run's commit $sha is not HEAD or an ancestor of it"
specs=()
for p in "${RENDER_INPUTS[@]}"; do specs+=(":(glob)$p"); done
git diff --quiet "$sha" -- "${specs[@]}" || die "a render input changed since the run's commit $sha"
untracked="$(git ls-files --others --exclude-standard -- "${specs[@]}")" || die "cannot list untracked render input files"
[ -z "$untracked" ] || die "an untracked render input exists: $untracked"

# ── The files ──────────────────────────────────────────────────────────────
mkdir -p temp
dir="$(mktemp -d temp/pdf-fetch.XXXXXX)" # mode 0700, empty
staged=()
cleanup() {
  rm -rf "$dir"
  [ ${#staged[@]} -eq 0 ] || rm -f "${staged[@]}"
}
trap cleanup EXIT

gh run download "$run_id" --repo "$REPO" --name pdf --dir "$dir" || die "download of run $run_id failed"

while IFS= read -r -d '' entry; do
  name="${entry#"$dir"/}"
  { [[ "$name" == *.pdf ]] && is_name "${name%.pdf}"; } || die "unexpected entry in the artifact: $name"
  [ ! -L "$entry" ] && [ -f "$entry" ] || die "$name is not a regular file"
  size="$(wc -c <"$entry")"
  [ "$size" -le "$MAX_BYTES" ] || die "$name is over the size cap of $MAX_BYTES bytes"
  [ "$(head -c 5 "$entry")" = '%PDF-' ] || die "$name is not a PDF"
done < <(find "$dir" -mindepth 1 -maxdepth 1 -print0)

for doc in "$@"; do
  [ -f "$dir/$doc.pdf" ] || die "$doc.pdf is not in the artifact"
  [ ! -L docs ] && [ ! -L "docs/$doc" ] && [ -d "docs/$doc" ] || die "docs/$doc is not a plain folder"
  target="docs/$doc/$doc.pdf"
  [ ! -L "$target" ] && { [ ! -e "$target" ] || [ -f "$target" ]; } || die "$target is not a plain file"
done

# ── The write: every temp file first, then the renames ─────────────────────
for doc in "$@"; do
  tmp="$(mktemp "docs/$doc/.pdf-fetch.XXXXXX")"
  staged+=("$tmp")
  cp "$dir/$doc.pdf" "$tmp"
  chmod 644 "$tmp"
done
i=0
for doc in "$@"; do
  mv -f "${staged[$i]}" "docs/$doc/$doc.pdf"
  echo "docs/$doc/$doc.pdf"
  i=$((i + 1))
done
