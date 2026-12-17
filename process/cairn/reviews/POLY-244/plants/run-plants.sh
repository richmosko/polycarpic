#!/usr/bin/env bash
# POLY-244 validate: the clean runs of the new and changed test files, then one planted fault per item. Run from the worktree root at the
# build sha, holding the lead's slot, with a clean tree. Most plants put one build file back to the parent's text (5beba4a6c), so the
# build's own change is what is undone; P3 edits one line. Each plant checks it applied, runs its test file, records the red titles, and
# restores the file.
set -u
OUT=${OUT:-temp/plants-244}
PARENT=5beba4a6c
mkdir -p "$OUT"
DB=(pnpm exec vitest run -c tests/db/vitest.config.ts --silent=false --exclude '.claude/**')
LAYER=(pnpm exec vitest run --exclude '.claude/**')
if [ -n "$(git status --porcelain -- packages apps tests)" ]; then echo "refused: dirty tree"; exit 2; fi
echo "sha $(git rev-parse --short=9 HEAD)" | tee "$OUT/summary.txt"

run() { # log-name, then the test files
  local name=$1; shift
  local t0=$SECONDS
  if [[ $1 == tests/layers/* || $1 == tests/ci/* ]]; then "${LAYER[@]}" "$@" > "$OUT/$name.log" 2>&1; else "${DB[@]}" "$@" > "$OUT/$name.log" 2>&1; fi
  echo "$? $((SECONDS - t0))"
}
clean() {
  if [ -n "${ONLY:-}" ]; then return; fi
  local name=$1; shift
  local r; r=$(run "$name" "$@")
  echo "clean $name: exit=${r% *} ${r#* }s $(grep -E '^ +Tests ' "$OUT/$name.log" | tail -1)" | tee -a "$OUT/summary.txt"
}
finish() { # name file
  local name=$1 file=$2; shift 2
  if cmp -s "$file" "$OUT/$name.orig"; then echo "plant $name: DID NOT APPLY" | tee -a "$OUT/summary.txt"; return 1; fi
  git diff -- "$file" > "$OUT/$name.diff"
  local r; r=$(run "$name" "$@")
  cp "$OUT/$name.orig" "$file"
  echo "plant $name: exit=${r% *} $(grep -E '^ +Tests ' "$OUT/$name.log" | tail -1) | red: $(grep -E '^ +×' "$OUT/$name.log" | sed -E 's/^ +× //; s/  \[red if.*//' | sort | uniq -c | tr '\n' ';')" | tee -a "$OUT/summary.txt"
}
at() { # name sha file test-files...: the file back to its text at sha
  local name=$1 sha=$2 file=$3; shift 3
  if [ -n "${ONLY:-}" ] && [ "$ONLY" != "$name" ]; then return; fi
  cp "$file" "$OUT/$name.orig"
  git show "$sha:$file" > "$file"
  finish "$name" "$file" "$@"
}
parent() { local name=$1; shift; at "$name" "$PARENT" "$@"; }
edit() { # name file perl-substitution test-files...
  local name=$1 file=$2 subst=$3; shift 3
  if [ -n "${ONLY:-}" ] && [ "$ONLY" != "$name" ]; then return; fi
  cp "$file" "$OUT/$name.orig"
  perl -0pi -e "$subst" "$file"
  finish "$name" "$file" "$@"
}

clean layers tests/layers/poly-244-read-settings.test.ts tests/layers/poly-244-live.test.ts tests/layers/poly-244-register-link.test.ts tests/layers/poly-238-page-filter.test.ts
clean page-reads-plan tests/db/page-reads-plan.test.ts
clean chart-one-pass tests/db/chart-one-pass.test.ts
clean ungroup-race tests/db/ungroup-race.test.ts
clean search-unanalyzed tests/db/search-unanalyzed.test.ts
clean dashboard-hand-book tests/db/dashboard-hand-book.test.ts
clean search-timing tests/db/search-timing.test.ts
clean step-up-reauth tests/db/step-up-reauth.test.ts
clean search-ties tests/db/search-ties.test.ts

parent p1-register packages/ledger/src/gl-reads.ts tests/layers/poly-244-register-link.test.ts
parent p2-search packages/ledger/src/search.ts tests/db/search-unanalyzed.test.ts
# P2b the first build's searchPosted (f64378ee2): hs scanned once per hand entry
at p2-hand f64378ee2 packages/ledger/src/search.ts tests/db/dashboard-hand-book.test.ts
# P2c the candidates cut at the limit without their ties
edit p2-ties packages/ledger/src/search.ts 's/ROWS WITH TIES/ROWS ONLY/' tests/db/search-ties.test.ts
edit p3-route-bare 'apps/web/src/routes/api/v1/entities/[id]/chart/+server.ts' 's/withEntityRead/withSession/g' tests/layers/poly-244-read-settings.test.ts
edit p3-entry-no-settings packages/db/src/read-settings.ts 's/(export function withEntityRead[\s\S]{0,400}?)await entityReadSettings\(tx[^;]*\);/$1/' tests/layers/poly-244-read-settings.test.ts
edit p3-entry-runtime packages/db/src/read-settings.ts 's/(export function withEntityRead[\s\S]{0,400}?)await entityReadSettings\(tx[^;]*\);/$1/' tests/db/page-reads-plan.test.ts
parent p4-live packages/ledger/src/manual-reads.ts tests/layers/poly-244-live.test.ts
parent p5-chart packages/ledger/src/chart.ts tests/db/chart-one-pass.test.ts
parent p6-ungroup packages/ledger/src/import-ungroup.ts tests/db/ungroup-race.test.ts
parent p7-dashboard packages/ledger/src/dashboard.ts tests/db/dashboard-hand-book.test.ts
