#!/usr/bin/env bash
# POLY-264 probe: PrintPdfNormalRunTests N times on a loaded runner; on a leftover, show what is in it and who still runs.
set -u
N="${1:-20}"
cd tests/workflow
for j in 1 2 3 4 5 6; do (while :; do :; done) & done
LOAD=$(jobs -p)
fails=0
for i in $(seq 1 "$N"); do
  rm -rf /tmp/print-pdf-*
  if python3 -m unittest test_print_pdf_cleanup.PrintPdfNormalRunTests >"/tmp/probe-$i.log" 2>&1; then echo "run $i ok"; else
    fails=$((fails+1)); echo "run $i FAIL"; tail -15 "/tmp/probe-$i.log"
    for d in /tmp/print-pdf-*; do [ -e "$d" ] && { echo "left $d"; find "$d" | head -20; stat -c '%w %y' "$d"; }; done
    ps -eo pid,ppid,etime,args | grep -i chrome | grep -v grep | head
  fi
done
kill $LOAD 2>/dev/null
echo "probe: $((N-fails)) of $N passed"
[ "$fails" -eq 0 ]
