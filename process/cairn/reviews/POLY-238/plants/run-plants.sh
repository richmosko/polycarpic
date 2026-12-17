#!/usr/bin/env bash
# POLY-238 planted-fault runs (reads.md "Tests and their red"). Run from the worktree root at the build sha, holding the lead's slot,
# with a clean tree. Each plant edits one source file, checks the edit landed, runs the named test file, expects it red on the named
# test titles, then restores the file. The clean runs (search-timing, page-reads-plan, the static check) come first and must be green.
# Plant patterns name the build's text at c991bd8b4 (backend-238); each run checks its edit applied.
set -u
OUT=${OUT:-temp/plants}
mkdir -p "$OUT"
DB=(pnpm exec vitest run -c tests/db/vitest.config.ts --silent=false)
if [ -n "$(git status --porcelain -- packages apps tests)" ]; then echo "refused: dirty tree"; exit 2; fi
echo "sha $(git rev-parse --short=9 HEAD)" | tee "$OUT/summary.txt"

clean() { # name, then the command
  local name=$1; shift
  if [ -n "${ONLY:-}" ]; then return; fi
  "$@" > "$OUT/$name.log" 2>&1; local rc=$?
  echo "clean $name: exit=$rc $(grep -E '^ +Tests ' "$OUT/$name.log" | tail -1)" | tee -a "$OUT/summary.txt"
}
# plant name file perl-substitution expect-regex test-file...
plant() {
  local name=$1 file=$2 subst=$3 expect=$4; shift 4
  if [ -n "${ONLY:-}" ] && [ "$ONLY" != "$name" ]; then return; fi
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

# P1 a dropped filter on balanceSheet's journal_line (C3 aaaceca70: CTE s). The journal_entry lookup inside C3's LATERAL is by key, so
# dropping its entity filter reads no foreign row (the static check, P6, names that one); the line scan's filter is what a plan sees.
plant p1-balance-filter packages/ledger/src/dashboard.ts 's/(OFFSET 0\) e\n\s+WHERE )l\.entity_id = \$\{entityId\}::uuid AND (e\.posting_date <= \$\{asOf\}::date\n\s+GROUP BY l\.account_id)/$1$2/' \
  'dashboard: no Seq Scan' tests/db/page-reads-plan.test.ts
# P2 a dropped filter on a Transactions read: reviewList's counts of raw_transaction (build c991bd8b4). A dropped filter in rawRead
# (on r, or d.entity_id = r.entity_id on the draft join) survives the plan test at c991bd8b4: the joined tables' own filters keep every
# scan on the page's rows, so no foreign row is read and no time follows them. The static check names those.
plant p2-review-counts packages/posting/src/list.ts 's/(FROM public\.raw_transaction r) WHERE r\.entity_id = \$\{entityId\}::uuid`/$1 WHERE true`/' \
  'transactions(-posted)?: no Seq Scan' tests/db/page-reads-plan.test.ts
# P3 the settings removed (read-settings.ts entityReadSettings, PLANNER)
plant p3-settings-off packages/db/src/read-settings.ts "s/(set_config\(\s*'(?:enable_seqscan|jit)'\s*,\s*)'off'/\${1}'on'/g" \
  'runs with enable_seqscan off' tests/db/page-reads-plan.test.ts
# P4 the settings session-level
plant p4-session-level packages/db/src/read-settings.ts "s/(set_config\(\s*'(?:enable_seqscan|jit)'\s*,\s*'off'\s*,\s*)true\)/\${1}false)/g" \
  'pooled connections' tests/db/page-reads-plan.test.ts
# P5 the settings in every transaction: called from withSession (the same statement, sent from withSession)
plant p5-every-tx packages/db/src/context.ts "s/(store\.marked = markedOf\(row\?\.xid\);)/\$1\n    await c.query(\"SELECT pg_catalog.set_config('enable_seqscan', 'off', true), pg_catalog.set_config('jit', 'off', true)\");/" \
  'no write transaction' tests/db/page-reads-plan.test.ts
# P6 the static check: balanceSheet's journal_entry filter dropped inside the LATERAL is a named miss
plant p6-static packages/ledger/src/dashboard.ts 's/(FROM public\.journal_line l CROSS JOIN LATERAL \(SELECT e\.posting_date FROM public\.journal_entry e WHERE )e\.entity_id = \$\{entityId\}::uuid AND (e\.id = l\.entry_id OFFSET 0\) e\n\s+WHERE l\.entity_id = \$\{entityId\}::uuid AND e\.posting_date <= \$\{asOf\}::date)/$1$2/' \
  'dashboard.ts:[0-9]+ balanceSheet' tests/layers/poly-238-page-filter.test.ts
# P7 c991bd8b4's plain join put back in balanceSheet: red on the unanalyzed books
plant p7-plain-join packages/ledger/src/dashboard.ts 's/FROM public\.journal_line l CROSS JOIN LATERAL \(SELECT e\.posting_date FROM public\.journal_entry e WHERE e\.entity_id = \$\{entityId\}::uuid AND e\.id = l\.entry_id OFFSET 0\) e(\n\s+WHERE l\.entity_id = \$\{entityId\}::uuid AND e\.posting_date <= \$\{asOf\}::date)/FROM public.journal_line l JOIN public.journal_entry e ON e.entity_id = \$\{entityId\}::uuid AND e.id = l.entry_id$1/' \
  'dashboard: no node reads a row of another entity in one loop' tests/db/page-reads-plan.test.ts
git status --porcelain -- packages apps tests | tee -a "$OUT/summary.txt"
