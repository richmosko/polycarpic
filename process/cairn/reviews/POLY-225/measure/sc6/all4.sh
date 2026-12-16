#!/bin/zsh
H=${0:A:h}; P() { docker exec -i poly225-seceng psql -U postgres "$@"; }
for mode in mixed batch30; do
for own F in 5000 245000 5000 11667 180000 180000 4500 2000; do
  for k in 1 2; do
    db=x${mode}o${own}f$k; f=$(( F * k ))
    P -d postgres -q -c "CREATE DATABASE $db TEMPLATE base"
    P -d $db -q -c "SELECT load($own, $f, '$mode')" -c "VACUUM ANALYZE" >/dev/null
    $H/run4.sh $db "$mode own $own foreign $f"
    P -d postgres -q -c "DROP DATABASE $db"
  done
done; done
