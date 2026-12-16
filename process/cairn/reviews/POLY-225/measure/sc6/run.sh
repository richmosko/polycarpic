#!/bin/zsh
# run.sh <db> <label>: for each statement and variant, 7 runs as poly_app; median execution ms, scan nodes on the big tables, and
# foreign rows read (Rows Removed by Filter on those scan nodes, from the last run's plan).
db=$1; label=$2; H=${0:A:h}
ids=$(docker exec -i poly225-seceng psql -U postgres -d $db -At -c "SELECT '{' || id || '}' FROM ents WHERE i = 0")
for stmt in posted_a posted_c balance; do
  for ss in on off; do
    ts=()
    for i in {1..7}; do
      out=$(docker exec -i poly225-seceng psql -U poly_app -d $db -At -v ids="$ids" -c "SET app.uid = '11111111-1111-1111-1111-111111111111'" -c "SET enable_seqscan = $ss" -f - <<<"EXPLAIN (ANALYZE, BUFFERS) $(cat $H/$stmt.sql)" 2>&1)
      ts+=$(print -r -- "$out" | grep 'Execution Time' | sed 's/.*: \([0-9.]*\) ms/\1/')
    done
    s=($(print -l -- $ts | sort -n))
    seq=$(print -r -- "$out" | grep -c -E 'Seq Scan on (raw_transaction|journal_entry|journal_line|draft)')
    removed=$(print -r -- "$out" | grep -A3 -E '(Seq Scan|Bitmap Heap Scan|Index Scan[^(]*) on (raw_transaction|journal_entry|journal_line|draft)' | grep -o 'Rows Removed by Filter: [0-9]*' | awk '{s+=$5} END {print s+0}')
    echo "$label | $stmt | seqscan=$ss | median ${s[4]} ms (min ${s[1]}, max ${s[7]}) | seq-scan nodes $seq | rows removed by filter $removed"
  done
done
