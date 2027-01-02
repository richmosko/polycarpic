#!/usr/bin/env bash
# The cairn job's path detector (POLY-143 D1). CI's `cairn` job and the pre-PR check (infra/ci/pre-pr.mjs) both call this one script.
# Run from the repository root. Env: EVENT_NAME (pull_request | workflow_dispatch | other), BASE (a 40-hex sha, or empty on a dispatch),
# ANCHOR (1 asks infra/ci/anchor.mjs whether the push is ledger-only; 0 never does), GITHUB_OUTPUT (the file to append to).
# Appends exactly one line, run=true|false|ledger, and exits 0. Any problem exits 1 and writes nothing: it must never fall through to a
# silent run=false. A dispatch with an empty BASE runs the suite. A BASE must be 40 lowercase hex and an ancestor of HEAD.
set -euo pipefail

: "${EVENT_NAME:?EVENT_NAME is not set}"
: "${GITHUB_OUTPUT:?GITHUB_OUTPUT is not set}"
BASE="${BASE:-}"
ANCHOR="${ANCHOR:-1}"

emit() { echo "run=$1" >> "$GITHUB_OUTPUT"; exit 0; }

if [ "$EVENT_NAME" = "workflow_dispatch" ] && [ -z "$BASE" ]; then
  emit true
fi

if ! [[ "$BASE" =~ ^[0-9a-f]{40}$ ]]; then
  echo "cairn-changes: the base must be a 40-hex sha (got '${BASE}')" >&2
  exit 1
fi
if ! git merge-base --is-ancestor "$BASE" HEAD; then
  echo "cairn-changes: the base ${BASE} is not an ancestor of HEAD (or is not in this repository)" >&2
  exit 1
fi

# `-z` lists every name literal (never C-quoted), `tr` makes the lines the ^-anchored regexes below read;
# `--no-renames` lists both ends of a rename.
CHANGED="$(git diff --no-renames -z --name-only "$BASE" HEAD | tr '\0' '\n')"

# POLY-74: only the process/ paths a test actually reads stay in PATTERN
# (WORKFLOW.md/TRACKER.md, process/cairn/ minus the tracker records in EXCLUDE).
# The root CLAUDE.md is here because a workflow test holds its size budget.
PATTERN='^(scripts/cairn/|\.claude/|CLAUDE\.md$|process/WORKFLOW\.md$|process/TRACKER\.md$|process/cairn/|tests/workflow/|\.github/workflows/|\.githooks/)'
EXCLUDE='^process/cairn/(issues|milestones|majors|archive|reviews)/'
# PINNED_RULINGS is a carve-out from EXCLUDE: a ruling.md under the excluded
# process/cairn/reviews/ never reaches the PATTERN check, so it is checked
# against the FULL, unfiltered $CHANGED below. Exactly the five ruling.md files
# test_ruling_archive_records.py's RULING_BLOBS pins by git blob sha (POLY-6/10/26/48/51);
# test_cairn_test_boundary.py's PinnedRulingFilesSurviveExcludeTests fails if they drift.
PINNED_RULINGS='^process/cairn/reviews/(POLY-6|POLY-10|POLY-26|POLY-48|POLY-51)/ruling\.md$'
# The ledger set is EXCLUDE plus the two ledger files; infra/ci/anchor.mjs holds the same set (tests/ci ties them).
LEDGER_FILES='^process/(STATE|DECISIONS)\.md$'

# One anchor rule (POLY-141): infra/ci/anchor.mjs. Anything but an exact ledger_only=true is false.
# Only a pull request has a last green run to compare with; a dispatch never asks.
if [ "$ANCHOR" = "1" ] && [ "$EVENT_NAME" = "pull_request" ]; then
  LEDGER_ONLY="$(node infra/ci/anchor.mjs)"
  if [ "$LEDGER_ONLY" = "ledger_only=true" ]; then
    emit ledger
  fi
fi

rc=0; RELEVANT="$(grep -vE "$EXCLUDE" <<<"$CHANGED")" || rc=$?
if [ "$rc" -gt 1 ]; then exit "$rc"; fi   # 1 = every line excluded; >1 = grep error
PATTERN_HIT=false
rc=0; grep -qE "$PATTERN" <<<"$RELEVANT" || rc=$?
if [ "$rc" -gt 1 ]; then exit "$rc"; fi
if [ "$rc" -eq 0 ]; then PATTERN_HIT=true; fi
PINNED_HIT=false
rc=0; grep -qE "$PINNED_RULINGS" <<<"$CHANGED" || rc=$?
if [ "$rc" -gt 1 ]; then exit "$rc"; fi
if [ "$rc" -eq 0 ]; then PINNED_HIT=true; fi
LEDGER_HIT=false
rc=0; grep -qE "$EXCLUDE|$LEDGER_FILES" <<<"$CHANGED" || rc=$?
if [ "$rc" -gt 1 ]; then exit "$rc"; fi
if [ "$rc" -eq 0 ]; then LEDGER_HIT=true; fi
if [ "$PATTERN_HIT" = "true" ] || [ "$PINNED_HIT" = "true" ]; then
  emit true
elif [ "$LEDGER_HIT" = "true" ]; then
  emit ledger
else
  emit false
fi
