#!/bin/zsh
# usage: q.sh <label> <seqscan on|off> ; 15 runs of posted.sql as poly_app; prints median, min, max execution ms and scan nodes
label=$1; ss=$2; sqlq=$(cat ${0:A:h}/seceng-posted.sql)
ts=()
for i in {1..15}; do
  out=$(docker exec -i poly225-seceng psql -U poly_app -d m -At -c "SET app.uid = '11111111-1111-1111-1111-111111111111'" -c "SET enable_seqscan = $ss" -c "EXPLAIN (ANALYZE, BUFFERS) $sqlq" 2>&1)
  ts+=$(print -r -- "$out" | grep 'Execution Time' | sed 's/.*: \([0-9.]*\) ms/\1/')
done
s=($(print -l -- $ts | sort -n))
idx=$(print -r -- "$out" | grep -o -E 'Bitmap Heap Scan on [a-z_]+|Index[A-Za-z ]*Scan[^(]*on [a-z_]+|Seq Scan on [a-z_]+' | sort -u | tr '\n' ';')
echo "$label | seqscan=$ss | median ${s[8]} | min ${s[1]} | max ${s[15]} | $idx"
