#!/bin/zsh
# run4.sh <db> <label>: posted_a (built), posted_a2 (array also on draft and the final journal_entry join) and balance, default and b1; 5 runs.
db=$1; label=$2; H=${0:A:h}
ids=$(docker exec -i poly225-seceng psql -U postgres -d $db -At -c "SELECT '{' || id || '}' FROM ents WHERE i = 0")
typeset -A V; V=(def "SET jit = on" b1 "SET enable_seqscan = off; SET jit = off")
for stmt in posted_a posted_a2 balance; do for v in def b1; do
  ts=(); for i in {1..5}; do
    out=$(docker exec -i poly225-seceng psql -U poly_app -d $db -At -v ids="$ids" -c "SET app.uid = '11111111-1111-1111-1111-111111111111'" -f - <<<"${V[$v]}; EXPLAIN (ANALYZE, BUFFERS) $(cat $H/$stmt.sql)" 2>&1)
    ts+=$(print -r -- "$out" | grep 'Execution Time' | sed 's/.*: \([0-9.]*\) ms/\1/'); done
  s=($(print -l -- $ts | sort -n))
  seq=$(print -r -- "$out" | grep -o -E 'Seq Scan on [a-z_]+' | sort | uniq -c | tr -s ' ' | tr '\n' ';')
  removed=$(print -r -- "$out" | grep -o 'Rows Removed by Filter: [0-9]*' | awk '{s+=$5} END {print s+0}')
  hit=$(print -r -- "$out" | grep -o 'Buffers: shared hit=[0-9]*' | head -1)
  echo "$label | $stmt | $v | median ${s[3]} (min ${s[1]}, max ${s[5]}) | seq [$seq] | removed $removed | top $hit"
done; done
