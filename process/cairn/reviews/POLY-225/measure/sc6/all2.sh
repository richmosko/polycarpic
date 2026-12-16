#!/bin/zsh
H=${0:A:h}; P() { docker exec -i poly225-seceng psql -U postgres "$@"; }
P -d postgres -q -c "CREATE DATABASE base" && P -d base -q -f - < $H/schema.sql
for own F in 5000 245000 5000 57500 5000 11667 5000 556 180000 180000 4500 2000; do
  for k in 1 2; do
    db=o${own}f$k; f=$(( F * k ))
    P -d postgres -q -c "CREATE DATABASE $db TEMPLATE base"
    P -d $db -q -c "SELECT load($own, $f)" -c "VACUUM ANALYZE"
    $H/run2.sh $db "own $own foreign $f"
    P -d postgres -q -c "DROP DATABASE $db"
  done
done
