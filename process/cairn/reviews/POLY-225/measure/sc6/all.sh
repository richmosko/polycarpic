#!/bin/zsh
# all.sh: own 5,000 bank rows; shares 2/8/30/90 % of bank rows, foreign F and 2F at each. One database per case from a schema template.
H=${0:A:h}; P() { docker exec -i poly225-seceng psql -U postgres "$@"; }
P -d postgres -q -c "CREATE DATABASE base" && P -d base -q -f - < $H/schema.sql
for share F in 2 245000 8 57500 30 11667 90 556; do
  for k in 1 2; do
    db=s${share}f$k; f=$(( F * k ))
    P -d postgres -q -c "CREATE DATABASE $db TEMPLATE base"
    P -d $db -q -c "SELECT load(5000, $f)" -c "VACUUM ANALYZE"
    $H/run.sh $db "own 5000 share ${share}% foreign ${f}"
    P -d postgres -q -c "DROP DATABASE $db"
  done
done
