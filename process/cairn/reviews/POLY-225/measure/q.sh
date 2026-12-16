#!/bin/zsh
# usage: q.sh <label> <sql>   runs as poly_app with the caller set, 7 times, prints median execution ms from EXPLAIN ANALYZE and the plan's top node
label=$1; sqlq=$2
ts=()
for i in 1 2 3 4 5 6 7; do
  out=$(docker exec -i poly225-measure psql -U poly_app -d m -At -c "SET app.uid = '11111111-1111-1111-1111-111111111111'" -c "EXPLAIN (ANALYZE, BUFFERS) $sqlq" 2>&1)
  ts+=$(print -r -- "$out" | grep 'Execution Time' | sed 's/.*: \([0-9.]*\) ms/\1/')
done
med=$(print -l -- $ts | sort -n | sed -n 4p)
idx=$(print -r -- "$out" | grep -o -E 'Index[A-Za-z ]*Scan[^(]*on [a-z_]+|Seq Scan on [a-z_]+' | sort -u | tr '\n' ';')
echo "$label | median ${med} ms | $idx"
