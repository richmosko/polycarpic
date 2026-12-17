#!/bin/sh
# The deploy gate behind INFRA §7.1 step 16: runs gate-check.sql through the psql command given as arguments, prints what
# it prints, and exits 0 only when psql succeeded, no line starts with FAIL and the output ends with `gate: pass`.
# Anything else (an error, no output, a FAIL line) exits 1.
#   infra/postgres/gate-check.sh docker compose exec -T postgres psql -U postgres -d polycarpic
set -u
[ $# -ge 1 ] || { echo "usage: gate-check.sh <psql command...>" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
cd / || exit 1 # G11: the caller's directory decides nothing
# POLY-190 C10: the ENABLE ALWAYS list the drill reads too (restore-lib.sh, read_trigger_list, has the same rules). An absent or empty file, or
# a blank, CR, comment, repeated or badly formed line stops the gate. The @<n> tags are stripped: a deployed database has run every migration.
list=$here/../backup/always-triggers.txt
LC_ALL=C awk '!/^(public|app)\.[a-z0-9_]+:[a-z0-9_]+(@[0-9]+)?$/ { bad = 1 } { k = $0; sub(/@[0-9]+$/, "", k); if (seen[k]++) bad = 1 }
  END { exit (bad || NR == 0) ? 1 : 0 }' "$list" 2> /dev/null || { echo "gate: error (trigger list unreadable)"; exit 1; }
triggers=$(LC_ALL=C awk '{ sub(/@[0-9]+$/, ""); printf "%s%s", sep, $0; sep = " " }' "$list") || { echo "gate: error (trigger list unreadable)"; exit 1; }
out=$("$@" -X -tA -v ON_ERROR_STOP=1 -v "always_triggers=$triggers" -f - < "$here/gate-check.sql") || { printf '%s\n' "$out"; echo "gate: error (psql failed)"; exit 1; }
printf '%s\n' "$out"
case "$out" in *FAIL*) exit 1 ;; esac
[ "$out" = "gate: pass" ] || { echo "gate: error (no pass line)"; exit 1; }
