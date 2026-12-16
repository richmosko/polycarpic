#!/bin/zsh
# run2.sh <db> <label>: posted_a and balance under each setting variant, 5 runs as poly_app; median ms, JIT present, whole-table scans by table,
# foreign rows read (Rows Removed by Filter on the four tables' scan nodes).
db=$1; label=$2; H=${0:A:h}
ids=$(docker exec -i poly225-seceng psql -U postgres -d $db -At -c "SELECT '{' || id || '}' FROM ents WHERE i = 0")
typeset -A V
V=(b1 "SET enable_seqscan = off; SET jit = off" b4 "SET enable_seqscan = off; SET enable_bitmapscan = off; SET jit = off")
for stmt in posted_a balance; do
  for v in b1 b4; do
    ts=()
    for i in {1..5}; do
      out=$(docker exec -i poly225-seceng psql -U poly_app -d $db -At -v ids="$ids" -c "SET app.uid = '11111111-1111-1111-1111-111111111111'" -f - <<<"${V[$v]}; EXPLAIN (ANALYZE, BUFFERS) $(cat $H/$stmt.sql)" 2>&1)
      ts+=$(print -r -- "$out" | grep 'Execution Time' | sed 's/.*: \([0-9.]*\) ms/\1/')
    done
    s=($(print -l -- $ts | sort -n))
    jit=$(print -r -- "$out" | grep -c '^JIT:')
    jt=$(print -r -- "$out" | grep -o 'Total [0-9.]* ms' | head -1)
    seq=$(print -r -- "$out" | grep -o -E 'Seq Scan on [a-z_]+' | sort | uniq -c | tr -s ' ' | tr '\n' ';')
    removed=$(print -r -- "$out" | grep -A3 -E '(Seq Scan|Bitmap Heap Scan|Index Scan[^(]*|Index Only Scan[^(]*) on (raw_transaction|journal_entry|journal_line|draft)' | grep -o 'Rows Removed by Filter: [0-9]*' | awk '{s+=$5} END {print s+0}')
    echo "$label | $stmt | $v | median ${s[3]} (min ${s[1]}, max ${s[5]}) | jit $jit $jt | seq [$seq] | removed $removed"
  done
done
# the b1 posted plan, whole, for the node that still reads foreign rows
docker exec -i poly225-seceng psql -U poly_app -d $db -At -v ids="$ids" -c "SET app.uid = '11111111-1111-1111-1111-111111111111'" -f - <<<"SET enable_seqscan = off; SET jit = off; EXPLAIN (ANALYZE, BUFFERS) $(cat $H/posted_a.sql)" > $H/plan-b1-$db.txt 2>&1
