#!/usr/bin/env bash
# POLY-238 planted-fault runs (reads.md "Tests and their red"). Run from the worktree root at the build sha, holding the lead's slot,
# with a clean tree. Each plant edits one source file, checks the edit landed, runs the named test file, expects it red on the named
# test titles, then restores the file. The clean runs (search-timing, page-reads-plan, the static check) come first and must be green.
# Plants whose patterns name the build's text are finalised against the build sha before the run (FINALISE marks them).
set -u
OUT=${OUT:-temp/plants}
mkdir -p "$OUT"
DB=(pnpm exec vitest run -c tests/db/vitest.config.ts --silent=false)
if [ -n "$(git status --porcelain -- packages apps tests)" ]; then echo "refused: dirty tree"; exit 2; fi
echo "sha $(git rev-parse --short=9 HEAD)" | tee "$OUT/summary.txt"

clean() { # name, then the command
  local name=$1; shift
  "$@" > "$OUT/$name.log" 2>&1; local rc=$?
  echo "clean $name: exit=$rc $(grep -E '^ +Tests ' "$OUT/$name.log" | tail -1)" | tee -a "$OUT/summary.txt"
}
# plant name file perl-substitution expect-regex test-file...
plant() {
  local name=$1 file=$2 subst=$3 expect=$4; shift 4
  cp "$file" "$OUT/$name.orig"
  perl -0pi -e "$subst" "$file"
  if cmp -s "$file" "$OUT/$name.orig"; then echo "plant $name: DID NOT APPLY" | tee -a "$OUT/summary.txt"; return; fi
  git diff -- "$file" > "$OUT/$name.diff"
  if [[ $1 == tests/layers/* ]]; then pnpm exec vitest run "$@" > "$OUT/$name.log" 2>&1; else "${DB[@]}" "$@" > "$OUT/$name.log" 2>&1; fi
  local rc=$?
  cp "$OUT/$name.orig" "$file"
  local hit; hit=$(grep -E '^ +×' "$OUT/$name.log" | grep -cE "$expect")
  echo "plant $name: exit=$rc red-on-expected=$hit $(grep -E '^ +Tests ' "$OUT/$name.log" | tail -1)" | tee -a "$OUT/summary.txt"
}

clean static pnpm exec vitest run tests/layers/poly-238-page-filter.test.ts tests/layers/poly-225-search-array.test.ts
clean search-timing "${DB[@]}" tests/db/search-timing.test.ts
clean page-reads "${DB[@]}" tests/db/page-reads-plan.test.ts

# P1 a dropped filter on balanceSheet's journal_entry (FINALISE: the build's text)
plant p1-balance-filter packages/ledger/src/dashboard.ts 's/(JOIN public\.journal_entry e ON )e\.entity_id = \$\{entityId\}::uuid AND (e\.id = l\.entry_id\n       WHERE l\.entity_id = \$\{entityId\}::uuid AND e\.posting_date <= \$\{asOf\}::date\n       GROUP BY l\.account_id)/$1$2/' \
  'dashboard: no Seq Scan' tests/db/page-reads-plan.test.ts
# P2 a dropped filter on a Transactions read: rawRead's draft join (FINALISE)
plant p2-rawread-draft packages/posting/src/list.ts 's/(LEFT JOIN public\.draft d ON )d\.entity_id = \$\{entityId\}::uuid AND /$1d.entity_id = r.entity_id AND /' \
  'transactions: no Seq Scan' tests/db/page-reads-plan.test.ts
# P3 the settings removed (FINALISE: the shared function's body)
plant p3-settings-off packages/db/src/read-settings.ts "s/set_config\('enable_seqscan', 'off', true\)/set_config('enable_seqscan', 'on', true)/; s/set_config\('jit', 'off', true\)/set_config('jit', 'on', true)/" \
  'runs with enable_seqscan off' tests/db/page-reads-plan.test.ts
# P4 the settings session-level (FINALISE)
plant p4-session-level packages/db/src/read-settings.ts "s/(set_config\('(?:enable_seqscan|jit)', 'off', )true\)/\${1}false)/g" \
  'pooled connections' tests/db/page-reads-plan.test.ts
# P5 the settings in every transaction: called from withSession (FINALISE: the call to insert and its import)
plant p5-every-tx packages/db/src/context.ts "s/(store\.marked = markedOf\(row\?\.xid\);)/\$1\n    await c.query(\"SELECT pg_catalog.set_config('enable_seqscan', 'off', true), pg_catalog.set_config('jit', 'off', true)\");/" \
  'no write transaction' tests/db/page-reads-plan.test.ts
# P6 the static check: one filter dropped in source is a named miss
plant p6-static packages/ledger/src/dashboard.ts 's/(JOIN public\.journal_entry e ON )e\.entity_id = \$\{entityId\}::uuid AND /$1/' \
  'dashboard.ts:[0-9]+ balanceSheet' tests/layers/poly-238-page-filter.test.ts
git status --porcelain -- packages apps tests | tee -a "$OUT/summary.txt"
